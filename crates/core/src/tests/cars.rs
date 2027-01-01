//! Driving, riding along, getting in and getting out.
use super::*;
use crate::car::{ahead, heading_of, knock};
use crate::manifest::Manifest;
use crate::sim::{Body, JUMP_BIT, RADIUS, RUN_BIT, STAND, World};
use rapier3d::parry::query::contact;
use rapier3d::prelude::{Cuboid, Pose};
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
    let near = |x: f32, above: f32| world.car_near(&at(Vector::new(x, STAND + above, 0.0)));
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
    l.run(240, 0.0, 0.0, JUMP_BIT);
    l.host.on_message(l.id, USE);
    assert_eq!(told(&l.host, l.id).car, None, "still sits in it");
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
fn a_car_brakes_as_hard_as_the_pedal_is_pressed() {
    // How much of this speed a car loses in a tenth of a second, times ten. Below zero it goes backwards.
    let loses = |speed: f32, pedal: f32| {
        let mut d = Drive::new(json!({"terrain": {"height": 0, "size": 1000}}));
        d.hold(10, 0.0, 0.0, 0);
        d.body.vel = ahead(0.0) * speed;
        d.hold(6, 0.0, pedal * speed.signum(), 0);
        (speed.abs() - d.body.vel.dot(ahead(0.0)).abs()) * 10.0
    };
    for (speed, pedal) in [4.0, -4.0].into_iter().flat_map(|s| [0.2, 0.5, 0.8, 1.0].map(|p| (s, p))) {
        let (lost, expect) = (loses(speed, pedal), 2.5 + 19.5 * pedal);
        assert!((lost - expect).abs() < 0.2, "{pedal} of the pedal at {speed} m/s: {lost}, not {expect}");
    }
    for speed in [10.0, 20.0, 30.0] {
        let (lightly, not) = (loses(speed, 0.1), loses(speed, 0.0));
        assert!(lightly > not - 0.01, "at {speed} m/s a light touch takes {lightly}, and none takes {not}");
        assert!((loses(speed, 1.0) - 22.0).abs() < 0.1, "{} with all of it, at {speed} m/s", loses(speed, 1.0));
    }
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
fn a_car_rolls_on_along_another_one_that_it_touches() {
    // The other one stands turned or not, a little further on or not, and its side or a corner nearly touches this one.
    let places = [-28.0f32, -9.0, -3.0, 0.0, 3.0, 9.0, 28.0].into_iter().flat_map(|t| [-1.5, 0.0, 1.5].map(|z| (t, z)));
    for (turned, further) in places {
        for (gap, pedal) in [0.005, 0.015, 0.025, 0.035].into_iter().flat_map(|g| [-1.0, 1.0].map(|p| (g, p))) {
            let (s, c) = turned.to_radians().abs().sin_cos();
            let other = json!({"kind": "car", "pos": [1.0 + c + 2.15 * s + gap, 0, further], "rot": [0, turned, 0]});
            let mut d = Drive::new(json!({"terrain": {"height": 0}, "objects": [other]}));
            d.hold(90, 0.0, pedal, 0);
            let place = format!("turned by {turned}, {further} m further on, {gap} m beside it, pedal {pedal}");
            assert!(d.body.pos.z.abs() > 0.5, "{place}: held fast at {}", d.body.pos);
        }
    }
}

/// How deep two cars are in each other, in metres, for the places and the headings of those who drive them.
fn deep(world: &World, [a, b]: &[Body; 2]) -> f32 {
    let solid = |b: &Body| world.car_pose(b.pos, b.heading) * Pose::from_translation(Vector::new(0.0, 0.78, -0.2));
    let shape = Cuboid::new(Vector::new(1.0, 0.4, 2.15));
    contact(&solid(a), &shape, &solid(b), &shape, 0.0).unwrap().map_or(0.0, |c| -c.dist)
}

#[test]
fn two_cars_that_meet_on_the_move_do_not_stay_in_each_other() {
    // They come from so many degrees apart, one of them a little later than the other, and nobody lets go of the gas.
    let ways =
        [30.0f32, 60.0, 90.0, 120.0, 150.0, 180.0].into_iter().flat_map(|a| (-4..=4).map(move |l| (a, l as f32)));
    for (angle, late) in ways {
        let car = json!({"kind": "car", "pos": [0, 0, 0]});
        let file = json!({"terrain": {"height": 0, "size": 400}, "objects": [car, car]});
        let mut world = World::new(Manifest::parse(&file.to_string()).unwrap(), true);
        let mut both = [(0u16, 0.0f32, 30.0f32), (1, angle.to_radians(), 30.0 + late)].map(|(slot, heading, far)| {
            let pos = ahead(heading) * -far + Vector::new(0.0, STAND, 0.0);
            Body { pos, heading, car: Some(slot), grounded: true, ..Default::default() }
        });
        let (mut ticks, mut longest) = (0, 0);
        for _ in 0..60 * 8 {
            for b in &mut both {
                world.step_body(b, &Input::new(0, 0.0, -1.0, 0.0, 0));
            }
            for b in &both {
                let (pose, body) = (world.car_pose(b.pos, b.heading), world.car_body(b.car.unwrap()).unwrap());
                world.physics.bodies[body].set_next_kinematic_position(pose);
            }
            world.physics.step();
            // Both move in the same step, so after it they may be in each other. In the next ones they get out again.
            ticks = if deep(&world, &both) > 0.1 { ticks + 1 } else { 0 };
            longest = longest.max(ticks);
        }
        assert!(longest < 6, "{angle} degrees apart, {late} m later: in each other for {longest} steps");
    }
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
fn the_page_hears_how_a_car_leans() {
    let slope = 0.3f32.atan();
    // Up, across with the hill on the right, down, and across with the hill on the left.
    for (quarter, (pitch, roll)) in [(slope, 0.0), (0.0, slope), (-slope, 0.0), (0.0, -slope)].into_iter().enumerate() {
        let hill = json!({"kind": "ramp", "pos": [0, 3, 0], "size": [20, 6, 20]});
        let turned = quarter as f32 * 90.0;
        let car = json!({"kind": "car", "pos": [0, 3, 0], "rot": [0, turned, 0]});
        let level = json!({"kind": "car", "pos": [30, 0, 0]});
        let m = json!({"terrain": {"height": 0}, "spawn": [2.5, 5, 0], "objects": [hill, car, level]}).to_string();
        let mut l = Link::new(&m, 0, 0);
        l.run(40, 0.0, 0.0, JUMP_BIT);
        l.host.on_message(l.id, USE);
        l.run(40, 0.0, 0.0, JUMP_BIT);
        let told = l.client.car();
        assert_eq!(told.len(), 6, "a quarter turn times {quarter}: {told:?}");
        let off = (told[4] - pitch).abs().max((told[5] - roll).abs());
        assert!(off < 0.02, "a quarter turn times {quarter}: {told:?} instead of {pitch} and {roll}");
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
    // The driver starts again up there, or their connection drops.
    for way in ["respawn", "leave"] {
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

/// A car somewhere in the hills, and its driver, who has an answer for nothing but the brake.
fn in_the_hills(terrain: Value, x: f32, z: f32, turn: f32) -> (Host, u16) {
    let file = json!({"terrain": terrain, "objects": [{"kind": "car", "pos": [0, 0, 0]}]});
    let mut h = Host::new(&file.to_string()).unwrap();
    let id = guest(&mut h, "k", false);
    let there = Vector::new(x, ground_at(&h.world, x, z), z);
    h.put(id, there);
    thing(&mut h, 0).set_position(Pose::from_parts(there, Rotation::from_rotation_y(turn)), true);
    h.on_message(id, &json!({"t": "sit", "car": 0, "seat": 0, "request": 1}).to_string());
    assert_eq!(told(&h, id).car, Some(0));
    (h, id)
}
/// One step at the wheel. Returns how far the wheels are below the ground under the middle of the car.
fn drive(h: &mut Host, id: u16, x: f32, z: f32, buttons: u8) -> f32 {
    let seq = told(h, id).ack + 1;
    h.on_input(id, &write_inputs(&[Input::new(seq, x, z, 0.0, buttons)]));
    h.step();
    let me = told(h, id).pos;
    ground_at(&h.world, me.x, me.z) - (me.y - STAND)
}
/// How high the ground is under the wheels of a car at this place, on average.
fn under_the_wheels(h: &Host, x: f32, z: f32, turn: f32) -> f32 {
    let (f, r) = (ahead(turn) * 1.4, ahead(turn - FRAC_PI_2) * 0.95);
    [f + r, f - r, r - f, -f - r].iter().map(|w| ground_at(&h.world, x + w.x, z + w.z)).sum::<f32>() / 4.0
}
/// Stops, waits until the car has come to rest, and gets out.
fn leaves(h: &mut Host, id: u16) -> bool {
    for t in 0..1200 {
        drive(h, id, 0.0, 0.0, JUMP_BIT);
        let me = told(h, id);
        let along = me.vel.x.hypot(me.vel.z);
        assert!(along > 0.5 || me.vel.y < 3.0, "the hill throws a car that stands up with {} m/s", me.vel.y);
        if t > 60 && me.grounded && along < 0.1 {
            break;
        }
    }
    h.on_message(id, &json!({"t": "out", "car": 0, "request": 2}).to_string());
    told(h, id).car.is_none()
}

#[test]
fn a_car_climbs_steep_hills_and_does_not_sink_into_them() {
    // Slopes like in the snow of the example realm, up to 60 degrees and more.
    let snow = json!({"biome": "snow", "size": 280, "height": 24, "seed": 31, "flat": 20, "water": -100});
    let (mut climbed, mut shut_in) = (0.0f32, vec![]);
    for n in 0..16 {
        let turn = n as f32 * std::f32::consts::TAU / 16.0;
        let (mut h, id) = in_the_hills(snow.clone(), 0.0, 0.0, turn);
        drive(&mut h, id, 0.0, 0.0, 0);
        let steer = (n % 5) as f32 * 0.1 - 0.2;
        // As fast as it goes, every other one. A cliff must not throw it up.
        let boost = (n % 2) as u8 * RUN_BIT;
        let mut before = told(&h, id).pos;
        for t in 0..400 {
            let deep = drive(&mut h, id, steer, -1.0, boost);
            let me = told(&h, id).pos;
            assert!(deep < 0.7, "way {n}, step {t}: {deep} m of the hill are in the car, at {me}");
            assert!(me.y - before.y < 0.51, "way {n}, step {t}: leaps from {before} to {me}");
            climbed = climbed.max((me.y - before.y) / (me.x - before.x).hypot(me.z - before.z).max(0.05));
            before = me;
        }
        if !leaves(&mut h, id) {
            shut_in.push(told(&h, id).pos);
        }
    }
    assert!(climbed > 1.0, "there are no steep hills here: {climbed}");
    assert!(shut_in.is_empty(), "no way out at {shut_in:?}");
}

#[test]
fn a_parked_car_stands_on_a_steep_slope_with_all_its_wheels() {
    let snow = json!({"biome": "snow", "size": 280, "height": 24, "seed": 31, "flat": 20, "water": -100});
    let (h, _) = in_the_hills(snow.clone(), 0.0, 0.0, 0.0);
    let high = |x: f32, z: f32| ground_at(&h.world, x, z);
    let mut slopes: Vec<(f32, f32, f32)> = vec![];
    for (i, k) in (0..160).flat_map(|i| (0..160).map(move |k| (i, k))) {
        let (x, z) = (i as f32 * 1.5 - 120.0, k as f32 * 1.5 - 120.0);
        let uneven = |r: f32| {
            let round = (0..8).map(|n| ahead(n as f32 * FRAC_PI_2 / 2.0) * r).map(|w| high(x + w.x, z + w.z));
            (round.sum::<f32>() / 8.0 - high(x, z)).abs()
        };
        if uneven(1.0) < 0.05 && uneven(1.8) < 0.1 {
            slopes.push(((high(x + 1.0, z) - high(x - 1.0, z)).hypot(high(x, z + 1.0) - high(x, z - 1.0)) / 2.0, x, z));
        }
    }
    // Cars lean no further than about 40 degrees. On a cliff none stands.
    slopes.retain(|slope| slope.0 < 1.0);
    slopes.sort_by(|a, b| b.0.total_cmp(&a.0));
    assert!(slopes[5].0 > 0.9, "there are no steep and even slopes here: {:?}", &slopes[..6]);
    for (steep, x, z) in slopes.into_iter().take(6) {
        for turn in [0.0f32, 0.8, 1.6, 2.4] {
            let (mut h, id) = in_the_hills(snow.clone(), x, z, turn);
            (0..60).for_each(|_| _ = drive(&mut h, id, 0.0, 0.0, JUMP_BIT));
            let me = told(&h, id);
            let above = me.pos.y - STAND - under_the_wheels(&h, me.pos.x, me.pos.z, me.heading);
            assert!(above.abs() < 0.1, "{above} m above a slope of {steep}, at {x}, {z}, turned by {turn}");
        }
    }
}

#[test]
fn a_car_that_is_deep_in_the_ground_comes_up_bit_by_bit() {
    // As when it falls to the foot of a cliff. In one go, everybody in it would be somewhere else at once.
    let mut a = Alone::new(json!({"terrain": {"height": 0}, "objects": [{"kind": "car", "pos": [0, 0, 0]}]}));
    a.body = Body { pos: Vector::new(0.0, STAND - 1.8, 0.0), car: Some(0), ..Default::default() };
    for step in 0..60 {
        let before = a.body.pos.y;
        a.world.step_body(&mut a.body, &Input::new(0, 0.0, 0.0, 0.0, 0));
        let up = a.body.pos.y - before;
        assert!(up < 0.51, "{up} m up in step {step}");
    }
    assert!((a.body.pos.y - STAND).abs() < 0.05, "it ends up at {}", a.body.pos);
}

#[test]
fn on_a_sharp_ridge_a_car_lies_on_its_belly() {
    // The sharpest crests of these dunes: the middle of a car would be deep in them while its wheels hang.
    let dunes = json!({"biome": "desert", "size": 320, "height": 15, "seed": 5, "flat": 26, "water": -100});
    let (h, _) = in_the_hills(dunes.clone(), 0.0, 0.0, 0.0);
    let mut crests: Vec<(f32, f32, f32, f32)> = vec![];
    for (i, k) in (0..180).flat_map(|i| (0..180).map(move |k| (i, k))) {
        let (x, z) = (i as f32 * 1.5 - 135.0, k as f32 * 1.5 - 135.0);
        for turn in [0.0f32, 0.8, 1.6, 2.4] {
            crests.push((ground_at(&h.world, x, z) - under_the_wheels(&h, x, z, turn), x, z, turn));
        }
    }
    crests.sort_by(|a, b| b.0.total_cmp(&a.0));
    assert!(crests[0].0 > 0.6, "there are no sharp crests here: {:?}", crests[0]);
    let mut slid: Vec<f32> = vec![];
    for (sharp, x, z, turn) in crests.into_iter().take(12) {
        let (mut h, id) = in_the_hills(dunes.clone(), x, z, turn);
        let deep = (0..60).map(|_| drive(&mut h, id, 0.0, 0.0, JUMP_BIT)).last().unwrap();
        assert!(deep < 0.35, "{deep} m of a crest of {sharp} m are in the car, at {x}, {z}");
        let me = told(&h, id).pos;
        slid.push((me.x - x).hypot(me.z - z));
        assert!(leaves(&mut h, id), "no way out at {x}, {z}");
    }
    // Without its belly, every one of these crests would push the car out of itself and down one side.
    let stays = slid.iter().filter(|far| **far < 0.1).count();
    assert!(stays > 3, "only {stays} cars stay where they are, the others slide: {slid:.2?}");
}
