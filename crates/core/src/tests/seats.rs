//! Getting into cars and out of them: who may, when, where they stand then, and what they are told.
use super::*;
use crate::car::ahead;
use crate::sim::{DUCK_BIT, Figure, JUMP_BIT, RUN_BIT, STAND};
use rapier3d::prelude::{Pose, QueryFilter};
use std::sync::atomic::{AtomicU32, Ordering};

/// Sends this with a new number and returns the answer: "yes", or why not.
fn ask(h: &mut Host, id: u16, mut what: Value) -> String {
    static LAST: AtomicU32 = AtomicU32::new(0);
    let request = LAST.fetch_add(1, Ordering::Relaxed) + 1;
    what["request"] = request.into();
    said(h);
    h.on_message(id, &what.to_string());
    let told = said(h);
    let [(Some(to), answer)] = &told[..] else { panic!("{what}: not one answer, but {told:?}") };
    assert_eq!((*to, &answer["t"], &answer["request"]), (id, &json!("answer"), &json!(request)));
    match (answer["ok"].as_bool().unwrap(), answer["why"].as_str()) {
        (true, None) => "yes".into(),
        (false, Some(why)) => why.into(),
        odd => panic!("{odd:?}"),
    }
}
fn sit(h: &mut Host, id: u16, car: u16, seat: u8) -> String {
    ask(h, id, json!({"t": "sit", "car": car, "seat": seat}))
}
fn out(h: &mut Host, id: u16, car: u16) -> String {
    ask(h, id, json!({"t": "out", "car": car}))
}
/// The car and the seat that somebody is in.
fn place(h: &Host, id: u16) -> Option<(u16, u8)> {
    let me = told(h, id);
    me.car.map(|car| (car, me.seat))
}

/// Two cars far from each other, a crate, and people beside the first car. Slots 0, 1 and 2.
fn park(people: usize) -> (Host, Vec<u16>) {
    let mut h = Host::new(&realm(json!([
        {"kind": "car", "pos": [0, 0, 0]}, {"kind": "car", "pos": [30, 0, 0]}, {"kind": "crate", "pos": [0, 0.5, 5]}])))
    .unwrap();
    let ids: Vec<u16> = (0..people).map(|i| guest(&mut h, &format!("k{i}"), false)).collect();
    for (i, id) in ids.iter().enumerate() {
        h.put(*id, Vector::new(2.0, 0.0, i as f32 * 0.5));
    }
    steps(&mut h, 30);
    (h, ids)
}

/// Everybody keeps their controls like this for a while: sideways, forward and buttons.
fn hold(h: &mut Host, ticks: u32, controls: &[(u16, f32, f32, u8)]) {
    for _ in 0..ticks {
        for (id, x, z, buttons) in controls {
            let seq = told(h, *id).ack + 1;
            h.on_input(*id, &write_inputs(&[Input::new(seq, *x, *z, 0.0, *buttons)]));
        }
        h.step();
    }
}

#[test]
fn everybody_gets_the_seat_they_ask_for_and_can_change_it() {
    let (mut h, ids) = park(1);
    let me = ids[0];
    for seat in [2, 1, 0, 2, 0] {
        assert_eq!(sit(&mut h, me, 0, seat), "yes");
        assert_eq!(place(&h, me), Some((0, seat)));
    }
    assert_eq!((out(&mut h, me, 0), place(&h, me)), ("yes".into(), None));
}

#[test]
fn asking_for_what_you_have_changes_nothing() {
    let (mut h, ids) = park(1);
    let me = ids[0];
    let before = told(&h, me).pos;
    assert_eq!((out(&mut h, me, 0), told(&h, me).pos), ("yes".into(), before), "out of a car they are not in");
    sit(&mut h, me, 0, 0);
    hold(&mut h, 60, &[(me, 0.0, -1.0, 0)]);
    let there = told(&h, me);
    assert!(there.vel.length() > 5.0);
    assert_eq!(sit(&mut h, me, 0, 0), "yes", "too fast to get in, but they are in already");
    assert_eq!((told(&h, me).pos, told(&h, me).vel), (there.pos, there.vel));
}

#[test]
fn the_same_request_is_answered_again_and_done_once() {
    let (mut h, ids) = park(1);
    let me = ids[0];
    let send = |h: &mut Host, what: Value| {
        said(h);
        h.on_message(me, &what.to_string());
        said(h)
    };
    let get_in = json!({"t": "sit", "car": 0, "seat": 1, "request": 7});
    let yes = vec![(Some(me), json!({"t": "answer", "request": 7, "ok": true}))];
    assert_eq!(send(&mut h, get_in.clone()), yes);
    assert_eq!(place(&h, me), Some((0, 1)));
    h.on_message(me, r#"{"t":"respawn"}"#);
    h.put(me, Vector::new(2.0, 0.0, 0.0));
    assert_eq!(send(&mut h, get_in), yes, "the answer got lost, so they ask again");
    assert_eq!(place(&h, me), None, "and nothing happens twice");

    let far = json!({"t": "sit", "car": 1, "seat": 0, "request": 8});
    let no = vec![(Some(me), json!({"t": "answer", "request": 8, "ok": false, "why": "far"}))];
    assert_eq!(send(&mut h, far.clone()), no);
    h.put(me, Vector::new(28.0, 0.0, 0.0));
    assert_eq!(send(&mut h, far), no, "the same number is the same question");
    assert_eq!(sit(&mut h, me, 1, 0), "yes", "a new one is not");

    // An older request that comes once more, long after its answer.
    for seat in [1, 2] {
        send(&mut h, json!({"t": "sit", "car": 1, "seat": seat, "request": 8 + seat}));
    }
    let yes = vec![(Some(me), json!({"t": "answer", "request": 9, "ok": true}))];
    assert_eq!(send(&mut h, json!({"t": "sit", "car": 1, "seat": 1, "request": 9})), yes);
    assert_eq!(place(&h, me), Some((1, 2)), "the later request counts");
}

#[test]
fn what_people_held_before_does_nothing_until_they_let_go_of_it() {
    let still = |h: &Host, id: u16| told(h, id).vel.x.hypot(told(h, id).vel.z) < 0.01;
    let (mut h, ids) = park(1);
    let me = ids[0];
    // They run up to the car and get in without letting go.
    hold(&mut h, 5, &[(me, 0.0, -1.0, RUN_BIT)]);
    assert_eq!(sit(&mut h, me, 0, 0), "yes");
    let start = thing(&mut h, 0).translation();
    hold(&mut h, 60, &[(me, 0.0, -1.0, RUN_BIT)]);
    hold(&mut h, 30, &[(me, 1.0, 1.0, RUN_BIT)]);
    assert!(still(&h, me) && thing(&mut h, 0).translation() == start, "running drives the car");
    // A silence is no letting go either.
    steps(&mut h, 40);
    hold(&mut h, 30, &[(me, 0.0, -1.0, RUN_BIT)]);
    assert!(still(&h, me), "after a pause, running drives the car");
    // Each control for itself: whoever still holds the button for running can drive all the same.
    hold(&mut h, 1, &[(me, 0.0, 0.0, RUN_BIT)]);
    hold(&mut h, 200, &[(me, 0.0, -1.0, RUN_BIT)]);
    let speed = told(&h, me).vel.length();
    assert!((18.0..24.1).contains(&speed), "{speed} m/s: with the old press as a boost, or not at all");

    // The brake makes nobody jump, and the pedal nobody walk.
    hold(&mut h, 300, &[(me, 0.0, 0.0, JUMP_BIT)]);
    hold(&mut h, 3, &[(me, 0.0, 1.0, JUMP_BIT)]);
    assert_eq!(out(&mut h, me, 0), "yes");
    let there = told(&h, me).pos;
    for _ in 0..60 {
        hold(&mut h, 1, &[(me, 0.0, 1.0, JUMP_BIT)]);
        assert!(told(&h, me).pos.y <= there.y && still(&h, me), "jumped or walked, to {}", told(&h, me).pos);
    }
    hold(&mut h, 1, &[(me, 0.0, 0.0, 0)]);
    hold(&mut h, 10, &[(me, 0.0, 1.0, JUMP_BIT)]);
    let now = told(&h, me).pos;
    assert!(now.y > there.y + 0.5 && now.z > there.z + 0.2, "a new press does nothing: from {there} to {now}");

    // What still waits for its turn is from before, too: here they let go and press again just before they get in.
    let beside = thing(&mut h, 0).translation() + Vector::new(2.0, 0.0, 0.0);
    h.put(me, beside);
    let from = told(&h, me).ack;
    let waiting: Vec<Input> =
        (1..7).map(|i| Input::new(from + i, 0.0, if i > 3 { -1.0 } else { 0.0 }, 0.0, 0)).collect();
    h.on_input(me, &write_inputs(&waiting));
    assert_eq!(sit(&mut h, me, 0, 0), "yes");
    let start = thing(&mut h, 0).translation();
    steps(&mut h, 10);
    hold(&mut h, 60, &[(me, 0.0, -1.0, 0)]);
    assert!(thing(&mut h, 0).translation() == start, "steps from before drive the car");
    assert_eq!(out(&mut h, me, 0), "yes");

    // The same for whoever starts again. Who is low stays low.
    hold(&mut h, 60, &[(me, 0.0, -1.0, DUCK_BIT)]);
    h.on_message(me, r#"{"t":"respawn"}"#);
    let start = told(&h, me).pos;
    hold(&mut h, 60, &[(me, 0.0, -1.0, DUCK_BIT)]);
    let (low, now) = (told(&h, me).ducked, told(&h, me).pos);
    assert!(low && (now.x - start.x).hypot(now.z - start.z) < 0.01, "ducked: {low}, from {start} to {now}");
}

#[test]
fn whoever_falls_out_of_the_realm_does_not_walk_on_from_the_start() {
    // Below the ground there is nothing to land on.
    let file = realm(json!([{"kind": "car", "pos": [15, -9, 15]}]));
    for driving in [false, true] {
        let mut h = Host::new(&file).unwrap();
        let me = guest(&mut h, "k", false);
        h.put(me, Vector::new(15.0, -9.0, 15.0));
        if driving {
            assert_eq!(sit(&mut h, me, 0, 0), "yes");
        }
        let back = (0..600).any(|_| {
            hold(&mut h, 1, &[(me, 0.0, -1.0, 0)]);
            told(&h, me).pos.y > -5.0
        });
        assert!(back, "driving: {driving}, still falls");
        let start = told(&h, me).pos;
        let far = |h: &Host| (told(h, me).pos.x - start.x).hypot(told(h, me).pos.z - start.z);
        hold(&mut h, 60, &[(me, 0.0, -1.0, 0)]);
        assert!(far(&h) < 0.3, "driving: {driving}, went on for {} m", far(&h));
        hold(&mut h, 1, &[(me, 0.0, 0.0, 0)]);
        hold(&mut h, 60, &[(me, 0.0, -1.0, 0)]);
        assert!(far(&h) > 2.0, "driving: {driving}, a new press does nothing");
    }
}

#[test]
fn a_page_knows_which_controls_do_nothing_yet() {
    for delay in [0, 3, 9] {
        let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2]}])), delay, 0);
        l.run(60, 0.0, 0.0, 0);
        assert_eq!(l.client.stance(), 1);
        // The request goes the same way as the steps, so it arrives after them.
        l.run(2 + delay, 0.0, -1.0, RUN_BIT);
        assert_eq!(sit(&mut l.host, l.id, 0, 0), "yes");
        l.run(60, 0.0, -1.0, RUN_BIT);
        assert_eq!(l.client.stance(), 1 | 16, "{delay} steps away: still holds what they ran with");
        let before = l.client.corrections;
        l.run(60, 0.0, -1.0, RUN_BIT);
        let car = thing(&mut l.host, 0).translation();
        assert!((car - Vector::new(2.0, 0.0, 2.0)).length() < 0.01, "{delay} steps away: drove to {car}");
        l.run(1, 0.0, 0.0, 0);
        assert_eq!(l.client.stance(), 1, "{delay} steps away: let go of it");
        l.run(60, 0.0, -1.0, 0);
        assert!(l.client.body.vel.length() > 5.0, "{delay} steps away: {:?}", l.client.body.vel);
        assert_eq!(l.client.corrections, before, "{delay} steps away: page and host do not agree");
    }
}

#[test]
fn whoever_cannot_have_a_seat_hears_why() {
    let (mut h, ids) = park(2);
    let (me, friend) = (ids[0], ids[1]);
    assert_eq!(sit(&mut h, friend, 0, 1), "yes");
    for (car, seat, why) in [
        (0, 1, "taken"),
        (1, 0, "far"),
        (0, 3, "gone"),
        (0, 255, "gone"),
        (2, 0, "gone"), // a crate
        (3, 0, "gone"),
        (65_535, 0, "gone"),
    ] {
        assert_eq!(sit(&mut h, me, car, seat), why, "car {car}, seat {seat}");
        assert_eq!(place(&h, me), None, "car {car}, seat {seat}");
        assert_eq!(place(&h, friend), Some((0, 1)));
    }
    for car in [2, 3, 65_535] {
        assert_eq!(out(&mut h, me, car), "gone");
    }
    // In one car nobody gets into another, or out of it.
    h.put(me, Vector::new(28.0, 0.0, 0.0));
    assert_eq!(sit(&mut h, me, 1, 0), "yes");
    assert_eq!((sit(&mut h, me, 0, 0), out(&mut h, me, 0)), ("gone".into(), "gone".into()));
    assert_eq!(place(&h, me), Some((1, 0)));
}

#[test]
fn of_two_who_want_the_same_seat_one_gets_it() {
    let (mut h, ids) = park(3);
    let answers: Vec<String> = ids.iter().map(|id| sit(&mut h, *id, 0, 0)).collect();
    assert_eq!(answers, ["yes", "taken", "taken"]);
    assert_eq!(ids.iter().map(|id| place(&h, *id)).collect::<Vec<_>>(), [Some((0, 0)), None, None]);
}

#[test]
fn nobody_changes_drivers_or_gets_out_while_a_car_is_fast() {
    let (mut h, ids) = park(3);
    let (driver, rider, walker) = (ids[0], ids[1], ids[2]);
    assert_eq!((sit(&mut h, driver, 0, 0), sit(&mut h, rider, 0, 1)), ("yes".into(), "yes".into()));
    hold(&mut h, 30, &[(driver, 0.0, -1.0, 0)]);
    let there = told(&h, driver);
    assert!(there.vel.length() > 3.5, "{} m/s", there.vel.length());
    h.put(walker, there.pos + Vector::new(2.0, -STAND, 0.0));
    assert_eq!(sit(&mut h, walker, 0, 2), "moving");
    assert_eq!((out(&mut h, driver, 0), sit(&mut h, driver, 0, 2)), ("moving".into(), "moving".into()));
    assert_eq!(out(&mut h, rider, 0), "moving");
    let now = told(&h, driver);
    assert_eq!((now.pos, now.vel, place(&h, driver)), (there.pos, there.vel, Some((0, 0))), "it drives on");
    assert_eq!(sit(&mut h, rider, 0, 2), "yes", "passengers can change places");
    assert_eq!(place(&h, rider), Some((0, 2)));
}

#[test]
fn three_metres_a_second_is_slow_enough_to_get_out_and_no_more() {
    for (from, to, answer) in [(2.9, 3.0, "yes"), (3.001, 3.1, "moving")] {
        let (mut h, ids) = park(2);
        sit(&mut h, ids[0], 0, 0);
        sit(&mut h, ids[1], 0, 1);
        let got_there = (0..200).any(|_| {
            hold(&mut h, 1, &[(ids[0], 0.0, -0.2, 0)]);
            (from..to).contains(&told(&h, ids[0]).vel.length())
        });
        assert!(got_there, "never went between {from} and {to} m/s");
        assert_eq!(out(&mut h, ids[1], 0), answer, "at {} m/s", told(&h, ids[0]).vel.length());
    }
}

#[test]
fn a_car_that_only_rolls_stops_when_its_driver_gets_out_or_moves_over() {
    for moves_over in [false, true] {
        let (mut h, ids) = park(1);
        let me = ids[0];
        sit(&mut h, me, 0, 0);
        hold(&mut h, 12, &[(me, 0.0, -1.0, 0)]);
        let speed = told(&h, me).vel.length();
        assert!((1.0..3.0).contains(&speed), "{speed} m/s");
        assert_eq!(if moves_over { sit(&mut h, me, 0, 1) } else { out(&mut h, me, 0) }, "yes");
        assert_eq!(place(&h, me), moves_over.then_some((0, 1)));
        assert_eq!(told(&h, me).vel, Vector::ZERO);
        h.step();
        let at = thing(&mut h, 0).translation();
        hold(&mut h, 60, &[(me, 0.0, -1.0, 0)]);
        assert!((thing(&mut h, 0).translation() - at).length() < 0.001, "it rolls on without a driver");
    }
}

#[test]
fn a_passenger_does_not_drive() {
    // Where the car is after two seconds, with somebody beside the driver who does this.
    let drive = |rider: (f32, f32, u8), with_driver: bool| {
        let (mut h, ids) = park(2);
        if with_driver {
            sit(&mut h, ids[0], 0, 0);
        }
        sit(&mut h, ids[1], 0, 1);
        hold(&mut h, 120, &[(ids[0], 0.1, -0.6, 0), (ids[1], rider.0, rider.1, rider.2)]);
        assert_eq!(place(&h, ids[1]), Some((0, 1)));
        *thing(&mut h, 0).position()
    };
    let calm = drive((0.0, 0.0, 0), true);
    assert!(calm.translation.length() > 5.0);
    for wild in [(1.0, -1.0, RUN_BIT), (-1.0, 1.0, JUMP_BIT), (0.0, 0.0, 255)] {
        assert_eq!(drive(wild, true), calm, "{wild:?} changes where the car goes");
        assert!(drive(wild, false).translation.length() < 0.001, "{wild:?} moves a car without a driver");
    }
}

/// Four walls around a car at the origin, this many of them: left, right, behind, in front.
fn walls(how_many: usize) -> Vec<Value> {
    let wall = |x: f32, z: f32, w: f32, l: f32| json!({"kind": "box", "pos": [x, 2, z], "size": [w, 4, l]});
    let all =
        [wall(-1.6, 0.0, 0.3, 9.0), wall(1.6, 0.0, 0.3, 9.0), wall(0.0, 3.0, 5.0, 0.3), wall(0.0, -3.4, 5.0, 0.3)];
    all[..how_many].to_vec()
}
/// Somebody in this seat of a car at the origin, among these things.
fn seated(mut file: Value, seat: u8) -> (Host, u16) {
    let mut objects = vec![json!({"kind": "car", "pos": [0, 0, 0], "id": "car"})];
    objects.extend(file["objects"].as_array().cloned().unwrap_or_default());
    file["objects"] = objects.into();
    let mut h = Host::new(&file.to_string()).unwrap();
    let id = guest(&mut h, "k", true);
    let at = thing(&mut h, 0).translation();
    h.put(id, at);
    assert_eq!(sit(&mut h, id, 0, seat), "yes");
    steps(&mut h, 30);
    (h, id)
}

#[test]
fn people_get_out_on_their_own_side_if_they_can() {
    for (seat, sides) in [(0, [-1.7, 1.7]), (1, [1.7, -1.7]), (2, [-1.7, 1.7])] {
        let (mut h, id) = seated(json!({"terrain": {"height": 0}}), seat);
        assert_eq!(out(&mut h, id, 0), "yes");
        let me = told(&h, id);
        assert!((me.pos.x - sides[0]).abs() < 0.01 && me.pos.z.abs() < 0.01, "seat {seat}: got out at {}", me.pos);
        assert!(!me.ducked && me.vel == Vector::ZERO, "seat {seat}: on the move or low");

        let wall = json!({"kind": "box", "pos": [sides[0] * 1.2, 2, 0], "size": [0.3, 4, 9]});
        let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": [wall]}), seat);
        assert_eq!(out(&mut h, id, 0), "yes");
        let me = told(&h, id);
        assert!((me.pos.x - sides[1]).abs() < 0.01, "seat {seat}, with a wall at their own side: at {}", me.pos);
    }
}

#[test]
fn nobody_gets_out_through_a_wall_or_the_roof() {
    let gets_out = |shut: usize| {
        let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": walls(shut)}), 0);
        let before = told(&h, id);
        let answer = out(&mut h, id, 0);
        let after = told(&h, id);
        if answer != "yes" {
            assert_eq!((after.pos, place(&h, id)), (before.pos, Some((0, 0))), "something changed");
        }
        (answer, after.pos)
    };
    for (shut, x, z) in [(0, -1.7, 0.0), (1, 1.7, 0.0), (2, 0.0, 3.0), (3, 0.0, -3.2)] {
        // The walls at the ends leave too little room to stand, so they are not there yet.
        let (answer, at) = gets_out(shut);
        let there = (at.x - x).abs() < 0.01 && (at.z - z).abs() < 0.01;
        assert!(answer == "yes" && there, "{shut} walls: {answer}, at {at}");
    }
    assert_eq!(gets_out(4).0, "blocked");
}

#[test]
fn a_post_that_somebody_builds_into_a_car_keeps_nobody_in_it() {
    // Passengers: a driver's car is pushed aside by the post.
    for (seat, side) in [(1, 1.7), (2, -1.7)] {
        let post = json!({"kind": "box", "pos": [side * -0.2, 2, 0], "size": [0.4, 4, 0.4]});
        let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": [post]}), seat);
        assert_eq!(out(&mut h, id, 0), "yes", "seat {seat}");
        assert!((told(&h, id).pos.x - side).abs() < 0.01, "seat {seat}: got out at {}", told(&h, id).pos);
    }
}

#[test]
fn whoever_starts_again_gets_out_of_any_car() {
    // Shut in on all sides, and at full speed.
    let (mut h, id) = seated(json!({"terrain": {"height": 0}, "spawn": [20, 0, 20], "objects": walls(4)}), 0);
    assert_eq!(out(&mut h, id, 0), "blocked");
    h.on_message(id, r#"{"t":"respawn"}"#);
    let away =
        |h: &Host| told(h, id).car.is_none() && (told(h, id).pos - Vector::new(20.0, STAND, 20.0)).length() < 3.0;
    assert!(away(&h), "{}", told(&h, id).pos);

    let (mut h, id) = seated(json!({"terrain": {"height": 0}, "spawn": [20, 0, 20]}), 0);
    hold(&mut h, 60, &[(id, 0.0, -1.0, 0)]);
    assert_eq!(out(&mut h, id, 0), "moving");
    h.on_message(id, r#"{"t":"respawn"}"#);
    assert!(away(&h), "{}", told(&h, id).pos);
}

#[test]
fn a_car_that_is_taken_away_lets_everybody_out_even_where_there_is_no_room() {
    for shut in [0, 4] {
        for seat in 0..3 {
            let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": walls(shut)}), seat);
            h.on_message(id, r#"{"t":"remove","id":"car"}"#);
            let me = told(&h, id);
            assert!(me.car.is_none() && !me.ducked, "seat {seat}, {shut} walls: still in it");
            assert_eq!(me.pos.y > STAND + 1.0, shut == 4, "seat {seat}, {shut} walls: at {}", me.pos);
            steps(&mut h, 120);
            let me = told(&h, id);
            assert!(me.grounded && (me.pos.y - STAND).abs() < 0.1, "seat {seat}, {shut} walls: at {}", me.pos);
        }
    }
}

#[test]
fn nobody_gets_out_over_a_deep_drop() {
    // A bridge ten metres up, a little wider than a car, or not even longer than one.
    let gets_out = |wide: f32, long: f32, water: f32| {
        let bridge = json!({"kind": "box", "pos": [0, 9.5, 0], "size": [wide, 1, long]});
        let file = json!({"terrain": {"height": 0, "water": water}, "objects": [
            {"kind": "car", "pos": [0, 10, 0]}, bridge]});
        let mut h = Host::new(&file.to_string()).unwrap();
        let id = guest(&mut h, "k", false);
        h.put(id, Vector::new(0.0, 10.5, 0.0));
        assert_eq!(sit(&mut h, id, 0, 0), "yes");
        steps(&mut h, 30);
        (out(&mut h, id, 0), told(&h, id).pos)
    };
    let (answer, at) = gets_out(6.0, 40.0, -100.0);
    assert!(answer == "yes" && at.x < -1.6, "wide enough: {answer}, at {at}");
    let (answer, at) = gets_out(2.4, 40.0, -100.0);
    assert!(answer == "yes" && at.z > 2.9 && at.x.abs() < 0.01, "narrow: {answer}, at {at}");
    assert_eq!(gets_out(2.4, 5.0, -100.0).0, "blocked", "nothing but air on all sides");
    let (answer, at) = gets_out(2.4, 5.0, 8.5);
    assert!(answer == "yes" && at.x < -1.6, "into the water beside it: {answer}, at {at}");
    assert_eq!(gets_out(2.4, 5.0, 6.0).0, "blocked", "the water is far below");
}

#[test]
fn nobody_gets_out_in_mid_air() {
    // The car falls. At first it is slow enough, but there is nothing to stand on.
    let mut h = Host::new(&realm(json!([{"kind": "car", "pos": [0, 30, 0]}]))).unwrap();
    let id = guest(&mut h, "k", false);
    h.put(id, Vector::new(0.0, 30.0, 0.0));
    assert_eq!(sit(&mut h, id, 0, 0), "yes");
    hold(&mut h, 3, &[(id, 0.0, 0.0, 0)]);
    assert_eq!(out(&mut h, id, 0), "blocked");
    hold(&mut h, 20, &[(id, 0.0, 0.0, 0)]);
    assert_eq!(out(&mut h, id, 0), "moving");
    hold(&mut h, 200, &[(id, 0.0, 0.0, 0)]);
    assert_eq!(out(&mut h, id, 0), "yes", "on the ground again");
}

#[test]
fn a_car_left_just_above_the_ground_comes_down_on_its_wheels() {
    for moves_over in [false, true] {
        let mut h = Host::new(&realm(json!([{"kind": "car", "pos": [0, 1.2, 0]}]))).unwrap();
        let id = guest(&mut h, "k", false);
        h.put(id, Vector::new(0.0, 1.2, 0.0));
        assert_eq!(sit(&mut h, id, 0, 0), "yes");
        hold(&mut h, 3, &[(id, 0.0, 0.0, 0)]);
        assert!(thing(&mut h, 0).translation().y > 1.0, "it is down already");
        assert_eq!(if moves_over { sit(&mut h, id, 0, 1) } else { out(&mut h, id, 0) }, "yes");
        steps(&mut h, 90);
        let (car, me) = (thing(&mut h, 0).translation(), told(&h, id).pos);
        assert!(car.y.abs() < 0.05, "moves over: {moves_over}, the car hangs at {car}");
        assert!((me.y - STAND).abs() < 0.05, "moves over: {moves_over}, they are at {me}");
    }
}

#[test]
fn a_low_wall_beside_a_car_is_a_wall() {
    // Too high to step over, too low for a look at eye level.
    let fence = json!({"kind": "box", "pos": [-1.2, 0.4, 0], "size": [0.1, 0.8, 9]});
    let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": [fence]}), 0);
    assert_eq!(out(&mut h, id, 0), "yes");
    assert!(told(&h, id).pos.x > 1.6, "over the fence, to {}", told(&h, id).pos);
}

#[test]
fn people_get_out_uphill_as_far_as_they_could_step_up() {
    // The car stands across a slope that rises to its left. It leans over to the right, more and more.
    for (degrees, side) in [(5.0f32, -1.7), (14.0, -1.7), (25.0, 1.7)] {
        let (s, c) = degrees.to_radians().sin_cos();
        let slope =
            json!({"kind": "box", "pos": [-0.5 * s, 10.0 - 0.5 * c, 0], "size": [30, 1, 30], "rot": [0, 0, -degrees]});
        let file = json!({"terrain": {"height": 0}, "objects": [{"kind": "car", "pos": [0, 10, 0]}, slope]});
        let mut h = Host::new(&file.to_string()).unwrap();
        let id = guest(&mut h, "k", false);
        h.put(id, Vector::new(0.0, 10.0, 0.0));
        assert_eq!(sit(&mut h, id, 0, 0), "yes");
        hold(&mut h, 30, &[(id, 0.0, 0.0, JUMP_BIT)]);
        let car = told(&h, id).pos;
        assert_eq!(out(&mut h, id, 0), "yes");
        let me = told(&h, id).pos;
        assert!((me.x - car.x - side).abs() < 0.1, "{degrees} degrees: got out at {me}, the car is at {car}");
        let solid = h.world.physics.query_pipeline_with_filter(QueryFilter::default().exclude_sensors());
        let touched = solid.intersect_shape(Pose::from_translation(me), &Figure::new(false).shape).count();
        assert_eq!(touched, 0, "{degrees} degrees: stands in the car or in the ground, at {me}");
    }
}

#[test]
fn people_get_out_wherever_a_car_stands_in_the_hills() {
    let mut h = Host::new(&json!({"terrain": {"height": 14, "flat": 5, "seed": 3}}).to_string()).unwrap();
    let id = guest(&mut h, "k", true);
    let mut shut_in = vec![];
    for n in 0..60 {
        let (angle, far) = (n as f32 * 2.4, 12.0 + n as f32 * 1.5);
        let (x, z) = (angle.cos() * far, angle.sin() * far);
        let y = crate::sim::height_at(&h.world.manifest.terrain, x, z);
        h.put(id, Vector::new(x, y, z));
        let car = json!({"t": "place", "obj": {"id": format!("c{n}"), "kind": "car", "pos": [x, y, z], "rot": [0, n * 40, 0]}});
        h.on_message(id, &car.to_string());
        steps(&mut h, 30);
        let slot = h.world.car_near(&at(told(&h, id).pos)).expect("the car is not there");
        assert_eq!(sit(&mut h, id, slot, (n % 3) as u8), "yes");
        // The driver lets it settle on its wheels.
        hold(&mut h, 60, &[(id, 0.0, 0.0, JUMP_BIT)]);
        if out(&mut h, id, slot) != "yes" {
            shut_in.push((x, z));
            h.on_message(id, r#"{"t":"respawn"}"#);
        }
        h.on_message(id, &json!({"t": "remove", "id": format!("c{n}")}).to_string());
    }
    assert!(shut_in.is_empty(), "no way out at {shut_in:?}");
}

#[test]
fn nobody_reaches_a_car_through_a_wall() {
    // They stand 2.4 m to the left of the middle of the car.
    let answer = |low: bool, between: Value| {
        let mut objects = vec![json!({"kind": "car", "pos": [0, 0, 0]})];
        objects.extend(between.as_array().cloned().unwrap());
        let mut h = Host::new(&realm(objects.into())).unwrap();
        let id = guest(&mut h, "k", false);
        h.put(id, Vector::new(-2.4, 0.0, 0.0));
        hold(&mut h, 20, &[(id, 0.0, 0.0, if low { DUCK_BIT } else { 0 })]);
        let listed = !h.world.cars_near(&Body { ducked: low, ..at(told(&h, id).pos) }).is_empty();
        let answer = sit(&mut h, id, 0, 0);
        assert_eq!(listed, answer == "yes", "the page lists what the host refuses, or the other way round");
        answer
    };
    let wall = |high: f32, long: f32| json!([{"kind": "box", "pos": [-1.5, high / 2.0, 0], "size": [0.4, high, long]}]);
    assert_eq!(answer(false, json!([])), "yes");
    assert_eq!(answer(false, wall(3.0, 12.0)), "far", "a wall");
    assert_eq!(answer(false, wall(1.3, 12.0)), "yes", "a wall that they look over");
    assert_eq!(answer(true, wall(1.0, 12.0)), "far", "for somebody who is ducked, that is a high one");
    assert_eq!(answer(false, wall(3.0, 0.4)), "yes", "a post before its middle");
    assert_eq!(answer(true, json!([])), "yes", "ducked");
    let crates = [-0.6, 0.0, 0.6].map(|z| json!({"kind": "crate", "pos": [-1.6, 0.4, z], "size": [0.5, 2.5, 0.5]}));
    assert_eq!(answer(false, json!(crates)), "yes", "crates can be pushed away");
}

#[test]
fn nobody_gets_out_onto_a_wall() {
    // Low enough to jump onto, and too wide to get over: from a car on level ground that is no way out.
    let wall = |x: f32, z: f32, w: f32, l: f32| json!({"kind": "box", "pos": [x, 0.5, z], "size": [w, 1, l]});
    let around =
        [wall(-1.8, 0.0, 1.2, 12.0), wall(1.8, 0.0, 1.2, 12.0), wall(0.0, 3.4, 2.4, 1.8), wall(0.0, -3.6, 2.4, 1.8)];
    let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": around}), 0);
    assert_eq!(out(&mut h, id, 0), "blocked");
}

#[test]
fn people_get_out_under_a_low_ceiling() {
    for ceiling in [1.75f32, 1.85, 1.95, 2.3] {
        let roof = json!({"kind": "box", "pos": [0, ceiling + 0.5, 0], "size": [12, 1, 12]});
        let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": [roof]}), 0);
        assert_eq!(out(&mut h, id, 0), "yes", "{ceiling} m");
        steps(&mut h, 30);
        let me = told(&h, id);
        assert!((me.pos.y - STAND).abs() < 0.05 && !me.ducked, "{ceiling} m: at {}", me.pos);
    }
}

#[test]
fn the_old_message_keeps_to_the_same_rules() {
    let (mut h, ids) = park(4);
    let note = |h: &mut Host, id: u16| {
        said(h);
        h.on_message(id, USE);
        said(h).pop().map(|(to, note)| (to, note["text"].as_str().unwrap().to_string()))
    };
    for (id, seat) in ids[..3].iter().zip(0..) {
        assert_eq!((note(&mut h, *id), place(&h, *id)), (None, Some((0, seat))));
    }
    assert_eq!(note(&mut h, ids[3]), Some((Some(ids[3]), "This car is full".into())));
    hold(&mut h, 40, &[(ids[0], 0.0, -1.0, 0)]);
    for id in &ids[..3] {
        assert_eq!(note(&mut h, *id), Some((Some(*id), "Slow down to get out".into())));
    }
    h.leave(ids[2]);
    h.put(ids[3], told(&h, ids[0]).pos + Vector::new(2.0, -STAND, 0.0));
    assert_eq!(note(&mut h, ids[3]), Some((Some(ids[3]), "Wait until it stops".into())));
    hold(&mut h, 120, &[(ids[0], 0.0, 0.0, JUMP_BIT)]);
    assert_eq!((note(&mut h, ids[0]), place(&h, ids[0])), (None, None));

    let (mut h, id) = seated(json!({"terrain": {"height": 0}, "objects": walls(4)}), 0);
    assert_eq!(note(&mut h, id), Some((Some(id), "No room to get out here".into())));
    assert_eq!(place(&h, id), Some((0, 0)));
}

#[test]
fn only_the_driver_sounds_the_horn_and_not_all_the_time() {
    let (mut h, ids) = park(3);
    let (driver, rider, walker) = (ids[0], ids[1], ids[2]);
    sit(&mut h, driver, 0, 0);
    sit(&mut h, rider, 0, 1);
    said(&mut h);
    let horn = |h: &mut Host, id: u16| {
        h.on_message(id, r#"{"t":"horn"}"#);
        said(h)
    };
    assert!(horn(&mut h, rider).is_empty() && horn(&mut h, walker).is_empty());
    assert_eq!(horn(&mut h, driver), [(None, json!({"t": "horn", "car": 0}))]);
    assert!(horn(&mut h, driver).is_empty(), "again at once");
    let mut heard = 0;
    for _ in 0..180 {
        heard += horn(&mut h, driver).len();
        h.step();
    }
    assert!((5..=10).contains(&heard), "{heard} times in three seconds");
}

#[test]
fn a_page_learns_what_its_host_understands() {
    let mut h = Host::new("{}").unwrap();
    h.join("k", "x", "", "", false);
    assert_eq!(said(&mut h)[0].1["can"], json!(["duck", "seats", "horn"]));
}

#[test]
fn requests_that_make_no_sense_do_nothing() {
    let (mut h, ids) = park(1);
    let me = ids[0];
    said(&mut h);
    for odd in [
        r#"{"t":"sit"}"#,
        r#"{"t":"sit","car":0,"seat":0}"#,
        r#"{"t":"sit","car":"0","seat":0,"request":1}"#,
        r#"{"t":"sit","car":0,"seat":-1,"request":1}"#,
        r#"{"t":"sit","car":0,"seat":256,"request":1}"#,
        r#"{"t":"sit","car":0.5,"seat":0,"request":1}"#,
        r#"{"t":"sit","car":65536,"seat":0,"request":1}"#,
        r#"{"t":"sit","car":0,"seat":0,"request":4294967296}"#,
        r#"{"t":"sit","car":null,"seat":[],"request":{}}"#,
        r#"{"t":"out","car":0}"#,
        r#"{"t":"out","car":[0],"request":1}"#,
        r#"{"t":"horn","car":0}"#,
    ] {
        h.on_message(me, odd);
        h.step();
        assert!(said(&mut h).is_empty() && place(&h, me).is_none(), "{odd}");
    }
    let highest = json!({"t": "sit", "car": 0, "seat": 0, "request": u32::MAX});
    h.on_message(me, &highest.to_string());
    assert_eq!(said(&mut h), [(Some(me), json!({"t": "answer", "request": u32::MAX, "ok": true}))]);
}

#[test]
fn the_page_lists_the_cars_in_reach_and_the_host_agrees() {
    let cars = json!([
        {"kind": "car", "pos": [3.5, 0, 0]}, {"kind": "crate", "pos": [0, 0.5, 6]}, {"kind": "car", "pos": [-2.5, 0, 0]},
        {"kind": "car", "pos": [0, 0, 5]}]);
    let mut l = Link::new(&realm(cars), 2, 0);
    l.host.put(l.id, Vector::ZERO);
    l.run(40, 0.0, 0.0, 0);
    assert_eq!(l.client.cars_near(), [2, 0], "nearest first, and none that is out of reach");
    assert_eq!(sit(&mut l.host, l.id, 3, 0), "far");
    assert_eq!(sit(&mut l.host, l.id, 0, 0), "yes");
    l.run(40, 0.0, 0.0, 0);
    assert!(l.client.cars_near().is_empty(), "sits in one already");
}

#[test]
fn a_page_follows_its_driver_from_seat_to_seat() {
    let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2]}])), 6, 0);
    l.run(40, 0.0, 0.0, 0);
    assert_eq!(sit(&mut l.host, l.id, 0, 0), "yes");
    l.run(40, 0.0, 0.0, 0);
    assert_eq!(l.client.car()[..2], [0.0, 0.0]);
    l.run(12, 0.0, -1.0, 0);
    assert_eq!(sit(&mut l.host, l.id, 0, 1), "yes");
    l.run(40, 0.0, -1.0, DUCK_BIT);
    assert_eq!(l.client.car()[..2], [0.0, 1.0]);
    let at = thing(&mut l.host, 0).translation();
    assert!((l.client.body.pos - at - Vector::Y * STAND).length() < 0.01, "sits beside the car");
    assert!((at - Vector::new(2.0, 0.0, 2.0)).dot(ahead(0.0)) < 1.5, "the car drove on without a driver, to {at}");
}
