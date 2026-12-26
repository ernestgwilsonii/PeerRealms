//! The central server: serves the web client, and runs every realm in a folder
//! for whoever can reach it. That is one of three ways to run a realm, and the
//! rules are the same in all of them, because they are in `crates/core`. What
//! is here connects those rules to the network and to the realm files.
//!
//! A browser can ask for three things:
//!
//! - `/api/realms`: the realms in the folder, see `directory`.
//! - `/ws/<realm>`: a WebSocket into a realm. `player` looks after one such
//!   connection, `room` after one realm with everybody in it.
//! - Everything else is a file of the web client.
//!
//! Each room has a thread of its own and is the only one to touch its realm, so
//! the rules need no locks. Players reach it through a channel, and it reaches
//! them the same way. `main.rs` adds the command line, and the tests in
//! `tests/server` play against the same [`serve`] over real connections.
mod directory;
mod guard;
mod player;
mod room;

use axum::extract::ws::WebSocketUpgrade;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::middleware::from_fn;
use axum::response::{IntoResponse, Response};
use axum::serve::ListenerExt;
use axum::{Json, Router, routing::get};
use room::Rooms;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tower_http::compression::CompressionLayer;
use tower_http::services::{ServeDir, ServeFile};

/// The longest message a player may send. Building something takes far less.
const LONGEST: usize = 16 * 1024;
/// How long a player may be silent. Browsers send something every two seconds,
/// but only once a minute from a tab that has been in the background for a while.
const PATIENCE: Duration = Duration::from_secs(150);

pub struct Config {
    /// The folder with the realm files, `<realm>.json`.
    pub realms: PathBuf,
    /// The folder with the built web client.
    pub web: PathBuf,
    /// Players who send this key are admins: they may remove what others built,
    /// and build where only the host may. Needs at least 8 characters.
    pub admin: Option<String>,
    /// Others come in through a web server or a tunnel on this computer. Without
    /// one, a server that listens on this computer only answers no other website.
    pub proxy: bool,
}

/// The admin key has to be this long. A shorter one could be guessed.
const SHORTEST_KEY: usize = 8;

impl Config {
    /// What the person who starts the server should hear about these settings.
    fn slips(&self) -> Vec<String> {
        let mut slips = vec![];
        if self.admin.as_ref().is_some_and(|key| key.len() < SHORTEST_KEY) {
            slips.push(format!("The admin key is not used: it needs at least {SHORTEST_KEY} characters"));
        }
        if !self.realms.is_dir() {
            slips.push(format!("There are no realms: there is no folder {}", self.realms.display()));
        }
        if !self.web.join("index.html").is_file() {
            slips.push(format!("There are only realms here, and no page: there is none in {}", self.web.display()));
        }
        slips
    }
}

struct App {
    rooms: Rooms,
    admin: Option<String>,
    /// What was wrong with the realm files when they were last looked at.
    left_out: Mutex<Vec<String>>,
}

impl App {
    /// The realms for the start page. What is wrong with the other files is printed when it
    /// is new, not each time somebody opens the page.
    fn list(&self) -> Vec<serde_json::Value> {
        let (realms, left_out) = directory::list(&self.rooms.dir);
        let mut known = self.left_out.lock().unwrap_or_else(PoisonError::into_inner);
        for line in left_out.iter().filter(|line| !known.contains(line)) {
            eprintln!("{line}");
        }
        *known = left_out;
        realms
    }
}

/// Runs the server until `stop` is over. Then it saves what people have just built.
pub async fn serve(
    listener: TcpListener,
    config: Config,
    stop: impl Future<Output = ()> + Send + 'static,
) -> std::io::Result<()> {
    for slip in config.slips() {
        eprintln!("{slip}");
    }
    let admin = config.admin.filter(|key| key.len() >= SHORTEST_KEY);
    let app = Arc::new(App { rooms: Rooms::new(config.realms), admin, left_out: Mutex::default() });
    app.list();
    let files = ServeDir::new(&config.web).fallback(ServeFile::new(config.web.join("index.html")));
    let router = Router::new()
        .route("/api/realms", get(list))
        .route("/ws/{realm}", get(connect))
        .fallback_service(files)
        .layer(CompressionLayer::new())
        .with_state(app.clone());
    let only_here = !config.proxy && listener.local_addr()?.ip().is_loopback();
    let router = if only_here { router.layer(from_fn(guard::only_this_computer)) } else { router };
    // Movement is many small messages. Without this, the system may hold them back to fill a packet.
    let listener = listener.tap_io(|tcp| drop(tcp.set_nodelay(true)));

    let (stopping, stopped) = oneshot::channel();
    let stop = async {
        stop.await;
        let _ = stopping.send(());
    };
    // Downloads may end first, but a phone that has gone to sleep must not keep the server from stopping.
    let patience = async {
        let _ = stopped.await;
        tokio::time::sleep(Duration::from_secs(1)).await;
    };
    let ended = tokio::select! {
        ended = axum::serve(listener, router).with_graceful_shutdown(stop) => ended,
        () = patience => Ok(()),
    };
    app.rooms.save().await;
    ended
}

async fn list(State(app): State<Arc<App>>) -> Json<serde_json::Value> {
    Json(app.list().into())
}

async fn connect(ws: WebSocketUpgrade, Path(realm): Path<String>, State(app): State<Arc<App>>) -> Response {
    if !directory::valid(&realm) {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let Some(room) = app.rooms.find_or_start(&realm) else { return StatusCode::NOT_FOUND.into_response() };
    // Both limits: without the second, a single frame is collected up to 16 MB before it is refused.
    ws.max_message_size(LONGEST)
        .max_frame_size(LONGEST)
        .on_upgrade(move |ws| player::play(ws, room, app.admin.clone(), PATIENCE))
}
