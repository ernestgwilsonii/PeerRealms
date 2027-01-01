//! Who drives about in a city, and how they get on with people.
use super::city::SIZES;
use super::*;
use crate::car::ahead;
use crate::city::{City, light};
use crate::manifest::Manifest;
use crate::sim::{DT, World};
use crate::traffic::Traffic;
use rapier3d::prelude::Pose;
use std::f32::consts::FRAC_PI_2;

#[test]
fn traffic_flows_for_ten_minutes_without_a_crash_or_a_jam() {
    let mut h = Host::new(&town(45)).unwrap();
    assert_eq!(h.traffic.drivers.len(), 45);
    let mut last: Vec<_> = h.traffic.poses().map(|p| p.1).collect();
    let (mut touching, mut driven) = (0, vec![0.0f32; 45]);
    for tick in 0..60 * 600 {
        h.step();
        let now: Vec<_> = h.traffic.poses().map(|p| p.1).collect();
        for i in 0..45 {
            let d = (now[i] - last[i]).length();
            assert!(d < 0.35, "car {i} jumped {d} m");
            driven[i] += d;
            if tick % 30 == 0 {
                for j in 0..i {
                    if (now[i] - now[j]).length() < 2.2 {
                        touching += 1
                    }
                }
            }
        }
        last = now;
    }
    let least = driven.iter().copied().fold(f32::MAX, f32::min);
    println!("least {least} mean {} touching {touching}", driven.iter().sum::<f32>() / 45.0);
    assert!(least > 800.0, "a car only drove {least} m");
    assert!(touching < 40, "{touching} half-seconds inside each other");
}

/// The cars of a town by themselves, without a host and without people.
struct Streets {
    traffic: Traffic,
    tick: u32,
}
impl Streets {
    fn new(blocks: u32, cars: u32, seed: u32) -> Self {
        let file =
            json!({"terrain": {"biome": "city", "height": 0, "seed": seed}, "city": {"blocks": blocks, "cars": cars}});
        let traffic = Traffic::new(&mut World::new(Manifest::parse(&file.to_string()).unwrap(), true));
        assert_eq!(traffic.drivers.len() as u32, cars);
        Self { traffic, tick: 0 }
    }
    /// One step, with these in the way: cars of players with their heading, and people on foot without one.
    fn step(&mut self, others: &[(Vector, Option<f32>)]) {
        self.tick += 1;
        self.traffic.step(self.tick as f32 * DT, others);
    }
    fn places(&self) -> Vec<Vector> {
        self.traffic.poses().map(|p| p.1).collect()
    }
    /// How far apart the two cars are that are closest to each other, from middle to middle.
    fn closest(&self) -> f32 {
        let at = self.places();
        let next = |i: usize| at[..i].iter().map(|other| (*other - at[i]).length()).fold(f32::MAX, f32::min);
        (0..at.len()).map(next).fold(f32::MAX, f32::min)
    }
}

/// A car is this long. Those that come the other way pass at 4.8 m.
const LENGTH: f32 = 4.3;

#[test]
fn nobody_drives_into_another_car_however_crowded_it_is() {
    // Four blocks with a car every thirty metres: somebody is always waiting for somebody.
    let mut s = Streets::new(2, 24, 4);
    for tick in 0..60 * 300 {
        s.step(&[]);
        assert!(s.closest() > LENGTH, "two cars touch after {} s", tick / 60);
    }
}

#[test]
fn two_who_turn_left_towards_each_other_do_not_both_set_off() {
    // One of them has waited for a while. They block the crossing first, and then one drives through the other.
    for seed in [2, 3, 14] {
        let mut s = Streets::new(4, 40, seed);
        for tick in 0..60 * 330 {
            s.step(&[]);
            assert!(s.closest() > LENGTH, "town {seed}: two cars touch after {} s", tick / 60);
        }
    }
}

#[test]
fn whoever_turns_left_waits_for_those_who_come_fast_from_the_other_side() {
    // They get fast in larger towns only. In each of these, somebody soon wants to turn left before such a car.
    for seed in [269, 1900, 1938, 2286] {
        let mut s = Streets::new(4, 40, seed);
        for tick in 0..60 * 20 {
            s.step(&[]);
            assert!(s.closest() > LENGTH, "town {seed}: two cars touch after {} s", tick / 60);
        }
    }
}

#[test]
fn nobody_stops_on_a_crossing_when_the_street_behind_it_is_full() {
    // Somebody stands in the street north of the middle crossing, and a queue grows in front of them.
    let mut s = Streets::new(2, 20, 1);
    let c = s.traffic.city;
    let person = Vector::new(c.lane(), 0.0, -c.road / 2.0 - 18.0);
    let (mut queue, mut stood) = (0, 0);
    for _ in 0..60 * 200 {
        s.step(&[(person, None)]);
        let still = || s.traffic.poses().filter(|p| p.3 < 0.1).map(|p| p.1);
        queue =
            queue.max(still().filter(|at| (at.x - person.x).abs() < 0.1 && (person.z..0.0).contains(&at.z)).count());
        stood += still().any(|at| at.x.abs().max(at.z.abs()) < c.road / 2.0) as u32;
    }
    assert!(queue > 1, "no queue, so this shows nothing");
    assert!(stood < 60, "for {} s somebody stood on the crossing and held up all the others", stood / 60);
}

/// Whether two cars are in each other. They are a little smaller here, so one that only just touches does not count.
fn touch((p, h): (Vector, f32), (q, k): (Vector, f32)) -> bool {
    let corners = |(at, turned): (Vector, f32)| {
        let (f, middle) = (ahead(turned), at + ahead(turned) * 0.2);
        let r = Vector::new(-f.z, 0.0, f.x);
        [(2.1, 0.95), (2.1, -0.95), (-2.1, 0.95), (-2.1, -0.95)].map(|(a, b)| middle + f * a + r * b)
    };
    let (a, b) = (corners((p, h)), corners((q, k)));
    // Two boxes are apart when there is a line between them, along the side of one or the other.
    [h, h + FRAC_PI_2, k, k + FRAC_PI_2].iter().all(|side| {
        let along = |c: &[Vector; 4]| {
            let on = c.map(|v| v.dot(ahead(*side)));
            (on.iter().copied().fold(f32::MAX, f32::min), on.iter().copied().fold(f32::MIN, f32::max))
        };
        let ((a0, a1), (b0, b1)) = (along(&a), along(&b));
        a0 < b1 && b0 < a1
    })
}

#[test]
fn nobody_drives_into_a_car_that_stands_in_the_street_whichever_way_it_is_turned() {
    // From right behind a crossing to far into the street, in the lane and half beside it, and at every angle.
    let mut met = 0;
    for n in 0..60 {
        let mut s = Streets::new(2, 20, 1 + n % 4);
        let c = s.traffic.city;
        let (far, beside) = (1.0 + (n % 10) as f32 * 2.2, [-1.6, 0.0, 1.4][(n / 10 % 3) as usize]);
        let car = (Vector::new(c.lane() + beside, 0.0, -c.road / 2.0 - far), (n * 37 % 180) as f32 / 57.3);
        // It comes when nobody is there, as a player would.
        for _ in 0..60 * 120 {
            if s.places().iter().all(|p| (*p - car.0).length() > 26.0) {
                break;
            }
            s.step(&[]);
        }
        for _ in 0..60 * 60 {
            s.step(&[(car.0, Some(car.1))]);
            for (slot, at, heading, v) in s.traffic.poses() {
                met += (v == 0.0 && (at - car.0).length() < 9.0) as u32;
                assert!(!touch((at, heading), car), "car {slot} drove into one {far} m behind the crossing, case {n}");
            }
        }
    }
    assert!(met > 60 * 60, "hardly anybody came by, so this shows nothing");
}

#[test]
fn a_car_that_waits_right_behind_another_one_does_not_hold_it_up() {
    // A player follows each of them in turn, bumper to bumper, wherever it goes.
    for n in 0..12 {
        let mut s = Streets::new(2, 12, 3);
        let (mut metres, mut turned) = (0.0, 0);
        for _ in 0..60 * 90 {
            let (_, at, heading, speed) = s.traffic.poses().nth(n).unwrap();
            metres += speed * DT;
            turned += (heading.abs() % FRAC_PI_2 > 0.1) as u32;
            s.step(&[(at - ahead(heading) * 4.4, Some(heading - 0.06))]);
        }
        assert!(metres > 200.0, "car {n} drove only {metres} m in a minute and a half");
        assert!(turned > 0, "car {n} never turned, so this shows little");
    }
}

#[test]
fn who_stands_right_behind_a_crossing_keeps_the_room_behind_them() {
    // Then they can drive back, and get past what they stand before.
    let mut s = Streets::new(2, 20, 1);
    let c = s.traffic.city;
    let car = Vector::new(c.lane(), 0.0, -c.road / 2.0 - 5.0);
    for _ in 0..60 * 200 {
        s.step(&[(car, Some(0.0))]);
        let near = s.traffic.poses().filter(|p| p.3 < 0.1 && (p.1.x - car.x).abs() < 1.0 && p.1.z > car.z);
        let next = near.map(|p| p.1.z - car.z).fold(f32::MAX, f32::min);
        assert!(next > 14.0, "somebody waits only {next} m behind them, on the crossing");
    }
}

#[test]
fn a_town_gets_going_again_after_somebody_stood_in_the_middle_of_a_crossing() {
    // Without somebody who goes first in the end, everyone here would wait for everyone else.
    let mut s = Streets::new(2, 16, 46);
    let c = s.traffic.city;
    let person = [(Vector::new(c.street(2) + 2.1, 0.0, c.street(1) - 4.8), None)];
    for second in 0..180 {
        let there = if (21..56).contains(&second) { &person[..] } else { &[] };
        (0..60).for_each(|_| s.step(there));
    }
    let mut last = s.places();
    let mut driven = [0.0f32; 16];
    for _ in 0..60 * 60 {
        s.step(&[]);
        let now = s.places();
        for i in 0..16 {
            driven[i] += (now[i] - last[i]).length();
        }
        last = now;
    }
    assert!(driven.iter().all(|m| *m > 20.0), "metres in a minute, two minutes later: {driven:.0?}");
}

#[test]
fn a_car_comes_back_into_the_traffic_away_from_people_and_from_other_cars() {
    let mut s = Streets::new(5, 45, 5);
    let person = Vector::new(20.0, 0.0, -10.0);
    for slot in s.traffic.drivers.iter().map(|d| d.slot).collect::<Vec<_>>() {
        s.traffic.take(slot);
        s.traffic.give_back(slot, &[person]);
        let (back, others): (Vec<_>, Vec<_>) = s.traffic.poses().partition(|p| p.0 == slot);
        let at = back.first().expect("found no place in the whole town").1;
        assert!((at - person).length() >= 70.0, "appears out of nothing before somebody's eyes");
        assert!(others.iter().all(|o| (o.1 - at).length() >= 14.0), "appears right beside another car");
    }
}

#[test]
fn a_car_stops_for_somebody_in_the_street_and_not_for_somebody_on_a_bridge_above_it() {
    let driven = |height: f32| {
        let mut s = Streets::new(2, 1, 1);
        let mut metres = 0.0;
        for _ in 0..60 * 30 {
            let (_, at, heading, speed) = s.traffic.poses().next().unwrap();
            metres += speed * DT;
            s.step(&[(at + ahead(heading) * 4.0 + Vector::Y * height, None)]);
        }
        metres
    };
    assert_eq!(driven(0.85), 0.0);
    assert!(driven(5.0) > 100.0, "only {} m under a bridge in half a minute", driven(5.0));
}

#[test]
fn traffic_stops_for_people_and_lets_them_in() {
    let mut h = Host::new(&town(12)).unwrap();
    let id = h.join("k", "x", "", "", false).unwrap();
    h.on_input(id, &write_inputs(&[Input::new(1, 0.0, 0.0, 0.0, 0)]));
    h.step();
    // Stand in front of a car on the move.
    for _ in 0..1200 {
        h.step();
        if h.traffic.poses().next().unwrap().3 > 10.0 {
            break;
        }
    }
    let (slot, at, heading, _) = h.traffic.poses().next().unwrap();
    let there = at + ahead(heading) * 22.0;
    h.put(id, there);
    for _ in 0..300 {
        h.step();
    }
    let (_, at, _, v) = h.traffic.poses().next().unwrap();
    let gap = (at - there).length();
    assert!(v < 0.1 && gap > 2.6 && gap < 7.0, "speed {v}, {gap} m away");
    h.put(id, at + Vector::new(1.7, 0.0, 1.7));
    h.on_message(id, USE);
    assert!(
        h.traffic.of(slot).unwrap().away,
        "{:?}",
        h.drain().iter().map(|o| o.json.chars().take(80).collect::<String>()).collect::<Vec<_>>()
    );
    // Left alone, it joins the traffic again.
    h.on_message(id, r#"{"t":"respawn"}"#);
    for _ in 0..60 * 70 {
        h.step();
    }
    assert!(!h.traffic.of(slot).unwrap().away);
}

fn to_the_right(heading: f32) -> Vector {
    ahead(heading - FRAC_PI_2)
}

/// A town with somebody in it, at a moment when its first car drives fast: who
/// they are, and where that car is and where it points.
fn rush_hour(objects: Value) -> (Host, u16, Vector, f32) {
    let mut file: Value = serde_json::from_str(&town(12)).unwrap();
    file["objects"] = objects;
    let mut h = Host::new(&file.to_string()).unwrap();
    let id = guest(&mut h, "k", false);
    h.put(id, Vector::new(250.0, 0.0, 250.0));
    for _ in 0..60 * 60 {
        h.step();
        let (_, at, heading, speed) = h.traffic.poses().next().unwrap();
        if speed > 10.0 {
            return (h, id, at, heading);
        }
    }
    panic!("the first car never drives fast");
}

#[test]
fn whoever_steps_in_front_of_a_car_is_thrown_aside_and_cannot_get_in() {
    let (mut h, id, at, heading) = rush_hour(json!([]));
    h.put(id, at + ahead(heading) * 2.7);
    said(&mut h);
    h.on_message(id, USE);
    assert_eq!(said(&mut h), [(Some(id), json!({"t": "note", "text": "Wait until it stops"}))]);
    assert_eq!(told(&h, id).car, None);
    h.step();
    let speed = told(&h, id).vel.length();
    assert!(speed > 5.0, "the car goes straight through them: {speed} m/s");
}

/// The first car has to stop in front of this place and stay there, also when it has waited
/// for so long that its driver no longer gives way to the other traffic.
fn must_stop(h: &mut Host, there: Vector, why: &str) {
    let mut nearest = f32::MAX;
    for _ in 0..60 * 40 {
        h.step();
        let (_, at, ..) = h.traffic.poses().next().unwrap();
        nearest = nearest.min((at - there).length());
    }
    let speed = h.traffic.poses().next().unwrap().3;
    // From middle to middle, and the one that stands there stands across the street: so there is still a metre between them.
    assert!(speed < 0.1 && nearest > 4.4, "{why}: {speed} m/s, came as near as {nearest} m");
}

#[test]
fn traffic_stops_for_a_car_whoever_is_in_it_or_near_it() {
    // Somebody drives it, stands beside it, or has gone away.
    for who in ["driver", "company", "nobody"] {
        let mine = json!([{"id": "mine", "kind": "car", "pos": [250, 0, 260]}]);
        let (mut h, id, at, heading) = rush_hour(mine);
        let slot = h.world.slots.iter().position(|s| s.as_ref().is_some_and(|s| s.0 == "mine")).unwrap() as u16;
        let there = at + ahead(heading) * 30.0;
        thing(&mut h, slot).set_position(Pose::from_translation(there), true);
        if who != "nobody" {
            // On the pavement, out of the way of the traffic.
            h.put(id, there + to_the_right(heading) * if who == "driver" { 3.0 } else { 9.0 });
        }
        if who == "driver" {
            h.on_message(id, USE);
            assert_eq!(told(&h, id).car, Some(slot), "did not get in");
        }
        must_stop(&mut h, there, who);
    }
}

#[test]
fn traffic_stops_for_somebody_in_a_car_that_has_not_moved_yet() {
    let (mut h, id, at, heading) = rush_hour(json!([]));
    let there = at + ahead(heading) * 30.0;
    h.put(id, there + to_the_right(heading) * 3.0);
    h.on_message(id, &json!({"t": "place", "obj": {"kind": "car", "pos": [there.x, 0, there.z]}}).to_string());
    h.on_message(id, USE);
    assert_eq!(told(&h, id).pos.x, there.x, "did not get in");
    must_stop(&mut h, there, "a new car with its owner in it");
}

#[test]
fn a_car_left_exactly_where_it_started_drives_on_as_well() {
    let mut h = Host::new(&town(12)).unwrap();
    let id = guest(&mut h, "k", false);
    let (slot, at, ..) = h.traffic.poses().next().unwrap();
    h.put(id, at + Vector::new(1.7, 0.0, 1.7));
    h.on_message(id, USE);
    assert!(h.traffic.of(slot).unwrap().away, "did not get in");
    h.on_message(id, r#"{"t":"respawn"}"#);
    steps(&mut h, 60 * 70);
    assert!(!h.traffic.of(slot).unwrap().away, "blocks the street for ever");
}

#[test]
fn drivers_keep_to_the_right_hand_lane_and_nobody_drives_on_red() {
    let mut h = Host::new(&town(45)).unwrap();
    let c = h.world.manifest.city;
    let nearest = |v: f32| (v / c.pitch() + c.blocks as f32 / 2.0).round() as i32;
    let mut before: Vec<_> = h.traffic.poses().collect();
    let mut passed = [0; 3];
    for tick in 1..60 * 180 {
        h.step();
        let now: Vec<_> = h.traffic.poses().collect();
        for (&(_, was, ..), &(_, at, heading, _)) in before.iter().zip(&now) {
            let dir = (-heading / FRAC_PI_2).round();
            if (heading + dir * FRAC_PI_2).abs() > 0.001 {
                continue; // in a bend
            }
            let forward = ahead(heading);
            let right = Vector::new(-forward.z, 0.0, forward.x);
            let crossing = [nearest(at.x), nearest(at.z)];
            let middle = Vector::new(c.street(crossing[0]), 0.0, c.street(crossing[1]));
            let off = (at - middle).dot(right);
            assert!((off - c.lane()).abs() < 0.01, "a car drives {off} m right of the middle, not {}", c.lane());
            // They stop with their middle 6.4 m before the crossing.
            let line = c.road / 2.0 + 6.0;
            if (middle - was).dot(forward) > line && (middle - at).dot(forward) <= line {
                passed[light(crossing, dir.rem_euclid(4.0) as u8, tick as f32 * DT) as usize] += 1;
            }
        }
        before = now;
    }
    assert!(passed[0] > 300 && passed[1] > 0, "green, amber, red: {passed:?}");
    assert_eq!(passed[2], 0, "drove on red");
}

#[test]
fn every_car_starts_on_the_street_and_clear_of_the_others() {
    for (block, road) in SIZES {
        let c = City { blocks: 3, block, road, cars: 60, ..Default::default() }.sanitize();
        let (cars, drivers) = c.cars(9);
        assert!(drivers.len() >= 40 && cars.len() > drivers.len(), "{} drive, {} in all", drivers.len(), cars.len());
        for (i, car) in cars.iter().enumerate() {
            let on_street = |v: f32| (0..=3).any(|s| (v - c.street(s)).abs() < road / 2.0);
            assert!(on_street(car.pos[0]) || on_street(car.pos[2]), "{car:?}");
            for other in &cars[..i] {
                let gap = (Vector::from(car.pos) - Vector::from(other.pos)).length();
                assert!(gap > 2.4, "two cars {gap} m apart in a {road} m street");
            }
        }
    }
}

#[test]
fn a_city_never_takes_the_place_of_something_in_the_file() {
    let file = json!({"city": {"blocks": 3, "cars": 4}, "objects": [
        {"id": "city3", "kind": "box", "pos": [0, 1, 0]},
        {"id": "traffic1", "kind": "crate", "pos": [0, 3, 0]}]});
    let h = Host::new(&file.to_string()).unwrap();
    let saved = Manifest::parse(&h.save_json()).unwrap();
    let ids: Vec<&str> = saved.objects.iter().map(|o| o.id.as_str()).collect();
    assert_eq!(ids, ["city3", "traffic1"]);

    // Everyone calls every moving thing by the same name.
    let c = Client::new(&h.world.manifest.public_json()).unwrap();
    let names = |w: &World| w.slots.iter().map(|s| s.as_ref().unwrap().0.clone()).collect::<Vec<_>>();
    assert_eq!(names(&h.world), names(&c.world));
    assert_eq!(names(&h.world).len(), 1 + 4 + 2, "the crate, four that drive and two that are parked");
}
