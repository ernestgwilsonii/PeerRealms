//! Whatever strangers send: nothing may crash, hang or get past the limits.
use super::*;
use crate::car::SEATS;
use crate::manifest::{KINDS, MAX_DYNAMIC, MAX_OBJECTS, Manifest, Object, address};
use crate::net::{SNAPSHOT, Writer};
use std::collections::HashSet;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

/// Runs this in a thread of its own, and gives up when it hangs.
fn in_time<T: Send + 'static>(what: &str, job: impl FnOnce() -> T + Send + 'static) -> T {
    let (tell, hear) = mpsc::channel();
    thread::spawn(move || tell.send(job()));
    hear.recv_timeout(Duration::from_secs(30)).unwrap_or_else(|_| panic!("{what} hangs or crashes"))
}

/// A snapshot for somebody with this place and speed, and this many others about.
fn snapshot(tick: u32, pos: Vector, vel: Vector, people: u16) -> Vec<u8> {
    let mut w = Writer(vec![]);
    w.u8(SNAPSHOT);
    w.u32(tick);
    w.u32(0);
    w.vec(pos);
    w.vec(vel);
    w.u8(1);
    w.u16(u16::MAX);
    w.u8(0);
    w.f32(0.0);
    w.u16(people);
    for id in 0..people {
        w.u16(id);
        w.vec(pos);
        w.i16(0);
        w.u8(0);
    }
    w.u16(0);
    w.0
}

#[test]
fn a_hostile_host_cannot_freeze_the_page_with_absurd_speeds() {
    in_time("somebody at an absurd speed", || {
        for speed in [1e6, 1e9, 1e12, 1e15, f32::MAX] {
            for way in [Vector::X, Vector::Y, Vector::Z, Vector::ONE] {
                // The physics engine looks at every hill along the way.
                let mut c = Client::new("{}").unwrap();
                for tick in 1..5 {
                    c.on_snapshot(&snapshot(tick, c.world.spawn_point(0), way * speed, 0), 0.0);
                    c.step(0.0, -1.0, 0.0, 0);
                    view(&c, 0.0);
                }
            }
        }
    });
}

#[test]
fn a_hostile_host_cannot_freeze_the_page_with_a_made_up_crowd() {
    let shown = in_time("a crowd", || {
        let mut c = Client::new("{}").unwrap();
        for tick in 1..100 {
            assert!(c.on_snapshot(&snapshot(tick, Vector::Y, Vector::ZERO, u16::MAX), 0.0));
        }
        assert!(c.on_snapshot(&snapshot(100, Vector::Y, Vector::ZERO, 3), 0.0));
        view(&c, 0.0).people.len()
    });
    assert_eq!(shown, 3, "whoever is not in the latest snapshot has left");
}

#[test]
fn a_hostile_host_cannot_stop_the_page_with_a_seat_that_no_car_has() {
    for seat in [u8::MAX, 252, SEATS] {
        let mut c = Client::new("{}").unwrap();
        let mut packet = snapshot(1, Vector::Y, Vector::ZERO, 0);
        // Car and seat come after kind, two numbers, place, speed, and how they stand.
        packet[34..37].copy_from_slice(&[0, 0, seat]);
        assert!(c.on_snapshot(&packet, 0.0));
        assert_eq!(view(&c, 0.0).doing, 4 + SEATS - 1, "seat {seat}: should sit in the last one");
    }
}

#[test]
fn a_host_that_never_confirms_a_step_does_not_fill_the_memory_of_a_page() {
    let mut c = Client::new("{}").unwrap();
    c.on_snapshot(&snapshot(1, Vector::Y, Vector::ZERO, 0), 0.0);
    for _ in 0..2000 {
        c.step(0.0, 0.0, 0.0, 0);
    }
    // Three seconds of them can still be put right afterwards.
    assert_eq!(c.latency_ticks(), 180);
}

#[test]
fn a_page_remembers_the_way_of_the_others_for_a_second_and_not_for_ever() {
    let mut l = Link::new(&realm(json!([])), 0, 0);
    let friend = guest(&mut l.host, "b", false);
    for seq in 2..602 {
        l.host.on_input(friend, &write_inputs(&[Input::new(seq, 0.0, -1.0, 0.0, 0)]));
        l.run(1, 0.0, 0.0, 0);
    }
    let there = |seconds_ago: f64| view(&l.client, l.now() - seconds_ago * 1000.0).people[0].1;
    let (one, eight) = ((there(0.0) - there(0.7)).length(), (there(0.0) - there(8.0)).length());
    assert!((one - 3.5).abs() < 0.2 && eight < 6.0, "{one} m in the last 0.7 s, and {eight} m in the last 8 s");
}

#[test]
fn a_flood_of_steps_does_not_fill_the_memory_of_a_host() {
    let mut h = Host::new("{}").unwrap();
    let id = guest(&mut h, "k", false);
    for packet in 0..500 {
        let latest: Vec<Input> = (2..12).map(|i| Input { seq: packet * 10 + i, ..Default::default() }).collect();
        h.on_input(id, &write_inputs(&latest));
    }
    steps(&mut h, 300);
    assert!(told(&h, id).ack < 60, "still busy with step {} five seconds later", told(&h, id).ack);
}

#[test]
fn hostile_realms_and_packets_are_defused() {
    let m = Manifest::parse(
        &json!({"name": "x\u{7}".repeat(100), "spawn": [1e30, 0, 0], "terrain": {"size": 1e9}, "objects": [
        {"kind": "script", "pos": [0,0,0]}, {"kind": "model", "url": "javascript:alert(1)//.glb"},
        {"kind": "model", "url": "models/../../secret.glb"}, {"kind": "peergate", "to": "javascript:alert(1)"},
        {"kind": "box", "color": "red;background:url(x)", "size": [1e9, -4, 0]}]})
        .to_string(),
    )
    .unwrap();
    assert_eq!(m.objects.len(), 2);
    assert_eq!(m.objects[0].to, "");
    assert_eq!(m.objects[1].color, "");
    assert!(m.objects[1].size[0] <= 200.0 && m.terrain.size <= 1000.0 && m.name.len() <= 40);
    assert!(Manifest::parse("not json").is_err());

    let mut h = Host::new("{}").unwrap();
    let id = h.join("k", "x", "", "Male_Adult_04", false).unwrap();
    let mut c = Client::new("{}").unwrap();
    let good = {
        h.step();
        h.step();
        h.step();
        h.snapshot(id)
    };
    for n in 0..good.len() {
        c.on_snapshot(&good[..n], 0.0);
        h.on_input(id, &good[..n]);
        h.on_message(id, &"[".repeat(n));
    }
    h.on_input(id, &[1, 255, 0, 0]);
    h.step();
}

/// Chance that falls the same way on every computer, so a failure can be repeated.
struct Dice(u64);
impl Dice {
    fn roll(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.roll() % n as u64) as usize
    }
    fn one_in(&mut self, n: usize) -> bool {
        self.below(n) == 0
    }
    fn pick<T: Clone>(&mut self, of: &[T]) -> T {
        of[self.below(of.len())].clone()
    }
}

/// The same bytes after a rough journey: flipped, cut off, repeated or overwritten.
fn damaged(d: &mut Dice, good: &[u8]) -> Vec<u8> {
    let mut b = good.to_vec();
    for _ in 0..=d.below(3) {
        let at = d.below(b.len() + 1);
        match d.below(5) {
            0 if at < b.len() => b[at] ^= 1 << d.below(8),
            1 => b.truncate(at),
            2 => b.extend_from_within(at / 2..at),
            3 => {
                let number = d.pick(&[f32::NAN, f32::INFINITY, f32::MAX, -f32::MAX, 1e9, f32::MIN_POSITIVE, 0.0]);
                for (b, n) in b[at..].iter_mut().zip(number.to_le_bytes()) {
                    *b = n;
                }
            }
            _ => b.extend((0..d.below(40)).map(|i| (i * 37 + at) as u8)),
        }
    }
    b
}

fn odd_text(d: &mut Dice) -> String {
    let long = d.pick(&["a", " ", "🦊", "\u{0}", "é", "/", ".", "\u{200d}"]).repeat(d.below(400));
    let odd = [
        "",
        " x ",
        "wall",
        "../../x.glb",
        "models/x.glb",
        "https://e.org/x.glb",
        "javascript:alert(1)//.glb",
        "realm:castle",
        "wss://e.org/x",
        "p2p:x~\" onclick=y",
        "#ff0000",
        "#ff000🦊",
        "<script>",
        "\u{202e}abc",
        "\r\n\t\u{1b}[31m",
        "null",
        "everyone",
        "none",
        "storm",
        "island",
        "NaN",
        &long,
    ];
    if d.one_in(3) { d.pick(KINDS).into() } else { d.pick(&odd).into() }
}
fn odd_value(d: &mut Dice, depth: usize) -> Value {
    match d.below(if depth < 3 { 7 } else { 5 }) {
        0 => Value::Null,
        1 => d.one_in(2).into(),
        2 => json!(d.pick(&[0i64, -1, 1, 255, 256, 65_535, 65_536, 4_294_967_295, 4_294_967_296, i64::MIN, i64::MAX])),
        3 => json!(d.pick(&[1e39, -1e39, 1e300, 1e-300, -0.0, 0.05, 360.1, -1e10, 0.1])),
        4 => odd_text(d).into(),
        5 => (0..d.below(5)).map(|_| odd_value(d, depth + 1)).collect(),
        _ => (0..d.below(4)).map(|_| (odd_text(d), odd_value(d, depth + 1))).collect::<serde_json::Map<_, _>>().into(),
    }
}
/// Puts odd values in many places. Mostly of the right sort, or nobody could read the result at all.
fn spoil(d: &mut Dice, v: &mut Value) {
    if d.one_in(400) {
        *v = odd_value(d, 0);
    }
    match v {
        Value::Number(n) if d.one_in(4) => {
            *v = if n.is_u64() {
                json!(d.pick(&[0u32, 1, 2, 7, 199, 201, 65_536, u32::MAX]))
            } else {
                json!(d.pick(&[1e39, -1e39, 1e30, -1e30, 1e-30, -0.0, 0.049, 0.05, 0.3, 14.5, -77.7, 260.0, 1000.5]))
            }
        }
        Value::String(s) if d.one_in(4) => *s = odd_text(d),
        Value::Array(a) => a.iter_mut().for_each(|v| spoil(d, v)),
        Value::Object(o) => {
            o.retain(|_, _| !d.one_in(12));
            o.values_mut().for_each(|v| spoil(d, v));
        }
        _ => {}
    }
}

fn odd_object(d: &mut Dice) -> Value {
    let mut near = |far: usize| d.below(far * 20) as f64 / 10.0 - far as f64 + 0.05;
    let mut o = json!({
        "id": "wall", "kind": "box", "pos": [near(30), near(4), near(30)], "rot": [near(180), near(180), near(180)],
        "size": [near(5).abs(), near(5).abs(), near(5).abs()], "color": "#a0b0c0", "material": "wood",
        "text": "Hello", "url": "models/x.glb", "to": "realm:x", "by": "somebody"});
    o["id"] = json!(format!("n{}", d.below(40)));
    o["kind"] = d.pick(KINDS).into();
    if d.one_in(3) {
        o["net"] = d.below(500).into();
    }
    spoil(d, &mut o);
    o
}
fn odd_realm(d: &mut Dice) -> Value {
    let mut file = json!({
        "peerrealms": 1, "name": "Harbour", "author": "Zoë", "description": "Ships", "spawn": [1.5, 2.5, -3.5],
        "sky": {"time": 6.5, "fog": 0.5, "tint": "#aabbcc", "weather": "rain"},
        "terrain": {"size": 120.5, "height": 7.5, "seed": 99, "biome": "island", "water": 0.5, "flat": 30.5},
        "city": {"blocks": 0, "block": 50.5, "road": 14.5, "height": 60.5, "cars": 20, "people": 9},
        "rules": {"build": "host", "max_players": 12}});
    spoil(d, &mut file);
    if let Some(o) = file.as_object_mut() {
        let n = if d.one_in(300) { MAX_OBJECTS + 5 } else { d.below(30) };
        o.insert("objects".into(), (0..n).map(|_| odd_object(d)).collect());
    }
    file
}

/// Every limit there is, checked without the code that enforces them.
fn assert_clean(m: &Manifest) {
    let words = |s: &str, most: usize| {
        assert!(s.chars().count() <= most && s.trim() == s && !s.chars().any(char::is_control), "{s:?}");
    };
    let within = |v: f32, least: f32, most: f32| assert!((least..=most).contains(&v), "{v}, not {least} to {most}");
    let colour = |s: &str| {
        let hex = s.strip_prefix('#').is_some_and(|h| h.len() == 6 && u32::from_str_radix(h, 16).is_ok());
        assert!(s.is_empty() || hex, "{s:?}")
    };
    words(&m.name, 40);
    words(&m.author, 40);
    words(&m.description, 200);
    words(&m.terrain.biome, 12);
    colour(&m.sky.tint);
    assert!(["", "clear", "cloudy", "fog", "rain", "storm", "snow", "changing"].contains(&&*m.sky.weather));
    assert!(["everyone", "own", "host", "none"].contains(&&*m.rules.build));
    assert!((1..=200).contains(&m.rules.max_players));
    m.spawn.iter().for_each(|v| within(*v, -1000.0, 1000.0));
    within(m.sky.time, 0.0, 24.0);
    within(m.sky.fog, 0.0, 1.0);
    within(m.terrain.size, 40.0, 1000.0);
    within(m.terrain.height, 0.0, 120.0);
    within(m.terrain.water, -100.0, 100.0);
    within(m.terrain.flat, 0.0, 700.0);
    within(m.city.block, 40.0, 90.0);
    within(m.city.road, 12.0, 20.0);
    within(m.city.height, 8.0, 160.0);
    assert!(m.city.none() || m.city.span() + 40.0 <= m.terrain.size);
    assert!(m.city.cars <= 120 && m.city.people <= 500);

    assert!(m.objects.len() <= MAX_OBJECTS);
    assert!(m.objects.iter().filter(|o| o.is_dynamic()).count() <= MAX_DYNAMIC);
    assert_eq!(m.objects.iter().map(|o| &o.id).collect::<HashSet<_>>().len(), m.objects.len(), "an id twice");
    for o in &m.objects {
        assert!(KINDS.contains(&&*o.kind) && !o.made, "{o:?}");
        assert!((1..=24).contains(&o.id.len()) && o.id.bytes().all(|b| b.is_ascii_alphanumeric()), "{o:?}");
        words(&o.material, 12);
        words(&o.text, 80);
        words(&o.by, 32);
        colour(&o.color);
        assert!(o.to.is_empty() || address(&o.to) == o.to, "{o:?}");
        let library = o.url.starts_with("models/") || o.url.starts_with("https://");
        assert!(o.url.is_empty() || library && o.url.ends_with(".glb") && !o.url.contains(".."), "{o:?}");
        assert!(o.kind != "model" || !o.url.is_empty(), "{o:?}");
        for i in 0..3 {
            within(o.pos[i], -1000.0, 1000.0);
            within(o.rot[i], -360.0, 360.0);
            within(o.size[i], if o.kind == "model" { 0.0 } else { 0.05 }, if o.is_dynamic() { 6.0 } else { 200.0 });
        }
    }
}

#[test]
fn thousands_of_odd_realm_files_end_up_within_the_limits() {
    let mut d = Dice(1);
    let (mut accepted, mut cities) = (0, 0);
    for n in 0..4000 {
        let file = odd_realm(&mut d).to_string();
        let Ok(m) = Manifest::parse(&file) else { continue };
        accepted += 1;
        cities += !m.city.none() as u32;
        assert_clean(&m);
        let once = m.save_json();
        assert_eq!(once, m.sanitize(0).save_json(), "file {n}: cleaning twice is not the same as once");
        assert_eq!(once, Manifest::parse(&once).unwrap().save_json(), "file {n}: changes when it is saved");
    }
    assert!(accepted > 1500 && cities > 100, "only {accepted} files were good enough, {cities} with a city");
}

#[test]
fn damaged_realm_files_are_refused_or_cleaned() {
    let mut d = Dice(2);
    let good = odd_realm(&mut Dice(5)).to_string();
    assert!(Manifest::parse(&good).is_ok());
    let mut accepted = 0;
    for _ in 0..4000 {
        let bytes = damaged(&mut d, good.as_bytes());
        if let Ok(m) = Manifest::parse(&String::from_utf8_lossy(&bytes)) {
            accepted += 1;
            assert_clean(&m);
        }
    }
    assert!((20..3900).contains(&accepted), "{accepted} of 4000 accepted: too few or too many to mean anything");
}

#[test]
fn odd_realms_can_be_played_in() {
    let mut d = Dice(3);
    let mut played = 0;
    while played < 60 {
        let file = odd_realm(&mut d).to_string();
        if Manifest::parse(&file).is_err() {
            continue;
        }
        played += 1;
        let mut l = Link::new(&file, 1, 10);
        for _ in 0..6 {
            let (x, z) = (d.below(3) as f32 - 1.0, d.below(3) as f32 - 1.0);
            l.run(12, x, z, d.below(8) as u8);
            l.host.on_message(l.id, USE);
        }
        let there = told(&l.host, l.id).pos;
        assert!(there.is_finite() && there.length() < 2500.0, "{there} in {file}");
        assert!(l.client.view(l.now(), 0.5).iter().all(|v| v.is_finite()), "{file}");
    }
}

/// A realm with one of everything that can be bumped into, taken or driven.
fn playground() -> String {
    realm(json!([
        {"kind": "car", "pos": [3, 0, 0]}, {"kind": "crate", "pos": [0, 0.5, -3]}, {"kind": "ball", "pos": [-3, 0.5, 0]},
        {"kind": "bounce", "pos": [0, 0.15, 4]}, {"kind": "orb", "pos": [4, 1, 4]}, {"kind": "ramp", "pos": [-6, 0.75, 0]},
        {"kind": "box", "pos": [8, 2, 0], "size": [1, 4, 20]}]))
}

#[test]
fn thousands_of_damaged_packets_do_a_host_no_harm() {
    let mut d = Dice(4);
    let mut h = Host::new(&playground()).unwrap();
    let ids: Vec<u16> = (0..4).map(|i| guest(&mut h, &format!("k{i}"), false)).collect();
    for seq in 2..6000 {
        let id = d.pick(&ids);
        let latest: Vec<Input> = (0..d.below(12) as u32)
            .map(|i| Input {
                seq: seq + i,
                x: d.roll() as i8,
                z: d.roll() as i8,
                yaw: d.roll() as i16,
                buttons: d.roll() as u8,
            })
            .collect();
        let packet = write_inputs(&latest);
        // Some are whole, some damaged, some meant for somebody who is not there.
        let packet = if d.one_in(2) { damaged(&mut d, &packet) } else { packet };
        h.on_input(if d.one_in(20) { 999 } else { id }, &packet);
        if d.one_in(40) {
            h.on_message(id, USE);
        }
        h.step();
        let s = told(&h, id);
        assert!(s.pos.is_finite() && s.vel.is_finite() && s.pos.x.abs().max(s.pos.z.abs()) < 121.0, "{}", s.pos);
    }
    // Whoever behaves can play as always.
    let fair = guest(&mut h, "fair", false);
    h.put(fair, Vector::new(-20.0, 0.0, -20.0));
    let from = told(&h, fair).pos;
    for seq in 2..62 {
        h.on_input(fair, &write_inputs(&[Input::new(seq, 0.0, 1.0, 0.7, 0)]));
        h.step();
    }
    let went = (told(&h, fair).pos - from).length();
    assert!(went > 4.0, "somebody who behaves got only {went} m in a second");
}

#[test]
fn thousands_of_damaged_snapshots_do_a_player_no_harm() {
    let mut d = Dice(5);
    for _ in 0..40 {
        let mut l = Link::new(&playground(), 2, 0);
        let friend = guest(&mut l.host, "b", false);
        l.run(d.below(60) as u32, 1.0, 0.0, 0);
        for tick in 0..100 {
            l.host.on_input(friend, &write_inputs(&[Input::new(tick + 2, -1.0, 0.0, 2.0, 2)]));
            if d.one_in(20) {
                l.host.on_message(l.id, USE);
            }
            let good = l.host.snapshot(l.id);
            let bad = damaged(&mut d, &good);
            l.client.on_snapshot(&bad, l.now());
            l.run(1, 0.0, -1.0, d.below(8) as u8);
            view(&l.client, l.now());
            assert!(l.client.stance() < 32 && l.client.cars_near().len() < 2);
            assert!(l.client.seconds(l.now()).is_finite() && l.client.car().iter().all(|v| v.is_finite()));
        }
    }
}

#[test]
fn thousands_of_odd_messages_do_a_host_no_harm() {
    let mut d = Dice(6);
    let mut file: Value = serde_json::from_str(&playground()).unwrap();
    file["rules"]["weapons"] = "practice".into();
    let mut h = Host::new(&file.to_string()).unwrap();
    let before = h.world.manifest.objects.len();
    let mut understood = 0;
    for _ in 0..300 {
        // Nobody gets more than twenty messages through at once, so they take turns.
        let id = guest(&mut h, "k", d.one_in(5));
        for _ in 0..20 {
            let mut msg = match d.below(9) {
                0 => json!({"t": "chat", "text": odd_text(&mut d)}),
                1 => json!({"t": "emote", "id": d.below(300)}),
                2 => json!({"t": "remove", "id": format!("n{}", d.below(40))}),
                3 => json!({"t": d.pick(&["use", "horn", "respawn", "", "leave", "welcome"])}),
                4 => odd_value(&mut d, 0),
                5 => json!({
                    "t": d.pick(&["sit", "out"]), "car": d.pick(&[0, 1, 2, 900, 65_535, 65_536, -1]),
                    "seat": d.pick(&[0, 1, 2, 3, 255, 256]), "request": d.below(5)}),
                6 => json!({"t": "hold", "what": d.pick(&["pistol", "rifle", "bow", "lamp", "nothing", "", "bomb"])}),
                7 => {
                    let at: Vec<f64> = (0..3).map(|_| d.pick(&[0.0, 1.0, -3.0, 40.0, 1e9, 1e39, -1e300])).collect();
                    json!({"t": "shot", "at": at})
                }
                _ => json!({"t": "place", "obj": odd_object(&mut d)}),
            };
            if d.one_in(5) {
                spoil(&mut d, &mut msg);
            }
            let mut text = msg.to_string();
            if d.one_in(5) {
                text = String::from_utf8_lossy(&damaged(&mut d, text.as_bytes())).into_owned();
            }
            h.on_message(id, &text);
        }
        h.step();
        understood += said(&mut h).len(); // and every answer is proper JSON
        h.leave(id);
    }
    assert!(understood > 1500 && h.world.manifest.objects.len() > before + 20, "only {understood} answers");
    for o in &h.world.manifest.objects {
        let clean = |o: &Object| format!("{:?}", o.clone().sanitize());
        assert_eq!(clean(o), format!("{:?}", Some(o)), "got past the cleaning");
    }
    assert_clean(&Manifest::parse(&h.save_json()).unwrap());
}
