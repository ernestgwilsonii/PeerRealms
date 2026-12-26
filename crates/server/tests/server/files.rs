//! What players build goes into the realm's file, and what you change in the
//! file goes to the players.
use crate::{Server, plaza, soon};
use peerrealms_core::manifest::fingerprint;
use serde_json::{Value, json};
use std::time::{Duration, Instant};

/// The same realm after you have worked on its file.
fn edited() -> Value {
    let mut realm = plaza();
    realm["name"] = json!("Plaza Nova");
    realm
}

fn has_objects(realm: &Value) -> bool {
    realm["objects"].as_array().is_some_and(|all| !all.is_empty())
}

#[tokio::test]
async fn building_is_saved_and_nobody_learns_the_key_of_the_builder() {
    let server = Server::start().await;
    let (mut ann, mut bob) = (server.enter("plaza", "Ann").await, server.enter("plaza", "Bob").await);
    let built = ann.build().await;
    assert_eq!(bob.hear("add").await["obj"]["id"], built);

    let saved = server.saved("plaza", has_objects).await;
    assert_eq!(saved["name"], "Plaza");
    assert_eq!((&saved["objects"][0]["id"], &saved["objects"][0]["by"]), (&built, &json!(fingerprint("key of Ann"))));

    let cat = server.enter("plaza", "Cat").await;
    assert_eq!(cat.welcome["realm"]["objects"][0]["id"], built);
    for browser in [&ann, &bob, &cat] {
        assert_eq!(browser.heard.iter().find(|m| m.contains("key of")), None);
    }
}

#[tokio::test]
async fn what_you_built_is_still_yours_after_a_restart() {
    let server = Server::start().await;
    let built = server.enter("plaza", "Ann").await.build().await;
    server.saved("plaza", has_objects).await;

    let server = Server::on(server.dir, None).await;
    let (mut ann, mut bob) = (server.enter("plaza", "Ann").await, server.enter("plaza", "Bob").await);
    bob.say(json!({"t": "remove", "id": built})).await;
    assert_eq!(bob.hear("note").await["text"], "You can only remove things you built");
    ann.say(json!({"t": "remove", "id": built})).await;
    assert_eq!(bob.hear("del").await["id"], built);
}

#[tokio::test]
async fn what_somebody_has_just_built_is_saved_when_the_server_stops() {
    let server = Server::start().await;
    let built = server.enter("plaza", "Ann").await.build().await;
    let dir = server.stop().await;
    let saved = std::fs::read_to_string(dir.path().join("realms/plaza.json")).unwrap();
    assert!(saved.contains(built.as_str().unwrap()), "{saved}");
}

#[tokio::test]
async fn stopping_the_server_does_not_undo_what_you_have_just_changed_in_the_file() {
    let server = Server::start().await;
    server.enter("plaza", "Ann").await.build().await;
    server.write("plaza", edited());
    let dir = server.stop().await;
    let saved = std::fs::read_to_string(dir.path().join("realms/plaza.json")).unwrap();
    assert_eq!(saved, edited().to_string());
}

#[tokio::test]
async fn building_is_saved_even_if_nobody_ever_pauses() {
    let server = Server::start().await;
    let mut ann = server.enter("plaza", "Ann").await;
    let build_on = async {
        loop {
            ann.build().await;
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    };
    tokio::select! {
        () = build_on => {}
        _ = server.saved("plaza", has_objects) => {}
    }
}

#[tokio::test]
async fn an_edit_brings_everybody_into_the_new_version() {
    let server = Server::start().await;
    let (mut ann, mut bob) = (server.enter("plaza", "Ann").await, server.enter("plaza", "Bob").await);
    server.write("plaza", edited());
    for browser in [&mut ann, &mut bob] {
        browser.hear("reload").await;
        browser.is_cut_off().await;
    }
    assert_eq!(server.enter("plaza", "Ann").await.welcome["realm"]["name"], "Plaza Nova");
}

#[tokio::test]
async fn an_edit_is_noticed_while_nobody_is_there() {
    let server = Server::start().await;
    drop(server.enter("plaza", "Ann").await);
    server.write("plaza", edited());
    let look = async {
        loop {
            let mut ann = server.knock("plaza", json!({"name": "Ann"})).await.unwrap();
            if ann.hear("welcome").await["realm"]["name"] == "Plaza Nova" {
                return;
            }
        }
    };
    soon("the new version", look).await;
}

#[tokio::test]
async fn a_broken_edit_keeps_the_old_version_running_until_it_is_repaired() {
    let server = Server::start().await;
    let mut ann = server.enter("plaza", "Ann").await;
    server.write("plaza", r#"{"name": "Plaza Nova", "#);
    // Long enough for the server to look at the file more than once.
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(1) {
        ann.ping().await;
    }
    assert_eq!(ann.heard.iter().find(|m| m.contains("reload")), None);
    assert_eq!(server.enter("plaza", "Bob").await.welcome["realm"]["name"], "Plaza");

    server.write("plaza", edited());
    ann.hear("reload").await;
    assert_eq!(server.enter("plaza", "Ann").await.welcome["realm"]["name"], "Plaza Nova");
}
