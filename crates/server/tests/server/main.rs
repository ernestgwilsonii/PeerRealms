//! Plays against the real server the way browsers do, over HTTP and WebSockets.
//! Every test has a server, a free port and a folder of its own.
mod files;
mod players;
mod program;
mod web;

use futures_util::{SinkExt, StreamExt};
use peerrealms_core::net::write_inputs;
use peerrealms_core::sim::Input;
use peerrealms_server::{Config, serve};
use serde_json::{Value, json};
use std::fmt::Display;
use std::io::{Read, Write};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime};
use tempfile::TempDir;
use tokio::net::TcpStream;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

/// Waits for something that should happen soon. The limit is generous, so that
/// a busy computer does not fail a test.
async fn soon<T>(what: &str, wait: impl Future<Output = T>) -> T {
    let limit = Duration::from_secs(20);
    tokio::time::timeout(limit, wait).await.unwrap_or_else(|_| panic!("still waiting for {what} after {limit:?}"))
}

/// A small, flat realm where everybody may build.
fn plaza() -> Value {
    json!({"name": "Plaza", "terrain": {"size": 40, "height": 0}, "rules": {"build": "own"}, "objects": []})
}

struct Server {
    at: SocketAddr,
    /// Holds `realms` and `web`. Deleted when the test ends.
    dir: TempDir,
    stop: oneshot::Sender<()>,
    ended: JoinHandle<std::io::Result<()>>,
}

impl Server {
    /// Starts with a single realm, "plaza".
    async fn start() -> Self {
        Self::with_admin_key(None).await
    }

    async fn with_admin_key(key: Option<&str>) -> Self {
        let dir = tempfile::tempdir().unwrap();
        for folder in ["realms", "web"] {
            std::fs::create_dir(dir.path().join(folder)).unwrap();
        }
        let server = Self::on(dir, key).await;
        server.write("plaza", plaza());
        server
    }

    /// Starts on a folder that is there already.
    async fn on(dir: TempDir, admin_key: Option<&str>) -> Self {
        let (realms, web) = (dir.path().join("realms"), dir.path().join("web"));
        Self::with(dir, Config { realms, web, admin: admin_key.map(String::from), proxy: false }).await
    }

    async fn with(dir: TempDir, config: Config) -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = listener.local_addr().unwrap();
        let (stop, stopped) = oneshot::channel();
        let ended = tokio::spawn(serve(listener, config, async { drop(stopped.await) }));
        Self { at, dir, stop, ended }
    }

    /// Stops it as Ctrl+C does. Returns its folder.
    async fn stop(self) -> TempDir {
        self.stop.send(()).unwrap();
        soon("the server to stop", self.ended).await.unwrap().unwrap();
        self.dir
    }

    fn file(&self, realm: &str) -> PathBuf {
        self.dir.path().join("realms").join(format!("{realm}.json"))
    }

    /// Makes or edits a realm file.
    fn write(&self, realm: &str, content: impl Display) {
        // A time of its own for every edit: with some file systems, two quick ones would look like one.
        static EDITS: AtomicU64 = AtomicU64::new(1_000_000_000);
        let time = SystemTime::UNIX_EPOCH + Duration::from_secs(EDITS.fetch_add(1, Ordering::Relaxed));
        // Swapped in whole, so that the server never reads half of it.
        let draft = self.dir.path().join(format!("{realm}.draft"));
        std::fs::write(&draft, content.to_string()).unwrap();
        std::fs::File::options().write(true).open(&draft).unwrap().set_modified(time).unwrap();
        std::fs::rename(&draft, self.file(realm)).unwrap();
    }

    /// Waits until the server has saved what the test is looking for.
    async fn saved(&self, realm: &str, wanted: impl Fn(&Value) -> bool) -> Value {
        let look = async {
            loop {
                let text = std::fs::read_to_string(self.file(realm)).unwrap_or_default();
                match serde_json::from_str(&text) {
                    Ok(saved) if wanted(&saved) => return saved,
                    _ => tokio::time::sleep(Duration::from_millis(50)).await,
                }
            }
        };
        soon("the realm to be saved", look).await
    }

    async fn get(&self, path: &str) -> Reply {
        get(self.at, path, "").await
    }

    /// Connects and says hello. Fails with the HTTP status when the server refuses.
    async fn knock(&self, realm: &str, hello: Value) -> Result<Browser, u16> {
        knock(self.at, realm, hello).await
    }

    /// Comes in as somebody with this name, and takes a first step.
    async fn enter(&self, realm: &str, name: &str) -> Browser {
        self.enter_as(realm, json!({"name": name, "key": format!("key of {name}")})).await
    }

    async fn enter_as(&self, realm: &str, hello: Value) -> Browser {
        let mut browser = self.knock(realm, hello).await.unwrap();
        browser.welcome = browser.hear("welcome").await;
        browser.step_in().await;
        browser
    }
}

async fn knock(at: SocketAddr, realm: &str, hello: Value) -> Result<Browser, u16> {
    match soon("a connection", connect_async(format!("ws://{at}/ws/{realm}"))).await {
        Ok((ws, _)) => {
            let mut browser = Browser { ws, heard: vec![], welcome: Value::Null };
            browser.say(hello).await;
            Ok(browser)
        }
        Err(Error::Http(refusal)) => Err(refusal.status().as_u16()),
        Err(e) => panic!("{e}"),
    }
}

/// Somebody's browser, connected to a realm.
struct Browser {
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
    welcome: Value,
    /// Every message so far, word for word.
    heard: Vec<String>,
}

impl Browser {
    fn id(&self) -> &Value {
        &self.welcome["id"]
    }

    async fn say(&mut self, message: impl Display) {
        self.ws.send(Message::text(message.to_string())).await.unwrap();
    }

    /// The next message, unless the connection has ended.
    async fn next(&mut self) -> Option<Message> {
        let message = self.ws.next().await?.ok()?;
        if let Message::Text(text) = &message {
            self.heard.push(text.to_string());
        }
        Some(message)
    }

    /// Waits for a message of this kind and skips the others.
    async fn hear(&mut self, kind: &str) -> Value {
        self.hear_one_of(&[kind]).await
    }

    async fn hear_one_of(&mut self, kinds: &[&str]) -> Value {
        let listen = async {
            loop {
                match self.next().await {
                    Some(Message::Text(text)) => {
                        let message: Value = serde_json::from_str(&text).unwrap();
                        if kinds.iter().any(|kind| message["t"] == *kind) {
                            return message;
                        }
                    }
                    Some(_) => {}
                    None => panic!("the connection ended before {kinds:?} came, after {:?}", self.heard),
                }
            }
        };
        soon(&kinds.join(" or "), listen).await
    }

    /// Waits for the next snapshot, which says where everything is.
    async fn see(&mut self) -> Vec<u8> {
        loop {
            match self.next().await {
                Some(Message::Binary(snapshot)) => return snapshot.into(),
                Some(_) => {}
                None => panic!("the connection ended, after {:?}", self.heard),
            }
        }
    }

    /// The first movement. Until then others do not see a visitor, who may
    /// only be looking through a PeerGate.
    async fn step_in(&mut self) {
        let step = write_inputs(&[Input { seq: 1, ..Default::default() }]);
        self.ws.send(Message::binary(step)).await.unwrap();
        // Messages are handled in order: after the answer, the step was taken.
        self.ping().await;
    }

    /// Fails unless the connection still works.
    async fn ping(&mut self) {
        // Spelled as browsers do: the server knows a ping by how it begins.
        self.say(r#"{"t":"ping","at":1}"#).await;
        self.hear("pong").await;
    }

    /// Builds a box and returns its id.
    async fn build(&mut self) -> Value {
        self.say(json!({"t": "place", "obj": {"kind": "box", "pos": [5, 1, 2]}})).await;
        self.hear("add").await["obj"]["id"].clone()
    }

    /// Waits until the server ends the connection.
    async fn is_cut_off(&mut self) {
        soon("the connection to end", async { while self.next().await.is_some() {} }).await
    }
}

/// What a web server answered.
struct Reply {
    status: u16,
    head: String,
    body: Vec<u8>,
}

impl Reply {
    fn text(&self) -> String {
        String::from_utf8(self.body.clone()).unwrap()
    }
}

/// Asks for a page, with the path exactly as given: most libraries would tidy up `..`.
async fn get(at: SocketAddr, path: &str, headers: &str) -> Reply {
    get_as(at, &at.to_string(), path, headers).await
}

/// The same, from a computer that knows the server under this name.
async fn get_as(at: SocketAddr, host: &str, path: &str, headers: &str) -> Reply {
    let request = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n{headers}\r\n");
    let ask = tokio::task::spawn_blocking(move || {
        let mut tcp = std::net::TcpStream::connect(at).unwrap();
        tcp.write_all(request.as_bytes()).unwrap();
        let mut answer = vec![];
        tcp.read_to_end(&mut answer).unwrap();
        answer
    });
    let answer = soon("a page", ask).await.unwrap();
    let end = answer.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
    let head = String::from_utf8(answer[..end].to_vec()).unwrap().to_lowercase();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    Reply { status, head, body: answer[end + 4..].to_vec() }
}
