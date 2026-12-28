//! What the server answers to plain requests.
use crate::{Server, get, get_as, plaza, soon};
use peerrealms_server::Config;
use serde_json::{Value, json};
use std::io::{Read, Write};

#[tokio::test]
async fn the_start_page_gets_every_realm_that_can_be_entered() {
    let server = Server::start().await;
    let island = json!({"name": "Tidepool", "description": "Warm water", "terrain": {"biome": "island"}});
    server.write("island", &island);
    server.write("zoo-2", "{}");
    // None of these can be entered.
    server.write("Zoo", &island);
    server.write("broken", "{ not json");
    server.write("bad name", &island);
    server.write("two.dots", &island);
    std::fs::create_dir(server.file("folder")).unwrap();
    std::fs::write(server.file("notes").with_extension("txt"), island.to_string()).unwrap();
    std::fs::write(server.file("half-saved").with_extension("tmp"), island.to_string()).unwrap();

    let reply = server.get("/api/realms").await;
    assert_eq!(reply.status, 200);
    // The page tells a server from a plain web host by this.
    assert!(reply.head.contains("content-type: application/json"), "{}", reply.head);
    assert_eq!(
        serde_json::from_str::<Value>(&reply.text()).unwrap(),
        json!([
            {"id": "island", "address": "realm:island", "name": "Tidepool", "description": "Warm water", "biome": "island"},
            {"id": "plaza", "address": "realm:plaza", "name": "Plaza", "description": "", "biome": "meadow"},
            {"id": "zoo-2", "address": "realm:zoo-2", "name": "New realm", "description": "", "biome": "meadow"},
        ])
    );
}

#[tokio::test]
async fn without_a_realms_folder_the_list_is_empty() {
    let server = Server::start().await;
    std::fs::remove_dir_all(server.dir.path().join("realms")).unwrap();
    let reply = server.get("/api/realms").await;
    assert_eq!((reply.status, reply.text().as_str()), (200, "[]"));
}

#[tokio::test]
async fn a_realm_that_is_not_there_is_not_found() {
    let server = Server::start().await;
    server.write("broken", "{ not json");
    for realm in ["nowhere", "broken"] {
        assert_eq!(server.knock(realm, json!({})).await.err(), Some(404), "{realm}");
    }
}

#[tokio::test]
async fn tricks_with_the_name_of_a_realm_are_refused() {
    let server = Server::start().await;
    // A fine realm, but not in the folder with the realms.
    std::fs::write(server.dir.path().join("secret.json"), plaza().to_string()).unwrap();
    for realm in [
        "..%2Fsecret",
        "..%2F..%2Fsecret",
        "%2e%2e%2fsecret",
        "..%5Csecret",
        "PLAZA",
        "plaza.json",
        "pla%20za",
        "plaza%00",
        "%FF",
        &"x".repeat(41),
    ] {
        assert_eq!(server.knock(realm, json!({})).await.err(), Some(400), "{realm}");
    }
}

#[tokio::test]
async fn the_web_client_is_served() {
    let server = Server::start().await;
    let web = server.dir.path().join("web");
    std::fs::create_dir(web.join("assets")).unwrap();
    std::fs::write(web.join("index.html"), "<title>PeerRealms</title>").unwrap();
    std::fs::write(web.join("assets/main.js"), "start()").unwrap();

    let page = server.get("/").await;
    assert_eq!((page.status, page.text().as_str()), (200, "<title>PeerRealms</title>"));
    assert!(page.head.contains("content-type: text/html"), "{}", page.head);
    let script = server.get("/assets/main.js").await;
    assert_eq!((script.status, script.text().as_str()), (200, "start()"));
    assert!(script.head.contains("javascript"), "{}", script.head);
    // Any other address is one for the page itself to understand.
    let other = server.get("/some/realm").await;
    assert_eq!((other.status, other.text()), (200, page.text()));
}

#[tokio::test]
async fn files_next_to_the_web_folder_stay_private() {
    let server = Server::start().await;
    std::fs::write(server.dir.path().join("web/index.html"), "the page").unwrap();
    std::fs::write(server.dir.path().join("secret.txt"), "the secret").unwrap();
    for path in ["/../secret.txt", "/..%2Fsecret.txt", "/%2e%2e/secret.txt", "/..%5Csecret.txt", "//../secret.txt"] {
        let reply = server.get(path).await;
        assert!(!reply.text().contains("secret"), "{path} was answered with {}", reply.text());
    }
}

/// A website can point its own name at this computer, or open a WebSocket to
/// it, and the browser of whoever looks at that website lets it through.
#[tokio::test]
async fn a_server_for_this_computer_only_does_not_answer_other_websites() {
    let server = Server::start().await;
    std::fs::write(server.dir.path().join("web/index.html"), "the page").unwrap();
    for (host, page, status) in [
        ("localhost:15150", None, 200),
        ("127.0.0.1", Some("http://localhost:15153"), 200),
        ("[::1]:15150", Some("http://[::1]:15150"), 200),
        ("evil.example:15150", None, 403),
        ("evil.example:15150", Some("http://evil.example:15150"), 403),
        ("localhost.evil.example", None, 403),
        ("localhost:15150", Some("https://evil.example"), 403),
        ("localhost:15150", Some("https://127.0.0.1.evil.example"), 403),
        ("localhost:15150", Some("null"), 403),
    ] {
        let origin = page.map(|page| format!("Origin: {page}\r\n")).unwrap_or_default();
        for path in ["/", "/api/realms"] {
            let reply = get_as(server.at, host, path, &origin).await;
            assert_eq!(reply.status, status, "{path} for {host} from {page:?}");
        }
        // It would answer 400 to whoever may come in, because this is not a WebSocket.
        let door = get_as(server.at, host, "/ws/plaza", &origin).await;
        assert_eq!(door.status == 403, status == 403, "the door for {host} from {page:?}");
    }
}

#[tokio::test]
async fn behind_a_proxy_it_answers_under_any_name() {
    let dir = tempfile::tempdir().unwrap();
    let config = Config { realms: dir.path().join("realms"), web: dir.path().join("web"), admin: None, proxy: true };
    let server = Server::with(dir, config).await;
    let reply = get_as(server.at, "realms.example.org", "/api/realms", "Origin: https://other.example\r\n").await;
    assert_eq!(reply.status, 200);
}

#[tokio::test]
async fn big_files_are_compressed_for_browsers_that_ask() {
    let server = Server::start().await;
    let script = "walk() ".repeat(10_000);
    std::fs::write(server.dir.path().join("web/main.js"), &script).unwrap();
    assert_eq!(server.get("/main.js").await.text(), script);
    let small = get(server.at, "/main.js", "Accept-Encoding: gzip\r\n").await;
    assert!(small.head.contains("content-encoding: gzip"), "{}", small.head);
    assert!(small.body.len() < script.len() / 10, "{} bytes", small.body.len());
}

#[tokio::test]
async fn a_download_that_hangs_does_not_keep_the_server_from_stopping() {
    let server = Server::start().await;
    // More than any network buffer holds, and nobody takes it in.
    std::fs::write(server.dir.path().join("web/big.bin"), vec![0; 64 << 20]).unwrap();
    let mut phone = std::net::TcpStream::connect(server.at).unwrap();
    phone.write_all(b"GET /big.bin HTTP/1.1\r\nHost: localhost\r\n\r\n").unwrap();
    // The first byte shows that the download is under way.
    let phone = tokio::task::spawn_blocking(move || phone.read_exact(&mut [0]).map(|()| phone));
    let _phone = soon("the download to begin", phone).await.unwrap().unwrap();
    server.stop().await;
}
