//! Realm files come from strangers: what is kept, what is cut down to size, and
//! what is thrown away.
use super::*;
use crate::manifest::{KINDS, MAX_DYNAMIC, MAX_FLAT, MAX_MANIFEST_BYTES, MAX_OBJECTS, Manifest, address, default_size};

fn open(file: Value) -> Manifest {
    Manifest::parse(&file.to_string()).unwrap()
}
/// What a file with this one value says about it once it is cleaned.
fn cleaned(at: &str, value: Value) -> Value {
    let mut file = json!({
        "name": "", "author": "", "description": "", "spawn": [0, 0, 0],
        "sky": {"time": 0, "fog": 0, "tint": ""},
        "terrain": {"size": 100, "height": 0, "water": 0, "flat": 0, "biome": ""},
        "rules": {"build": "", "max_players": 5, "weapons": ""},
        "objects": [{"kind": "sign", "pos": [0, 0, 0], "rot": [0, 0, 0], "size": [1, 1, 1], "text": "", "material": "", "color": "", "to": "", "url": "", "by": ""}]});
    *file.pointer_mut(at).unwrap() = value;
    serde_json::to_value(open(file)).unwrap().pointer(at).cloned().unwrap_or_default()
}

#[test]
fn only_known_weather_is_accepted() {
    let sky = |w: &str| Manifest::parse(&json!({"sky": {"weather": w}}).to_string()).unwrap().sky.weather;
    assert_eq!(sky("storm"), "storm");
    assert_eq!(sky("<script>"), "");
    assert!(!Manifest::parse("{}").unwrap().public_json().contains("weather"));
}

#[test]
fn an_empty_file_is_a_realm_and_unknown_fields_do_no_harm() {
    let m = open(json!({"from_the_future": {"x": [1, 2]}, "objects": [{"kind": "box", "wings": 2}]}));
    assert_eq!((m.name.as_str(), m.rules.build.as_str(), m.rules.max_players), ("New realm", "own", 32));
    assert_eq!(m.objects.len(), 1);
    assert!(Client::new("{}").is_ok() && Host::new("{}").is_ok());
}

#[test]
fn a_file_that_cannot_be_read_says_why() {
    let why = |file: &str| Manifest::parse(file).unwrap_err();
    assert!(why(&" ".repeat(MAX_MANIFEST_BYTES + 1)).contains("larger than 8 MB"));
    assert!(why("{\n\"name\": x}").contains("line 2"));
    assert!(why(r#"{"spawn": "here"}"#).contains("expected an array"));
    assert!(why("42").contains("42"));
    assert!(why(" [1]").contains("not a realm"));
    assert!(!why("").is_empty());
    let padded = format!("{{}}{}", " ".repeat(MAX_MANIFEST_BYTES - 2));
    assert!(Manifest::parse(&padded).is_ok(), "exactly the largest size is fine");
}

#[test]
fn numbers_stay_within_their_limits() {
    // Where, the least, the most, and what stands in for nonsense.
    for (at, least, most, usual) in [
        ("/sky/time", 0.0, 24.0, 15.0),
        ("/sky/fog", 0.0, 1.0, 0.25),
        ("/terrain/size", 40.0, 1000.0, 240.0),
        ("/terrain/height", 0.0, 120.0, 10.0),
        ("/terrain/water", -100.0, 100.0, -100.0),
        ("/terrain/flat", 0.0, 500.0, 24.0),
        ("/spawn/0", -1000.0, 1000.0, 2.0),
        ("/spawn/2", -1000.0, 1000.0, 2.0),
        ("/objects/0/pos/1", -1000.0, 1000.0, 0.0),
        ("/objects/0/size/0", 0.05, 200.0, 3.0),
    ] {
        let becomes = |v: f64| cleaned(at, json!(v)).as_f64().unwrap_or(0.0) as f32;
        for (given, expect) in [(least, least), (most, most), (most + 1.0, most), (1e30, most)] {
            assert_eq!(becomes(given), expect as f32, "{at} {given}");
        }
        // JSON has no infinity, but a number can be too large to hold.
        for nonsense in [1e39, -1e39] {
            assert_eq!(becomes(nonsense), usual as f32, "{at} {nonsense}");
        }
        if !at.contains("size/") {
            assert_eq!(becomes(least - 1.0), least as f32, "{at}");
        }
    }
    for (given, players) in [(0u32, 1), (1, 1), (200, 200), (201, 200), (u32::MAX, 200)] {
        assert_eq!(cleaned("/rules/max_players", json!(given)), players);
    }
}

#[test]
fn a_turn_beyond_a_whole_one_is_what_is_left_of_it() {
    // Scripts add up angles, and never think of 360.
    for (given, expect) in [
        (90.5, 90.5),
        (-359.0, -359.0),
        (360.0, 0.0),
        (370.0, 10.0),
        (-370.0, -10.0),
        (36_045.0, 45.0),
        (1e39, 0.0),
        (-1e39, 0.0),
    ] {
        let turn = cleaned("/objects/0/rot/1", json!(given)).as_f64().unwrap_or(0.0);
        assert_eq!(turn, expect, "{given} degrees");
    }
}

#[test]
fn a_side_that_is_missing_gets_the_usual_size_and_one_that_is_hair_thin_stays_thin() {
    let size = |kind: &str, size: [f32; 3]| {
        open(json!({"objects": [{"kind": kind, "size": size, "url": "models/x.glb"}]})).objects[0].size
    };
    for kind in KINDS {
        assert_eq!(size(kind, [0.0; 3]), default_size(kind), "{kind}");
        assert_eq!(size(kind, [-0.04, -3.0, 0.0]), default_size(kind), "{kind}");
    }
    assert_eq!(size("box", [40.0, 0.02, 1e-30]), [40.0, 0.05, 0.05]);
    assert_eq!(size("box", [0.0, 0.05, 7.0]), [2.0, 0.05, 7.0]);
    assert_eq!(size("model", [0.0; 3]), [0.0; 3], "a model keeps its own size");
    // What people push about has to stay manageable.
    assert_eq!(size("crate", [0.1, 3.0, 100.0]), [0.2, 3.0, 6.0]);
    assert_eq!(size("ball", [100.0; 3]), [6.0; 3]);
    assert_eq!(size("car", [50.0; 3]), default_size("car"));
}

#[test]
fn words_are_cut_to_length_and_lose_their_control_characters() {
    for (at, most) in [
        ("/name", 40),
        ("/author", 40),
        ("/description", 200),
        ("/terrain/biome", 12),
        ("/objects/0/text", 80),
        ("/objects/0/material", 12),
        ("/objects/0/by", 32),
    ] {
        assert_eq!(cleaned(at, "🦊".repeat(300).into()), "🦊".repeat(most), "{at}");
        assert_eq!(cleaned(at, " \u{1b}[Zoë\r\n\u{0}\u{7f}\u{9f} 🦊\t ".into()), "[Zoë 🦊", "{at}");
        assert_eq!(cleaned(at, "\u{0}\n \u{1}".into()).as_str().unwrap_or_default(), "", "{at}");
    }
}

#[test]
fn words_hold_nothing_unseen_and_nothing_that_turns_them_around() {
    let read = |s: &str| cleaned("/name", s.into());
    assert_eq!(read("\u{202e}gpj.exe\u{2066}"), "gpj.exe");
    assert_eq!(read("A\u{200b}n\u{feff}n\u{ad}\u{2029}"), "Ann");
    for nothing in ["\u{200d}\u{200c} \u{200d}", "\u{3164}\u{2800}", "\u{fe0f}", "\u{e0041}\u{e007f}"] {
        assert_eq!(read(nothing), "", "{nothing:?}");
    }
    // Emoji and scripts that are joined by something unseen stay whole.
    for whole in ["👩\u{200d}🚀", "می\u{200c}خواهم", "क्\u{200d}ष", "❤\u{fe0f}", "שלום Ann", "⠓\u{2800}⠊"]
    {
        assert_eq!(read(whole), whole);
    }
}

#[test]
fn colours_are_six_hex_digits_or_nothing() {
    for at in ["/sky/tint", "/objects/0/color"] {
        for good in ["#000000", "#ffAA09"] {
            assert_eq!(cleaned(at, good.into()), good);
        }
        for bad in ["red", "#fff", "#12345g", "#1234567", "123456", "#ääa", "#ffffff;background:url(x)", " #ffffff"] {
            assert_eq!(cleaned(at, bad.into()).as_str().unwrap_or_default(), "", "{at} {bad}");
        }
    }
}

#[test]
fn who_may_build_is_one_of_four_words() {
    for word in ["everyone", "own", "host", "none"] {
        assert_eq!(cleaned("/rules/build", word.into()), word);
    }
    for bad in ["", "Everyone", "all", "none "] {
        assert_eq!(cleaned("/rules/build", bad.into()), "own", "{bad:?}");
        assert_eq!(cleaned("/rules/weapons", bad.into()), "none", "{bad:?}");
    }
}

#[test]
fn a_peergate_leads_to_a_realm_and_nowhere_else() {
    let long = |n: usize| format!("realm:{}", "x".repeat(n - 6));
    for good in [
        "p2p:plaza~Ab-_9z",
        "realm:castle",
        "ws://localhost:8787",
        "ws://[::1]:8787/r",
        "wss://realms.example.org/a/b~c",
        &long(300),
    ] {
        assert_eq!(address(good), good);
        assert_eq!(cleaned("/objects/0/to", good.into()), good);
    }
    for bad in [
        "",
        "castle",
        "https://example.org",
        "javascript:alert(1)",
        "data:text/html,x",
        " realm:castle",
        "Realm:castle",
        "realm:two words",
        "realm:a\nb",
        "realm:schloß",
        "realm:<img>",
        "wss://example.org/?q=1",
        "wss://user@example.org",
        "wss://example.org/%2e",
        "p2p:x\" onclick=\"y",
        &long(301),
    ] {
        assert_eq!(address(bad), "", "{bad:?}");
        assert_eq!(cleaned("/objects/0/to", bad.into()), Value::Null, "{bad:?}");
    }
}

#[test]
fn models_come_from_the_library_or_over_https() {
    let long = |n: usize| format!("models/{}.glb", "x".repeat(n - 11));
    let kinds = |url: &str| -> Vec<(String, String)> {
        let file = json!({"objects": [{"kind": "model", "url": url}, {"kind": "lamp", "url": url}]});
        open(file).objects.into_iter().map(|o| (o.kind, o.url)).collect()
    };
    for good in ["models/tree.glb", "models/city/lamp_01.glb", "https://example.org/a-b/c.glb", &long(300)] {
        assert_eq!(kinds(good), [("model".into(), good.into()), ("lamp".into(), good.into())]);
    }
    for bad in [
        "",
        "tree.glb",
        "/models/tree.glb",
        "models/tree.gltf",
        "models/../../secret.glb",
        "models/%2e%2e/%2E%2E/secret.glb",
        "models/tree.glb?.glb",
        "models/tree.glb#.glb",
        "models/javascript:x.glb",
        "models/two words.glb",
        "models\\tree.glb",
        "http://example.org/tree.glb",
        "https://example.org/tree.glb?x=1",
        "https://example.org/tree.exe",
        "https://example.org/\"x.glb",
        "https://example.org/<x.glb",
        "HTTPS://example.org/tree.glb",
        "//example.org/tree.glb",
        "javascript:alert(1)//.glb",
        "data:,x.glb",
        &long(301),
    ] {
        // A model without a model is nothing. A lamp has a look of its own.
        assert_eq!(kinds(bad), [("lamp".into(), String::new())], "{bad:?}");
    }
}

#[test]
fn what_is_too_much_for_a_realm_stays_in_its_file() {
    let flat = vec![json!({"kind": "sphere", "size": [4, 1, 4]}); MAX_FLAT + 50];
    let crates = vec![json!({"kind": "crate"}); MAX_DYNAMIC + 50];
    let mut h = Host::new(&realm(json!([flat, crates].concat()))).unwrap();
    for _ in 0..2 {
        assert_eq!(h.world.manifest.objects.len(), MAX_FLAT + MAX_DYNAMIC);
        let file: Value = serde_json::from_str(&h.save_json()).unwrap();
        assert_eq!(file["objects"].as_array().unwrap().len(), MAX_FLAT + MAX_DYNAMIC + 100);
        h = Host::new(&h.save_json()).unwrap();
    }
}

#[test]
fn things_of_an_unknown_kind_are_left_out() {
    let of = |kind: &str| json!({"kind": kind, "url": "models/x.glb"});
    let all: Vec<Value> = KINDS.iter().map(|k| of(k)).chain(["", "Box", "script", "box "].map(of)).collect();
    let kept: Vec<String> = open(json!({ "objects": all })).objects.into_iter().map(|o| o.kind).collect();
    assert_eq!(kept, KINDS);
}

#[test]
fn every_object_ends_up_with_an_id_of_its_own() {
    let long = "z".repeat(50);
    let given = ["wall", "wall", "", "a0", "", "a1", "wall", "w-a l l", "<b>", "b", "🦊", "Wall", &long];
    let objects: Vec<Value> = given.iter().map(|id| json!({"id": id, "kind": "box"})).collect();
    let ids: Vec<String> = open(json!({ "objects": objects })).objects.into_iter().map(|o| o.id).collect();
    assert_eq!(ids.len(), given.len(), "nothing is lost");
    assert_eq!(ids.iter().collect::<std::collections::BTreeSet<_>>().len(), ids.len(), "{ids:?}");
    assert!(ids.iter().all(|id| !id.is_empty() && id.len() <= 24), "{ids:?}");
    assert!(ids.iter().all(|id| id.bytes().all(|b| b.is_ascii_alphanumeric())), "{ids:?}");
    assert_eq!((ids[0].as_str(), ids[8].as_str(), ids[11].as_str()), ("wall", "b", "Wall"), "the first keeps it");
}

#[test]
fn a_file_holds_so_many_things_and_so_many_that_move() {
    let boxes: Vec<Value> = (0..MAX_OBJECTS + 50).map(|i| json!({"id": format!("n{i}"), "kind": "box"})).collect();
    let m = open(json!({ "objects": boxes }));
    assert_eq!(m.objects.len(), MAX_OBJECTS);
    assert_eq!(m.objects[MAX_OBJECTS - 1].id, format!("n{}", MAX_OBJECTS - 1), "the first ones stay");

    let kinds = ["crate", "ball", "car", "box"];
    let mixed: Vec<Value> = (0..MAX_DYNAMIC * 2).map(|i| json!({"kind": kinds[i % 4]})).collect();
    let m = open(json!({ "objects": mixed }));
    let moving = m.objects.iter().filter(|o| o.is_dynamic()).count();
    assert_eq!((moving, m.objects.len() - moving), (MAX_DYNAMIC, MAX_DYNAMIC / 2), "every box, but not every crate");

    let sphere = |height: u32| json!({"kind": "sphere", "size": [4, height, 4]});
    let balls: Vec<Value> = (0..MAX_FLAT * 2).flat_map(|_| [sphere(1), sphere(4)]).collect();
    let m = open(json!({ "objects": balls }));
    let flat = m.objects.iter().filter(|o| o.is_flat()).count();
    assert_eq!((flat, m.objects.len() - flat), (MAX_FLAT, MAX_FLAT * 2), "every round ball, but not every flat one");
}

/// As many things as there may be, each with the longest values there can be.
fn fullest(file: String) -> String {
    let mut file: Value = serde_json::from_str(&file).unwrap();
    let long = |start: &str, n: usize, end: &str| format!("{start}{}{end}", "x".repeat(n - start.len() - end.len()));
    let thing = |i: usize| {
        let pos = [(i % 64) as f32 * 3.0 + 0.123_456, 1.123_456_7, (i / 64) as f32 * 3.0 + 0.123_456];
        let (rot, size) = ([-359.123_44_f32; 3], [1.123_456_7_f32; 3]);
        json!({
            "id": format!("{i:024}"), "kind": if i < MAX_DYNAMIC { "crate" } else { "peergate" },
            "pos": pos, "rot": rot, "size": size, "color": "#ffffff", "material": "🦊".repeat(12),
            "text": "🦊".repeat(80), "url": long("https://", 300, ".glb"), "to": long("wss://", 300, ""),
            "by": long("", 32, ""),
        })
    };
    file["objects"] = (0..MAX_OBJECTS).map(thing).collect();
    file.to_string()
}

#[test]
fn whatever_can_be_built_can_be_saved_and_opened_again() {
    let h = Host::new(&fullest(json!({"terrain": {"height": 0}}).to_string())).unwrap();
    let saved = h.save_json();
    assert_eq!(Host::new(&saved).unwrap().save_json(), saved);
    assert!(h.world.manifest.public_json().len() < MAX_MANIFEST_BYTES);
    // Nothing was cut short, or this would not be the fullest there can be.
    assert!(saved.len() > MAX_OBJECTS * 1200, "{} bytes", saved.len());
}

#[test]
fn a_saved_file_has_a_line_for_each_object() {
    let h = Host::new(&realm(json!([{"id": "a", "kind": "box"}, {"id": "b", "kind": "crate"}]))).unwrap();
    let saved = h.save_json();
    let last: Vec<&str> = saved.lines().rev().take(5).map(|l| l.get(..14).unwrap_or(l)).collect();
    assert_eq!(last, ["}", "  ]", r#"    {"id":"b","#, r#"    {"id":"a","#, r#"  "objects": ["#]);
    assert!(Host::new("{}").unwrap().save_json().ends_with("\"objects\": []\n}\n"));
}

#[test]
fn even_a_full_realm_reaches_its_visitors_with_all_the_cars_of_its_city() {
    let file = fullest(town(120));
    let h = Host::new(&file).unwrap();
    let c = Client::new(&h.world.manifest.public_json()).unwrap();
    let count = |m: &Manifest| (m.objects.len(), m.objects.iter().filter(|o| o.is_dynamic()).count());
    assert_eq!(count(&c.world.manifest), count(&h.world.manifest));
    assert_eq!(count(&c.world.manifest).1, MAX_DYNAMIC + 120 + 60, "half as many again are parked");
}

#[test]
fn a_city_makes_room_for_itself() {
    let tight = json!({"size": 40, "flat": 0, "water": 5});
    for blocks in [1, 5, 12, 1000] {
        let m = open(json!({"terrain": tight, "city": {"blocks": blocks}}));
        let span = m.city.span();
        assert!(m.terrain.size >= span + 40.0 && m.terrain.size <= 1000.0, "{} m for {span}", m.terrain.size);
        // Level right into the corners, and dry.
        assert!(m.terrain.flat > span / 2.0 * 2f32.sqrt(), "level for {} m, the city is {span}", m.terrain.flat);
        assert_eq!(m.terrain.water, -100.0);
    }
    let t = open(json!({ "terrain": tight })).terrain;
    assert_eq!((t.size, t.flat, t.water), (40.0, 0.0, 5.0), "no city, no change");
}

#[test]
fn players_and_the_disk_each_get_what_they_need() {
    let mut file: Value = serde_json::from_str(&town(6)).unwrap();
    file["objects"] = json!([
        {"id": "hut", "kind": "box", "by": "somebody's key", "made": true},
        {"id": "crate", "kind": "crate", "by": "somebody's key", "net": 77}]);
    let h = Host::new(&file.to_string()).unwrap();
    let read = |json: String| serde_json::from_str::<Value>(&json).unwrap()["objects"].as_array().unwrap().clone();

    // On the disk: who built what, but nothing that is only true while it runs.
    let saved = read(h.save_json());
    assert_eq!(saved.len(), 2, "a file cannot pretend to be the city: {saved:?}");
    for o in &saved {
        assert_eq!((&o["by"], &o["net"], &o["made"]), (&json!("somebody's key"), &Value::Null, &Value::Null));
    }
    // To players: nobody's key, the cars, and which number moves what. They build the houses themselves.
    let sent = read(h.world.manifest.public_json());
    assert!(sent.iter().all(|o| o["by"].is_null()));
    let kinds = |kind: &str| sent.iter().filter(|o| o["kind"] == kind).count();
    assert_eq!((kinds("box"), kinds("crate"), kinds("building"), kinds("car")), (1, 1, 0, 9), "six drive, three park");
    let numbers: std::collections::BTreeSet<u64> = sent.iter().filter_map(|o| o["net"].as_u64()).collect();
    assert_eq!(numbers, (0..10).collect());
}

#[test]
fn a_saved_realm_opens_as_the_same_realm() {
    let file = json!({
        "name": "Harbour", "author": "Zoë", "description": "Ships 🚢", "spawn": [1.5, 2, -3],
        "sky": {"time": 6.25, "fog": 0.5, "tint": "#aabbcc", "weather": "rain"},
        "terrain": {"size": 300, "height": 7.5, "seed": 99, "biome": "island", "water": 0.5, "flat": 30},
        "rules": {"build": "host", "max_players": 12, "weapons": "practice"},
        "objects": [
            {"id": "a", "kind": "box", "pos": [0.1, 0.2, 0.3], "rot": [1, 2, 3], "size": [1, 2, 3], "color": "#010203", "material": "wood", "by": "key"},
            {"id": "b", "kind": "peergate", "pos": [5, 0, 5], "size": [3, 4, 0.4], "to": "realm:castle", "text": "Castle"},
            {"id": "c", "kind": "model", "url": "models/boat.glb"}]});
    let saved: Value = serde_json::from_str(&open(file.clone()).save_json()).unwrap();
    for (key, given) in file.as_object().unwrap() {
        if key != "objects" {
            assert_eq!(approx(&saved[key]), approx(given), "{key}");
        }
    }
    for (s, given) in saved["objects"].as_array().unwrap().iter().zip(file["objects"].as_array().unwrap()) {
        for (key, value) in given.as_object().unwrap() {
            assert_eq!(approx(&s[key]), approx(value), "{key}");
        }
    }
}
/// The same value with numbers as they are held, so that 2 is 2.0 and 0.1 is the nearest there is.
fn approx(v: &Value) -> Value {
    match v {
        Value::Number(n) => json!(n.as_f64().unwrap() as f32),
        Value::Array(a) => a.iter().map(approx).collect(),
        Value::Object(o) => o.iter().map(|(k, v)| (k.clone(), approx(v))).collect::<serde_json::Map<_, _>>().into(),
        other => other.clone(),
    }
}
