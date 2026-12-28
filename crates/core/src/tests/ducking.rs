//! Ducking: low at once, up again only where there is room, and never into a ceiling.
use super::*;
use crate::sim::{DUCK_BIT, Emote, GAP, JUMP_BIT, RADIUS, RUN_BIT, STAND};

/// How tall somebody is who ducks, with the gap that people keep below their feet.
const LOW: f32 = 1.0 + GAP;

/// A slab across the way, from z -3 to z -7, with this much room below it.
fn slab(room: f32) -> Value {
    json!({"kind": "box", "pos": [0, room + 0.5, -5], "size": [40, 1, 4]})
}
fn under(b: &Body) -> bool {
    (b.pos.z + 5.0).abs() < 2.0
}
/// How far above the ground the head of somebody is.
fn head(b: &Body) -> f32 {
    b.pos.y - STAND + if b.ducked { 1.0 } else { 1.7 }
}

#[test]
fn whoever_ducks_gets_through_a_gap_that_is_too_low_for_those_who_stand() {
    let gets_to = |room: f32, buttons: u8| {
        let mut a = Alone::among(json!([slab(room)]));
        a.hold(300, FORWARD, 0.0, buttons);
        a.body.pos.z
    };
    for (room, low, tall) in [(1.0, false, false), (1.06, true, false), (1.35, true, false), (1.8, true, true)] {
        for (buttons, may) in [(DUCK_BIT, low), (0, tall)] {
            let z = gets_to(room, buttons);
            assert_eq!(z < -8.0, may, "{room} m high, buttons {buttons}: got to {z}");
            assert!(may || z > -3.0, "{room} m high, buttons {buttons}: is stuck in it at {z}");
        }
    }
}

#[test]
fn nobody_gets_up_under_a_low_ceiling_and_everybody_does_so_behind_it() {
    let mut a = Alone::among(json!([slab(1.35)]));
    a.hold(110, FORWARD, 0.0, DUCK_BIT);
    assert!(under(&a.body) && a.body.ducked, "{:?}", a.body);
    // They let go of the button and walk on.
    let went = a.hold(30, FORWARD, 0.0, 0).length();
    assert!(under(&a.body) && a.body.ducked && (went - 1.25).abs() < 0.05, "{went} m in half a second: {:?}", a.body);
    let mut last = a.body;
    for _ in 0..120 {
        a.hold(1, FORWARD, 0.0, 0);
        assert!(!under(&a.body) || a.body.ducked && head(&a.body) < 1.35, "in the ceiling: {:?}", a.body);
        if last.ducked && !a.body.ducked {
            assert!((a.body.pos.z + 7.0 + RADIUS).abs() < 0.1, "could have got up earlier: {:?}", a.body);
        }
        last = a.body;
    }
    assert!(!a.body.ducked && a.body.pos.z < -8.0, "{:?}", a.body);
}

#[test]
fn somebody_who_stands_still_under_a_ceiling_gets_up_when_it_is_taken_away() {
    let mut roof = slab(1.2);
    roof["id"] = "roof".into();
    let mut a = Alone::among(json!([roof]));
    a.hold(150, FORWARD, 0.0, DUCK_BIT);
    a.hold(60, STILL, 0.0, 0);
    assert!(under(&a.body) && a.body.ducked && a.body.grounded, "{:?}", a.body);
    a.world.remove("roof");
    a.world.physics.step();
    a.hold(1, STILL, 0.0, 0);
    assert!(!a.body.ducked, "{:?}", a.body);
}

#[test]
fn the_place_of_somebody_who_ducks_does_not_jump() {
    // The camera, the network and the picture all go by `pos`.
    let mut a = Alone::among(json!([]));
    let from = a.body.pos;
    for t in 0..120 {
        let buttons = if t / 10 % 2 == 0 { DUCK_BIT } else { 0 };
        a.hold(1, STILL, 0.0, buttons);
        assert_eq!((a.body.ducked, a.body.grounded), (buttons != 0, true), "step {t}: not at once");
        assert!((a.body.pos - from).length() < 0.0001, "step {t}: from {from} to {}", a.body.pos);
    }
}

#[test]
fn whoever_ducks_is_slow_however_much_they_hurry() {
    for (buttons, expect) in [(DUCK_BIT, 2.5), (DUCK_BIT | RUN_BIT, 2.5), (RUN_BIT, 9.0), (0, 5.0)] {
        let mut a = Alone::among(json!([]));
        a.hold(60, FORWARD, 0.0, buttons);
        let speed = a.hold(60, FORWARD, 0.0, buttons).length();
        assert!((speed - expect).abs() < 0.05, "{speed} m/s with buttons {buttons}, not {expect}");
    }
}

#[test]
fn a_jump_while_ducked_is_as_high_as_any_and_ends_at_a_ceiling() {
    let open = |buttons| Alone::among(json!([])).highest(60, STILL, buttons);
    assert!((open(JUMP_BIT | DUCK_BIT) - open(JUMP_BIT)).abs() < 0.02, "{} m", open(JUMP_BIT | DUCK_BIT));
    // Jumping all the way below a ceiling, with and without the button that keeps them low.
    for (room, buttons) in [1.05, 1.2, 1.35, 1.7].into_iter().flat_map(|r| [(r, DUCK_BIT), (r, 0), (r, RUN_BIT)]) {
        let mut a = Alone::among(json!([slab(room)]));
        a.hold(120, FORWARD, 0.0, DUCK_BIT);
        assert!(under(&a.body) && a.body.ducked, "{room} m: {:?}", a.body);
        for _ in 0..200 {
            a.hold(1, FORWARD, 0.0, buttons | JUMP_BIT);
            let b = a.body;
            assert!(b.pos.y > STAND - 0.01, "{room} m, buttons {buttons}: pushed into the ground: {b:?}");
            assert!(!under(&b) || head(&b) < room, "{room} m, buttons {buttons}: head in the ceiling: {b:?}");
        }
        assert!(a.body.pos.z < -8.0, "{room} m, buttons {buttons}: held fast: {:?}", a.body);
    }
}

#[test]
fn people_can_duck_in_the_air_and_land_on_their_feet() {
    let mut a = Alone::among(json!([]));
    a.hold(1, STILL, 0.0, JUMP_BIT);
    a.hold(10, STILL, 0.0, DUCK_BIT);
    assert!(a.body.ducked && !a.body.grounded, "{:?}", a.body);
    a.hold(60, STILL, 0.0, DUCK_BIT);
    assert!(a.body.ducked && a.body.grounded && (a.body.pos.y - STAND - GAP).abs() < 0.005, "{:?}", a.body);
}

#[test]
fn whoever_ducks_gets_up_steps_too_and_only_where_they_have_room() {
    // A step of 30 cm below a ceiling that leaves this much room above it.
    let up = |room: f32, buttons: u8| {
        let step = json!({"kind": "box", "pos": [0, 0.15, -6], "size": [40, 0.3, 10]});
        let roof = json!({"kind": "box", "pos": [0, 0.3 + room + 0.5, -6], "size": [40, 1, 10]});
        Alone::among(json!([step, roof])).highest(200, FORWARD, buttons)
    };
    assert!(up(1.1, DUCK_BIT) > 0.28 && up(1.1, 0) < 0.05, "{} m ducked, {} m not", up(1.1, DUCK_BIT), up(1.1, 0));
    assert!(up(0.95, DUCK_BIT) < 0.05, "{} m up with too little room", up(0.95, DUCK_BIT));
}

#[test]
fn nobody_ducks_in_the_water() {
    let mut a = Alone::new(json!({"terrain": {"biome": "island", "height": 0, "water": 0}}));
    a.body.pos = Vector::new(0.0, -0.4, 100.0);
    let swam = a.hold(60, FORWARD, 0.0, DUCK_BIT).length();
    assert!(!a.body.ducked && swam > 2.5, "{swam} m in a second: {:?}", a.body);

    // Below a landing stage they cannot straighten up. There they stay low, and get out behind it.
    let mut a = Alone::new(json!({"terrain": {"height": 0, "water": 1.25}, "objects": [slab(1.35)]}));
    a.body = Body { pos: Vector::new(0.0, STAND + 0.1, -4.0), ducked: true, ..Default::default() };
    for _ in 0..240 {
        a.hold(1, FORWARD, 0.0, 0);
        assert!(!under(&a.body) || a.body.ducked && head(&a.body) < 1.35, "in the wood: {:?}", a.body);
    }
    assert!(!a.body.ducked && a.body.pos.z < -8.0, "{:?}", a.body);
}

#[test]
fn others_see_who_ducks_and_whether_they_move() {
    let still = Body { grounded: true, ducked: true, ..Default::default() };
    let moves = Body { vel: Vector::new(0.0, 0.0, -2.5), ..still };
    let jumps = Body { grounded: false, vel: Vector::Y * 3.0, ..still };
    let sits = Body { car: Some(0), seat: 1, ..still };
    for (body, doing, gesture, what) in [
        (still, 7, 20, "ducks"),
        (moves, 8, 20, "moves"),
        (jumps, 3, 3, "jumps"),
        (sits, 5, 5, "sits in a car"),
        (Body { ducked: false, ..still }, 0, 10, "stands"),
    ] {
        assert_eq!(body.animation(&Emote::default()), doing, "{what}");
        for id in 0..6 {
            let expected = if gesture < 10 { gesture } else { gesture + id };
            assert_eq!(body.animation(&Emote::new(id)), expected, "{what}, with gesture {id}");
        }
    }
}

#[test]
fn whoever_ducks_can_wave_and_everybody_sees_it() {
    let mut l = Link::new(&realm(json!([])), 6, 0);
    let friend = guest(&mut l.host, "b", false);
    l.run(60, 0.0, 0.0, DUCK_BIT);
    let doing = |l: &Link| (view(&l.client, l.now()).doing, told(&l.host, friend).people[0].doing);
    assert_eq!(doing(&l), (7, 7));
    l.client.emote(0);
    l.host.on_message(l.id, r#"{"t":"emote","id":0}"#);
    l.run(100, 0.0, 0.0, DUCK_BIT);
    assert_eq!(doing(&l), (20, 20), "waves while ducked");
    l.run(30, 0.0, 0.0, 0);
    assert_eq!(doing(&l), (10, 10), "got up, and still waves");
    l.run(60, 0.0, 0.0, DUCK_BIT);
    assert_eq!(doing(&l), (7, 7), "three seconds are over");
    l.client.emote(1);
    l.host.on_message(l.id, r#"{"t":"emote","id":1}"#);
    l.run(20, 0.0, -1.0, DUCK_BIT);
    assert_eq!(doing(&l), (8, 8), "walking ends it");
}

#[test]
fn page_and_host_agree_about_who_is_low() {
    // Low passages, with a step in one of them, and a jump now and then. 100 ms each way.
    let course = json!([
        slab(1.35), {"kind": "box", "pos": [0, 0.1, -6], "size": [40, 0.2, 2]},
        {"kind": "box", "pos": [0, 1.7, -12], "size": [40, 1, 3]}, {"kind": "box", "pos": [0, 0.02, -15], "size": [40, 0.05, 0.1]},
        {"kind": "box", "pos": [0, 3, -24], "size": [40, 6, 1]}]);
    for loss in [0, 10] {
        let mut l = Link::new(&realm(course.clone()), 6, loss);
        l.run(60, 0.0, 0.0, 0);
        let before = l.client.corrections;
        let (mut mine, mut hosts, mut held_down) = (vec![], vec![], 0);
        for t in 0..900u32 {
            // They let go of the button while they are still below something, and press it again.
            let low = if t / 45 % 3 < 2 { DUCK_BIT } else { 0 };
            let jump = if t % 80 < 3 { JUMP_BIT } else { 0 };
            l.run(1, if t / 100 % 2 == 0 { 0.3 } else { -0.3 }, -1.0, low | jump);
            held_down += (l.client.stance() & 4 != 0) as u32;
            mine.push((l.client.body.pos, l.client.body.ducked));
            let host = told(&l.host, l.id);
            hosts.push((host.pos, host.ducked));
        }
        assert!(held_down > 20 && mine[899].0.z < -22.0, "never kept down: {held_down}, now at {}", mine[899].0);
        let fixes = l.client.corrections - before;
        if loss == 0 {
            assert_eq!(fixes, 0, "the host saw it otherwise");
            let behind = (0..30).find(|ago| (100..900).all(|t| hosts[t] == mine[t - ago]));
            assert!(matches!(behind, Some(6..=9)), "the host is not simply behind: {behind:?}");
        }
        l.run(60, 0.0, 0.0, 0);
        let (b, host) = (l.client.body, told(&l.host, l.id));
        assert!((b.pos - host.pos).length() < 0.001 && b.ducked == host.ducked, "{b:?}, the host says {}", host.pos);
        assert!(fixes < 20, "{fixes} corrections in 15 s with {loss}% lost");
    }
}

#[test]
fn the_page_knows_how_you_stand() {
    let mut l = Link::new(
        &json!({"terrain": {"biome": "island", "height": 0, "water": 0}, "objects": [slab(1.35 + 2.6)]}).to_string(),
        2,
        0,
    );
    l.run(60, 0.0, 0.0, 0);
    assert_eq!(l.client.stance(), 1, "stands");
    l.run(1, 0.0, 0.0, DUCK_BIT);
    assert_eq!(l.client.stance(), 1 | 2, "ducks");
    let arrives = (0..300).any(|_| {
        l.run(1, 0.0, -1.0, DUCK_BIT);
        under(&l.client.body)
    });
    assert!(arrives, "never got below the ceiling");
    l.run(20, 0.0, -1.0, DUCK_BIT);
    assert_eq!(l.client.stance(), 1 | 2, "is below the ceiling, and wants to be low");
    l.run(1, 0.0, 0.0, 0);
    assert_eq!(l.client.stance(), 1 | 2 | 4, "wants to get up");
    l.run(200, 0.0, -1.0, 0);
    assert_eq!(l.client.stance(), 1, "stands again");
    l.run(5, 0.0, 0.0, JUMP_BIT);
    assert_eq!(l.client.stance(), 0, "is in the air");
    l.host.put(l.id, Vector::new(0.0, -2.0, 110.0));
    l.run(60, 0.0, 0.0, DUCK_BIT);
    assert_eq!(l.client.stance() & !1, 8, "swims, and does not duck there");
}

#[test]
fn people_get_up_wherever_they_have_room_for_it() {
    for cm in 160..=180 {
        let room = cm as f32 / 100.0;
        let mut a = Alone::among(json!([slab(room)]));
        a.hold(110, FORWARD, 0.0, DUCK_BIT);
        assert!(under(&a.body) && a.body.ducked, "{room} m: {:?}", a.body);
        a.hold(10, STILL, 0.0, 0);
        assert_eq!(a.body.ducked, room < 1.735, "{room} m of room");
        assert!(head(&a.body) < room, "{room} m: the head is at {}", head(&a.body));
    }
}

#[test]
fn nobody_swims_who_sits_in_a_car() {
    let file = json!({"terrain": {"height": 0, "water": 1.5}, "objects": [{"kind": "car", "pos": [2, 0, 2]}]});
    let mut l = Link::new(&file.to_string(), 2, 0);
    l.run(60, 0.0, 0.0, 0);
    assert_eq!(l.client.stance() & 8, 8, "on foot the water carries them, at {}", l.client.body.pos);
    l.host.on_message(l.id, USE);
    l.run(40, 0.0, 0.0, 0);
    let b = l.client.body;
    assert!(b.car.is_some() && b.pos.y < 1.3, "not in a car below the water: {b:?}");
    assert_eq!(l.client.stance(), 1);
}

#[test]
fn ducking_means_nothing_in_a_car_and_whoever_gets_out_stands() {
    let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2]}])), 2, 0);
    l.run(40, 0.0, 0.0, DUCK_BIT);
    assert!(l.client.body.ducked);
    l.host.on_message(l.id, USE);
    l.run(40, 0.0, 0.0, DUCK_BIT);
    assert!(l.client.body.car.is_some() && !l.client.body.ducked && l.client.stance() == 1, "{:?}", l.client.body);
    l.host.on_message(l.id, USE);
    let host = told(&l.host, l.id);
    assert!(host.car.is_none() && !host.ducked && host.vel == Vector::ZERO, "gets out low, or on the move");
    l.run(40, 0.0, 0.0, DUCK_BIT);
    assert!(l.client.body.ducked, "the button is still held");
}

#[test]
fn a_low_passage_is_exactly_as_low_as_it_looks() {
    // The least room in which somebody can move at all, to the centimetre.
    let passes = |room: f32| {
        let mut a = Alone::among(json!([slab(room)]));
        a.hold(300, FORWARD, 0.0, DUCK_BIT);
        a.body.pos.z < -8.0
    };
    let least = (100..120).map(|cm| cm as f32 / 100.0).find(|room| passes(*room)).unwrap();
    assert!((least - LOW).abs() < 0.03, "{least} m");
}
