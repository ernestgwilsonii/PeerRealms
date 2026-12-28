//! What a player sees: their own steps at once, everyone else smoothly.
use super::*;
use crate::car::heading_of;
use crate::manifest::{KINDS, MAX_DYNAMIC, MAX_OBJECTS, Object, fingerprint};
use crate::sim::{DUCK_BIT, JUMP_BIT, RUN_BIT, STAND, height_at, terrain_heights, terrain_res};
use std::f32::consts::{PI, TAU};

#[test]
fn prediction_matches_the_host_on_a_bad_connection() {
    // 100 ms each way and 10% loss, over hills and into a wall.
    let m = json!({"terrain": {"height": 12.0, "flat": 2.0}, "objects": [
        {"kind": "box", "pos": [0, 3, -30], "size": [20, 20, 1]}]})
    .to_string();
    let mut l = Link::new(&m, 6, 10);
    l.run(60, 0.0, 0.0, 0);
    let before = l.client.corrections;
    l.run(600, 0.2, -1.0, 2);
    let fixes = l.client.corrections - before;
    l.run(60, 0.0, 0.0, 0);
    let d = (l.client.body.pos - told(&l.host, l.id).pos).length();
    assert!(d < 0.01, "client and host disagree by {d} m");
    assert!(fixes < 20, "{fixes} visible corrections in 10 s");
}

#[test]
fn you_are_already_where_the_host_will_put_you() {
    // 100 ms each way, so the host always hears of a step long after it was taken.
    let file = json!({"terrain": {"height": 12, "flat": 12}, "objects": [{"kind": "car", "pos": [1.5, 0, 0]}]});
    for drive in [false, true] {
        let mut l = Link::new(&file.to_string(), 6, 0);
        l.run(40, 0.0, 0.0, 0);
        if drive {
            l.host.on_message(l.id, USE);
            l.run(40, 0.0, 0.0, 0);
        }
        let (mut mine, mut hosts) = (vec![], vec![]);
        for t in 0..300 {
            // Left and right, with a jump (or the hand brake) now and then.
            l.run(1, if t / 40 % 2 == 0 { 1.0 } else { -1.0 }, -1.0, (t % 50 < 5) as u8);
            mine.push(l.client.body.pos);
            hosts.push(told(&l.host, l.id).pos);
        }
        let behind = (0..30).find(|ago| (100..300).all(|t| (hosts[t] - mine[t - ago]).length() < 0.001));
        assert!(matches!(behind, Some(6..=9)), "in a car: {drive}, the host is not simply behind: {behind:?}");
        assert!((mine[299] - mine[100]).length() > 8.0, "hardly moved");
    }
}

/// Copy this for every new thing that moves people. The other tests stay green when only the host knows what it does.
#[test]
fn a_bounce_pad_throws_you_where_the_host_will_put_you() {
    // So wide that you are on it wherever you arrive. 100 ms each way.
    let pad = json!({"kind": "bounce", "pos": [0, 0.1, 0], "size": [40, 0.2, 40]});
    let mut l = Link::new(&realm(json!([pad])), 6, 0);
    l.run(60, 0.0, 0.0, 0);
    let before = l.client.corrections;
    let mut top = 0.0f32;
    for _ in 0..300 {
        l.run(1, 0.0, -1.0, 0);
        top = top.max(l.pos()[1]);
    }
    assert!(top > 4.0, "the pad did nothing");
    assert_eq!(l.client.corrections, before, "you and the host disagree");
}

#[test]
fn the_page_gets_everything_it_draws_in_one_flat_list() {
    let mut l = Link::new(
        &realm(json!([
        {"kind": "crate", "pos": [6, 0.5, 6]},
        {"kind": "car", "pos": [-6, 0, 6], "rot": [0, 90, 0]}])),
        2,
        0,
    );
    let first = view(&l.client, 0.0);
    assert!(!first.spawned && first.people.is_empty() && first.things.is_empty(), "nothing is known yet");

    let friend = guest(&mut l.host, "b", false);
    l.host.on_input(friend, &write_inputs(&[Input::new(2, 0.0, 0.0, 1.5, 0)]));
    l.host.put(friend, Vector::new(3.0, 0.0, -4.0));
    l.host.on_message(friend, r#"{"t":"emote","id":3}"#);
    l.run(90, 0.0, 0.0, 0);
    let v = view(&l.client, l.now());
    assert!(v.spawned && v.doing == 0);
    assert!((v.pos - l.client.body.pos).length() < 0.001);
    let (id, pos, yaw, doing) = v.people[0];
    assert_eq!((v.people.len(), id, doing), (1, friend, 13));
    assert!((pos - Vector::new(3.0, STAND, -4.0)).length() < 0.05 && (yaw - 1.5).abs() < 0.001, "{pos}, {yaw}");
    let expect = [(0, Vector::new(6.0, 0.5, 6.0), 0.0f32), (1, Vector::new(-6.0, 0.0, 6.0), 90.0)];
    assert_eq!(v.things.len(), 2);
    for ((slot, pos, rot), (s, p, turn)) in v.things.iter().zip(expect) {
        assert!(*slot == s && (*pos - p).length() < 0.05, "{slot} at {pos}");
        assert!((*rot - Rotation::from_rotation_y(turn.to_radians())).length() < 0.02, "{slot} turned {rot}");
    }
    l.host.leave(friend);
    l.run(20, 0.0, 0.0, 0);
    assert!(view(&l.client, l.now()).people.is_empty());
}

#[test]
fn you_see_your_own_gesture_end_at_once_when_you_fire() {
    let mut l = Link::new(&realm(json!([])), 6, 0);
    l.run(60, 0.0, 0.0, 0);
    for (buttons, still) in [(0, 0), (DUCK_BIT, 7)] {
        l.run(30, 0.0, 0.0, buttons);
        l.client.emote(0);
        assert!(view(&l.client, l.now()).doing >= 10);
        l.client.end_emote();
        assert_eq!(view(&l.client, l.now()).doing, still);
    }
}

#[test]
fn you_see_yourself_do_what_the_others_will_see() {
    let mut l = Link::new(&realm(json!([])), 6, 0);
    let friend = guest(&mut l.host, "b", false);
    l.run(60, 0.0, 0.0, 0);
    let (mut mine, mut theirs, mut asked) = (vec![], vec![], vec![]);
    for t in 0..700u32 {
        // Wave, dance, and walk away from it; run, jump, and clap until it is over.
        let (z, buttons) = match t {
            100..180 => (-1.0, 0),
            200..300 => (-1.0, RUN_BIT | if t > 240 { JUMP_BIT } else { 0 }),
            _ => (0.0, 0),
        };
        if let Some(id) = [(10, 0), (60, 1), (190, 2), (400, 5)].iter().find(|(at, _)| *at == t).map(|(_, id)| *id) {
            l.client.emote(id);
            asked.push((t + l.delay, id));
        }
        for (_, id) in asked.extract_if(.., |(at, _)| *at == t) {
            l.host.on_message(l.id, &json!({"t": "emote", "id": id}).to_string());
        }
        l.run(1, 0.0, z, buttons);
        mine.push(view(&l.client, l.now()).doing);
        theirs.push(told(&l.host, friend).people[0].doing);
    }
    let behind = (0..30).find(|ago| (100..700).all(|t| theirs[t] == mine[t - ago]));
    assert!(matches!(behind, Some(6..=9)), "the others see something else: {behind:?}");
    let mut seen = mine.clone();
    seen.dedup();
    assert_eq!(seen[..6], [0, 10, 11, 1, 0, 12], "waves, dances, walks, stands, cheers");
    assert!(seen.contains(&2) && seen.contains(&3), "never ran or jumped: {seen:?}");
    assert_eq!(seen[seen.len() - 2..], [15, 0], "claps, and stops by itself");
    assert_eq!(mine.iter().filter(|doing| **doing == 15).count(), 179);
}

#[test]
fn your_own_car_comes_first_and_moves_with_you() {
    let mut l =
        Link::new(&realm(json!([{"kind": "car", "pos": [30, 0, 30]}, {"kind": "car", "pos": [1.5, 0, 0]}])), 6, 0);
    l.run(40, 0.0, 0.0, 0);
    assert!(l.client.car_near() && l.client.car().is_empty());
    l.host.on_message(l.id, USE);
    l.run(40, 0.0, 0.0, 0);
    assert!(!l.client.car_near(), "sits in it already");
    l.run(90, 0.0, -1.0, 0);
    let v = view(&l.client, l.now());
    assert_eq!((v.things.len(), v.things[0].0), (2, 1), "one of each, mine first");
    let under = v.pos - Vector::new(0.0, STAND, 0.0);
    assert!((v.things[0].1 - under).length() < 0.001, "the car is at {}, I am at {}", v.things[0].1, v.pos);
    // Slot, seat, heading and speed, for the dashboard and the sound of the engine.
    let car = l.client.car();
    assert_eq!(car[..3], [1.0, 0.0, 0.0]);
    let really = l.client.body.vel.length();
    assert!(car[3] > 8.0 && (car[3] - really).abs() < 1.5, "{} m/s on the dashboard, really {really}", car[3]);
    assert_eq!(v.doing, 4, "drives");
}

#[test]
fn you_and_your_car_glide_between_steps_on_a_fast_screen() {
    let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [1.5, 0, 0]}])), 4, 0);
    l.run(40, 0.0, 0.0, 0);
    l.host.on_message(l.id, USE);
    // Round a bend, so that the car turns as well.
    l.run(180, 1.0, -1.0, 0);
    let mut seen = vec![];
    for _ in 0..60 {
        l.run(1, 1.0, -1.0, 0);
        seen.extend([0.25, 0.5, 0.75, 1.0].map(|alpha| {
            let v = view_between(&l.client, l.now(), alpha);
            (v.pos, heading_of(&v.things[0].2))
        }));
    }
    for w in seen.windows(2) {
        // About 17 m/s and 65 degrees a second, in 240 pictures.
        let (went, turned) = ((w[1].0 - w[0].0).length(), (w[0].1 - w[1].1).rem_euclid(TAU));
        assert!((0.05..0.1).contains(&went) && (0.003..0.007).contains(&turned), "{went} m on, turned by {turned}");
    }
}

#[test]
fn the_car_you_get_into_stays_where_it_stands() {
    let car = json!({"kind": "car", "pos": [0, 0, 0], "rot": [0, 90, 0]});
    let mut l = Link::new(&json!({"terrain": {"height": 0}, "spawn": [3, 0, 0], "objects": [car]}).to_string(), 6, 0);
    l.run(60, 0.0, 0.0, 0);
    l.host.on_message(l.id, USE);
    for _ in 0..60 {
        l.run(1, 0.0, 0.0, 0);
        for alpha in [0.0, 0.25, 0.5, 0.75, 1.0] {
            let (_, at, turned) = view_between(&l.client, l.now(), alpha).things[0];
            let heading = heading_of(&turned).to_degrees();
            assert!(at.length() < 0.05 && (heading - 90.0).abs() < 1.0, "the car is at {at}, turned {heading} degrees");
        }
    }
    assert_eq!(l.client.car()[..2], [0.0, 0.0], "never got in");
}

#[test]
fn whoever_rides_along_sits_in_the_car_as_it_is_drawn() {
    let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [1.5, 0, 0]}])), 6, 0);
    let driver = guest(&mut l.host, "driver", false);
    l.host.put(driver, Vector::new(3.0, 0.0, 0.0));
    l.host.on_message(driver, USE);
    l.run(40, 0.0, 0.0, 0);
    l.host.on_message(l.id, USE);
    l.run(40, 0.0, 0.0, 0);
    assert_eq!(l.client.car()[1], 1.0, "should sit in the second seat");
    for seq in 2..120 {
        l.host.on_input(driver, &write_inputs(&[Input::new(seq, 0.0, -1.0, 0.0, 0)]));
        l.run(1, 0.0, 0.0, 0);
        let v = view(&l.client, l.now());
        let apart = v.pos - v.things[0].1 - Vector::new(0.0, STAND, 0.0);
        assert!(apart.length() < 0.001, "{apart} beside the car");
    }
    assert!(l.pos()[2] < -8.0, "never drove off: {:?}", l.pos());
}

/// Where the first other person is and which way they look, in the pictures of one
/// step: four of them, as on a fast screen.
fn glimpses(l: &Link) -> impl Iterator<Item = (Vector, f32)> + '_ {
    let picture = |quarter| view(&l.client, l.now() + quarter as f64 * 16.667 / 4.0);
    (0..4).filter_map(move |quarter| picture(quarter).people.first().map(|p| (p.1, p.2)))
}

#[test]
fn others_glide_between_snapshots_instead_of_jumping() {
    // Also when some packets take longer than others, up to so many steps.
    for jitter in [0, 4] {
        let mut l = Link::new(&realm(json!([])), 4, 0);
        let friend = guest(&mut l.host, "b", false);
        let mut seen: Vec<Vector> = vec![];
        for seq in 2..300 {
            l.host.on_input(friend, &write_inputs(&[Input::new(seq, 1.0, 0.0, 0.0, 0)]));
            l.run(1, 0.0, 0.0, 0);
            if let Some((at, _)) = l.down.last_mut().filter(|(at, _)| *at == l.t + l.delay) {
                *at += l.t * 7 / 3 % (jitter + 1);
            }
            seen.extend(glimpses(&l).map(|(at, _)| at));
        }
        let steady = &seen[seen.len() - 600..];
        assert!((steady[599] - steady[0]).length() > 11.0, "should be walking all the time");
        // 5 m/s is 21 mm for each picture.
        let went = || steady.windows(2).map(|w| (w[1] - w[0]).length());
        let uneven = went().filter(|m| !(0.015..0.028).contains(m)).count();
        assert!(uneven < 30, "{uneven} of 600 pictures show a jump or a halt, packets up to {jitter} steps late");
        let largest = went().fold(0.0, f32::max);
        assert!(largest < 0.06, "a jump of {largest} m, packets up to {jitter} steps late");
    }
}

#[test]
fn others_turn_the_short_way_round() {
    let mut l = Link::new(&realm(json!([])), 4, 0);
    let friend = guest(&mut l.host, "b", false);
    let mut seen: Vec<f32> = vec![];
    for seq in 2..300 {
        // Round and round, five times in all.
        l.host.on_input(friend, &write_inputs(&[Input::new(seq, 0.0, 0.0, seq as f32 * 0.1, 0)]));
        l.run(1, 0.0, 0.0, 0);
        seen.extend(glimpses(&l).map(|(_, yaw)| yaw));
    }
    let swing = |w: &[f32]| ((w[1] - w[0] + PI).rem_euclid(TAU) - PI).abs();
    let largest = seen[200..].windows(2).map(swing).fold(0.0, f32::max);
    assert!(largest < 0.1, "swings round by {largest} between two pictures");
}

#[test]
fn whoever_starts_again_elsewhere_is_not_seen_flying_there() {
    let mut l = Link::new(&realm(json!([])), 4, 0);
    let friend = guest(&mut l.host, "b", false);
    let places = [Vector::new(3.0, 0.0, 0.0), Vector::new(-30.0, 0.0, 20.0)];
    l.host.put(friend, places[0]);
    l.run(60, 0.0, 0.0, 0);
    l.host.put(friend, places[1]);
    let mut seen = vec![];
    for _ in 0..60 {
        l.run(1, 0.0, 0.0, 0);
        seen.extend(glimpses(&l).map(|(at, _)| places.map(|p| (at - p).length() < 1.5)));
    }
    assert!(seen.iter().all(|near| near[0] || near[1]), "seen on the way");
    assert!(seen[0][0] && seen[239][1], "never went");
}

#[test]
fn a_correction_is_blended_in_and_a_long_way_is_a_jump() {
    let mut l = Link::new(&realm(json!([])), 0, 0);
    l.run(60, 0.0, 0.0, 0);
    let shown = |l: &Link| view(&l.client, l.now()).pos;
    let from = shown(&l);
    // The host puts somebody two metres to the side.
    let to = from + Vector::new(2.0, 0.0, 0.0);
    l.host.put(l.id, to - Vector::new(0.0, STAND + 0.1, 0.0));
    let mut last = from;
    let mut largest = 0.0f32;
    for _ in 0..60 {
        l.run(1, 0.0, 0.0, 0);
        for alpha in [0.0, 0.25, 0.5, 0.75, 1.0] {
            let now = view_between(&l.client, l.now(), alpha).pos;
            largest = largest.max((now - last).length());
            last = now;
        }
    }
    assert!((last - to).length() < 0.02, "ends at {last}, not at {to}");
    assert!(largest < 0.4, "a jump of {largest} m");
    // Further than that, gliding through walls would look worse than a jump.
    let to = from + Vector::new(-30.0, 0.0, 0.0);
    l.host.put(l.id, to - Vector::new(0.0, STAND + 0.1, 0.0));
    l.run(4, 0.0, 0.0, 0);
    assert!((shown(&l) - to).length() < 0.2, "still at {}", shown(&l));
}

#[test]
fn walking_along_a_crate_looks_smooth() {
    let mut jolts = 0;
    for (degrees, place) in [45.0f32, 60.0, 75.0].into_iter().flat_map(|d| (0..10).map(move |p| (d, p))) {
        let (s, c) = degrees.to_radians().sin_cos();
        let start = place as f32 * 0.2 - 1.5 - 1.6 * s / c;
        let crate_ = json!({"kind": "crate", "pos": [0, 1, 0], "size": [2, 2, 4.3]});
        let file = json!({"terrain": {"height": 0}, "spawn": [2.7, 0, start], "objects": [crate_]});
        let mut l = Link::new(&file.to_string(), 3, 0);
        l.run(60, 0.0, 0.0, 0);
        let mut last = view(&l.client, l.now()).pos;
        for _ in 0..180 {
            l.run(1, -c, s, 0);
            let now = view(&l.client, l.now()).pos;
            // Walking is 0.083 m in a step.
            jolts += ((now - last).length() > 0.12) as u32;
            last = now;
        }
    }
    assert!(jolts < 30, "{jolts} jolts in 5400 pictures");
}

#[test]
fn steps_wait_until_the_host_has_said_where_you_are() {
    let mut l = Link::new(&realm(json!([])), 5, 0);
    assert!(l.client.step(0.0, -1.0, 0.0, 0).is_empty(), "walks before being anywhere");
    assert_eq!(l.client.latency_ticks(), 0);
    l.run(60, 0.0, 0.0, 0);
    // Five ticks up, five down, and up to three until the next snapshot.
    let ticks = l.client.latency_ticks();
    assert!((8..=14).contains(&ticks), "{ticks} steps not yet confirmed");
}

#[test]
fn late_and_repeated_snapshots_change_nothing() {
    let mut l = Link::new(&realm(json!([])), 0, 0);
    let early = l.host.snapshot(l.id);
    l.run(30, 1.0, 0.0, 0);
    let latest = l.host.snapshot(l.id);
    let before = view(&l.client, l.now()).pos;
    assert!(!l.client.on_snapshot(&early, l.now()), "that one is old");
    assert!(!l.client.on_snapshot(&latest, l.now()), "that one has been here before");
    assert_eq!(view(&l.client, l.now()).pos, before);
}

#[test]
fn the_clock_shows_the_hosts_time_as_it_is_drawn() {
    // Traffic lights and orbs have to change on every screen when they do on the host.
    let mut l = Link::new(&realm(json!([])), 0, 0);
    assert_eq!(l.client.seconds(500.0), 0.0, "nothing is known yet");
    l.run(600, 0.0, 0.0, 0);
    // Also when the host's computer has slept for a while.
    for slept in [0, 600] {
        l.t += slept;
        l.run(6, 0.0, 0.0, 0);
        let host = told(&l.host, l.id).tick as f64 / 60.0;
        let drawn = l.client.seconds(l.now());
        // Everybody else is drawn eight ticks late.
        assert!((host - drawn - 8.0 / 60.0).abs() < 0.03, "host {host}, drawn {drawn}, {slept} ticks of sleep");
        assert!((l.client.seconds(l.now() + 1000.0) - drawn - 1.0).abs() < 1e-6);
    }
}

#[test]
fn the_camera_and_the_cursor_find_the_first_solid_thing() {
    let c = Client::new(&realm(json!([
        {"id": "wall", "kind": "box", "pos": [0, 2, -10], "size": [4, 4, 1]},
        {"kind": "orb", "pos": [0, 2, -5]}])))
    .unwrap();
    let from = Vector::new(0.0, 2.0, 0.0);
    let (far, normal) = c.ray(from, -Vector::Z, 50.0).unwrap();
    assert!((far - 9.5).abs() < 0.001 && (normal - Vector::Z).length() < 0.001, "{far} {normal}");
    let (far, _) = c.ray(from, Vector::new(0.0, 0.0, -300.0), 50.0).unwrap();
    assert!((far - 9.5).abs() < 0.001, "metres, however long the arrow is: {far}");
    let (far, normal) = c.ray(from, -Vector::Y, 50.0).unwrap();
    assert!((far - 2.0).abs() < 0.001 && (normal - Vector::Y).length() < 0.001, "the ground: {far} {normal}");
    assert_eq!(c.ray(from, -Vector::Z, 9.0), None, "out of reach");
    assert_eq!(c.ray(from, Vector::Y, 50.0), None, "nothing up there");
    assert_eq!(c.ray(from, Vector::ZERO, 50.0).map(|(far, _)| far), None, "no direction at all");
}

#[test]
fn a_shot_knows_what_it_has_hit_and_goes_through_what_you_have_opened() {
    let c = Client::new(&realm(json!([
        {"id": "door", "kind": "box", "pos": [0, 2, -10], "size": [4, 4, 1]},
        {"id": "wall", "kind": "box", "pos": [0, 2, -11], "size": [4, 4, 1]},
        {"id": "orb", "kind": "orb", "pos": [0, 2, -5]},
        {"id": "gate", "kind": "peergate", "pos": [0, 0, -3]},
        {"id": "car", "kind": "car", "pos": [0, 0, 12], "net": 0}])))
    .unwrap();
    let from = Vector::new(0.0, 1.0, 0.0);
    let shot = |dir: Vector, past: &[&str]| {
        let past: Vec<_> = past.iter().map(|id| id.to_string()).collect();
        let (far, normal, id) = c.strike(from, dir, 100.0, &past)?;
        // To the centimetre, and which way it faces as whole numbers.
        Some(((far * 100.0).round(), normal.round().to_array(), id.to_string()))
    };
    let ahead = |far, id: &str| Some((far, [0.0, 0.0, 1.0], id.to_string()));
    assert_eq!(shot(-Vector::Z, &[]), ahead(950.0, "door"));
    // What stands right behind it is hit where it begins, and not further inside.
    assert_eq!(shot(-Vector::Z, &["door", "nobody knows this one"]), ahead(1050.0, "wall"));
    assert_eq!(shot(-Vector::Z, &["door", "wall"]), None);
    assert_eq!(shot(-Vector::Y, &["door"]), Some((100.0, [0.0, 1.0, 0.0], String::new())), "the ground has no id");
    assert_eq!(shot(Vector::Z, &[]).unwrap().2, "car", "from its end, too");
    assert_eq!(shot(Vector::ZERO, &[]), None, "no direction at all");
}

#[test]
fn a_shot_flies_on_past_the_edge_of_the_realm_where_the_cursor_stops() {
    let mut c = Client::new(&realm(json!([]))).unwrap();
    let edge = c.world.manifest.terrain.size / 2.0;
    let from = Vector::new(edge - 5.0, 30.0, 0.0);
    assert!(c.ray(from, Vector::X, 50.0).is_some_and(|(far, _)| far < 6.0));
    assert_eq!(c.strike(from, Vector::X, 50.0, &[]), None);
    // What is there after all is hit.
    let sign = json!({"id": "sign", "kind": "box", "pos": [edge - 2.0, 30, 0], "size": [1, 4, 4]});
    assert!(c.add(serde_json::from_value(sign).unwrap()));
    assert_eq!(c.strike(from, Vector::X, 50.0, &[]).unwrap().2, "sign");
}

#[test]
fn everything_is_solid_but_orbs_and_peergates() {
    for kind in KINDS {
        let mut thing = json!({"kind": kind, "pos": [0, 1, 0], "url": "models/x.glb"});
        if *kind == "model" {
            thing["size"] = json!([2, 2, 2]);
        }
        let c = Client::new(&realm(json!([thing]))).unwrap();
        let (down, _) = c.ray(Vector::new(0.0, 40.0, 0.0), -Vector::Y, 50.0).unwrap();
        // The middle of a ramp is halfway up. Everything else is at least as high as it is off the ground.
        assert_eq!(40.0 - down > 0.9, !["orb", "peergate"].contains(kind), "{kind}: {}", 40.0 - down);
    }
}

#[test]
fn something_turned_about_two_axes_is_solid_where_the_page_draws_it() {
    // The page turns it about Z first, then about X, then about Y. Both of these poles end up along X.
    for rot in [[90, 90, 0], [90, 0, 90]] {
        let pole = json!({"kind": "box", "pos": [0, 20, 0], "size": [1, 10, 1], "rot": rot});
        let c = Client::new(&realm(json!([pole]))).unwrap();
        let solid = |x: f32, z: f32| c.ray(Vector::new(x, 40.0, z), -Vector::Y, 30.0).is_some();
        assert!(solid(4.0, 0.0) && solid(-4.0, 0.0), "{rot:?}: it is drawn there");
        assert!(!solid(0.0, 4.0) && !solid(0.0, -4.0), "{rot:?}: nothing is drawn there");
    }
}

#[test]
fn round_things_are_solid_as_the_page_draws_them_also_when_they_are_flat_or_oval() {
    for (kind, size) in [
        ("sphere", [9.0f32, 1.0, 5.0]),
        ("cylinder", [2.0, 3.0, 8.0]),
        ("bounce", [6.0, 0.4, 2.0]),
        ("sphere", [4.0; 3]),
        ("cylinder", [4.0, 1.0, 4.0]),
    ] {
        let thing = json!({"kind": kind, "pos": [0, 20, 0], "size": size});
        let c = Client::new(&realm(json!([thing]))).unwrap();
        // Up from below, or down from above, at this place between its middle (0) and its edge (1).
        let solid = |x: f32, z: f32, way: f32| {
            let from = Vector::new(x * size[0] / 2.0, 20.0 - way * 10.0, z * size[2] / 2.0);
            c.ray(from, Vector::Y * way, 15.0).map(|(far, _)| 10.0 - far)
        };
        // With equal sides it is exactly round, otherwise it has corners like the picture.
        let off = if size[0] == size[2] { 0.001 } else { 0.03 * size[1] };
        for (x, z) in [(0.0, 0.0f32), (0.5, 0.0), (0.0, -0.5), (-0.6, 0.3), (0.55, 0.65), (0.1, -0.9)] {
            let drawn = size[1] / 2.0 * if kind == "sphere" { (1.0 - x * x - z * z).sqrt() } else { 1.0 };
            for way in [1.0, -1.0] {
                let there = solid(x, z, way).unwrap_or(0.0);
                assert!(
                    (there - drawn).abs() < off,
                    "{kind} {size:?} at {x} {z}: solid {there} m from its middle, drawn {drawn}"
                );
            }
        }
        for (x, z) in [(1.02, 0.0), (0.0, -1.02), (0.75, 0.75)] {
            assert_eq!(solid(x, z, -1.0), None, "{kind} {size:?} at {x} {z}: nothing is drawn there");
        }
    }
}

#[test]
fn the_camera_looks_past_your_own_car_but_not_past_others() {
    let mut c = Client::new(&realm(json!([
        {"kind": "car", "pos": [0, 0, -5], "net": 0}, {"kind": "car", "pos": [0, 0, -15], "net": 1}])))
    .unwrap();
    let from = Vector::new(0.0, 0.8, 5.0);
    let far = |c: &Client| c.ray(from, -Vector::Z, 50.0).unwrap().0;
    let nearest = far(&c);
    c.body.car = Some(0);
    assert!(nearest < 10.0 && (far(&c) - nearest - 10.0).abs() < 0.01, "{nearest}, then {}", far(&c));
}

#[test]
fn what_is_built_or_torn_down_is_solid_or_gone_at_once() {
    let mut c = Client::new(&realm(json!([]))).unwrap();
    let ahead = |c: &Client| c.ray(Vector::Y, -Vector::Z, 50.0).map(|(far, _)| far.round());
    let wall = |z: f32| {
        serde_json::from_value::<Object>(json!({"id": "w", "kind": "box", "pos": [0, 1, z], "size": [2, 2, 2]}))
            .unwrap()
    };
    assert_eq!(ahead(&c), None);
    c.add(wall(-6.0));
    assert_eq!(ahead(&c), Some(5.0));
    c.add(wall(-9.0));
    assert_eq!(ahead(&c), Some(8.0), "the same id again replaces it");
    c.remove("nothing");
    c.remove("w");
    assert_eq!(ahead(&c), None);
    assert!(c.world.manifest.objects.is_empty());
}

#[test]
fn a_crate_that_is_taken_away_is_no_longer_drawn() {
    let mut l = Link::new(
        &realm(json!([
        {"id": "a", "by": fingerprint("k1"), "kind": "crate", "pos": [3, 0.5, 0]}, {"id": "b", "kind": "crate", "pos": [6, 0.5, 0]}])),
        0,
        0,
    );
    l.run(60, 0.0, 0.0, 0);
    assert_eq!(view(&l.client, l.now()).things.len(), 2);
    l.host.on_message(l.id, r#"{"t":"remove","id":"a"}"#);
    l.client.remove("a");
    l.run(60, 0.0, 0.0, 0);
    let left: Vec<u16> = view(&l.client, l.now()).things.iter().map(|t| t.0).collect();
    assert_eq!(left, [1]);
}

#[test]
fn a_crate_at_rest_sets_off_on_the_screen_as_late_as_everything_else() {
    // While it rests, the host mentions it only every half second: just now, or twenty steps ago.
    for rested in [300, 320] {
        let mut l = Link::new(&realm(json!([{"kind": "crate", "pos": [6, 0.5, 6]}])), 0, 0);
        l.run(rested, 0.0, 0.0, 0);
        let shown = |l: &Link| view(&l.client, l.now()).things[0].1;
        let from = shown(&l);
        thing(&mut l.host, 0).set_linvel(Vector::X * 4.0, true);
        let late = (1..60).find(|_| {
            l.run(1, 0.0, 0.0, 0);
            (shown(&l) - from).length() > 0.02
        });
        assert!(matches!(late, Some(6..=12)), "after {late:?} steps, but everything is drawn eight steps late");
    }
}

#[test]
fn the_ground_people_stand_on_is_the_ground_the_page_draws() {
    // The page gets the heights row by row. The row is z, the column x.
    for (biome, size) in [("meadow", 240.0), ("island", 100.0), ("desert", 600.0), ("snow", 1000.0)] {
        let file = json!({"terrain": {"biome": biome, "size": size, "height": 20, "seed": 9, "flat": 10}});
        let c = Client::new(&file.to_string()).unwrap();
        let t = &c.world.manifest.terrain;
        let (n, heights) = (terrain_res(t), terrain_heights(t));
        assert_eq!(heights.len(), n * n);
        for i in (0..n * n).step_by(97) {
            let at = |k: usize| (k as f32 / (n - 1) as f32 - 0.5) * size * 0.99999;
            let (x, z) = (at(i % n), at(i / n));
            if x.abs().max(z.abs()) > size / 2.0 - 1.0 {
                continue; // inside the walls round the realm
            }
            assert!((height_at(t, x, z) - heights[i]).abs() < 0.03, "{biome}, point {i}");
            let (far, _) = c.ray(Vector::new(x, 200.0, z), -Vector::Y, 400.0).expect("a hole in the ground");
            let ground = 200.0 - far;
            assert!((ground - heights[i]).abs() < 0.03, "{biome}, point {i}: {ground}, drawn at {}", heights[i]);
        }
    }
}

#[test]
fn a_host_cannot_fill_a_page_without_end() {
    let mut c = Client::new("{}").unwrap();
    // A slot number beyond everything that can move in a realm.
    c.add(serde_json::from_value(json!({"id": "far", "kind": "crate", "net": 65_000})).unwrap());
    assert!(c.world.slots.len() <= 2 * MAX_DYNAMIC, "room for {} moving things", c.world.slots.len());
    c.remove("far");
    let mut add = |id: String| c.add(serde_json::from_value(json!({"id": id, "kind": "orb"})).unwrap());
    assert!(!add(String::new()), "nobody could ever take it away again");
    for i in 0..MAX_OBJECTS + MAX_DYNAMIC {
        assert!(add(format!("n{i}")));
    }
    assert!(!add("onemore".into()));
    c.remove("n5");
    assert!(c.add(serde_json::from_value(json!({"id": "onemore", "kind": "orb"})).unwrap()));
}
