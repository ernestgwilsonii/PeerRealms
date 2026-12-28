//! Tests of the rules, one file for each subject. Most of them simply play: a
//! real host and a real client, joined by a connection as bad as we like.
mod cars;
mod city;
mod client;
mod ducking;
mod host;
mod manifest;
mod movement;
mod net;
mod robustness;
mod seats;
mod traffic;
mod weapons;

use crate::client::Client;
use crate::host::Host;
use crate::manifest::Manifest;
use crate::net::{Reader, write_inputs};
use crate::sim::{Body, Input, STAND, World, unpack_angle};
use rapier3d::prelude::{Ray, RigidBody, Rotation, Vector};
use serde_json::{Value, json};

/// A flat realm with these objects in it.
fn realm(objects: Value) -> String {
    json!({"name": "t", "terrain": {"height": 0.0}, "rules": {"build": "own"}, "objects": objects}).to_string()
}

/// A realm that is all city, with this many cars driving about.
fn town(cars: u32) -> String {
    json!({"name": "t", "terrain": {"biome": "city", "height": 0.0, "seed": 5}, "city": {"blocks": 5, "cars": cars, "people": 10}, "objects": []}).to_string()
}

/// Lets somebody in who has already taken a step, so that everyone can see them.
fn guest(h: &mut Host, key: &str, admin: bool) -> u16 {
    let id = h.join(key, key, "", "", admin).unwrap();
    h.on_input(id, &write_inputs(&[Input { seq: 1, ..Default::default() }]));
    id
}

fn steps(h: &mut Host, n: u32) {
    for _ in 0..n {
        h.step();
    }
}

/// What a page sends when somebody wants to get into the nearest car, or out of this one.
const USE: &str = r#"{"t":"use"}"#;

/// The car, crate or ball in this network slot.
fn thing(h: &mut Host, slot: u16) -> &mut RigidBody {
    let body = h.world.slots[slot as usize].as_ref().unwrap().1;
    &mut h.world.physics.bodies[body]
}

/// Somebody who stands here, and does nothing.
fn at(pos: Vector) -> Body {
    Body { pos, ..Default::default() }
}

/// How high the ground itself is here, whatever else lies on it.
fn ground_at(world: &World, x: f32, z: f32) -> f32 {
    let ground = &world.physics.colliders[world.ground];
    // A little to the side, because a ray right along the grid can slip through.
    let down = Ray::new(Vector::new(x + 0.003, 500.0, z + 0.001), -Vector::Y);
    500.0 - ground.shape().cast_ray(ground.position(), &down, 1000.0, true).expect("there is no ground")
}

/// What the host has to say, and to whom. None is everyone.
fn said(h: &mut Host) -> Vec<(Option<u16>, Value)> {
    h.drain().into_iter().map(|o| (o.to, serde_json::from_str(&o.json).unwrap())).collect()
}

/// A snapshot, taken apart without the help of the client.
struct Snapshot {
    tick: u32,
    ack: u32,
    pos: Vector,
    vel: Vector,
    grounded: bool,
    ducked: bool,
    car: Option<u16>,
    seat: u8,
    heading: f32,
    people: Vec<Person>,
    things: Vec<(u16, Vector, Rotation)>,
}
struct Person {
    id: u16,
    pos: Vector,
    yaw: f32,
    doing: u8,
}

/// What the host tells this player just now.
fn told(h: &Host, id: u16) -> Snapshot {
    let packet = h.snapshot(id);
    let mut r = Reader(&packet[1..]);
    let s = read_snapshot(&mut r).expect("the host made a snapshot that ends too early");
    assert!(r.0.is_empty(), "{} bytes too many in a snapshot", r.0.len());
    s
}

fn read_snapshot(r: &mut Reader) -> Option<Snapshot> {
    let (tick, ack, pos, vel, flags) = (r.u32()?, r.u32()?, r.vec()?, r.vec()?, r.u8()?);
    let mut s = Snapshot {
        tick,
        ack,
        pos,
        vel,
        grounded: flags & 1 != 0,
        ducked: flags & 2 != 0,
        car: Some(r.u16()?).filter(|c| *c != u16::MAX),
        seat: r.u8()?,
        heading: r.f32()?,
        people: vec![],
        things: vec![],
    };
    for _ in 0..r.u16()? {
        s.people.push(Person { id: r.u16()?, pos: r.vec()?, yaw: unpack_angle(r.i16()?), doing: r.u8()? });
    }
    for _ in 0..r.u16()? {
        s.things.push((r.u16()?, r.vec()?, r.quat()?));
    }
    Some(s)
}

/// What the page draws, taken apart again.
struct View {
    spawned: bool,
    pos: Vector,
    doing: u8,
    /// Number, place, heading and what they are doing.
    people: Vec<(u16, Vector, f32, u8)>,
    things: Vec<(u16, Vector, Rotation)>,
}

/// What the page draws now.
fn view(c: &Client, now: f64) -> View {
    view_between(c, now, 1.0)
}

/// What a fast screen draws between two steps, this far on the way to the latest one.
/// Everything in it is a number that can be drawn.
fn view_between(c: &Client, now: f64, alpha: f32) -> View {
    let flat = c.view(now, alpha);
    assert!(flat.iter().all(|v| v.is_finite()), "{flat:?}");
    let mut rest = flat.iter().copied();
    let mut next = || rest.next().expect("the view ends too early");
    let vec = |next: &mut dyn FnMut() -> f32| Vector::new(next(), next(), next());
    let v = View {
        spawned: next() == 1.0,
        pos: vec(&mut next),
        doing: next() as u8,
        people: (0..next() as usize).map(|_| (next() as u16, vec(&mut next), next(), next() as u8)).collect(),
        things: (0..next() as usize)
            .map(|_| (next() as u16, vec(&mut next), Rotation::from_xyzw(next(), next(), next(), next())))
            .collect(),
    };
    assert_eq!(rest.next(), None, "the view is longer than what it says it holds");
    v
}

/// One person in a realm of their own, without host or network.
struct Alone {
    world: World,
    body: Body,
}
impl Alone {
    fn new(file: Value) -> Self {
        let world = World::new(Manifest::parse(&file.to_string()).unwrap(), true);
        let body = Body { pos: world.spawn_point(0), ..Default::default() };
        Self { world, body }
    }
    /// Standing on level ground, with these things around the middle.
    fn among(objects: Value) -> Self {
        let mut a = Self::new(json!({"terrain": {"height": 0, "size": 60}, "spawn": [0, 0, 0], "objects": objects}));
        a.hold(30, STILL, 0.0, 0);
        assert!(a.body.grounded, "{:?}", a.body);
        a
    }
    /// Holds the controls like this for a while. Returns how far that took them.
    fn hold(&mut self, ticks: u32, (x, z): (f32, f32), yaw: f32, buttons: u8) -> Vector {
        let from = self.body.pos;
        for _ in 0..ticks {
            self.world.step_character(&mut self.body, &Input::new(0, x, z, yaw, buttons));
        }
        self.body.pos - from
    }
    /// The same, looking straight on. Returns how high above the ground their feet got.
    fn highest(&mut self, ticks: u32, way: (f32, f32), buttons: u8) -> f32 {
        let feet = |_| {
            self.hold(1, way, 0.0, buttons);
            self.body.pos.y - STAND
        };
        (0..ticks).map(feet).fold(0.0, f32::max)
    }
}

const STILL: (f32, f32) = (0.0, 0.0);
const FORWARD: (f32, f32) = (0.0, -1.0);

/// Runs host and client together with `delay` ticks each way and packet loss.
struct Link {
    host: Host,
    client: Client,
    id: u16,
    up: Vec<(u32, Vec<u8>)>,
    down: Vec<(u32, Vec<u8>)>,
    t: u32,
    delay: u32,
    /// Percent of the packets that never arrive.
    loss: u32,
}
impl Link {
    fn new(realm: &str, delay: u32, loss: u32) -> Self {
        let mut host = Host::new(realm).unwrap();
        let id = host.join("k1", "Ann", "#ff0000", "Male_Adult_04", false).unwrap();
        let welcome: Value = serde_json::from_str(&host.drain()[0].json).unwrap();
        let client = Client::new(&welcome["realm"].to_string()).unwrap();
        Self { host, client, id, up: vec![], down: vec![], t: 0, delay, loss }
    }
    fn run(&mut self, ticks: u32, x: f32, z: f32, buttons: u8) {
        for _ in 0..ticks {
            self.t += 1;
            let t = self.t;
            let lost =
                |salt: u32| self.loss > 0 && (t.wrapping_mul(2_654_435_761) >> 8).wrapping_add(salt) % 100 < self.loss;
            let pkt = self.client.step(x, z, 0.0, buttons);
            if !lost(0) {
                self.up.push((t + self.delay, pkt))
            }
            for (_, b) in self.up.extract_if(.., |(at, _)| *at <= t) {
                self.host.on_input(self.id, &b)
            }
            if self.host.step() && !lost(37) {
                self.down.push((t + self.delay, self.host.snapshot(self.id)))
            }
            let now = self.now();
            for (_, b) in self.down.extract_if(.., |(at, _)| *at <= t) {
                self.client.on_snapshot(&b, now);
            }
        }
    }
    /// The time on the player's clock, in milliseconds.
    fn now(&self) -> f64 {
        self.t as f64 * 16.667
    }
    fn pos(&self) -> [f32; 3] {
        self.client.body.pos.into()
    }
}
