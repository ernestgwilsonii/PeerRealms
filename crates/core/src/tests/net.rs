//! Packets: that they arrive as they were sent, and that broken ones do no harm.
use super::*;
use crate::net::{REDUNDANCY, SNAPSHOT, Writer, read_inputs};
use crate::sim::{DUCK_BIT, pack_angle};
use std::f32::consts::{PI, TAU};

fn input(seq: u32) -> Input {
    Input { seq, x: 1, z: -2, yaw: 3, buttons: 1 }
}

#[test]
fn inputs_arrive_as_they_were_sent() {
    let sent = [
        Input::default(),
        Input { seq: 1, x: 127, z: -127, yaw: i16::MAX, buttons: 3 },
        Input { seq: u32::MAX, x: -128, z: 0, yaw: i16::MIN, buttons: 255 },
    ];
    assert_eq!(read_inputs(&write_inputs(&sent)).unwrap(), sent);
    assert!(read_inputs(&write_inputs(&[])).unwrap().is_empty());
}

#[test]
fn the_bytes_of_a_packet_stay_the_same() {
    // Pages and hosts of different age have to understand each other.
    let i = Input { seq: 0x0102_0304, x: 127, z: -127, yaw: -2, buttons: 3 };
    assert_eq!(write_inputs(&[i]), [1, 1, 4, 3, 2, 1, 127, 129, 254, 255, 3]);

    let mut h = Host::new(&realm(json!([]))).unwrap();
    let id = guest(&mut h, "k", false);
    steps(&mut h, 0x0203);
    let packet = h.snapshot(id);
    assert_eq!(packet[..9], [2, 3, 2, 0, 0, 1, 0, 0, 0], "kind, tick, last input");
    assert_eq!(packet[9..13], told(&h, id).pos.x.to_le_bytes(), "own place");
    assert_eq!(packet[33], 1, "stands on the ground");
    // Place, speed, how they stand, car, seat, heading, no people, no things.
    assert_eq!(packet.len(), 9 + 12 + 12 + 1 + 2 + 1 + 4 + 2 + 2);

    h.on_input(id, &write_inputs(&[Input::new(2, 0.0, 0.0, 0.0, DUCK_BIT)]));
    steps(&mut h, 1);
    let ducked = h.snapshot(id);
    assert_eq!((ducked[33], ducked.len()), (3, packet.len()), "ducked, and no longer than before");
}

#[test]
fn a_packet_repeats_the_latest_inputs_in_case_one_gets_lost() {
    let all: Vec<Input> = (1..=50).map(input).collect();
    let got: Vec<u32> = read_inputs(&write_inputs(&all)).unwrap().iter().map(|i| i.seq).collect();
    assert_eq!(got, (41..=50).collect::<Vec<u32>>());
}

#[test]
fn broken_input_packets_are_refused() {
    let good = write_inputs(&(1..=REDUNDANCY as u32).map(input).collect::<Vec<_>>());
    assert!(read_inputs(&good).is_some());
    for n in 0..good.len() {
        assert!(read_inputs(&good[..n]).is_none(), "cut off after {n} bytes");
    }
    let with = |at: usize, byte: u8| {
        let mut bad = good.clone();
        bad[at] = byte;
        read_inputs(&bad).is_none()
    };
    assert!(with(0, SNAPSHOT) && with(0, 0) && with(0, 255), "not an input packet");
    let mut long = good.clone();
    long[1] += 1;
    long.extend_from_slice(&good[2..11]);
    assert!(read_inputs(&long).is_none(), "one input more than there can be");
}

#[test]
fn numbers_that_are_none_are_refused() {
    for bad in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
        assert_eq!(Reader(&bad.to_le_bytes()).f32(), None);
        for v in [Vector::new(bad, 0.0, 0.0), Vector::new(0.0, bad, 0.0), Vector::new(0.0, 0.0, bad)] {
            let mut w = Writer(vec![]);
            w.vec(v);
            assert_eq!(Reader(&w.0).vec(), None, "{v}");
        }
    }
}

#[test]
fn places_arrive_exactly_and_absurd_ones_are_brought_back_within_reach() {
    let trip = |v: Vector| {
        let mut w = Writer(vec![]);
        w.vec(v);
        Reader(&w.0).vec().unwrap()
    };
    for v in [Vector::ZERO, Vector::new(-999.996, 0.000_012, 500.123), Vector::new(1000.0, -180.0, -1000.0)] {
        assert_eq!(trip(v), v);
    }
    let far = trip(Vector::new(1e30, -2e9, 3.0));
    assert!(far.is_finite() && far.length() < 1e6 && far.z == 3.0, "{far}");
}

#[test]
fn rotations_arrive_good_to_a_hundredth_of_a_degree() {
    for i in 0..2000 {
        let i = i as f32;
        let q = Rotation::from_rotation_y(i * 0.37)
            * Rotation::from_rotation_x(i * 0.73)
            * Rotation::from_rotation_z(i * 1.31);
        let mut w = Writer(vec![]);
        w.quat(q);
        assert_eq!(w.0.len(), 8);
        let got = Reader(&w.0).quat().unwrap();
        let off = 2.0 * (got - q).length().to_degrees();
        assert!(off < 0.01 && (got.length() - 1.0).abs() < 1e-5, "{q} arrives as {got}, {off} degrees off");
    }
    assert_eq!(Reader(&[0; 8]).quat(), None, "all zeros is no rotation");
}

#[test]
fn angles_arrive_good_to_a_hundredth_of_a_degree() {
    for i in -1000..=1000 {
        let angle = i as f32 * 0.02;
        let off = (unpack_angle(pack_angle(angle)) - angle + PI).rem_euclid(TAU) - PI;
        assert!(off.to_degrees().abs() < 0.01, "{angle} is {} degrees off", off.to_degrees());
    }
}

#[test]
fn a_snapshot_tells_what_the_host_knows() {
    let mut h = Host::new(&realm(json!([
        {"kind": "crate", "pos": [5, 6, 5], "rot": [20, 30, 40]},
        {"kind": "car", "pos": [-5, 0, 5], "rot": [0, 90, 0]}])))
    .unwrap();
    let (me, friend) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    h.on_input(me, &write_inputs(&[Input::new(7, 0.0, 0.0, 0.0, 0)]));
    h.on_input(friend, &write_inputs(&[Input::new(2, 1.0, 0.0, -2.0, 0)]));
    steps(&mut h, 60);
    let (mine, theirs) = (told(&h, me), told(&h, friend));
    assert_eq!((mine.tick, mine.ack, mine.car, mine.seat, mine.heading), (60, 7, None, 0, 0.0));
    assert_eq!((mine.people.len(), theirs.people.len()), (1, 1));
    for (seen, own, id) in [(&theirs.people[0], &mine, me), (&mine.people[0], &theirs, friend)] {
        assert_eq!((seen.id, seen.pos), (id, own.pos), "others see me exactly where I am");
    }
    assert!((mine.people[0].yaw + 2.0).abs() < 0.001);
    assert!(mine.grounded && mine.vel == Vector::ZERO, "stands still by now: {}", mine.vel);
    let falling = thing(&mut h, 0);
    let (slot, pos, rot) = mine.things[0];
    assert_eq!((slot, pos), (0, falling.translation()));
    assert!((rot - *falling.rotation()).length() < 1e-4);
}

#[test]
fn broken_snapshots_are_ignored() {
    let mut h = Host::new(&realm(json!([{"kind": "crate", "pos": [5, 6, 5]}]))).unwrap();
    let (me, _) = (guest(&mut h, "a", false), guest(&mut h, "b", false));
    steps(&mut h, 3);
    let good = h.snapshot(me);
    let file = h.world.manifest.public_json();
    let refused = |bytes: &[u8]| {
        // A new client each time: one that has read the tick refuses the next piece only for being late.
        let mut c = Client::new(&file).unwrap();
        !c.on_snapshot(bytes, 0.0) && !view(&c, 0.0).spawned
    };
    for n in 0..good.len() {
        assert!(refused(&good[..n]), "cut off after {n} bytes");
    }
    assert!(refused(&write_inputs(&[input(1)])), "that is no snapshot");
    let mut c = Client::new(&file).unwrap();
    steps(&mut h, 3);
    let mut nan = h.snapshot(me);
    nan[9..13].copy_from_slice(&f32::NAN.to_le_bytes());
    assert!(!c.on_snapshot(&nan, 0.0), "a place that is none");
    steps(&mut h, 3);
    assert!(c.on_snapshot(&h.snapshot(me), 0.0));
    assert_eq!(c.body.pos, told(&h, me).pos);
}
