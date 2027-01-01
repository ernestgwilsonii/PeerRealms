//! The cars that drive about in a city by themselves. Only the host runs them.
//! They keep to their lane and to the lights, give way, stop for people, and
//! anyone can take one that has stopped.
use crate::car::{ahead, reach};
use crate::city::{City, Dice, hash, light, round};
use crate::manifest::{Manifest, Object};
use crate::sim::{DT, World};
use rapier3d::prelude::Vector;
use std::f32::consts::FRAC_PI_2;

/// Metres that the city's cars leave between them and that of a player.
const GAP: f32 = 1.5;
/// How hard they brake at most, in metres per second squared.
const BRAKES: f32 = 9.0;

/// Someone else's car on its way through the city.
#[derive(Clone, Debug, Default)]
pub struct Driver {
    /// Network slot of the car.
    pub slot: u16,
    /// The crossing it left, the way it drives, and how far it has come.
    node: [i32; 2],
    dir: u8,
    s: f32,
    /// Where it turns at the next crossing.
    next: u8,
    /// Metres per second.
    pub v: f32,
    seed: u32,
    /// Ticks it has stood still away from a red light.
    stuck: u32,
    /// Ticks for which it goes on regardless of the others.
    pushy: u32,
    /// A player has taken this car.
    pub away: bool,
}

/// Everyone who drives in a city.
#[derive(Default)]
pub struct Traffic {
    /// The streets they follow.
    pub city: City,
    /// One for each car, also while a player has it.
    pub drivers: Vec<Driver>,
}

impl Traffic {
    /// Fills the streets of a world: with cars that drive, and with others at the kerb.
    pub fn new(world: &mut World) -> Self {
        let Manifest { city, terrain, .. } = &world.manifest;
        let city = *city;
        if city.none() {
            return Self::default();
        }
        let (cars, mut drivers) = city.cars(terrain.seed);
        for (i, mut o) in cars.into_iter().enumerate() {
            o.id = format!("traffic{i}");
            // The file may have something by that name already.
            while world.manifest.objects.iter().any(|x| x.id == o.id) {
                o.id.push('x');
            }
            let slot = world.add(o).net.unwrap_or(u16::MAX);
            if let Some(d) = drivers.get_mut(i) {
                d.slot = slot
            }
        }
        world.physics.step(); // now they are solid
        Self { city, drivers }
    }

    /// Who drives the car in this slot, if it is one of the city's.
    pub fn of(&self, slot: u16) -> Option<&Driver> {
        self.drivers.iter().find(|d| d.slot == slot)
    }
    /// A player gets in: from now on the city leaves this car alone.
    pub fn take(&mut self, slot: u16) {
        if let Some(d) = self.drivers.iter_mut().find(|d| d.slot == slot) {
            d.away = true;
            d.v = 0.0
        }
    }

    /// Sends an abandoned car back into the traffic, out of everyone's sight if it can.
    pub fn give_back(&mut self, slot: u16, people: &[Vector]) {
        let city = self.city;
        let Some(i) = self.drivers.iter().position(|d| d.slot == slot) else { return };
        let others: Vec<Vector> = self.drivers.iter().filter(|d| !d.away).map(|d| city.place(d).0).collect();
        let n = city.blocks as i32 + 1;
        for k in 0..60u32 {
            let r = |s: u32| hash(self.drivers[i].seed ^ s, k);
            let mut d = Driver {
                slot,
                node: [(r(1) * n as f32) as i32, (r(2) * n as f32) as i32],
                dir: (r(3) * 4.0) as u8 % 4,
                s: 10.0,
                seed: self.drivers[i].seed ^ k,
                ..Default::default()
            };
            if !city.leads(d.node, d.dir) {
                continue;
            }
            d.next = city.choose(&mut d);
            let p = city.place(&d).0;
            if others.iter().any(|o| (*o - p).length() < 14.0) || people.iter().any(|o| (*o - p).length() < 70.0) {
                continue;
            }
            self.drivers[i] = d;
            return;
        }
    }

    /// One tick. `obstacles` are cars driven or left by players, with their heading, and people on foot, without one.
    pub fn step(&mut self, seconds: f32, obstacles: &[(Vector, Option<f32>)]) {
        let city = self.city;
        let poses: Vec<(Vector, f32)> = self.drivers.iter().map(|d| city.place(d)).collect();
        let before = self.drivers.clone();
        for (i, d) in self.drivers.iter_mut().enumerate() {
            if d.away {
                continue;
            }
            let (p, heading) = poses[i];
            let f = ahead(heading);
            let right = Vector::new(-f.z, 0.0, f.x);
            let turning = d.next != d.dir;
            let easy = 11.5 + (i % 5) as f32 * 0.6;
            let slow = |v: f32, room: f32| (v * v + 2.0 * 3.2 * room.max(0.0)).sqrt();
            let mut top =
                if turning { if d.s > city.block { 5.0 } else { easy.min(slow(5.0, city.block - d.s)) } } else { easy };

            let node = step(d.node, d.dir);
            let line = city.block - 6.4;
            let mut red = false;
            if d.s < line + 0.4 {
                let sign = light(node, d.dir, seconds);
                let mut wait = sign == 2 || (sign == 1 && d.v * d.v / 12.0 < line - d.s);
                red = wait;
                if !wait && d.s > line - 14.0 {
                    let left = (d.next + 4 - d.dir) % 4 == 3;
                    let others = before.iter().enumerate().any(|(j, o)| {
                        if j == i || o.away {
                            return false;
                        }
                        // Never stop on the crossing: is there room behind the last car?
                        let full = o.node == node && o.dir == d.next && o.s < 8.0 && o.v < 3.0;
                        // Turning left gives way to those coming the other way.
                        // Two of them turning left would cross: the one further on goes first.
                        let also = (o.next + 4 - o.dir) % 4 == 3;
                        // But not to somebody who waits as well, for a street that is full.
                        let coming = left
                            && o.dir == (d.dir + 2) % 4
                            && step(o.node, o.dir) == node
                            && (o.stuck < 60 || o.v > 0.0)
                            && if also {
                                // Or the one that cannot stop before the crossing any more.
                                o.s + o.v * o.v / (2.0 * BRAKES) > line + 0.4
                                    || (o.s, j) > (d.s, i) && o.s > line - 14.0
                            } else {
                                // The turn takes almost five seconds. This is how far they get
                                // in that time, gaining speed all the way.
                                let far = o.v * 5.0 + 32.0;
                                o.s > city.block - far && (o.v > 0.5 || o.s > city.block - 12.0)
                            };
                        full || coming
                    });
                    let players =
                        obstacles.iter().any(|(at, car)| car.is_some_and(|h| city.fills(node, d.next, *at, h)));
                    wait = others || players;
                }
                if wait {
                    top = top.min(slow(0.0, line - d.s));
                    if line - d.s < 0.3 {
                        top = 0.0
                    }
                }
            }

            let mut room = f32::MAX;
            let see = |at: Vector, half: f32, long: f32| {
                let off = at - p;
                let (along, across) = (off.dot(f), off.dot(right).abs());
                if along > 0.5 && along < 32.0 && across < half && off.y.abs() < 2.5 { along - long } else { f32::MAX }
            };
            // After a long wait for each other, someone has to go first.
            if d.stuck > 480 + i as u32 * 20 {
                d.pushy = 240;
                d.stuck = 0
            }
            d.pushy = d.pushy.saturating_sub(1);
            for (j, (at, h)) in poses.iter().enumerate() {
                // But nobody drives into the back of a car that goes the same way.
                if j != i && !before[j].away && (d.pushy == 0 || ahead(*h).dot(f) > 0.87) {
                    room = room.min(see(*at, 1.9, 5.6))
                }
            }
            for (at, car) in obstacles {
                room = room.min(match car {
                    None => see(*at, 1.7, 4.2),
                    Some(h) if turning => city.until(d, *at, *h) - GAP,
                    // It takes up more of the street when it stands at an angle.
                    Some(h) => {
                        let ((nose, side), (long, wide)) = (reach(0.0), reach(h - heading));
                        see(*at, side + wide, nose + long + GAP)
                    }
                })
            }
            if room < f32::MAX {
                top = top.min(if room < 0.2 { 0.0 } else { slow(0.0, room) })
            }

            let change = if top > d.v { 2.6 } else { BRAKES } * DT;
            d.v += (top - d.v).clamp(-change, change);
            d.stuck = if d.v > 0.3 {
                d.stuck.saturating_sub(4)
            } else if red {
                0
            } else {
                d.stuck + 1
            };
            d.s += d.v * DT;
            let whole = city.block + city.through(d);
            if d.s >= whole {
                d.s -= whole;
                d.node = node;
                d.dir = d.next;
                d.next = city.choose(d);
            }
        }
    }

    /// Slot, place, heading and speed of every car on its way.
    pub fn poses(&self) -> impl Iterator<Item = (u16, Vector, f32, f32)> + '_ {
        self.drivers.iter().filter(|d| !d.away).map(|d| {
            let (p, h) = self.city.place(d);
            (d.slot, p, h, d.v)
        })
    }
}

/// Where cars drive in a city.
impl City {
    /// Cars on the move, and after them those at the kerb. Only the first have a driver.
    pub fn cars(&self, seed: u32) -> (Vec<Object>, Vec<Driver>) {
        let mut d = Dice(seed ^ 0x00C0_FFEE, 0);
        let n = self.blocks as i32;
        let mut objects = vec![];
        let car = |d: &mut Dice, x: f32, z: f32, heading: f32| {
            let style = d.pick(&["sedan", "sedan", "sedan", "suv", "suv", "taxi", "taxi", "van", "sport"]);
            Object {
                kind: "car".into(),
                pos: [round(x), 0.0, round(z)],
                rot: [0.0, heading.to_degrees(), 0.0],
                text: style.into(),
                color: match style {
                    "taxi" => "#e8a90c",
                    "van" => d.pick(&["#e9ebec", "#dfe3e6", "#33506e"]),
                    _ => d.pick(&[
                        "#e6e8ea", "#9aa0a6", "#25282d", "#15181d", "#7d1a1f", "#1f3f6b", "#5a6b62", "#b9b3a6",
                        "#3c4a58",
                    ]),
                }
                .into(),
                made: true,
                ..Default::default()
            }
        };
        let mut drivers: Vec<Driver> = vec![];
        for _ in 0..self.cars * 8 {
            if drivers.len() as u32 == self.cars {
                break;
            }
            let mut new = Driver {
                node: [(d.roll() * (n + 1) as f32) as i32, (d.roll() * (n + 1) as f32) as i32],
                dir: (d.roll() * 4.0) as u8 % 4,
                seed: d.1 ^ seed,
                ..Default::default()
            };
            if !self.leads(new.node, new.dir) {
                continue;
            }
            new.s = d.between(4.0, self.block - 12.0);
            new.next = self.choose(&mut new);
            let (p, h) = self.place(&new);
            if drivers.iter().any(|o| (self.place(o).0 - p).length() < 9.0) {
                continue;
            }
            objects.push(car(&mut d, p.x, p.z, h));
            drivers.push(new);
        }
        let parked = if n > 0 { self.cars / 2 } else { 0 };
        let mut taken: Vec<Vector> = vec![];
        for _ in 0..parked * 4 {
            if taken.len() as u32 == parked {
                break;
            }
            let dir = (d.roll() * 4.0) as u8 % 4;
            let node = [(d.roll() * (n + 1) as f32) as i32, (d.roll() * (n + 1) as f32) as i32];
            if !self.leads(node, dir) || !self.leads(node, (dir + 1) % 4) {
                continue;
            }
            let (f, r) = (way(dir), way((dir + 1) % 4));
            let p = self.cross(node)
                + f * (self.road / 2.0 + 9.0 + (d.roll() * (self.block - 24.0) / 6.5).floor() * 6.5)
                + r * (self.road / 2.0 - 1.15);
            if taken.iter().any(|t| (*t - p).length() < 6.0) {
                continue;
            }
            taken.push(p);
            objects.push(car(&mut d, p.x, p.z, -(dir as f32) * FRAC_PI_2));
        }
        (objects, drivers)
    }

    /// The middle of a crossing.
    fn cross(&self, n: [i32; 2]) -> Vector {
        Vector::new(self.street(n[0]), 0.0, self.street(n[1]))
    }
    /// Is there a street from this crossing in that direction?
    fn leads(&self, n: [i32; 2], dir: u8) -> bool {
        let t = step(n, dir);
        (0..=self.blocks as i32).contains(&t[0]) && (0..=self.blocks as i32).contains(&t[1])
    }

    /// Where to go after the next crossing. Straight on is twice as likely as a turn.
    fn choose(&self, d: &mut Driver) -> u8 {
        d.seed = d.seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let at = step(d.node, d.dir);
        let open: Vec<u8> = [0, 0, 1, 3].into_iter().map(|t| (d.dir + t) % 4).filter(|t| self.leads(at, *t)).collect();
        open[(d.seed >> 16) as usize % open.len()]
    }

    /// Whether a car that stands there leaves no room behind this crossing for one that goes on in that direction.
    fn fills(&self, node: [i32; 2], dir: u8, at: Vector, heading: f32) -> bool {
        let (f, r) = (way(dir), way((dir + 1) % 4));
        let off = at - self.cross(node) - f * (self.road / 2.0) - r * self.lane();
        let (_, wide) = reach(heading + dir as f32 * FRAC_PI_2);
        (0.0..8.0).contains(&off.dot(f)) && off.dot(r).abs() < reach(0.0).1 + wide && off.y.abs() < 2.5
    }

    /// Metres until a car that turns at the next crossing touches one that stands there. It looks round the corner.
    fn until(&self, d: &Driver, at: Vector, heading: f32) -> f32 {
        const LOOKS: f32 = 20.0;
        const STEP: f32 = 0.5;
        let (p, h) = self.place(d);
        // What is behind it or beside it does not matter.
        if (at - p).length() > LOOKS || (at - p).dot(ahead(h)) < 0.5 {
            return f32::MAX;
        }
        let whole = self.block + self.through(d);
        let (nose, side) = reach(0.0);
        let touches = |by: f32| {
            let s = d.s + by;
            let (node, dir, s) = if s < whole { (d.node, d.dir, s) } else { (step(d.node, d.dir), d.next, s - whole) };
            let (p, h) = self.place(&Driver { node, dir, s, next: d.next, ..Default::default() });
            let (f, off) = (ahead(h), at - p);
            let (long, wide) = reach(heading - h);
            off.y.abs() < 2.5 && off.dot(f).abs() < nose + long && (off.x * f.z - off.z * f.x).abs() < side + wide
        };
        (0..(LOOKS / STEP) as u32).map(|n| n as f32 * STEP).find(|by| touches(*by)).unwrap_or(f32::MAX)
    }

    /// Metres driven inside the crossing.
    fn through(&self, d: &Driver) -> f32 {
        match (d.next + 4 - d.dir) % 4 {
            0 => self.road,
            1 => (self.road / 2.0 - self.lane()) * FRAC_PI_2,
            _ => (self.road / 2.0 + self.lane()) * FRAC_PI_2,
        }
    }

    /// Where a car is and which way it points: on its lane, or in the bend it takes.
    fn place(&self, d: &Driver) -> (Vector, f32) {
        let (f, r) = (way(d.dir), way((d.dir + 1) % 4));
        let heading = -(d.dir as f32) * FRAC_PI_2;
        let start = self.cross(d.node) + f * (self.road / 2.0) + r * self.lane();
        let over = d.s - self.block;
        let turn = (d.next + 4 - d.dir) % 4;
        if over <= 0.0 || turn == 0 {
            return (start + f * d.s, heading);
        }
        let (side, radius) =
            if turn == 1 { (1.0, self.road / 2.0 - self.lane()) } else { (-1.0, self.road / 2.0 + self.lane()) };
        let (s, c) = (over / radius).sin_cos();
        (start + f * (self.block + radius * s) + r * (side * radius * (1.0 - c)), heading - side * over / radius)
    }
}

/// North, east, south, west.
fn way(d: u8) -> Vector {
    [Vector::new(0., 0., -1.), Vector::new(1., 0., 0.), Vector::new(0., 0., 1.), Vector::new(-1., 0., 0.)]
        [d as usize % 4]
}
/// The next crossing in that direction.
fn step(n: [i32; 2], d: u8) -> [i32; 2] {
    let w = way(d);
    [n[0] + w.x as i32, n[1] + w.z as i32]
}
