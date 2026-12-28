//! Being in a realm: coming in, seeing each other, leaving, and who may do what.
use crate::{Browser, Server, plaza, soon};
use futures_util::SinkExt;
use peerrealms_core::client::Client;
use serde_json::{Value, json};
use std::time::Instant;
use tokio_tungstenite::MaybeTlsStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::frame::Frame;
use tokio_tungstenite::tungstenite::protocol::frame::coding::{Data, OpCode};

#[tokio::test]
async fn a_visitor_is_welcomed_with_the_realm() {
    let server = Server::start().await;
    let mut realm = plaza();
    realm["objects"] = json!([{"id": "sign1", "kind": "sign", "pos": [0, 2, -5], "text": "Hello"}]);
    server.write("plaza", realm);
    let hello = json!({"name": "Ann", "color": "#ff0000", "look": "Female_Adult_05", "key": "a"});
    let mut ann = server.knock("plaza", hello).await.unwrap();
    let welcome = ann.hear("welcome").await;
    assert_eq!(welcome["realm"]["name"], "Plaza");
    assert_eq!(welcome["realm"]["objects"][0]["text"], "Hello");
    assert_eq!(welcome["canBuild"], true);
    let id = &welcome["id"];
    assert_eq!(
        welcome["players"],
        json!([{"id": id, "name": "Ann", "color": "#ff0000", "look": "Female_Adult_05", "score": 0, "holds": "nothing"}])
    );
}

#[tokio::test]
async fn players_see_each_other_come_and_go() {
    let server = Server::start().await;
    let mut ann = server.enter("plaza", "Ann").await;
    let bob = server.enter("plaza", "Bob").await;
    let names: Vec<_> = bob.welcome["players"].as_array().unwrap().iter().map(|p| p["name"].clone()).collect();
    assert_eq!(names, ["Ann", "Bob"]);
    let join = ann.hear("join").await;
    assert_eq!((&join["p"]["name"], &join["p"]["id"]), (&json!("Bob"), bob.id()));

    let id = bob.id().clone();
    drop(bob);
    assert_eq!(ann.hear("leave").await["id"], id);
}

#[tokio::test]
async fn players_see_each_other_walk() {
    let server = Server::start().await;
    let (mut ann, mut bob) = (server.enter("plaza", "Ann").await, server.enter("plaza", "Bob").await);
    // The same code that runs in their browsers.
    let client = |b: &Browser| Client::new(&b.welcome["realm"].to_string()).unwrap();
    let (mut anns, mut bobs) = (client(&ann), client(&bob));
    let start = Instant::now();
    let now = || start.elapsed().as_secs_f64() * 1000.0;

    bobs.on_snapshot(&soon("a snapshot", bob.see()).await, now());
    let from = bobs.body.pos;
    // Three steps for every snapshot is the pace of the game.
    let walk = async {
        for _ in 0..30 {
            for _ in 0..3 {
                bob.ws.send(Message::binary(bobs.step(0.0, -1.0, 0.0, 0))).await.unwrap();
            }
            bobs.on_snapshot(&bob.see().await, now());
        }
    };
    soon("Bob to walk", walk).await;
    let to = bobs.body.pos;
    assert!(from.z - to.z > 4.0, "Bob walked from {from:?} to {to:?}");

    let watch = async {
        loop {
            anns.on_snapshot(&ann.see().await, now());
            // After Ann herself comes how many others there are, and of Bob his id and his place.
            let v = anns.view(now(), 1.0);
            if v[5] == 1.0 && (v[7] - to.x).hypot(v[9] - to.z) < 0.5 {
                return;
            }
        }
    };
    soon("Ann to see Bob where he is", watch).await;
}

#[tokio::test]
async fn what_one_says_everybody_hears() {
    let server = Server::start().await;
    let (mut ann, mut bob) = (server.enter("plaza", "Ann").await, server.enter("plaza", "Bob").await);
    bob.say(json!({"t": "chat", "text": "hello"})).await;
    for listener in [&mut ann, &mut bob] {
        assert_eq!(listener.hear("chat").await["text"], "hello");
    }
}

#[tokio::test]
async fn a_ping_is_answered_with_the_same_number() {
    let server = Server::start().await;
    let mut ann = server.enter("plaza", "Ann").await;
    ann.say(r#"{"t":"ping","at":1234.5}"#).await;
    assert_eq!(ann.hear("pong").await, json!({"t": "pong", "at": 1234.5}));
}

#[tokio::test]
async fn a_full_realm_says_so_until_somebody_leaves() {
    let server = Server::start().await;
    let mut small = plaza();
    small["rules"]["max_players"] = json!(1);
    server.write("small", small);
    let ann = server.enter("small", "Ann").await;
    let mut bob = server.knock("small", json!({"name": "Bob"})).await.unwrap();
    assert_eq!(bob.hear("bye").await["text"], "This realm is full");
    bob.is_cut_off().await;

    drop(ann);
    let room_for_cat = async {
        loop {
            let mut cat = server.knock("small", json!({"name": "Cat"})).await.unwrap();
            if cat.hear_one_of(&["welcome", "bye"]).await["t"] == "welcome" {
                return;
            }
        }
    };
    soon("room for Cat", room_for_cat).await;
}

#[tokio::test]
async fn a_first_message_that_makes_no_sense_makes_a_guest() {
    let server = Server::start().await;
    for hello in [json!("what?"), json!([1, 2]), json!({"name": 7, "key": null})] {
        let mut guest = server.knock("plaza", hello).await.unwrap();
        let welcome = guest.hear("welcome").await;
        assert_eq!(welcome["players"][0]["name"], format!("Guest {}", welcome["id"]));
    }
}

#[tokio::test]
async fn a_message_that_is_too_long_ends_that_connection_only() {
    let server = Server::start().await;
    let (mut ann, mut bob) = (server.enter("plaza", "Ann").await, server.enter("plaza", "Bob").await);
    // As long as allowed: too long to be a chat, but no reason to hang up.
    ann.say(json!("x".repeat(16 * 1024 - 2))).await;
    ann.ping().await;
    ann.say(json!("x".repeat(16 * 1024))).await;
    ann.is_cut_off().await;
    assert_eq!(&bob.hear("leave").await["id"], ann.id());
    bob.ping().await;
}

#[tokio::test]
async fn a_message_is_refused_as_soon_as_it_says_how_long_it_will_be() {
    let server = Server::start().await;
    let mut ann = server.enter("plaza", "Ann").await;
    // Only the first bytes of a binary message of 8 MB, which would have to be kept until the rest has come.
    let mut start = vec![0x82, 0xff];
    start.extend(8_000_000u64.to_be_bytes());
    start.extend([0; 4]);
    let MaybeTlsStream::Plain(tcp) = ann.ws.get_mut() else { panic!("no encryption expected") };
    tcp.writable().await.unwrap();
    assert_eq!(tcp.try_write(&start).unwrap(), start.len());
    ann.is_cut_off().await;
}

#[tokio::test]
async fn a_message_that_gets_too_long_piece_by_piece_is_refused() {
    let server = Server::start().await;
    let mut ann = server.enter("plaza", "Ann").await;
    for kind in [Data::Binary, Data::Continue] {
        let piece = Frame::message(vec![0; 10_000], OpCode::Data(kind), false);
        ann.ws.send(Message::Frame(piece)).await.unwrap();
    }
    ann.is_cut_off().await;
}

/// Ann, with this admin key, tries to remove what Bob built. True if she may.
async fn may_remove(server: &Server, admin: Value) -> bool {
    let mut bob = server.enter("plaza", "Bob").await;
    let built = bob.build().await;
    let mut ann = server.enter_as("plaza", json!({"name": "Ann", "key": "a", "admin": admin})).await;
    ann.say(json!({"t": "remove", "id": built})).await;
    let answer = ann.hear_one_of(&["del", "note"]).await;
    let removed = answer == json!({"t": "del", "id": built});
    assert!(removed || answer["text"] == "You can only remove things you built", "{answer}");
    bob.ping().await;
    assert_eq!(removed, bob.heard.contains(&answer.to_string()), "Bob must see the same: {:?}", bob.heard);
    removed
}

#[tokio::test]
async fn only_the_admin_key_lets_someone_remove_what_others_built() {
    let server = Server::with_admin_key(Some("correct horse")).await;
    assert!(may_remove(&server, json!("correct horse")).await);
    for wrong in [json!("wrong horse"), json!("correct"), json!("correct horse "), json!(""), Value::Null] {
        assert!(!may_remove(&server, wrong.clone()).await, "{wrong} was accepted");
    }
}

#[tokio::test]
async fn without_a_proper_admin_key_nobody_is_an_admin() {
    for key in [None, Some(""), Some("7 chars")] {
        let server = Server::with_admin_key(key).await;
        for tried in [json!(key), json!(""), Value::Null] {
            assert!(!may_remove(&server, tried.clone()).await, "{tried} was accepted where the key is {key:?}");
        }
    }
}

#[tokio::test]
async fn an_admin_key_may_be_long() {
    let key = "0123456789abcdef".repeat(8);
    let server = Server::with_admin_key(Some(&key)).await;
    assert!(may_remove(&server, json!(key)).await);
}
