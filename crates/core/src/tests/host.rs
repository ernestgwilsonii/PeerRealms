//! What the host allows, whom it tells, and what it remembers.
use super::*;
use crate::manifest::{MAX_DYNAMIC, MAX_FLAT, MAX_OBJECTS, fingerprint};
use crate::sim::{DUCK_BIT, JUMP_BIT, RUN_BIT};
use std::f32::consts::FRAC_PI_2;

fn place(h: &mut Host, id: u16, obj: Value) -> Vec<(Option<u16>, Value)> {
    h.on_message(id, &json!({"t": "place", "obj": obj}).to_string());
    said(h)
}
fn remove(h: &mut Host, id: u16, object: &str) -> Vec<(Option<u16>, Value)> {
    h.on_message(id, &json!({"t": "remove", "id": object}).to_string());
    said(h)
}
fn has(h: &Host, object: &str) -> bool {
    h.world.manifest.objects.iter().any(|o| o.id == object)
}

#[test]
fn building_rules() {
    let mut h = Host::new(&realm(json!([{"id": "old", "kind": "box", "pos": [5, 1, 5]}]))).unwrap();
    let a = h.join("ka", "A", "", "Male_Adult_04", false).unwrap();
    let b = h.join("kb", "B", "", "Male_Adult_04", false).unwrap();
    assert_eq!(h.player_count(), 0, "connected is not yet arrived");
    h.on_message(a, r#"{"t":"chat","text":"boo"}"#);
    assert!(h.drain().iter().all(|m| !m.json.contains("boo")), "ghosts cannot talk");
    for id in [a, b] {
        h.on_input(id, &write_inputs(&[Input { seq: 1, ..Default::default() }]));
    }
    assert_eq!(h.player_count(), 2);
    h.drain();
    let id = place(&mut h, a, json!({"kind": "box", "pos": [5, 1, 2]}))[0].1["obj"]["id"].as_str().unwrap().to_string();
    remove(&mut h, b, &id);
    remove(&mut h, a, "old");
    assert_eq!(h.world.manifest.objects.len(), 2, "others' work is protected");
    remove(&mut h, a, &id);
    assert_eq!(h.world.manifest.objects.len(), 1);
    place(&mut h, a, json!({"kind": "box", "pos": [500, 1, 2]}));
    assert_eq!(h.world.manifest.objects.len(), 1, "too far away");
    assert!(!h.world.manifest.public_json().contains("\"by\""));
}

#[test]
fn speed_hack_is_limited() {
    // Neither at once nor after a minute's rest: nobody saves up steps for later.
    for rest in [0, 60 * 60] {
        let mut h = Host::new(&realm(json!([]))).unwrap();
        let id = guest(&mut h, "k", false);
        steps(&mut h, rest);
        let from = told(&h, id).pos;
        let mut seq = 1;
        for _ in 0..120 {
            // Ten times too many inputs.
            let i: Vec<_> = (0..10)
                .map(|_| {
                    seq += 1;
                    Input::new(seq, 0.0, -1.0, 0.0, 2)
                })
                .collect();
            h.on_input(id, &write_inputs(&i));
            h.step();
        }
        let went = (told(&h, id).pos - from).length();
        assert!(went < 23.0, "ran {went} m in 2 s after {rest} steps of rest; honest limit is 18");
    }
}

#[test]
fn a_player_is_soon_up_to_date_again_after_a_hiccup() {
    let mut h = Host::new(&realm(json!([]))).unwrap();
    let id = guest(&mut h, "k", false);
    let send = |h: &mut Host, numbers: std::ops::Range<u32>| {
        h.on_input(id, &write_inputs(&numbers.map(|seq| Input { seq, ..Default::default() }).collect::<Vec<_>>()));
    };
    // Nothing arrives for a third of a second, and then all of it at once.
    steps(&mut h, 20);
    send(&mut h, 2..12);
    send(&mut h, 12..22);
    for seq in 22..82 {
        send(&mut h, seq..seq + 1);
        h.step();
    }
    let behind = 81 - told(&h, id).ack;
    assert!(behind <= 5, "{behind} steps behind, and it stays that way");
}

#[test]
fn steps_from_the_far_future_are_ignored() {
    // Or the host would be deaf to every step up to there.
    for (ahead, taken) in [(599, true), (600, false), (u32::MAX - 1, false)] {
        let mut h = Host::new(&realm(json!([]))).unwrap();
        let id = guest(&mut h, "k", false);
        // Nor is half a second without any steps a reason to take one.
        steps(&mut h, 30);
        h.on_input(id, &write_inputs(&[Input { seq: 1 + ahead, ..Default::default() }]));
        h.step();
        assert_eq!(told(&h, id).ack, if taken { 1 + ahead } else { 1 }, "a step {ahead} numbers further on");
    }
}

#[test]
fn orbs_score_once_and_come_back() {
    let mut l = Link::new(&realm(json!([{"id": "o", "kind": "orb", "pos": [0, 1, -3]}])), 0, 0);
    l.run(60, 0.0, -1.0, 0);
    let n = l.host.drain().iter().filter(|m| m.json.contains("\"up\":false")).count();
    assert_eq!(n, 1);
    l.run(60, 0.0, 1.0, 2);
    l.run(500, 0.0, 0.0, 0);
    assert!(l.host.drain().iter().any(|m| m.json.contains("\"up\":true")));
}

#[test]
fn an_orb_belongs_to_whoever_is_there_and_near() {
    let mut h = Host::new(&realm(json!([{"id": "o", "kind": "orb", "pos": [20, 1, 0]}]))).unwrap();
    let id = h.join("k", "", "", "", false).unwrap();
    let collects = |h: &mut Host, x: f32, y: f32| {
        h.put(id, Vector::new(x, y, 0.0));
        steps(h, 10);
        said(h).iter().any(|(_, m)| m["t"] == "orb")
    };
    assert!(!collects(&mut h, 20.0, 0.0), "somebody whom nobody sees yet, because they are only connected");
    h.on_input(id, &write_inputs(&[Input { seq: 1, ..Default::default() }]));
    assert!(!collects(&mut h, 18.0, 0.0), "from two metres away");
    assert!(!collects(&mut h, 20.0, 4.0), "from the floor above");
    assert!(collects(&mut h, 19.0, 0.0));
}

#[test]
fn a_newcomer_gets_a_clean_name_colour_and_character() {
    let mut h = Host::new(r#"{"rules":{"max_players":200}}"#).unwrap();
    let mut shown = |name: &str, color: &str, look: &str| {
        let id = h.join("key", name, color, look, false).unwrap();
        let (_, welcome) = said(&mut h).pop().unwrap();
        welcome["players"].as_array().unwrap().iter().find(|p| p["id"] == id).unwrap().clone()
    };
    let nobody = shown("", "", "");
    let expected = json!({"id": 1, "name": "Guest 1", "color": "#4f8cff", "look": "", "score": 0, "holds": "nothing"});
    assert_eq!(nobody, expected);
    for unseen in [" \u{7}\n ", "\u{200b}\u{202e}\u{feff}", "\u{3164}\u{2800}", "\u{200d}\u{200c} \u{200d}"] {
        let shown = shown(unseen, "", "");
        assert_eq!(shown["name"], format!("Guest {}", shown["id"]), "{unseen:?}");
    }

    let long = "🦊".repeat(50);
    for (given, name) in [
        ("Ann", "Ann"),
        ("  Zoë 🦊  ", "Zoë 🦊"),
        ("\u{1b}A\nn\tn\u{0}\u{9f}", "Ann"),
        (&long, &long[..20 * '🦊'.len_utf8()]),
    ] {
        assert_eq!(shown(given, "", "")["name"], name, "{given:?}");
    }
    for color in ["#ff0000", "#A1b2C3"] {
        assert_eq!(shown("", color, "")["color"], color);
    }
    for bad in ["red", "#fff", "#ff000g", "#ff0000;", "ff0000", "#äöü", "#ff0000 onload=x"] {
        assert_eq!(shown("", bad, "")["color"], "#4f8cff", "{bad}");
    }
    let long = "a".repeat(50);
    for (given, look) in [("Male_Adult-04", "Male_Adult-04"), ("../x.glb?<b>", "xglbb"), (&long, &long[..32])] {
        assert_eq!(shown("", "", given)["look"], look, "{given}");
    }
}

#[test]
fn who_may_build_and_who_may_remove_what() {
    // Somebody may: place things, remove their own, remove what others built.
    for (rule, admin, may) in [
        ("everyone", false, [true, true, true]),
        ("everyone", true, [true, true, true]),
        ("own", false, [true, true, false]),
        ("own", true, [true, true, true]),
        ("host", false, [false, false, false]),
        ("host", true, [true, true, true]),
        ("none", false, [false, false, false]),
        ("none", true, [false, false, false]),
    ] {
        let file = json!({"rules": {"build": rule}, "objects": [
            {"id": "mine", "by": fingerprint("me"), "kind": "box", "pos": [3, 1, 0]},
            {"id": "theirs", "by": fingerprint("them"), "kind": "box", "pos": [-3, 1, 0]},
            {"id": "nobodys", "kind": "box", "pos": [0, 1, 5]}]});
        let mut h = Host::new(&file.to_string()).unwrap();
        let me = h.join("me", "", "", "", admin).unwrap();
        assert_eq!(said(&mut h)[0].1["canBuild"], may[0], "{rule}, admin {admin}: what the page is told");
        h.on_input(me, &write_inputs(&[Input { seq: 1, ..Default::default() }]));

        let check = |wish: &str, allowed: bool, answer: Vec<(Option<u16>, Value)>| {
            let [(to, what)] = &answer[..] else { panic!("{rule}, admin {admin}, {wish}: {answer:?}") };
            // Everyone hears of a change. Only whoever asked hears that it is not allowed.
            let expect = if allowed { None } else { Some(me) };
            assert_eq!(*to, expect, "{rule}, admin {admin}, {wish}: {what}");
        };
        check("place", may[0], place(&mut h, me, json!({"id": "new", "kind": "box", "pos": [0, 1, 6]})));
        assert_eq!(has(&h, "new"), may[0], "{rule}, admin {admin}");
        for (object, allowed) in [("mine", may[1]), ("theirs", may[2]), ("nobodys", may[2])] {
            check(object, allowed, remove(&mut h, me, object));
            assert_eq!(has(&h, object), !allowed, "{rule}, admin {admin}: {object}");
        }
    }
}

#[test]
fn nobody_tears_down_the_city_itself() {
    let mut h = Host::new(&town(5)).unwrap();
    let admin = guest(&mut h, "k", true);
    said(&mut h);
    let ids: Vec<String> = h.world.manifest.objects.iter().map(|o| o.id.clone()).collect();
    for id in [&ids[0], &ids[ids.len() - 1]] {
        assert_eq!(remove(&mut h, admin, id)[0].0, Some(admin));
        assert!(has(&h, id), "{id} is gone");
    }
}

#[test]
fn people_build_only_within_reach() {
    let mut h = Host::new(&realm(json!([]))).unwrap();
    let id = guest(&mut h, "k", false);
    h.put(id, Vector::new(60.0, 0.0, -10.0));
    said(&mut h);
    for (x, near) in [(99.0, true), (21.0, true), (101.0, false), (0.0, false)] {
        let answer = place(&mut h, id, json!({"kind": "box", "pos": [x, 1, -10]}));
        assert_eq!(answer[0].1["t"] == "add", near, "{} m away: {answer:?}", (x - 60.0f32).abs());
    }
}

#[test]
fn a_visitor_cannot_spoil_a_realm_for_the_others() {
    let gate = |x: f32| json!({"kind": "peergate", "pos": [x, 0, 0], "to": "realm:elsewhere"});
    let wide = |m: f32| json!({"kind": "box", "pos": [30, 1, 0], "size": [1, 1, m]});
    let seen_from = |url: &str| json!({"kind": "model", "pos": [10, 0, 0], "url": url});
    for (what, thing, may) in [
        ("a PeerGate in everybody's way", gate(4.9), false),
        ("a PeerGate a few steps further", gate(5.1), true),
        ("a block in which people arrive", json!({"kind": "box", "pos": [0, 1, 0]}), false),
        ("something larger than a house wall", wide(12.1), false),
        ("a long wall", wide(12.0), true),
        ("a model of ours", seen_from("models/robot.glb"), true),
        ("a model that tells another site who comes here", seen_from("https://example.org/x.glb"), false),
        ("a lamp that does", json!({"kind": "lamp", "pos": [10, 0, 0], "url": "https://example.org/x.glb"}), false),
    ] {
        let mut h = Host::new(&realm(json!([]))).unwrap();
        let (visitor, owner) = (guest(&mut h, "v", false), guest(&mut h, "o", true));
        said(&mut h);
        assert_eq!(place(&mut h, visitor, thing.clone())[0].1["t"], if may { "add" } else { "note" }, "{what}");
        assert_eq!(place(&mut h, owner, thing)[0].1["t"], "add", "{what}, by whoever runs the realm");
    }
}

#[test]
fn a_new_thing_never_replaces_an_old_one() {
    let mut h = Host::new(&realm(json!([{"id": "wall", "kind": "box", "pos": [5, 1, 5]}]))).unwrap();
    let id = guest(&mut h, "k", false);
    said(&mut h);
    for _ in 0..3 {
        let answer = place(&mut h, id, json!({"id": "wall", "kind": "ball", "pos": [5, 1, 2]}));
        assert_ne!(answer[0].1["obj"]["id"], "wall");
    }
    assert_eq!(h.world.manifest.objects.len(), 4);
    assert_eq!(h.world.manifest.objects[0].kind, "box");
}

#[test]
fn only_what_moves_has_a_network_slot_whatever_a_player_claims() {
    // A box with the number of the crate would follow it about on every page.
    let file = realm(json!([
        {"id": "crate", "kind": "crate", "pos": [0, 1, -5]},
        {"id": "wall", "kind": "box", "pos": [0, 1, 5], "net": 0}]));
    let mut h = Host::new(&file).unwrap();
    let id = h.join("k", "", "", "", false).unwrap();
    let welcome = &said(&mut h)[0].1["realm"]["objects"];
    assert_eq!((&welcome[0]["net"], &welcome[1]["net"]), (&json!(0), &Value::Null));
    h.on_input(id, &write_inputs(&[Input { seq: 1, ..Default::default() }]));
    let mut slot = |kind: &str, claim: u16| {
        let answer = place(&mut h, id, json!({"kind": kind, "pos": [6, 1, 2], "net": claim}));
        answer.last().unwrap().1["obj"]["net"].clone()
    };
    assert_eq!(slot("box", 0), Value::Null);
    assert_eq!(slot("ball", 0), 1);
    assert_eq!(slot("ball", 5000), 2);
}

#[test]
fn a_realm_can_only_be_built_so_full() {
    let row = |n: usize, kind: &str| -> Vec<Value> {
        (0..n).map(|i| json!({"kind": kind, "pos": [i % 80, 1, 20 + i / 80 * 2], "size": [0.5, 0.5, 0.5]})).collect()
    };
    let full = |answer: Vec<(Option<u16>, Value)>| answer[0].1["text"] == "This realm is full";
    let one = |kind: &str| json!({"kind": kind, "pos": [6, 1, 2]});

    let mut h = Host::new(&realm(row(MAX_OBJECTS - 1, "box").into())).unwrap();
    let id = guest(&mut h, "k", false);
    said(&mut h);
    assert!(!full(place(&mut h, id, one("box"))));
    assert!(full(place(&mut h, id, one("box"))));
    assert_eq!(h.world.manifest.objects.len(), MAX_OBJECTS);

    let mut h = Host::new(&realm(row(MAX_DYNAMIC - 1, "crate").into())).unwrap();
    let id = guest(&mut h, "k", false);
    said(&mut h);
    assert!(!full(place(&mut h, id, one("ball"))));
    assert!(full(place(&mut h, id, one("car"))));
    assert!(!full(place(&mut h, id, one("box"))), "a wall does not move");

    let mut flat = row(MAX_FLAT - 1, "sphere");
    flat.iter_mut().for_each(|o| o["size"] = json!([1, 0.5, 1]));
    let mut h = Host::new(&realm(flat.into())).unwrap();
    let id = guest(&mut h, "k", false);
    said(&mut h);
    let sphere = |size: [f32; 3]| json!({"kind": "sphere", "pos": [6, 1, 2], "size": size});
    assert!(!full(place(&mut h, id, sphere([1.0, 0.5, 1.0]))));
    assert!(full(place(&mut h, id, sphere([1.0, 0.5, 1.0]))));
    assert!(!full(place(&mut h, id, sphere([1.0; 3]))), "a round one costs nothing");
}

#[test]
fn a_file_knows_who_built_something_but_gives_nobodys_key_away() {
    let mut h = Host::new(&realm(json!([]))).unwrap();
    let me = guest(&mut h, "a secret", false);
    let hut = json!({"id": "hut", "kind": "box", "pos": [5, 1, 2], "by": "somebody else"});
    let (_, news) = place(&mut h, me, hut).pop().unwrap();
    assert_eq!((&news["t"], news["obj"].get("by")), (&json!("add"), None), "told to everyone: {news}");
    let file: Value = serde_json::from_str(&h.save_json()).unwrap();
    // It has to stay the same for ever, or people could no longer remove what they built.
    assert_eq!(file["objects"][0]["by"], "984ca5162200734c592148f1820b7105");
    let reader = guest(&mut h, "984ca5162200734c592148f1820b7105", false);
    remove(&mut h, reader, "hut");
    assert!(has(&h, "hut"), "whoever reads the file cannot pose as the builder");
}

#[test]
fn nothing_belongs_to_people_without_a_key() {
    let mut h = Host::new(&realm(json!([{"id": "old", "kind": "box", "pos": [2, 1, 0]}]))).unwrap();
    let (one, other) = (guest(&mut h, "", false), guest(&mut h, "", false));
    place(&mut h, one, json!({"id": "hut", "kind": "box", "pos": [5, 1, 2]}));
    for id in ["old", "hut"] {
        remove(&mut h, other, id);
        assert!(has(&h, id), "{id} was taken away");
    }
}

#[test]
fn what_you_built_is_still_yours_after_a_restart() {
    // However long the key is.
    for key in ["my key", &"k".repeat(100)] {
        let mut h = Host::new(&realm(json!([]))).unwrap();
        let me = guest(&mut h, key, false);
        h.on_message(me, r#"{"t":"chat","text":"hello"}"#);
        steps(&mut h, 10);
        assert!(!h.dirty, "talking and walking about need not be saved");
        said(&mut h);
        place(&mut h, me, json!({"id": "hut", "kind": "box", "pos": [5, 1, 2]}));
        assert!(h.dirty);

        let mut h = Host::new(&h.save_json()).unwrap();
        assert!(!h.dirty);
        let (other, me) = (guest(&mut h, "other key", false), guest(&mut h, key, false));
        said(&mut h);
        remove(&mut h, other, "hut");
        assert!(has(&h, "hut") && !h.dirty);
        remove(&mut h, me, "hut");
        assert!(!has(&h, "hut") && h.dirty, "{key} may no longer remove what they built");
    }
}

#[test]
fn nobody_can_flood_the_chat() {
    let mut h = Host::new("{}").unwrap();
    let (loud, quiet) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    said(&mut h);
    let get_through = |h: &mut Host, id: u16, times: u32| {
        for _ in 0..times {
            h.on_message(id, r#"{"t":"chat","text":"hi"}"#);
        }
        said(h).len()
    };
    assert_eq!(get_through(&mut h, loud, 1000), 20, "at once");
    assert_eq!(get_through(&mut h, quiet, 5), 5, "one person's noise is not held against another");
    steps(&mut h, 61);
    assert_eq!(get_through(&mut h, loud, 1000), 10, "a second later");
    steps(&mut h, 60 * 60);
    assert_eq!(get_through(&mut h, loud, 1000), 30, "after a long silence");
}

#[test]
fn nonsense_counts_as_a_message_too() {
    let mut h = Host::new(&realm(json!([]))).unwrap();
    let id = guest(&mut h, "k", false);
    said(&mut h);
    for _ in 0..100 {
        h.on_message(id, r#"{"t":"dance"}"#);
    }
    h.on_message(id, r#"{"t":"chat","text":"hi"}"#);
    assert_eq!(said(&mut h), []);
    steps(&mut h, 60);
    h.on_message(id, r#"{"t":"chat","text":"hi"}"#);
    assert_eq!(said(&mut h).len(), 1, "is heard again after a while");
}

#[test]
fn what_people_say_is_cleaned_and_reaches_everyone() {
    let mut h = Host::new("{}").unwrap();
    let id = guest(&mut h, "k", false);
    said(&mut h);
    let mut say = |text: &str| {
        h.on_message(id, &json!({"t": "chat", "text": text}).to_string());
        said(&mut h)
    };
    assert_eq!(say(" Grüße 🌍\n\u{1b}[2J "), [(None, json!({"t": "chat", "id": id, "text": "Grüße 🌍[2J"}))]);
    assert_eq!(say(&"ä".repeat(300))[0].1["text"], "ä".repeat(200));
    for nothing in ["", "   ", "\n\t\u{0}"] {
        assert!(say(nothing).is_empty(), "{nothing:?}");
    }
}

#[test]
fn a_message_may_be_long_but_not_endless() {
    let mut h = Host::new("{}").unwrap();
    let id = guest(&mut h, "k", false);
    said(&mut h);
    let mut heard = |bytes: usize| {
        // Filled up with blanks, which mean nothing.
        h.on_message(id, &format!("{:bytes$}", r#"{"t":"chat","text":"hi"}"#));
        said(&mut h).len()
    };
    assert_eq!((heard(4000), heard(4001)), (1, 0));
}

#[test]
fn news_goes_to_the_people_it_concerns() {
    let mut h = Host::new(&realm(json!([]))).unwrap();
    let ann = guest(&mut h, "Ann", false);
    said(&mut h);

    // While Bob is only connected, he alone knows. So is Carl, whom nobody mentions.
    let carl = h.join("Carl", "Carl", "", "", false).unwrap();
    said(&mut h);
    let bob = h.join("Bob", "Bob", "", "", false).unwrap();
    let news = said(&mut h);
    assert_eq!((news.len(), news[0].0, &news[0].1["t"]), (1, Some(bob), &json!("welcome")));
    let there: Vec<&Value> = news[0].1["players"].as_array().unwrap().iter().map(|p| &p["name"]).collect();
    assert_eq!(there, ["Ann", "Bob"]);
    assert!(told(&h, ann).people.is_empty());
    h.leave(bob);
    h.leave(carl);
    assert!(said(&mut h).is_empty(), "nobody saw them come, so nobody hears them go");

    let bob = h.join("Bob", "Bob", "", "", false).unwrap();
    said(&mut h);
    h.on_input(bob, &write_inputs(&[Input { seq: 1, ..Default::default() }]));
    let news = said(&mut h);
    assert_eq!((news.len(), news[0].0, &news[0].1["p"]["name"]), (1, Some(ann), &json!("Bob")));
    assert_eq!(told(&h, ann).people[0].id, bob);
    h.leave(bob);
    assert_eq!(said(&mut h), [(None, json!({"t": "leave", "id": bob}))]);
    assert!(told(&h, ann).people.is_empty());
}

#[test]
fn a_full_realm_lets_somebody_in_when_somebody_leaves() {
    let mut h = Host::new(r#"{"rules":{"max_players":2}}"#).unwrap();
    let join = |h: &mut Host| h.join("k", "", "", "", false);
    let (a, b) = (join(&mut h).unwrap(), join(&mut h).unwrap());
    assert_eq!(join(&mut h), None);
    h.leave(a);
    let c = join(&mut h).unwrap();
    assert!(c != a && c != b, "a late packet for somebody who left must not move somebody else");
    assert_eq!(join(&mut h), None);
}

#[test]
fn ids_start_again_from_one_and_skip_whoever_is_still_there() {
    let mut h = Host::new("{}").unwrap();
    let stays = h.join("k", "", "", "", false).unwrap();
    // More visits than there are numbers.
    let mut lowest = 0;
    for _ in 0..66_000 {
        let id = h.join("k", "", "", "", false).unwrap();
        assert!(id != 0 && id != stays, "{id} is taken");
        lowest += (id == stays + 1) as u32;
        h.leave(id);
        h.drain();
    }
    assert_eq!(lowest, 2, "never came round");
}

#[test]
fn a_gesture_is_seen_for_three_seconds_and_walking_ends_it() {
    let mut h = Host::new(&realm(json!([]))).unwrap();
    let (me, friend) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    steps(&mut h, 60);
    let seen = |h: &Host| told(h, friend).people[0].doing;
    for (asked, shown) in [(0, 10), (5, 15), (6, 15), (255, 15), (1, 11)] {
        h.on_message(me, &json!({"t": "emote", "id": asked}).to_string());
        assert_eq!(seen(&h), shown);
    }
    steps(&mut h, 179);
    assert_eq!(seen(&h), 11);
    steps(&mut h, 1);
    assert_eq!(seen(&h), 0);
    h.on_message(me, r#"{"t":"emote","id":2}"#);
    h.on_input(me, &write_inputs(&[Input::new(2, 0.0, -1.0, 0.0, 0)]));
    assert_eq!(seen(&h), 12);
    h.step();
    assert_eq!(seen(&h), 1, "should be walking");
}

#[test]
fn others_see_what_somebody_is_doing_and_where_they_look() {
    let mut h = Host::new(&realm(json!([{"kind": "car", "pos": [0, 0, 20], "rot": [0, 90, 0]}]))).unwrap();
    let (me, friend) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    let mut seq = 1;
    let mut watch = |h: &mut Host, ticks: u32, x: f32, buttons: u8| {
        for _ in 0..ticks {
            seq += 1;
            h.on_input(me, &write_inputs(&[Input::new(seq, x, 0.0, 1.0, buttons)]));
            h.step();
        }
        let person = &told(h, friend).people[0];
        assert!((person.yaw - 1.0).abs() < 0.001, "looks the wrong way: {}", person.yaw);
        person.doing
    };
    assert_eq!(watch(&mut h, 60, 0.0, 0), 0, "stands");
    assert_eq!(watch(&mut h, 60, 1.0, 0), 1, "walks");
    assert_eq!(watch(&mut h, 60, 1.0, RUN_BIT), 2, "runs");
    assert_eq!(watch(&mut h, 5, 1.0, RUN_BIT | JUMP_BIT), 3, "jumps");
    for (id, seat) in [(me, 4), (friend, 5)] {
        h.put(id, Vector::new(1.5, 0.0, 20.0));
        h.on_message(id, USE);
        let other = if id == me { friend } else { me };
        let person = &told(&h, other).people[0];
        assert_eq!(person.doing, seat);
        // Wherever their camera looks, people in a car face the way it points.
        assert!((person.yaw - FRAC_PI_2).abs() < 0.001, "in a car that points to 90 degrees: {}", person.yaw);
    }
}

#[test]
fn whoever_is_not_heard_any_more_stops_and_lets_go_of_every_button() {
    for buttons in [0, RUN_BIT, DUCK_BIT, JUMP_BIT, JUMP_BIT | RUN_BIT | DUCK_BIT] {
        let mut h = Host::new(&realm(json!([]))).unwrap();
        let id = guest(&mut h, "k", false);
        steps(&mut h, 60);
        // Not at the top of a jump: that would not be half a second any more until they have landed.
        for seq in 2..500 {
            h.on_input(id, &write_inputs(&[Input::new(seq, 0.0, -1.0, 0.0, buttons)]));
            h.step();
            if seq > 60 && told(&h, id).grounded {
                break;
            }
        }
        let last = told(&h, id);
        assert!(last.grounded && last.vel.length() > 2.0 && last.ducked == (buttons & DUCK_BIT != 0));
        steps(&mut h, 30);
        let now = told(&h, id);
        assert!(now.vel == Vector::ZERO && !now.ducked, "buttons {buttons}: {} after half a second", now.vel);
        let went = (now.pos - last.pos).length();
        assert!(went < 1.0, "buttons {buttons}: went on for {went} m");
        for _ in 0..120 {
            h.step();
            let then = told(&h, id);
            assert!(then.grounded && !then.ducked && (then.pos - now.pos).length() < 0.001, "buttons {buttons}");
        }
    }
}

#[test]
fn a_car_whose_driver_is_not_heard_any_more_rolls_out() {
    let mut h = Host::new(&realm(json!([{"kind": "car", "pos": [0, 0, 0]}]))).unwrap();
    let id = guest(&mut h, "k", false);
    h.on_message(id, USE);
    for seq in 2..122 {
        h.on_input(id, &write_inputs(&[Input::new(seq, 0.2, -1.0, 0.0, RUN_BIT)]));
        h.step();
    }
    // One step was still waiting for its turn.
    steps(&mut h, 1);
    let speed = |h: &Host| told(h, id).vel.length();
    let (fast, mut last) = (speed(&h), speed(&h));
    assert!(fast > 12.0, "only {fast} m/s");
    let mut stands_after = None;
    for t in 1..600 {
        h.step();
        let now = speed(&h);
        assert!(now < last + 0.01, "faster again after {t} steps: {now} m/s, just before {last}");
        assert!(t < 60 || now < fast * 0.6, "still {now} m/s after {t} steps, of {fast}");
        last = now;
        if now < 0.01 && stands_after.is_none() {
            stands_after = Some(t);
        }
    }
    assert!(matches!(stands_after, Some(60..300)), "stands after {stands_after:?} steps");
}

#[test]
fn a_connection_that_was_gone_for_long_picks_up_again() {
    for seconds in [5, 9, 11, 20] {
        let mut l = Link::new(&realm(json!([])), 3, 0);
        l.run(60, 0.0, 0.0, 0);
        // Nothing gets through, but the player walks on.
        l.loss = 100;
        l.run(60 * seconds, 0.0, -1.0, 0);
        l.loss = 0;
        l.run(120, 0.0, 0.0, 0);
        let from = told(&l.host, l.id).pos;
        l.run(60, 0.0, -1.0, 0);
        l.run(60, 0.0, 0.0, 0);
        let host = told(&l.host, l.id).pos;
        assert!((host - from).length() > 3.0, "after {seconds} s the host ignores this player for ever");
        assert!((host - l.client.body.pos).length() < 0.01, "after {seconds} s: {host} and {}", l.client.body.pos);
    }
}

#[test]
fn asking_for_a_new_start_brings_you_back_to_it() {
    let mut h = Host::new(&json!({"terrain": {"height": 0}, "spawn": [30, 0, 30]}).to_string()).unwrap();
    let id = guest(&mut h, "k", false);
    h.put(id, Vector::new(-50.0, 0.0, -50.0));
    h.on_message(id, r#"{"t":"respawn"}"#);
    let at = told(&h, id).pos;
    assert!((at.x - 30.0).hypot(at.z - 30.0) < 2.5, "{at}");
}

#[test]
fn a_crate_that_falls_out_of_the_realm_comes_back() {
    // Its place is high up, to see that it starts from rest there.
    let home = Vector::new(3.0, 8.0, 4.0);
    let mut h = Host::new(&realm(json!([{"kind": "crate", "pos": [3, 8, 4], "rot": [0, 30, 0]}]))).unwrap();
    let built = *thing(&mut h, 0).rotation();
    thing(&mut h, 0).set_translation(Vector::new(3.0, -20.0, 4.0), true);
    thing(&mut h, 0).set_angvel(Vector::new(5.0, 3.0, 0.0), true);
    steps(&mut h, 30);
    assert!(thing(&mut h, 0).translation().y < -20.0, "should be falling");
    let back = (0..240).any(|_| {
        h.step();
        thing(&mut h, 0).translation().y > 0.0
    });
    assert!(back, "falls for ever");
    h.step();
    let now = *thing(&mut h, 0).position();
    assert!((now.translation - home).length() < 0.1, "{}", now.translation);
    let turned = now.rotation.angle_between(built).to_degrees();
    assert!(turned < 1.0, "lies {turned} degrees from how it was built, or spins");
}

#[test]
fn a_ball_bounces_and_a_crate_does_not() {
    let back_up = |kind: &str| {
        let mut h = Host::new(&realm(json!([{"kind": kind, "pos": [3, 5.5, 3], "size": [1, 1, 1]}]))).unwrap();
        let mut heights = (0..240).map(|_| {
            h.step();
            thing(&mut h, 0).translation().y - 0.5
        });
        assert!(heights.any(|y| y < 0.1), "should be falling");
        heights.fold(0.0, f32::max)
    };
    assert!(back_up("ball") > 0.4 && back_up("crate") < 0.1, "{} m and {} m", back_up("ball"), back_up("crate"));
}

#[test]
fn crates_come_to_rest_on_an_oval_floor() {
    let floor = json!({"kind": "cylinder", "pos": [0, 0.5, 0], "size": [20, 1, 12]});
    let crates =
        (0..12).map(|i| json!({"kind": "crate", "pos": [i % 4 * 4 - 6, 1.6, i / 4 * 3 - 3], "rot": [0, i * 13, 0]}));
    let mut h = Host::new(&realm(crates.chain([floor]).collect())).unwrap();
    steps(&mut h, 300);
    let restless: Vec<u16> = (0..12).filter(|slot| !thing(&mut h, *slot).is_sleeping()).collect();
    assert!(restless.is_empty(), "these crates never lie still: {restless:?}");
}

#[test]
fn whoever_comes_later_learns_what_is_going_on() {
    let file = realm(json!([
        {"id": "orb", "kind": "orb", "pos": [0, 1, 0]},
        {"id": "crate", "kind": "crate", "pos": [0, 0.5, -10]}]));
    let mut h = Host::new(&file).unwrap();
    let first = guest(&mut h, "a", false);
    h.put(first, Vector::ZERO);
    h.step();
    place(&mut h, first, json!({"id": "new", "kind": "box", "pos": [5, 1, 2]}));
    remove(&mut h, first, "nothing");

    h.join("b", "", "", "", false).unwrap();
    let (_, welcome) = said(&mut h).pop().unwrap();
    assert_eq!(welcome["orbsDown"], json!(["orb"]));
    assert_eq!(welcome["players"][0]["score"], 1);
    let ids: Vec<&Value> = welcome["realm"]["objects"].as_array().unwrap().iter().map(|o| &o["id"]).collect();
    assert_eq!(ids, ["orb", "crate", "new"]);
}

#[test]
fn everything_that_moves_is_told_about_at_least_once_a_second() {
    // Things at rest and cars far away are left out of most snapshots.
    let mut h = Host::new(&town(45)).unwrap();
    let id = guest(&mut h, "k", false);
    let half = h.world.manifest.city.span() / 2.0;
    h.put(id, Vector::new(-half, 0.0, -half));
    steps(&mut h, 60 * 10);
    let mut times = vec![0; h.world.slots.len()];
    for _ in 0..20 {
        steps(&mut h, 3);
        for (slot, ..) in told(&h, id).things {
            times[slot as usize] += 1;
        }
    }
    assert!(times.iter().all(|n| *n > 0), "{times:?}");
    assert!(times.iter().sum::<i32>() < 20 * 45 / 2, "nothing was left out: {times:?}");
}
