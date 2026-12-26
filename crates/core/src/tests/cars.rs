//! Driving, riding along, getting in and getting out.
use super::*;
use crate::car::{ahead, heading_of, knock};
use crate::manifest::Manifest;
use crate::sim::{Body, JUMP_BIT, RADIUS, RUN_BIT, STAND, World};
use rapier3d::prelude::Pose;
use std::f32::consts::FRAC_PI_2;

fn enter(l: &mut Link) {
    l.run(40, 0.0, 0.0, 0);
    l.host.on_message(l.id, USE);
    l.run(40, 0.0, 0.0, 0);
    assert!(l.client.body.car.is_some(), "did not get in");
}

#[test]
fn a_car_drives_fast_and_the_prediction_holds_on_a_bad_connection() {
    let m = json!({"terrain": {"height": 6.0, "flat": 30.0, "size": 600.0}, "objects": [
        {"kind": "car", "pos": [2, 0, 2]},
        {"kind": "ramp", "pos": [2, 0.75, -40], "size": [6, 1.5, 10]}]})
    .to_string();
    let mut l = Link::new(&m, 6, 10);
    enter(&mut l);
    let from = l.pos();
    let before = l.client.corrections;
    let mut highest = 0.0f32;
    for _ in 0..240 {
        l.run(1, 0.0, -1.0, 0);
        highest = highest.max(l.client.body.pos.y - from[1]);
    }
    let gone = from[2] - l.pos()[2];
    assert!((40.0..110.0).contains(&gone), "drove {gone} m in 4 s");
    assert!(highest > 1.3, "the ramp did nothing: {highest}");
    l.run(200, 0.6, -1.0, 0);
    let fixes = l.client.corrections - before;
    assert!(fixes < 40, "{fixes} corrections");
    // Stops, and stands on the ground.
    l.run(240, 0.0, 0.0, 1);
    assert!(l.client.body.vel.length() < 1.0, "{:?}", l.client.body.vel);
}

#[test]
fn you_get_into_the_nearest_car_and_only_from_beside_it() {
    let two = realm(json!([{"kind": "car", "pos": [0, 0, 0]}, {"kind": "car", "pos": [5, 0, 0]}]));
    let world = World::new(Manifest::parse(&two).unwrap(), true);
    let near = |x: f32, above: f32| world.car_near(Vector::new(x, STAND + above, 0.0));
    assert_eq!((near(1.8, 0.0), near(3.2, 0.0)), (Some(0), Some(1)), "between the two");
    assert_eq!(near(-4.5, 0.0), None, "too far away");
    assert_eq!(near(0.0, 4.0), None, "from the floor above");
}

#[test]
fn a_car_keeps_its_direction_when_you_get_in_and_when_you_get_out() {
    // It points to the left, so that is where it goes.
    let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2], "rot": [0, 90, 0]}])), 0, 0);
    enter(&mut l);
    let from = l.pos();
    l.run(120, 0.0, -1.0, 0);
    let to = l.pos();
    assert!(to[0] < from[0] - 10.0 && (to[2] - from[2]).abs() < 0.5, "drove from {from:?} to {to:?}");
    l.host.on_message(l.id, USE);
    let left = heading_of(thing(&mut l.host, 0).rotation());
    assert!((left - FRAC_PI_2).abs() < 0.01, "turned to {left} when its driver got out");
}

#[test]
fn cars_stop_at_walls_and_doors_open_on_the_free_side() {
    let m = realm(json!([
        {"kind": "car", "pos": [2, 0, 2]},
        {"kind": "box", "pos": [0, 2, -30], "size": [40, 4, 1]},
        {"kind": "box", "pos": [0.4, 2, -20], "size": [0.4, 4, 30]}]));
    let mut l = Link::new(&m, 0, 0);
    enter(&mut l);
    l.run(400, 0.0, -1.0, 2);
    let p = l.pos();
    assert!(p[2] > -30.0 && p[2] < -20.0, "{p:?}");
    assert!(l.client.car()[3] < 1.0, "{} m/s on the dashboard of a car that stands", l.client.car()[3]);
    l.host.on_message(l.id, USE);
    l.run(60, 0.0, 0.0, 0);
    let p = l.pos();
    assert!(l.client.body.car.is_none());
    assert!(p[0] > 2.5, "got out on the wall side: {p:?}");
}

#[test]
fn a_car_stops_at_another_car_and_knocks_a_crate_aside() {
    // Where it is after four seconds with this in its way, and where that is by then.
    let drive = |thing_ahead: Value| {
        let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2]}, thing_ahead])), 0, 0);
        enter(&mut l);
        l.run(240, 0.0, -1.0, 0);
        (l.pos()[2], thing(&mut l.host, 1).translation())
    };
    let (z, _) = drive(json!({"kind": "car", "pos": [2, 0, -30]}));
    assert!((-27.0..-24.0).contains(&z), "stopped at {z}, the other car stands at -30");
    let (free, _) = drive(json!({"kind": "crate", "pos": [20, 0.5, -30]}));
    let (z, crate_) = drive(json!({"kind": "crate", "pos": [2, 0.5, -30]}));
    assert!(free < -50.0 && (z - free).abs() < 1.0, "at {z} with a crate in its way, at {free} without");
    assert!((crate_ - Vector::new(2.0, 0.5, -30.0)).length() > 1.0, "drove right through the crate");
}

#[test]
fn one_drives_and_friends_ride_along() {
    let mut h = Host::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2]}]))).unwrap();
    let ids: Vec<u16> = (0..4).map(|i| h.join(&format!("k{i}"), "x", "", "", false).unwrap()).collect();
    let mut seq = 0;
    let mut go = |h: &mut Host, n: u32, z: f32| {
        for _ in 0..n {
            seq += 1;
            for id in &ids {
                h.on_input(*id, &write_inputs(&[Input::new(seq, 0.0, z, 0.0, 0)]))
            }
            h.step();
        }
    };
    go(&mut h, 40, 0.0);
    for id in &ids {
        h.on_message(*id, USE)
    }
    assert!(h.drain().iter().any(|o| o.json.contains("full")), "a fourth person fits in three seats");
    let seats: Vec<_> = ids.iter().map(|id| told(&h, *id)).map(|now| (now.car, now.seat)).collect();
    assert_eq!(seats, [(Some(0), 0), (Some(0), 1), (Some(0), 2), (None, 0)]);
    go(&mut h, 120, -1.0);
    let z = |h: &Host, id: u16| told(h, id).pos.z;
    let (driver, rider, walker) = (z(&h, ids[0]), z(&h, ids[1]), z(&h, ids[3]));
    assert!(driver < -8.0 && (driver - rider).abs() < 1.0, "driver {driver} rider {rider}");
    assert!(walker > driver + 3.0, "{walker}");
    // The driver leaves the game; the car stays and can be taken again.
    h.leave(ids[0]);
    go(&mut h, 10, 0.0);
    assert!((z(&h, ids[1]) - rider).abs() < 2.0);
    // Everyone walks off (here: leaves), and after a minute it is back home.
    h.leave(ids[1]);
    h.leave(ids[2]);
    h.on_message(ids[3], r#"{"t":"respawn"}"#);
    thing(&mut h, 0).set_translation(Vector::new(0.0, 0.0, -60.0), true);
    go(&mut h, 60 * 62, 0.0);
    let at = thing(&mut h, 0).translation();
    assert!((at.z - 2.0).abs() < 0.1, "{at:?}");
}

#[test]
fn a_car_left_behind_goes_home_but_never_from_under_your_eyes() {
    let mut h = Host::new(&realm(json!([{"kind": "car", "pos": [0, 0, 40], "rot": [0, 90, 0]}]))).unwrap();
    let id = guest(&mut h, "k", false);
    let there = Vector::new(60.0, 0.0, -60.0);
    thing(&mut h, 0).set_position(Pose::from_translation(there), true);
    let is_there = |h: &mut Host| (thing(h, 0).translation() - there).length() < 0.1;
    h.put(id, there + Vector::X * 10.0);
    steps(&mut h, 60 * 70);
    assert!(is_there(&mut h), "gone, while somebody stood ten metres away");
    h.put(id, there - Vector::X * 60.0);
    steps(&mut h, 60 * 50);
    assert!(is_there(&mut h), "gone in less than a minute");
    steps(&mut h, 60 * 12);
    let now = *thing(&mut h, 0).position();
    assert!((now.translation - Vector::new(0.0, 0.0, 40.0)).length() < 0.1, "still at {}", now.translation);
    assert!((heading_of(&now.rotation) - FRAC_PI_2).abs() < 0.01, "faces another way than it was parked");
}

/// A car somebody sits in, without host or network.
struct Drive {
    world: World,
    body: Body,
}
impl Drive {
    fn new(mut file: Value) -> Self {
        let mut objects = vec![json!({"kind": "car", "pos": [0, 0, 0]})];
        objects.extend(file["objects"].as_array().cloned().unwrap_or_default());
        file["objects"] = objects.into();
        let world = World::new(Manifest::parse(&file.to_string()).unwrap(), true);
        let body = Body { pos: Vector::new(0.0, STAND, 0.0), car: Some(0), grounded: true, ..Default::default() };
        Self { world, body }
    }
    fn hold(&mut self, ticks: u32, x: f32, z: f32, buttons: u8) {
        for _ in 0..ticks {
            self.world.step_body(&mut self.body, &Input::new(0, x, z, 0.0, buttons));
        }
    }
}

#[test]
fn boost_is_faster_reverse_is_slow_and_water_is_slower_still() {
    let speed = |water, z, buttons| {
        let mut d = Drive::new(json!({"terrain": {"height": 0, "size": 1000, "water": water}}));
        d.hold(600, 0.0, z, buttons);
        d.body.vel.length()
    };
    let (normal, boost, back, wet) =
        (speed(-100, -1.0, 0), speed(-100, -1.0, RUN_BIT), speed(-100, 1.0, 0), speed(1, -1.0, RUN_BIT));
    assert!((20.0..25.0).contains(&normal), "{normal} m/s");
    assert!(boost > normal + 6.0, "boost {boost} m/s, without {normal}");
    assert!((5.0..9.0).contains(&back), "{back} m/s in reverse");
    assert!((2.0..5.0).contains(&wet), "{wet} m/s through water");
}

#[test]
fn a_car_turns_where_you_steer_and_only_while_it_rolls() {
    let mut d = Drive::new(json!({"terrain": {"height": 0}}));
    d.hold(60, 1.0, 0.0, 0);
    assert_eq!(d.body.heading, 0.0, "turned on the spot");
    d.hold(60, 1.0, -1.0, 0);
    assert!(d.body.heading < -0.3 && d.body.pos.x > 0.5, "right is on the right: {:?}", d.body);
    let mut back = Drive::new(json!({"terrain": {"height": 0}}));
    back.hold(60, 1.0, 1.0, 0);
    assert!(back.body.heading > 0.1, "backing up swings the nose the other way: {:?}", back.body);
}

#[test]
fn brakes_stop_a_car_sooner_than_letting_go_and_the_hand_brake_makes_it_slide() {
    let at_speed = || {
        let mut d = Drive::new(json!({"terrain": {"height": 0, "size": 1000}}));
        d.hold(180, 0.0, -1.0, 0);
        d
    };
    let rolls = |z| {
        let mut d = at_speed();
        let from = d.body.pos.z;
        let stops = (0..1200).any(|_| {
            d.hold(1, 0.0, z, 0);
            d.body.vel.z > -0.5
        });
        assert!(stops, "still rolling after twenty seconds");
        from - d.body.pos.z
    };
    assert!(rolls(1.0) < rolls(0.0) * 0.7, "{} m on the brakes, {} m without", rolls(1.0), rolls(0.0));

    // How far the car moves past the way it points, one second into a bend.
    let slides = |buttons| {
        let mut d = at_speed();
        d.hold(60, 1.0, 0.0, buttons);
        d.body.vel.cross(ahead(d.body.heading)).y.abs()
    };
    assert!(slides(JUMP_BIT) > slides(0) * 2.0, "{} m/s with the hand brake, {} without", slides(JUMP_BIT), slides(0));
}

#[test]
fn a_car_gets_away_from_a_wall_beside_it_without_swinging_its_tail_into_it() {
    // The wall stands ten centimetres to the right, and they steer to the left.
    let wall = json!({"kind": "box", "pos": [6.1, 2, 0], "size": [10, 4, 100]});
    let mut d = Drive::new(json!({"terrain": {"height": 0}, "objects": [wall]}));
    let mut deepest = f32::MIN;
    for _ in 0..120 {
        d.hold(1, -1.0, -1.0, 0);
        let (forward, right) = (ahead(d.body.heading), ahead(d.body.heading - FRAC_PI_2));
        let corner = d.body.pos + right - forward * 1.95;
        deepest = deepest.max(corner.x - 1.1);
    }
    assert!(deepest < 0.05 && d.body.pos.x < -5.0, "{deepest} m inside the wall, now at {}", d.body.pos);
}

#[test]
fn a_car_can_steer_away_from_what_somebody_built_into_its_nose() {
    let post = json!({"kind": "box", "pos": [0.5, 2, -2.2], "size": [0.4, 4, 0.4]});
    let mut d = Drive::new(json!({"terrain": {"height": 0}, "objects": [post]}));
    d.hold(240, -1.0, -1.0, 0);
    assert!(d.body.pos.x.hypot(d.body.pos.z) > 5.0, "still stuck: {:?}", d.body);
}

#[test]
fn a_car_leans_with_the_ground_and_is_level_in_the_air() {
    // A slope that rises three metres in ten, towards -Z.
    let slope = json!({"kind": "ramp", "pos": [0, 1.5, -20], "size": [10, 3, 10]});
    let world = World::new(Manifest::parse(&realm(json!([slope]))).unwrap(), true);
    for quarter in 0..4 {
        let heading = quarter as f32 * FRAC_PI_2;
        let up = |above: f32| {
            let middle = Vector::new(0.0, 1.5 + STAND + above, -20.0);
            world.car_pose(middle, heading).rotation * Vector::Y
        };
        let off = |way: Vector, above: f32| up(above).angle_between(way).to_degrees();
        assert!(off(Vector::new(0.0, 10.0, 3.0), 0.0) < 1.0, "a quarter turn times {quarter}: roof to {}", up(0.0));
        assert!(off(Vector::Y, 2.0) < 0.1, "in the air: roof to {}", up(2.0));
    }
}

#[test]
fn a_car_that_falls_out_of_the_realm_is_back_at_the_start_with_its_driver() {
    let mut d = Drive::new(json!({"terrain": {"height": 0}}));
    // Below the ground there is nothing to land on.
    d.body.pos = Vector::new(40.0, -5.0, 40.0);
    let mut fastest = 0.0f32;
    let back = (0..600).any(|_| {
        d.hold(1, 0.0, 0.0, 0);
        fastest = fastest.max(-d.body.vel.y);
        d.body.pos.y > 0.0
    });
    let b = d.body;
    assert!(back && b.car == Some(0) && b.pos.x.hypot(b.pos.z) < 2.5, "{b:?}");
    assert!((40.0..45.1).contains(&fastest), "fell at {fastest} m/s");
}

#[test]
fn people_get_out_where_there_is_room_and_at_worst_through_the_roof() {
    let wall = |x: f32, z: f32, w: f32, l: f32| json!({"kind": "box", "pos": [x, 1, z], "size": [w, 2, l]});
    // Thin walls right beside the car: nobody gets out through them. Or walls a
    // little further away: nobody fits in between.
    for (side, ends, thick) in [(1.1, 2.4, 0.1), (1.95, 3.35, 0.3)] {
        let walls = [
            wall(-side, 0.0, thick, 9.0),
            wall(side, 0.0, thick, 9.0),
            wall(0.0, ends, 5.0, thick),
            wall(0.0, -ends, 5.0, thick),
        ];
        let out = |shut: usize| {
            let d = Drive::new(json!({"terrain": {"height": 0}, "objects": &walls[..shut]}));
            let mut b = d.body;
            d.world.leave_car(&mut b);
            assert!(b.car.is_none());
            b.pos - d.body.pos
        };
        assert!(out(0).x < -1.0, "left, where the driver sits, and not {}", out(0));
        assert!(out(1).x > 1.0, "right, and not {}", out(1));
        assert!(out(2).z > 2.0, "behind, and not {}", out(2));
        assert!(out(3).z < -2.0, "in front, and not {}", out(3));
        assert!(out(4).y > 1.0 && out(4).x.hypot(out(4).z) < 0.1, "through the roof, and not {}", out(4));
    }
}

#[test]
fn a_car_left_in_mid_air_comes_down_on_its_wheels_and_is_free_to_take() {
    // To the left, straight along a line of the ground's grid, where a ray can slip through.
    let file = realm(json!([
        {"kind": "car", "pos": [2, 0, 10], "rot": [0, 90, 0]},
        {"kind": "ramp", "pos": [-40, 0.75, 10], "size": [6, 1.5, 10], "rot": [0, 90, 0]}]));
    // The driver gets out up there, starts again, or their connection drops.
    for way in ["use", "respawn", "leave"] {
        let mut l = Link::new(&file, 0, 0);
        l.host.put(l.id, Vector::new(2.0, 0.0, 8.3));
        enter(&mut l);
        let flies = (0..600).any(|_| {
            l.run(1, 0.0, -1.0, 0);
            // Past the end of the ramp, with nothing but air below.
            l.pos()[0] < -48.0 && l.pos()[1] > STAND + 0.5
        });
        assert!(flies, "the ramp did nothing");
        if way == "leave" {
            l.host.leave(l.id)
        } else {
            l.host.on_message(l.id, &json!({"t": way}).to_string())
        }
        l.host.step();
        let (at, turned) = (thing(&mut l.host, 0).translation(), heading_of(thing(&mut l.host, 0).rotation()));
        assert!(at.y.abs() < 0.05, "{way}: the car hangs in the air at {at}");
        assert!((turned - FRAC_PI_2).abs() < 0.01, "{way}: turned to {turned} on its way down");
        let next = guest(&mut l.host, "next", false);
        l.host.put(next, at + Vector::new(0.0, 0.0, 1.7));
        l.host.on_message(next, USE);
        let now = told(&l.host, next);
        assert_eq!((now.car, now.seat), (Some(0), 0), "{way}: nobody can drive it any more");
    }
}

#[test]
fn whoever_sits_in_a_car_that_is_taken_away_stands_on_the_ground_again() {
    let mut l = Link::new(&realm(json!([])), 2, 0);
    l.host.put(l.id, Vector::new(6.0, 0.0, 0.0));
    l.run(40, 0.0, 0.0, 0);
    l.host.on_message(l.id, r#"{"t":"place","obj":{"id":"mine","kind":"car","pos":[7.5,0,0]}}"#);
    let (_, added) = said(&mut l.host).pop().unwrap();
    l.client.add(serde_json::from_value(added["obj"].clone()).unwrap());
    enter(&mut l);
    let friend = guest(&mut l.host, "b", false);
    l.host.put(friend, Vector::new(9.0, 0.0, 0.0));
    l.host.on_message(friend, USE);
    let there = told(&l.host, friend);
    assert_eq!((there.car, there.seat), (Some(0), 1), "did not get in");
    l.host.on_message(l.id, r#"{"t":"remove","id":"mine"}"#);
    for id in [l.id, friend] {
        let now = told(&l.host, id);
        assert!(now.car.is_none() && (now.pos - there.pos).length() > 1.0, "still sits where the car was: {}", now.pos);
    }
    l.client.remove("mine");
    l.client.step(0.0, 0.0, 0.0, 0);
    assert!(l.client.car().is_empty(), "the page still thinks that you drive");
    l.run(60, 0.0, 0.0, 0);
    let b = l.client.body;
    assert!(b.car.is_none() && b.grounded && (b.pos.y - STAND).abs() < 0.1, "{b:?}");
    assert!((told(&l.host, l.id).pos - b.pos).length() < 0.01);
}

#[test]
fn a_car_that_rolls_slowly_pushes_people_along_and_does_not_drive_through_them() {
    for gas in [0.12, 0.2, 0.3] {
        let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2]}])), 2, 0);
        let other = guest(&mut l.host, "b", false);
        enter(&mut l);
        l.host.put(other, Vector::new(2.3, 0.0, -3.0));
        let mut deepest = 0.0f32;
        for seq in 2..300 {
            // They walk against it with all their strength.
            l.host.on_input(other, &write_inputs(&[Input::new(seq, 0.0, 1.0, 0.0, 0)]));
            l.run(1, 0.0, -gas, 0);
            // The solid part of a car is 2 m wide, 4.3 m long, and ends 1.14 m above the ground.
            let off = told(&l.host, other).pos - Vector::from(l.pos());
            let inside = [1.0 + RADIUS - off.x.abs(), 2.15 + RADIUS - (off.z + 0.2).abs(), 1.14 - off.y];
            deepest = deepest.max(inside.into_iter().fold(f32::MAX, f32::min));
        }
        assert!(deepest < 0.5, "{deepest} m inside a car that starts gently ({gas})");
    }
}

#[test]
fn whoever_stands_in_front_of_a_fast_driver_is_thrown_aside() {
    let mut l = Link::new(&realm(json!([{"kind": "car", "pos": [2, 0, 2]}])), 0, 0);
    let other = guest(&mut l.host, "b", false);
    enter(&mut l);
    l.host.put(other, Vector::new(2.3, 0.0, -30.0));
    let mut fastest = 0.0f32;
    for _ in 0..200 {
        l.run(1, 0.0, -1.0, 0);
        fastest = fastest.max(told(&l.host, other).vel.length());
    }
    assert!(l.pos()[2] < -35.0 && fastest > 8.0, "at {:?}, and they went at {fastest} m/s at most", l.pos());
}

#[test]
fn a_moving_car_throws_people_aside_and_a_slow_one_does_not() {
    // The car stands at the origin and drives towards -Z.
    let hit = |x: f32, z: f32, speed: f32| {
        let mut b = Body { pos: Vector::new(x, STAND, z), grounded: true, ..Default::default() };
        knock(&mut b, Vector::new(0.0, STAND, 0.0), 0.0, ahead(0.0) * speed);
        b.vel
    };
    let (right, left) = (hit(0.5, -2.0, 10.0), hit(-0.5, -2.0, 10.0));
    assert!(right.x > 3.0 && right.y > 3.0 && right.z < -5.0, "{right}");
    assert!(left.x < -3.0, "{left}");
    for (x, z, speed, why) in [
        (0.5, -2.0, 2.0, "slow"),
        (2.0, -2.0, 10.0, "beside"),
        (0.5, -4.0, 10.0, "too far"),
        (0.5, 2.0, 10.0, "behind"),
    ] {
        assert_eq!(hit(x, z, speed), Vector::ZERO, "{why}");
    }
}
