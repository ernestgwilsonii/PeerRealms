//! How people move on their own feet, and the ground they do it on.
use super::*;
use crate::car::ahead;
use crate::manifest::{Manifest, Object, Terrain};
use crate::sim::{Body, DT, DUCK_BIT, Emote, Figure, GAP, JUMP_BIT, RADIUS, RUN_BIT, STAND, World, height_at};
use rapier3d::prelude::QueryFilter;
use std::f32::consts::{FRAC_PI_2, PI};

#[test]
fn walks_forward_at_walking_speed_and_stays_on_the_ground() {
    let mut l = Link::new(&realm(json!([])), 0, 0);
    l.run(60, 0.0, 0.0, 0);
    let a = l.pos();
    l.run(120, 0.0, -1.0, 0);
    let b = l.pos();
    assert!((a[2] - b[2] - 10.0).abs() < 1.0, "moved {} m in 2 s", a[2] - b[2]);
    assert!((b[1] - a[1]).abs() < 0.05, "{a:?} {b:?}");
}

#[test]
fn jump_bounce_and_wall() {
    let mut l = Link::new(
        &realm(json!([
        {"kind": "bounce", "pos": [0, 0.15, -6]}, {"kind": "box", "pos": [0, 5, -20], "size": [40, 10, 1]}])),
        0,
        0,
    );
    l.run(60, 0.0, 0.0, 0);
    let ground = l.pos()[1];
    l.run(15, 0.0, 0.0, 1);
    assert!(l.pos()[1] > ground + 0.8, "jump height {}", l.pos()[1] - ground);
    l.run(60, 0.0, 0.0, 0);
    let mut top = 0.0f32;
    for _ in 0..120 {
        l.run(1, 0.0, -1.0, 0);
        top = top.max(l.pos()[1]);
    }
    assert!(top > ground + 4.0, "bounce pad reached {}", top - ground);
    l.run(400, 0.0, -1.0, 2);
    assert!(l.pos()[2] > -19.5, "went through the wall: {:?}", l.pos());
}

#[test]
fn climbs_ramps_and_steps() {
    // Two metres up a ramp, and then a step of twenty centimetres.
    let mut l = Link::new(
        &realm(json!([
        {"kind": "ramp", "pos": [0, 1, -6], "size": [4, 2, 5]}, {"kind": "box", "pos": [0, 1, -10.5], "size": [4, 2, 4]},
        {"kind": "box", "pos": [0, 1.1, -17.5], "size": [4, 2.2, 10]}])),
        0,
        0,
    );
    l.run(170, 0.0, -1.0, 0);
    assert!((l.pos()[1] - 2.0 - STAND).abs() < 0.1, "should be up the ramp: {:?}", l.pos());
    l.run(60, 0.0, -1.0, RUN_BIT);
    assert!((l.pos()[1] - 2.2 - STAND).abs() < 0.1, "should be up the step: {:?}", l.pos());
}

#[test]
fn players_push_crates_and_everyone_sees_it() {
    // The small one is no higher than a step, but nobody walks up a crate that gives way.
    for size in [1.0, 0.4] {
        let crate_ = json!({"kind": "crate", "pos": [0, size / 2.0, -4], "size": [size, size, size]});
        let mut l = Link::new(&realm(json!([crate_])), 3, 0);
        l.run(60, 0.0, 0.0, 0);
        let (ground, mut top) = (l.pos()[1], 0.0f32);
        for _ in 0..200 {
            l.run(1, 0.0, -1.0, 0);
            top = top.max(told(&l.host, l.id).pos.y - ground);
        }
        let v = view(&l.client, l.now());
        assert_eq!((v.people.len(), v.things.len()), (0, 1), "one moving thing");
        let (_, at, _) = v.things[0];
        let moved = at.x.hypot(at.z + 4.0);
        assert!(moved > 1.0 && top < 0.1, "a crate of {size} m moved {moved} m, and they went {top} m up");
    }
}

#[test]
fn standing_on_a_hill_does_not_creep() {
    let m = json!({"terrain": {"height": 12.0, "flat": 2.0}, "spawn": [18.7, 2, -71]}).to_string();
    let mut l = Link::new(&m, 0, 0);
    l.run(120, 0.0, 0.0, 0);
    let a = l.pos();
    l.run(300, 0.0, 0.0, 0);
    let b = l.pos();
    let d = a.iter().zip(b).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
    assert!(d < 0.001, "crept {d} m: {a:?} -> {b:?}");
}

#[test]
fn nobody_leaves_the_edge_of_the_realm() {
    let m = json!({"name": "t", "terrain": {"height": 0.0, "size": 60.0}, "objects": []}).to_string();
    for (x, z) in [(0.0, -1.0), (0.0, 1.0), (1.0, 0.0), (-1.0, 0.0)] {
        let mut l = Link::new(&m, 3, 0);
        l.run(60 * 12, x, z, 0);
        let p = l.pos();
        assert!(p[1] > 0.5 && p[0].abs().max(p[2].abs()) < 30.0, "{p:?}");
        assert!(p[0].abs().max(p[2].abs()) > 27.0, "{p:?}");
    }
}

#[test]
fn running_is_faster_but_going_slantwise_is_not() {
    let metres_in_a_second = |way, buttons| {
        let mut a = Alone::new(json!({"terrain": {"height": 0}}));
        a.hold(90, way, 0.0, buttons);
        a.hold(60, way, 0.0, buttons).length()
    };
    for (way, buttons, expect) in
        [(FORWARD, 0, 5.0), (FORWARD, RUN_BIT, 9.0), ((1.0, -1.0), 0, 5.0), ((0.5, 0.0), 0, 2.5), (STILL, RUN_BIT, 0.0)]
    {
        let went = metres_in_a_second(way, buttons);
        assert!(
            (went - expect).abs() <= expect * 0.1,
            "{way:?} with buttons {buttons}: {went} m in a second, not {expect}"
        );
    }
}

#[test]
fn slantwise_is_no_slower_than_straight_on() {
    // A direction arrives as two small whole numbers. Cut off instead of rounded, they cost one step in a hundred.
    let metres = |way| {
        let mut a = Alone::new(json!({"terrain": {"height": 0}}));
        a.hold(90, way, 0.0, 0);
        a.hold(60, way, 0.0, 0).length()
    };
    let half = 0.5f32.sqrt();
    let (straight, slantwise) = (metres(FORWARD), metres((half, -half)));
    assert!((slantwise / straight - 1.0).abs() < 0.005, "{slantwise} m in a second, straight on {straight} m");
}

/// Straight on, slantwise, with the stick pushed halfway, and running.
const WAYS: [((f32, f32), u8); 4] = [(FORWARD, 0), ((0.5, -0.87), 0), ((0.0, -0.5), 0), (FORWARD, RUN_BIT)];

#[test]
fn people_get_up_a_step_but_not_onto_a_table() {
    for (way, buttons) in WAYS {
        // How it goes depends on where exactly the foot meets the edge, so they start in ten places: first so near
        // that they have no run-up at all, then farther and farther away.
        let climbed = |kind: &str, height: f32| {
            let got_up = |place: &i32| {
                let edge = -RADIUS - GAP - 0.01 - *place as f32 * 0.13;
                let step = json!({"kind": kind, "pos": [0, height / 2.0, edge - 5.0], "size": [10, height, 10]});
                Alone::among(json!([step])).highest(100, way, buttons) > height - 0.05
            };
            (0..10).filter(got_up).count()
        };
        for kind in ["box", "cylinder"] {
            for height in [0.1, 0.2, 0.35, 0.5] {
                let count = climbed(kind, height);
                assert_eq!(count, 10, "{way:?}, buttons {buttons}: a {kind} of {height} m stops people");
            }
            assert_eq!(climbed(kind, 0.6), 0, "{way:?}, buttons {buttons}: nobody needs to jump on a {kind}");
        }
    }
}

#[test]
fn a_line_painted_on_the_floor_stops_nobody() {
    // As people write it: two centimetres high. 100 ms each way.
    let line = json!({"kind": "box", "pos": [0, 0.01, -5], "size": [40, 0.02, 0.08]});
    for (x, z, buttons) in
        [(0.0, -1.0, 0), (0.0, -1.0, RUN_BIT), (0.0, -0.3, 0), (0.0, -0.15, 0), (0.7, -0.7, 0), (0.0, -1.0, DUCK_BIT)]
    {
        let mut l = Link::new(&realm(json!([line])), 6, 0);
        l.run(60, 0.0, 0.0, 0);
        let (from, before) = (l.pos(), l.client.corrections);
        let speed = if buttons == DUCK_BIT { 2.5 } else { 5.0 } * -z;
        l.run(((from[2] + 6.0) / speed * 60.0) as u32 + 30, x, z, buttons);
        assert!(l.pos()[2] < -5.9, "{x}, {z}, buttons {buttons}: stopped at {:?}", l.pos());
        assert_eq!(l.client.corrections, before, "{x}, {z}, buttons {buttons}: the host saw it otherwise");
    }
}

#[test]
fn a_low_edge_stops_nobody_however_they_walk() {
    // How far they push the stick, how many degrees to the side they go, and what they hold.
    let gaits = [
        (1.0, 0.0f32, 0),
        (1.0, 45.0, 0),
        (1.0, 70.0, RUN_BIT),
        (0.3, 0.0, 0),
        (0.15, 0.0, 0),
        (0.15, 45.0, 0),
        (0.2, 70.0, 0),
        (1.0, 45.0, DUCK_BIT),
        (0.4, 70.0, DUCK_BIT),
    ];
    for (top, long) in [0.005, 0.02, 0.04, 0.1, 0.3, 0.5].into_iter().flat_map(|top| [(top, 0.08), (top, 4.0)]) {
        // A line, or a platform. It goes down into the ground: only this much of it looks out.
        let edge = json!({"kind": "box", "pos": [0, top - 0.5, -1.0 - long / 2.0], "size": [40, 1, long]});
        let start = Alone::among(json!([edge]));
        let mut a = Alone { body: start.body, world: start.world };
        for (push, degrees, buttons) in gaits {
            a.body = start.body;
            let (s, c) = degrees.to_radians().sin_cos();
            let speed = if buttons == DUCK_BIT { 2.5 } else { 5.0 } * push * c;
            // On level ground they would be there half a second earlier.
            a.hold((1.7 / speed * 60.0) as u32 + 30, (push * s, -push * c), 0.0, buttons);
            let at = a.body.pos;
            assert!(at.z < -1.6, "{top} m high, {long} m long, pushed {push}, {degrees} degrees, {buttons}: at {at}");
        }
    }
}

#[test]
fn a_floor_full_of_lines_slows_nobody_down() {
    let tilt = 10.0f32.to_radians();
    // Somewhere on a plain that rises towards -Z, or on a level one, so far above it.
    let on = |tilt: f32, x: f32, z: f32, up: f32| {
        [x, 5.0 - z * tilt.sin() + up * tilt.cos(), z * tilt.cos() + up * tilt.sin()]
    };
    let floor = |tilt: f32, lines: &[Value]| {
        let turn = tilt.to_degrees();
        let mut all =
            vec![json!({"kind": "box", "pos": on(tilt, 0.0, 0.0, -0.5), "size": [40, 1, 40], "rot": [turn, 0, 0]})];
        all.extend_from_slice(lines);
        json!(all)
    };
    // One every metre, two centimetres high: across the way, and along it as well.
    let across = |tilt: f32| {
        (-9..9).map(move |i| json!({"kind": "box", "pos": on(tilt, 0.0, i as f32, -0.03), "size": [40, 0.1, 0.08], "rot": [tilt.to_degrees(), 0, 0]}))
    };
    let along = (-9..9).map(|i| json!({"kind": "box", "pos": on(0.0, i as f32, 0.0, -0.03), "size": [0.08, 0.1, 40]}));
    let wall = json!({"kind": "box", "pos": [1.0, 7, 0], "size": [1, 4, 40]});
    let crossing: Vec<Value> = across(0.0).chain(along).collect();
    let by_the_wall: Vec<Value> = across(0.0).chain([wall.clone()]).collect();
    let uphill: Vec<Value> = across(tilt).collect();
    for (name, tilt, lines, plain) in [
        ("crossing lines", 0.0, crossing, vec![]),
        ("lines that end at a wall", 0.0, by_the_wall, vec![wall]),
        ("lines on a slope", tilt, uphill, vec![]),
    ] {
        for (way, buttons) in
            [(FORWARD, 0), ((0.5, -0.5), 0), ((0.0, -0.3), 0), (FORWARD, RUN_BIT), (FORWARD, DUCK_BIT)]
        {
            let metres = |lines: &[Value]| {
                let mut a = Alone::new(
                    json!({"terrain": {"height": 0}, "spawn": [0, 5.1 + STAND, 0], "objects": floor(tilt, lines)}),
                );
                a.hold(30, STILL, 0.0, 0);
                assert!(a.body.grounded, "{name}: {:?}", a.body);
                -a.hold(60, way, 0.0, buttons).z
            };
            let (with, without) = (metres(&lines), metres(&plain));
            assert!(with > without * 0.9, "{name}, {way:?}, {buttons}: {with} m in a second, without them {without} m");
        }
    }
}

#[test]
fn whoever_goes_up_a_step_keeps_their_feet_on_it() {
    // They do not shoot up to its full height as soon as they touch it.
    for (high, (way, buttons)) in [0.1, 0.2, 0.3, 0.5].into_iter().flat_map(|high| WAYS.map(|w| (high, w))) {
        let mut a = Alone::among(json!([{"kind": "box", "pos": [0, high / 2.0, -21], "size": [40, high, 40]}]));
        for _ in 0..200 {
            a.hold(1, way, 0.0, buttons);
            let solid = a.world.physics.query_pipeline_with_filter(QueryFilter::default().exclude_sensors());
            let air = Figure::new(false).room(&solid, a.body.pos, -Vector::Y, 1.0, 0.0);
            assert!(air < 0.07, "{high} m high, {way:?}: {air} m of air below them at {}", a.body.pos);
        }
        assert!((a.body.pos.y - STAND - high).abs() < 0.05, "{high} m high, {way:?}: ends at {}", a.body.pos);
    }
}

#[test]
fn whoever_creeps_off_an_edge_only_goes_down() {
    for (high, place) in [0.1, 0.3, 0.5].into_iter().flat_map(|high| (0..10).map(move |place| (high, place))) {
        let platform = json!({"kind": "box", "pos": [0, high - 0.5, 21], "size": [190, 1, 40]});
        let mut a = Alone::new(json!({"terrain": {"height": 0, "size": 200}, "objects": [platform]}));
        let start = Vector::new(0.0, high + STAND + 0.02, 1.4 + place as f32 * 0.0171);
        a.body = Body { pos: start, ..Default::default() };
        a.hold(20, STILL, 0.0, 0);
        for _ in 0..200 {
            let rise = a.hold(1, (0.0, -0.15), 0.0, 0).y;
            assert!(rise < 0.005, "{high} m high, place {place}: up again by {rise} m at {}", a.body.pos);
        }
        assert!(a.body.pos.y < STAND + 0.05, "{high} m high, place {place}: still at {}", a.body.pos);
    }
}

#[test]
fn nobody_is_held_fast_who_leans_against_a_wall() {
    // They creep slantwise over a low platform that ends at the wall. Whether the physics engine holds somebody fast
    // depends on the last digits of where they are, so there are many places.
    for (high, place) in [0.05, 0.25, 0.5].into_iter().flat_map(|high| (0..20).map(move |place| (high, place))) {
        let edge = -1.5 - place as f32 * 0.0271;
        let platform = json!({"kind": "box", "pos": [0, high - 0.5, edge - 1.0], "size": [190, 1, 2]});
        let wall = json!({"kind": "box", "pos": [3, 2, 0], "size": [1, 4, 150]});
        let file = json!({"terrain": {"height": 0, "size": 200}, "spawn": [2.1, 0, 0], "objects": [platform, wall]});
        let mut a = Alone::new(file);
        a.hold(30, STILL, 0.0, 0);
        for _ in 0..480 {
            a.hold(1, (0.2, -0.2), 0.0, 0);
            assert!(!a.body.ducked, "{high} m high, place {place}: ducked at {}", a.body.pos);
        }
        assert!(a.body.pos.z < edge - 4.5, "{high} m high, place {place}: only got to {}", a.body.pos);
    }
}

#[test]
fn whoever_leans_against_a_rolling_car_stays_on_the_ground() {
    for speed in [1.0, 2.0] {
        let mut a = Alone::new(json!({"terrain": {"height": 0}, "objects": [{"kind": "car", "pos": [0, 0, 0]}]}));
        a.body = Body { pos: Vector::new(-1.6, STAND + GAP, 0.0), ..Default::default() };
        a.hold(30, STILL, 0.0, 0);
        let car = a.world.car_body(0).unwrap();
        for tick in 1..=120 {
            let there = a.world.car_pose(Vector::new(0.0, STAND, -speed * tick as f32 * DT), 0.0);
            a.world.physics.bodies[car].set_next_kinematic_position(there);
            a.world.physics.step();
            let up = a.highest(1, (1.0, 0.0), 0);
            assert!(up < 0.05, "a car at {speed} m/s throws them {up} m up");
        }
    }
}

#[test]
fn nobody_is_pressed_into_the_ground_by_what_is_built_over_them() {
    let ways = [FORWARD, (0.2, 0.2), STILL];
    for (underside, way) in [0.7, 1.0, 1.1, 1.3, 1.6].into_iter().flat_map(|u| ways.map(|way| (u, way))) {
        let mut a = Alone::among(json!([]));
        a.hold(40, way, 0.0, 0);
        let at = a.body.pos;
        let slab = json!({"id": "slab", "kind": "box", "pos": [at.x, underside + 0.5, at.z], "size": [6, 1, 6]});
        a.world.add(serde_json::from_value::<Object>(slab).unwrap().sanitize().unwrap());
        a.world.physics.step();
        for _ in 0..120 {
            a.hold(1, way, 0.0, 0);
            assert!(a.body.pos.y > STAND, "a slab {underside} m above the ground presses them to {}", a.body.pos);
        }
        // Under a table that is high enough for it they are ducked now, and creep out.
        if underside > 1.05 {
            let far = a.hold(180, FORWARD, 0.0, 0).length();
            assert!(far > 4.0 && !a.body.ducked, "{underside} m, {way:?}: held fast after {far} m, {:?}", a.body);
        }
    }
}

#[test]
fn nobody_gets_up_a_step_where_they_have_no_room() {
    let up = |ceiling: f32| {
        let step = json!({"kind": "box", "pos": [0, 0.15, -6], "size": [40, 0.3, 10]});
        let roof = json!({"kind": "box", "pos": [0, ceiling + 0.5, -6], "size": [40, 1, 20]});
        Alone::among(json!([step, roof])).highest(100, FORWARD, 0)
    };
    assert!(up(1.9) < 0.05 && up(2.1) > 0.25, "{} m up with little room, {} m with enough", up(1.9), up(2.1));
}

#[test]
fn people_get_up_stairs_without_a_stop() {
    for (high, deep) in [(0.15, 0.4), (0.2, 0.4), (0.3, 0.3), (0.5, 0.5)] {
        let step = |i: i32| {
            let top = high * (i + 1) as f32;
            json!({"kind": "box", "pos": [0, top / 2.0, -1.0 - deep * i as f32], "size": [40, top, deep]})
        };
        let stairs: Vec<Value> = (0..10).map(step).collect();
        for (way, buttons) in WAYS {
            let mut a = Alone::among(json!(stairs));
            // As long as it takes on level ground, and twice that for going up.
            let metres = 1.0 + deep * 9.0 + high * 10.0;
            let speed = if buttons == RUN_BIT { 9.0 } else { -5.0 * way.1 };
            let top = a.highest((metres / speed * 60.0 * 2.0) as u32, way, buttons);
            assert!(top > high * 10.0 - 0.05, "{high} x {deep} m, {way:?}, buttons {buttons}: only {top} m up");
        }
    }
}

#[test]
fn people_get_up_stairs_between_two_walls() {
    let step = |i: i32| {
        let top = 0.2 * (i + 1) as f32;
        json!({"kind": "box", "pos": [0, top / 2.0, -1.0 - 0.3 * i as f32], "size": [2, top, 0.3]})
    };
    let mut things: Vec<Value> = (0..10).map(step).collect();
    things.extend([-0.7, 0.7].map(|x| json!({"kind": "box", "pos": [x, 3, -3], "size": [0.5, 6, 8]})));
    // They rub along one of the walls, with the stick pushed halfway or all the way.
    for way in [(0.25, -0.37), (-0.25, -0.37), (0.2, -0.4), (0.5, -0.87)] {
        let up = Alone::among(json!(things)).highest(900, way, 0);
        assert!(up > 1.95, "{way:?}: only {up} m up");
    }
}

#[test]
fn nobody_walks_up_a_fence_or_onto_a_narrow_ledge() {
    let board = |y: f32, high: f32, z: f32| json!({"kind": "box", "pos": [0, y, z], "size": [40, high, 0.1]});
    let fence = json!([board(0.3, 0.1, -3.0), board(0.7, 0.1, -3.0), board(1.1, 0.1, -3.0)]);
    let ledge_and_wall = json!([board(0.15, 0.3, -3.0), board(2.0, 4.0, -3.1)]);
    for (name, things) in [("fence", fence), ("ledge", ledge_and_wall)] {
        for (way, buttons) in WAYS {
            let up = Alone::among(things.clone()).highest(240, way, buttons);
            assert!(up < 0.1, "{way:?}, buttons {buttons}: {up} m up a {name}");
        }
    }
}

#[test]
fn people_walk_up_a_hill_but_not_up_a_cliff() {
    let climbed = |degrees: f32| {
        let height = 8.0 * degrees.to_radians().tan();
        let slope = json!({"kind": "ramp", "pos": [0, height / 2.0, -6], "size": [6, height, 8]});
        Alone::among(json!([slope])).highest(400, FORWARD, 0) > height / 2.0
    };
    for (degrees, may) in [(15.0, true), (30.0, true), (55.0, false), (60.0, false), (70.0, false)] {
        assert_eq!(climbed(degrees), may, "a slope of {degrees} degrees");
    }
}

#[test]
fn a_slope_slows_people_down_as_much_as_it_is_steep() {
    for (degrees, expect) in [(0.0f32, 5.0), (10.0, 4.6), (20.0, 4.0), (25.0, 3.6)] {
        let height = 20.0 * degrees.to_radians().tan();
        let slope = json!({"kind": "ramp", "pos": [0, height / 2.0 - 0.01, -10], "size": [6, height, 20]});
        let mut a = Alone::among(if degrees > 0.0 { json!([slope]) } else { json!([]) });
        a.hold(60, FORWARD, 0.0, 0);
        let speed = -a.hold(60, FORWARD, 0.0, 0).z;
        assert!((speed - expect).abs() < 0.15, "{speed} m/s up a slope of {degrees} degrees, not {expect}");
    }
}

#[test]
fn people_run_down_a_hill_without_taking_off() {
    // Ten metres down in twenty.
    let slope = json!({"kind": "ramp", "pos": [0, 5, 0], "size": [6, 10, 20]});
    let mut a = Alone::new(json!({"terrain": {"height": 0}, "spawn": [0, 9.6, -9], "objects": [slope]}));
    a.hold(30, STILL, PI, 0);
    let mut flown = 0;
    for _ in 0..110 {
        a.hold(1, FORWARD, PI, RUN_BIT);
        flown += !a.body.grounded as u32;
    }
    assert!(a.body.pos.z > 5.0 && flown == 0, "{flown} of 110 steps in the air, now at {}", a.body.pos);
}

#[test]
fn people_jump_from_the_ground_and_not_from_the_air() {
    let top = Alone::among(json!([])).highest(300, STILL, JUMP_BIT);
    assert!((1.3..1.7).contains(&top), "{top} m high with the jump key held down");
}

#[test]
fn whoever_lets_go_in_the_middle_of_a_jump_flies_on() {
    let mut a = Alone::among(json!([]));
    a.hold(60, FORWARD, 0.0, RUN_BIT);
    a.hold(1, FORWARD, 0.0, RUN_BIT | JUMP_BIT);
    let went = a.hold(30, STILL, 0.0, 0).length();
    assert!(!a.body.grounded && went > 2.0, "stopped in mid-air after {went} m: {:?}", a.body);
}

#[test]
fn people_can_steer_a_little_in_the_air() {
    let mut a = Alone::among(json!([]));
    a.hold(1, STILL, 0.0, JUMP_BIT);
    let went = -a.hold(30, FORWARD, 0.0, 0).z;
    assert!(!a.body.grounded && (1.0..1.7).contains(&went), "{went} m, on foot it would be 2.2: {:?}", a.body);
}

#[test]
fn a_low_ceiling_ends_a_jump() {
    let in_the_air = |ceiling: f32| {
        let mut a = Alone::among(json!([{"kind": "box", "pos": [0, ceiling + 0.5, 0], "size": [9, 1, 9]}]));
        a.hold(1, STILL, 0.0, JUMP_BIT);
        (1..200).find(|_| {
            a.hold(1, STILL, 0.0, 0);
            a.body.grounded
        })
    };
    let (free, low) = (in_the_air(20.0).unwrap(), in_the_air(2.0).unwrap());
    assert!(low * 2 < free, "{low} steps in the air under a ceiling, {free} without one");
}

#[test]
fn a_fall_gets_no_faster_than_45_metres_a_second() {
    let mut a = Alone::new(json!({"terrain": {"height": 0}, "spawn": [0, 200, 0]}));
    a.hold(150, STILL, 0.0, 0);
    let fell = -a.hold(60, STILL, 0.0, 0).y;
    assert!((44.0..45.1).contains(&fell), "{fell} m in a second");
}

#[test]
fn nobody_runs_on_the_spot_against_a_wall() {
    let wall = json!({"kind": "box", "pos": [0, 2, -5], "size": [20, 4, 1]});
    let ledge = json!({"kind": "box", "pos": [0, 0.15, -4.45], "size": [20, 0.3, 0.1]});
    for things in [json!([wall]), json!([wall, ledge])] {
        let mut a = Alone::among(things);
        let seen = |a: &Alone| a.body.animation(&Emote::default());
        a.hold(20, FORWARD, 0.0, RUN_BIT);
        assert_eq!(seen(&a), 2, "should run");
        a.hold(160, FORWARD, 0.0, RUN_BIT);
        assert_eq!(seen(&a), 0, "still runs, at {} m/s", a.body.vel.length());
    }
}

#[test]
fn nobody_stumbles_on_level_ground() {
    let mut stumbles = 0;
    for (way, buttons, speed) in [(FORWARD, 0, 5.0), ((0.4, 1.0), 0, 5.0), (FORWARD, RUN_BIT, 9.0)] {
        let mut a = Alone::new(json!({"terrain": {"height": 0}, "spawn": [0.3, 0, 0.7]}));
        a.hold(90, way, 0.0, buttons);
        for _ in 0..600 {
            stumbles += (a.hold(1, way, 0.0, buttons).length() * 60.0 < speed * 0.95) as u32;
        }
    }
    assert!(stumbles < 5, "{stumbles} of 1800 steps came to a halt on level ground");
}

#[test]
fn feet_stay_on_level_ground() {
    let half = 0.5f32.sqrt();
    let mut highest = 0.0f32;
    for place in 0..10 {
        let mut a = Alone::new(json!({"terrain": {"height": 0}, "spawn": [place as f32 * 0.37, 0, 0.7]}));
        a.hold(60, STILL, 0.0, 0);
        highest = highest.max(a.highest(300, (half, -half), 0));
    }
    assert!(highest < GAP + 0.005, "{highest} m above it");
}

#[test]
fn nobody_gets_into_a_wall_that_they_walk_along() {
    // The longer it is, the more often the physics engine overlooks it.
    let wall = json!({"kind": "box", "pos": [3.5, 2, 0], "size": [1, 4, 190]});
    let mut a = Alone::new(json!({"terrain": {"height": 0, "size": 200}, "objects": [wall]}));
    let mut deepest = f32::MIN;
    for walk in 0..24 {
        let (s, c) = (15.0 + walk as f32 * 2.5).to_radians().sin_cos();
        a.body = Body { pos: Vector::new(2.4 - walk as f32 * 0.0171, STAND + 0.1, 85.0), ..Default::default() };
        for _ in 0..600 {
            a.hold(1, (s, -c), 0.0, (walk % 2) as u8 * RUN_BIT);
            deepest = deepest.max(a.body.pos.x + RADIUS - 3.0);
        }
    }
    assert!((-0.1..0.01).contains(&deepest), "{deepest} m inside of it");
}

#[test]
fn nobody_stumbles_on_a_gentle_slope() {
    // It rises one metre in twenty, and two hundred people walk down it, most of them slantwise.
    let slope = json!({"kind": "ramp", "pos": [0, 1.5, 0], "size": [20, 1, 20]});
    let mut a = Alone::new(json!({"terrain": {"height": 0}, "objects": [slope]}));
    let mut halts = 0;
    for walk in 0..200 {
        let yaw = 2.0 + walk as f32 * 0.01;
        let start = Vector::new((walk % 7) as f32 * 0.4 - 1.2, 2.6, (walk % 11) as f32 * 0.25 - 1.25);
        a.body = Body { pos: start, ..Default::default() };
        a.hold(40, FORWARD, yaw, 0);
        assert!(a.body.grounded && a.body.pos.y > STAND + 0.5, "not on the slope: {:?}", a.body);
        halts += (0..50).filter(|_| a.hold(1, FORWARD, yaw, 0).length() * 60.0 < 2.5).count();
    }
    // Once in hundreds of thousands of steps, rounding still holds somebody fast.
    assert!(halts < 10, "{halts} of 10000 steps went less than half as far as they should");
}

/// Somebody beside a thing that stands turned by this much, in the world of the
/// host or in that of a page. `at` is their place as seen from the thing, and
/// `way` where they walk. Every thing here is as solid as a car.
fn beside(turn: f32, (kind, host): (&str, bool), at: [f32; 3], way: [f32; 2]) -> (Alone, f32) {
    let middle = Vector::new(41.0, 0.0, -57.0);
    let (up, size) = if kind == "car" { (0.0, [1.0; 3]) } else { (0.62, [2.0, 1.04, 4.0]) };
    let thing = json!({"kind": kind, "pos": [middle.x, up, middle.z], "size": size, "rot": [0, turn.to_degrees(), 0]});
    let file = json!({"terrain": {"height": 0}, "objects": [thing]});
    let world = World::new(Manifest::parse(&file.to_string()).unwrap(), host);
    let pos = middle + Rotation::from_rotation_y(turn) * Vector::from(at);
    let mut a = Alone { world, body: Body { pos, ..Default::default() } };
    // Which way to look, so that walking forward goes there.
    let yaw = turn + (-way[0]).atan2(-way[1]);
    a.hold(30, STILL, yaw, 0);
    (a, yaw)
}

/// A wall, and whatever else is solid but a body to the physics: on the host and on a page.
const SOLID: [(&str, bool); 5] = [("box", true), ("car", true), ("car", false), ("crate", true), ("crate", false)];
/// Square to the walls of the realm, like the cars in a street, and any other way.
const TURNS: [f32; 2] = [0.0, 0.7];

#[test]
fn people_slide_along_a_car_or_a_crate_as_they_do_along_a_wall() {
    for (turn, degrees) in TURNS.into_iter().flat_map(|t| [30.0f32, 45.0, 60.0, 75.0].map(|d| (t, d))) {
        let (s, c) = degrees.to_radians().sin_cos();
        let metres = SOLID.map(|thing| -> f32 {
            // They meet its long side in ten places.
            let went = |place: i32| {
                let at = [3.0, 0.9, place as f32 * 0.2 - 1.5 - 1.6 * s / c];
                let (mut a, yaw) = beside(turn, thing, at, [-c, s]);
                a.hold(180, FORWARD, yaw, (place % 2) as u8 * RUN_BIT).length()
            };
            (0..10).map(went).sum()
        });
        for (what, went) in SOLID.iter().zip(metres) {
            let wall = metres[0];
            assert!(went > wall * 0.9, "{what:?} turned {turn}, at {degrees} degrees: {went} m, along a wall {wall} m");
        }
    }
}

#[test]
fn nobody_is_held_fast_on_the_roof_of_a_car() {
    for (turn, thing) in TURNS.into_iter().flat_map(|t| SOLID.map(|s| (t, s))) {
        for way in [[-1.0, 0.0], [-0.87, 0.5], [-0.5, 0.87], [0.1, -1.0]] {
            let (mut a, yaw) = beside(turn, thing, [0.5, 2.1, 0.0], way);
            assert!(a.body.grounded && a.body.pos.y > 1.9, "not on the roof: {:?}", a.body);
            a.hold(90, FORWARD, yaw, 0);
            assert!(a.body.pos.y < 1.0, "{thing:?} turned {turn}: walks {way:?} and stays up: {:?}", a.body);
        }
    }
}

#[test]
fn what_stands_in_the_way_stops_people_and_carries_whoever_lands_on_it() {
    // How thick it is where people walk into it, from its middle, and how high.
    for (kind, size, pos, thick, high) in [
        ("box", [4, 3, 2], 1.5, 1.0, 3.0),
        ("cylinder", [1, 4, 1], 2.0, 0.5, 4.0),
        ("cylinder", [4, 3, 2], 1.5, 1.0, 3.0),
        ("sphere", [6, 4, 2], 2.0, 1.0, 4.0),
        ("building", [9, 9, 6], 0.0, 3.0, 9.0),
        ("model", [4, 2, 2], 0.0, 1.0, 2.0),
        ("rock", [4, 2, 2], 0.0, 0.75, 0.85),
        ("tree", [3, 6, 3], 0.0, 0.36, 3.6),
        ("lamp", [1, 5, 1], 0.0, 0.12, 5.0),
    ] {
        let thing = json!({"kind": kind, "pos": [0, pos, -6], "size": size, "url": "models/x.glb"});
        let mut a = Alone::among(json!([thing]));
        let mut nearest = f32::MAX;
        for _ in 0..180 {
            a.hold(1, FORWARD, 0.0, 0);
            nearest = nearest.min(a.body.pos.x.hypot(a.body.pos.z + 6.0));
        }
        assert!((nearest - thick - RADIUS).abs() < 0.05, "{kind}: got as near as {nearest} m to its middle");
        a.body = Body { pos: Vector::new(0.0, 12.0, -6.0), ..Default::default() };
        a.hold(120, STILL, 0.0, 0);
        let feet = a.body.pos.y - STAND;
        assert!((feet - high).abs() < 0.05, "{kind}: they landed {feet} m above the ground");
    }
}

#[test]
fn a_bounce_pad_throws_up_whoever_steps_on_it_and_nobody_who_walks_against_it() {
    // A round one, and an oval one.
    for length in [3, 5] {
        let highest = |height: f32| {
            let pad = json!({"kind": "bounce", "pos": [0, height / 2.0, -5], "size": [3, height, length]});
            Alone::among(json!([pad])).highest(120, FORWARD, 0)
        };
        assert!(highest(0.15) > 4.0, "thrown only {} m high", highest(0.15));
        assert!(highest(3.0) < 0.1, "thrown {} m high by its side", highest(3.0));
    }
}

#[test]
fn you_walk_where_you_look() {
    for quarter in 0..4 {
        let yaw = quarter as f32 * FRAC_PI_2;
        let mut a = Alone::new(json!({"terrain": {"height": 0}}));
        a.hold(60, STILL, yaw, 0);
        let went = a.hold(60, FORWARD, yaw, 0);
        assert!((went - ahead(yaw) * went.length()).length() < 0.05 && went.length() > 4.0, "yaw {yaw}: {went}");
    }
    let mut a = Alone::new(json!({"terrain": {"height": 0}}));
    a.hold(60, STILL, 0.0, 0);
    assert!(a.hold(60, (1.0, 0.0), 0.0, 0).x > 4.0, "right is on the right");
}

#[test]
fn the_middle_of_a_realm_is_level_whatever_the_hills_around_it() {
    for biome in ["meadow", "island", "desert", "snow", "neon", "city"] {
        let t = Terrain { biome: biome.into(), height: 60.0, flat: 24.0, ..Default::default() };
        let middle = height_at(&t, 0.0, 0.0);
        // How much the ground differs from the middle, up to this far out.
        let uneven = |from: f32, to: f32| {
            (0..400)
                .map(|k| (k as f32 * 2.4, from + (to - from) * k as f32 / 400.0))
                .map(|(a, r)| (height_at(&t, a.cos() * r, a.sin() * r) - middle).abs())
                .fold(0.0, f32::max)
        };
        assert!(uneven(0.0, 24.0) < 0.01, "{biome}: {} m in the middle", uneven(0.0, 24.0));
        assert!(uneven(24.0, 110.0) > 5.0, "{biome}: no hills anywhere");
    }
}

#[test]
fn people_arrive_side_by_side_and_not_inside_each_other() {
    let a = Alone::new(json!({"terrain": {"height": 12, "flat": 0}, "spawn": [30, -5, 10]}));
    let spots: Vec<Vector> = (0..9).map(|n| a.world.spawn_point(n)).collect();
    for (i, p) in spots.iter().enumerate() {
        assert!((p.x - 30.0).hypot(p.z - 10.0) < 2.5, "person {i} arrives far from the others: {p}");
        for (j, q) in spots[..i].iter().enumerate() {
            assert!((*p - *q).length() > 0.25, "{i} and {j} arrive on one spot");
        }
    }
    let tower = Alone::new(json!({"terrain": {"height": 0}, "spawn": [0, 50, 0]}));
    assert_eq!(tower.body.pos.y, 50.0, "a start high up stays high up");
}

#[test]
fn people_arrive_on_a_hill_and_not_under_it() {
    // In a large realm the ground has a point only every four metres. Between
    // them it can be well above what the numbers in the file say.
    let anywhere = (0..20).map(|n| (n as f32 * 2.4, 100.0 * (n as f32).sqrt()));
    let anywhere = anywhere.map(|(angle, out)| (1000, angle.cos() * out, angle.sin() * out));
    // Whole numbers lie exactly on the lines between those points.
    let whole = (0..20).map(|n| (240, (n * 10 - 100) as f32, (n * 34 % 81 - 40) as f32));
    for (n, (size, x, z)) in anywhere.chain(whole).enumerate() {
        let mut a = Alone::new(json!({
            "terrain": {"size": size, "height": 80, "biome": "snow", "seed": n, "flat": 0},
            "spawn": [x, -1000, z]}));
        let start = a.body.pos;
        a.hold(120, STILL, 0.0, 0);
        assert!(a.body.grounded && (a.body.pos - start).length() < 0.5, "hill {n}: from {start} to {:?}", a.body);
    }
}

#[test]
fn a_swimmer_floats_swims_slowly_and_gets_out_at_the_shore() {
    let mut a = Alone::new(json!({"terrain": {"biome": "island", "height": 0, "water": 0}}));
    a.body.pos = Vector::new(0.0, -3.0, 100.0);
    a.hold(300, STILL, 0.0, 0);
    let floating = a.body.pos.y;
    assert!((-0.5..-0.2).contains(&floating), "the head is out of the water, the body in it: {floating}");
    let went = a.hold(60, (1.0, 0.0), 0.0, RUN_BIT).length();
    assert!((2.5..3.5).contains(&went), "swam {went} m in a second");
    let mut top = floating;
    for _ in 0..60 {
        a.hold(1, STILL, 0.0, JUMP_BIT);
        top = top.max(a.body.pos.y);
    }
    assert!(top > floating + 0.2, "jumping lifts a swimmer only {} m", top - floating);
    a.hold(60 * 20, FORWARD, 0.0, 0);
    assert!(a.body.grounded && a.body.pos.y > 1.0, "never reached the beach: {}", a.body.pos);
}

#[test]
fn whoever_falls_out_of_the_realm_starts_again() {
    let mut l = Link::new(&realm(json!([])), 3, 0);
    l.run(30, 0.0, 0.0, 0);
    l.host.put(l.id, Vector::new(20.0, -10.0, 20.0));
    l.run(30, 0.0, 0.0, 0);
    assert!(l.pos()[1] < -11.0, "is falling: {:?}", l.pos());
    l.run(240, 0.0, 0.0, 0);
    let p = l.client.body;
    assert!(p.grounded && p.pos.x.hypot(p.pos.z) < 2.5 && p.pos.y > 0.8, "{p:?}");
}

#[test]
fn the_floor_of_a_deep_valley_belongs_to_the_realm() {
    let terrain = json!({"size": 400, "height": 100, "seed": 3, "biome": "desert"});
    let t: Terrain = serde_json::from_value(terrain.clone()).unwrap();
    let (x, z) = (0..400 * 400)
        .map(|i| ((i % 400) as f32 - 200.0, (i / 400) as f32 - 200.0))
        .min_by(|a, b| height_at(&t, a.0, a.1).total_cmp(&height_at(&t, b.0, b.1)))
        .unwrap();
    let floor = Vector::new(x, height_at(&t, x, z), z);
    assert!(floor.y < -90.0, "the valley is only {} m deep", -floor.y);

    let mut l = Link::new(
        &json!({"terrain": terrain, "objects": [{"kind": "crate", "pos": [x, floor.y + 0.6, z]}]}).to_string(),
        0,
        0,
    );
    let above = floor + Vector::new(0.0, 5.0, 0.0);
    thing(&mut l.host, 0).set_translation(above + Vector::new(2.0, 0.0, 0.0), true);
    l.run(10, 0.0, 0.0, 0);
    l.host.put(l.id, above - Vector::new(2.0, 0.0, 0.0));
    l.run(300, 0.0, 0.0, 0);
    assert!((l.client.body.pos - floor).length() < 4.0, "a walker was sent away: {}", l.client.body.pos);
    let lies = thing(&mut l.host, 0).translation();
    assert!(lies.y < floor.y + 3.0, "a crate hangs in the air at {lies}, above {floor}");
}
