//! Weapons for practice: everybody sees them, they harm nobody, and what is light enough falls over.
use super::*;
use crate::sim::EYES;
use crate::weapons::RANGE;

/// A flat realm for target practice, with these things in it.
fn range(objects: Value) -> Host {
    let file = json!({"name": "t", "terrain": {"height": 0.0}, "rules": {"weapons": "practice"}, "objects": objects});
    Host::new(&file.to_string()).unwrap()
}
fn hold(h: &mut Host, id: u16, what: &str) {
    h.on_message(id, &json!({"t": "hold", "what": what}).to_string());
}
fn shoot(h: &mut Host, id: u16, at: [f32; 3]) {
    h.on_message(id, &json!({"t": "shot", "at": at}).to_string());
}

#[test]
fn everybody_else_hears_what_somebody_holds_and_where_they_fire() {
    let mut h = range(json!([]));
    let (ann, bob, eve) = (guest(&mut h, "a", false), guest(&mut h, "b", false), guest(&mut h, "c", false));
    said(&mut h);
    hold(&mut h, ann, "rifle");
    hold(&mut h, ann, "rifle");
    shoot(&mut h, ann, [1.0, 1.5, -20.0]);
    let others = [bob, eve].map(Some);
    let expected: Vec<_> =
        [json!({"t": "hold", "id": ann, "what": "rifle"}), json!({"t": "shot", "id": ann, "at": [1.0, 1.5, -20.0]})]
            .iter()
            .flat_map(|m| others.map(|to| (to, m.clone())))
            .collect();
    assert_eq!(said(&mut h), expected, "once, and not to whoever did it");
}

#[test]
fn whoever_fires_needs_their_hands_and_stops_waving() {
    let mut h = range(json!([]));
    let (ann, bob) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    let seen = |h: &Host| told(h, bob).people[0].doing;
    let wave = |h: &mut Host| h.on_message(ann, r#"{"t":"emote","id":0}"#);
    wave(&mut h);
    shoot(&mut h, ann, [0.0, 1.0, -5.0]);
    assert_eq!(seen(&h), 10, "she holds nothing that could be fired");
    hold(&mut h, ann, "pistol");
    assert_eq!(seen(&h), 10, "it is in her other hand");
    shoot(&mut h, ann, [0.0, 1.0, -5.0]);
    assert_eq!(seen(&h), 0);
    wave(&mut h);
    assert_eq!(seen(&h), 10, "she can wave again at once");
}

#[test]
fn whoever_comes_later_sees_it_as_well() {
    let mut h = range(json!([]));
    let ann = guest(&mut h, "a", false);
    hold(&mut h, ann, "bow");
    said(&mut h);
    h.join("b", "Bob", "", "", false).unwrap();
    let welcome = &said(&mut h)[0].1;
    assert_eq!(welcome["realm"]["rules"]["weapons"], "practice");
    let holds: Vec<_> = welcome["players"].as_array().unwrap().iter().map(|p| p["holds"].clone()).collect();
    assert_eq!(holds, ["bow", "nothing"]);
}

#[test]
fn what_somebody_holds_can_arrive_before_their_first_step() {
    let mut h = range(json!([]));
    let bob = guest(&mut h, "b", false);
    let ann = h.join("a", "Ann", "", "", false).unwrap();
    said(&mut h);
    hold(&mut h, ann, "rifle");
    h.on_message(ann, r#"{"t":"chat","text":"hello"}"#);
    assert_eq!(said(&mut h), [], "nobody has seen her yet");
    h.on_input(ann, &write_inputs(&[Input { seq: 1, ..Default::default() }]));
    let heard = said(&mut h);
    assert_eq!((heard.len(), &heard[0].1["t"], &heard[0].1["p"]["holds"]), (1, &json!("join"), &json!("rifle")));
    shoot(&mut h, ann, [0.0, 1.0, -5.0]);
    assert_eq!(said(&mut h), [(Some(bob), json!({"t": "shot", "id": ann, "at": [0.0, 1.0, -5.0]}))]);
}

#[test]
fn what_makes_no_sense_reaches_nobody() {
    let mut h = range(json!([{"kind": "car", "pos": [2, 0, 0]}]));
    let (ann, _bob) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    steps(&mut h, 60);
    let quiet = |h: &mut Host| said(h).iter().filter(|(_, m)| m["t"] == "shot" || m["t"] == "hold").count() == 0;
    said(&mut h);
    shoot(&mut h, ann, [0.0, 1.0, -5.0]);
    hold(&mut h, ann, "cannon");
    shoot(&mut h, ann, [0.0, 1.0, -5.0]);
    assert!(quiet(&mut h), "fired with empty hands");
    for what in ["light", "barrel"] {
        hold(&mut h, ann, what);
        assert_eq!(said(&mut h).last().unwrap().1["what"], what);
        shoot(&mut h, ann, [0.0, 1.0, -5.0]);
        assert!(quiet(&mut h), "fired a {what}");
    }
    hold(&mut h, ann, "pistol");
    said(&mut h);
    shoot(&mut h, ann, [0.0, 1.0, -RANGE - 20.0]);
    h.on_message(ann, r#"{"t":"shot","at":[0,1e39,0]}"#);
    h.on_message(ann, r#"{"t":"shot","at":[0,1]}"#);
    assert!(quiet(&mut h), "fired too far");
    h.on_message(ann, USE);
    steps(&mut h, 3);
    assert_eq!(told(&h, ann).car, Some(0));
    said(&mut h);
    shoot(&mut h, ann, [0.0, 1.0, -5.0]);
    assert!(quiet(&mut h), "fired out of a car");
}

#[test]
fn a_realm_without_weapons_stays_without() {
    let mut h = Host::new(&realm(json!([{"kind": "crate", "pos": [0, 0.5, -5]}]))).unwrap();
    let (ann, _bob) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    steps(&mut h, 60);
    said(&mut h);
    let before = thing(&mut h, 0).translation();
    hold(&mut h, ann, "pistol");
    shoot(&mut h, ann, [0.0, 0.5, -5.0]);
    steps(&mut h, 30);
    assert!(said(&mut h).is_empty() && (thing(&mut h, 0).translation() - before).length() < 0.001);
}

/// What a shot does to a crate of this size at 6 m: how fast it is right after it. There is a wall at 3 m, and the shot
/// ends so many metres away.
fn pushed(size: f32, far: f32) -> Vector {
    let mut h = range(json!([
        {"kind": "crate", "pos": [0, size / 2.0, -6], "size": [size, size, size]},
        {"kind": "box", "pos": [0, 1, -3], "size": [4, 2, 0.2]},
    ]));
    let ann = guest(&mut h, "a", false);
    h.put(ann, Vector::ZERO);
    steps(&mut h, 60);
    hold(&mut h, ann, "pistol");
    shoot(&mut h, ann, [0.0, size / 2.0, -far]);
    thing(&mut h, 0).linvel()
}

#[test]
fn a_shot_pushes_what_it_hits_and_light_things_more() {
    let [can, small, large] = [0.2, 0.5, 1.2].map(|size| pushed(size, 6.0));
    for v in [can, small, large] {
        assert!(v.z < -0.05 && v.x.abs() < 0.01, "{v}");
    }
    assert!(can.length() > small.length() && small.length() > 4.0 * large.length(), "{can}, {small}, {large}");
    assert!(can.length() < 6.1, "flies off like a rocket: {can}");
}

#[test]
fn it_pushes_what_is_where_the_page_has_seen_it_end() {
    // The crate begins at 5.75 m. Whoever has opened a door sees through it, but for the host it is still there.
    for (far, moves) in [(2.9, false), (4.0, false), (5.0, true), (5.75, true), (5.9, true), (6.8, false)] {
        assert_eq!(pushed(0.5, far).length() > 0.1, moves, "ends after {far} m");
    }
}

#[test]
fn it_goes_no_farther_than_the_page_has_seen_it_go() {
    for (far, moves) in [(RANGE, true), (RANGE + 5.0, false), (RANGE + 50.0, false)] {
        let crate_at = Vector::new(0.0, 0.25, 70.0 - far);
        let mut h = range(json!([{"kind": "crate", "pos": crate_at.to_array(), "size": [0.5, 0.5, 0.5]}]));
        let ann = guest(&mut h, "a", false);
        h.put(ann, Vector::new(0.0, 0.0, 70.0));
        steps(&mut h, 60);
        hold(&mut h, ann, "pistol");
        // Straight at the crate, but it ends in the air on the way.
        let eyes = told(&h, ann).pos + Vector::Y * EYES[0];
        shoot(&mut h, ann, (eyes + (crate_at - eyes).normalize() * RANGE).to_array());
        assert_eq!(thing(&mut h, 0).linvel().length() > 0.1, moves, "at {far} m");
    }
}

#[test]
fn what_has_fallen_stands_up_again_when_nobody_is_there_any_more() {
    let (crates, away) = ([[0.0, 0.15, -6.0], [0.0, 0.45, -6.0]], Vector::new(9.0, STAND, 9.0));
    let things = crates.map(|pos| json!({"kind": "crate", "pos": pos, "size": [0.3, 0.3, 0.3]}));
    for weapons in ["practice", "none"] {
        let mut h = range(json!(things));
        let ann = guest(&mut h, "a", false);
        steps(&mut h, 60);
        // How far each of them is from its place.
        let gone =
            |h: &mut Host| [0, 1].map(|i| (thing(h, i).translation() - Vector::from(crates[i as usize])).length());
        assert!(gone(&mut h).iter().all(|far| *far < 0.02), "they stand as they were built");
        hold(&mut h, ann, "pistol");
        for i in 0..6 {
            let at = thing(&mut h, i % 2).translation();
            shoot(&mut h, ann, at.to_array());
            steps(&mut h, 20);
        }
        h.world.manifest.rules.weapons = weapons.into();
        steps(&mut h, 180);
        assert!(gone(&mut h).iter().all(|far| *far > 0.5), "both lie about: {:?}", gone(&mut h));

        h.put(ann, Vector::new(0.0, STAND, -5.0));
        steps(&mut h, 60 * 20);
        assert!(gone(&mut h).iter().all(|far| *far > 0.5), "somebody stands there");
        h.put(ann, away);
        steps(&mut h, 60 * 5);
        assert!(gone(&mut h)[1] > 0.5, "not at once");
        steps(&mut h, 60 * 6);
        assert_eq!(gone(&mut h).iter().all(|far| *far < 0.02), weapons == "practice", "{weapons}: {:?}", gone(&mut h));
    }
}

/// How often something appears somewhere else within so many seconds: no crate gets that far in a single step.
fn jumps(h: &mut Host, slot: u16, seconds: u32) -> usize {
    let mut before = thing(h, slot).translation();
    (0..60 * seconds)
        .filter(|_| {
            h.step();
            let now = thing(h, slot).translation();
            (now - std::mem::replace(&mut before, now)).length() > 0.25
        })
        .count()
}

#[test]
fn what_cannot_stay_in_its_place_is_left_where_it_lies() {
    // One crate was built in the air, another one half inside a wall. A ball lies on a hillside.
    let mut h = Host::new(
        &json!({"name": "t", "terrain": {"height": 6.0, "flat": 20.0, "seed": 3}, "rules": {"weapons": "practice"}, "objects": [
            {"kind": "crate", "pos": [0, 1.5, -6], "size": [0.3, 0.3, 0.3]},
            {"kind": "box", "pos": [5, 1, -6], "size": [1, 2, 1]},
            {"kind": "crate", "pos": [5.7, 0.5, -6]},
            {"kind": "ball", "pos": [60, 30, 0]},
            {"kind": "crate", "pos": [0, 0.15, -12], "size": [0.3, 0.3, 0.3]},
        ]})
        .to_string(),
    )
    .unwrap();
    let ann = guest(&mut h, "a", false);
    steps(&mut h, 60 * 30);
    let up = thing(&mut h, 0).translation().y;
    assert!((0.14..0.16).contains(&up), "it has fallen: {up}");
    for slot in 0..3 {
        assert_eq!(jumps(&mut h, slot, 40), 0, "thing {slot} jumps");
    }
    // Others that are put back do not take it along.
    hold(&mut h, ann, "pistol");
    shoot(&mut h, ann, [0.0, 0.15, -12.0]);
    assert_eq!(jumps(&mut h, 0, 30), 0);
    assert!((thing(&mut h, 3).translation() - Vector::new(0.0, 0.15, -12.0)).length() < 0.02, "that one is back");
    // Whoever hits it gets it back once.
    let there = thing(&mut h, 0).translation().to_array();
    shoot(&mut h, ann, there);
    assert_eq!(jumps(&mut h, 0, 60), 1);
}

#[test]
fn what_stands_where_a_car_is_now_gives_way_to_it() {
    let stack = [0.16, 0.48, 0.8].map(|y| json!({"kind": "crate", "pos": [0.6, y, -6], "size": [0.32, 0.32, 0.32]}));
    let mut h = range(json!([{"kind": "car", "pos": [20, 0, -6]}, stack[0], stack[1], stack[2]]));
    guest(&mut h, "a", false);
    steps(&mut h, 60 * 5);
    for i in (0..=60).rev() {
        let car = thing(&mut h, 0);
        car.set_next_kinematic_translation(Vector::new(i as f32 / 12.0, car.translation().y, -6.0));
        h.step();
    }
    let gone = |h: &mut Host| (thing(h, 3).translation() - Vector::new(0.6, 0.8, -6.0)).length();
    assert!(gone(&mut h) > 0.25, "the car pushes them aside: {}", gone(&mut h));
    let before = jumps(&mut h, 3, 30);
    assert!((1..=4).contains(&before), "they come back once, and the car pushes them out again: {before}");
    assert_eq!(jumps(&mut h, 3, 60), 0, "then they stay beside the car");
}

#[test]
fn whoever_hits_it_again_at_once_gets_it_back_again() {
    let crates = [[0.0, 0.15, -6.0], [0.0, 0.45, -6.0]];
    let things = crates.map(|pos| json!({"kind": "crate", "pos": pos, "size": [0.3, 0.3, 0.3]}));
    let mut h = range(json!(things));
    let ann = guest(&mut h, "a", false);
    h.put(ann, Vector::ZERO);
    hold(&mut h, ann, "pistol");
    // The first time right after the realm has opened, and then always when they have just come back.
    for round in 0..5 {
        steps(&mut h, 30);
        shoot(&mut h, ann, crates[0]);
        steps(&mut h, 60 * 4);
        for slot in 0..2 {
            let gone = (thing(&mut h, slot).translation() - Vector::from(crates[slot as usize])).length();
            assert!(gone > 0.25, "round {round}: crate {slot} still stands, {gone}");
        }
        let back = |h: &mut Host| {
            (0..2).all(|i| (thing(h, i).translation() - Vector::from(crates[i as usize])).length() < 0.02)
        };
        let waited = (0..60 * 15).position(|_| {
            h.step();
            back(&mut h)
        });
        assert!(waited.is_some(), "round {round}: they do not come back");
    }
}

#[test]
fn nothing_in_the_example_falls_by_itself() {
    let file = std::fs::read_to_string("../../realms/range.json").unwrap();
    let mut h = Host::new(&file).unwrap();
    let homes: Vec<_> = h.world.manifest.objects.iter().filter_map(|o| Some((o.net?, o.pos))).collect();
    assert!(homes.len() > 20);
    steps(&mut h, 60 * 30);
    for (slot, home) in homes {
        let gone = (thing(&mut h, slot).translation() - Vector::from(home)).length();
        assert!(gone < 0.1, "{home:?} has moved by {gone}");
    }
}

#[test]
fn whoever_ducks_fires_from_lower_down() {
    let body = |ducked| Body { pos: Vector::Y * STAND, ducked, ..Default::default() };
    assert_eq!([false, true].map(|low| body(low).eyes().y), EYES.map(|up| STAND + up));
    assert!(body(true).eyes().y < 0.95 && body(false).eyes().y > 1.5);
}

#[test]
fn a_ray_right_along_the_grid_of_the_ground_finds_it() {
    let c = Client::new(&realm(json!([]))).unwrap();
    for x in [0.0, 1.0, 4.0, -7.0] {
        for i in 0..400 {
            // From straight down to nearly level.
            let tilt = std::f32::consts::FRAC_PI_2 - i as f32 * 0.003;
            let from = Vector::new(x, 2.0, x);
            let far = 2.0 / tilt.sin();
            let hit = c.ray(from, Vector::new(0.0, -tilt.sin(), -tilt.cos()), far + 2.0).map(|(far, _)| far);
            assert!(hit.is_some_and(|hit| (hit - far).abs() < 0.01), "at {x}, tilted by {tilt}: {hit:?} and not {far}");
        }
    }
}
