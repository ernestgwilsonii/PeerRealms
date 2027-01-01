//! The player's side: moves you instantly (prediction), then quietly corrects
//! against the host (reconciliation), and glides everyone else between
//! snapshots (interpolation).
use crate::car::SEATS;
use crate::manifest::{MAX_DYNAMIC, MAX_FLAT, MAX_OBJECTS, Manifest, Object};
use crate::net::{Reader, SNAPSHOT, write_inputs};
use crate::sim::{Body, DUCK_BIT, Emote, Input, STAND, World, height_at, unpack_angle};
use rapier3d::prelude::*;
use std::collections::{BTreeMap, VecDeque};

const TICK_MS: f64 = 1000.0 / 60.0;
/// How far in the past other players are drawn: two snapshots plus jitter.
const DELAY_TICKS: f64 = 8.0;

type PlayerSample = (f64, Vector, f32, u8);
type BodySample = (f64, Vector, Rotation);

/// One player's copy of a realm.
pub struct Client {
    /// What there is to bump into.
    pub world: World,
    /// You, a little ahead of what the host knows.
    pub body: Body,
    emote: Emote,
    /// Whether you wanted to be low in the latest step.
    low: bool,
    prev: Vector,
    prev_heading: f32,
    seq: u32,
    pending: VecDeque<Input>,
    /// Leftover correction, blended away so fixes are invisible.
    error: Vector,
    last_tick: u32,
    clock: Option<f64>,
    others: BTreeMap<u16, VecDeque<PlayerSample>>,
    things: BTreeMap<u16, VecDeque<BodySample>>,
    spawned: bool,
    /// How often the host put us somewhere else than predicted.
    pub corrections: u32,
}

impl Client {
    /// Starts from the realm in the host's welcome message. The error says what is wrong with it.
    pub fn new(manifest_json: &str) -> Result<Self, String> {
        let world = World::new(Manifest::received(manifest_json)?, false);
        let pos = world.spawn_point(0);
        Ok(Self {
            world,
            body: Body { pos, ..Default::default() },
            emote: Emote::default(),
            low: false,
            prev: pos,
            prev_heading: 0.0,
            seq: 0,
            pending: VecDeque::new(),
            error: Vector::ZERO,
            last_tick: 0,
            clock: None,
            others: BTreeMap::new(),
            things: BTreeMap::new(),
            spawned: false,
            corrections: 0,
        })
    }

    /// One 60 Hz step of the local player. Returns the packet to send.
    pub fn step(&mut self, x: f32, z: f32, yaw: f32, buttons: u8) -> Vec<u8> {
        if !self.spawned {
            return vec![];
        }
        self.seq += 1;
        let i = Input::new(self.seq, x, z, yaw, buttons);
        self.prev = self.body.pos;
        self.prev_heading = self.body.heading;
        self.world.physics.step();
        self.pending.push_back(i);
        let i = self.body.heed(&i);
        self.emote.step(&i);
        self.low = buttons & DUCK_BIT != 0;
        self.world.step_body(&mut self.body, &i);
        if self.pending.len() > 180 {
            self.pending.pop_front();
        }
        self.error *= 0.88;
        write_inputs(self.pending.make_contiguous())
    }

    /// Starts a gesture. You see it at once, the others when the host has been told as well.
    pub fn emote(&mut self, id: u8) {
        self.emote = Emote::new(id);
    }

    /// You have fired, and need your hands for that.
    pub fn end_emote(&mut self) {
        self.emote = Emote::default();
    }

    /// Takes in what the host sent. False when it was late, repeated or broken.
    pub fn on_snapshot(&mut self, bytes: &[u8], now_ms: f64) -> bool {
        self.read(bytes, now_ms).is_some()
    }

    fn read(&mut self, bytes: &[u8], now_ms: f64) -> Option<()> {
        let mut r = Reader(bytes);
        if r.u8()? != SNAPSHOT {
            return None;
        }
        let tick = r.u32()?;
        if tick <= self.last_tick {
            return None;
        } // late or duplicated
        self.last_tick = tick;
        let t = tick as f64;
        let ack = r.u32()?;
        let (pos, vel, flags) = (r.vec()?, r.vec()?, r.u8()?);
        let me = Body {
            pos,
            vel,
            grounded: flags & 1 != 0,
            ducked: flags & 2 != 0,
            stale: flags >> 2,
            car: Some(r.u16()?).filter(|c| *c != u16::MAX),
            seat: r.u8()?.min(SEATS - 1),
            heading: r.f32()?,
        };

        let offset = now_ms - t * TICK_MS;
        self.clock = Some(match self.clock {
            Some(c) if (c - offset).abs() < 250.0 => c + (offset - c) * 0.05,
            _ => offset,
        });

        for _ in 0..r.u16()? {
            let (id, pos, yaw, anim) = (r.u16()?, r.vec()?, unpack_angle(r.i16()?), r.u8()?);
            push(self.others.entry(id).or_default(), (t, pos, yaw, anim));
        }
        // Whoever is not in this snapshot has left.
        self.others.retain(|_, q| q.back().is_some_and(|s| s.0 == t));
        for _ in 0..r.u16()? {
            let (slot, pos, rot) = (r.u16()?, r.vec()?, r.quat()?);
            let q = self.things.entry(slot).or_default();
            // It was resting until now: don't glide from an ancient sample.
            if let Some(last) = q.back().copied()
                && t - last.0 > 12.0
            {
                q.clear();
                q.push_back((t - 3.0, last.1, last.2));
            }
            push(q, (t, pos, rot));
            if let Some(Some((_, h))) = self.world.slots.get(slot as usize)
                && let Some(b) = self.world.physics.bodies.get_mut(*h)
            {
                b.set_position(Pose::from_parts(pos, rot), true);
            }
        }

        // Rewind to the host's truth, replay what it hasn't seen yet.
        while self.pending.front().is_some_and(|i| i.seq <= ack) {
            self.pending.pop_front();
        }
        let shown = self.body.pos + self.error;
        let mut b = me;
        for i in &self.pending {
            let i = b.heed(i);
            self.world.step_body(&mut b, &i);
        }
        if (b.pos - self.body.pos).length_squared() > 1e-6 || !self.spawned {
            self.corrections += 1;
        }
        let shift = b.pos - self.body.pos;
        self.prev_heading += b.heading - self.body.heading;
        // You sit in a car at once. Otherwise it would glide in from where you stood.
        let boards = b.car.is_some() && b.car != self.body.car;
        self.body = b;
        self.prev += shift;
        self.error = shown - b.pos;
        if !self.spawned || boards || self.error.length() > 4.5 {
            self.error = Vector::ZERO; // teleport
            self.prev = b.pos;
        }
        self.spawned = true;
        Some(())
    }

    /// Something was built. The host decided that, so it is only refused when no
    /// honest host would send it: without an id, or beyond what a realm can hold.
    pub fn add(&mut self, o: Object) -> bool {
        let placed = self.world.manifest.objects.iter().filter(|o| !o.made).count();
        let flat = self.world.manifest.objects.iter().filter(|o| o.is_flat()).count();
        if o.id.is_empty() || placed >= MAX_OBJECTS + MAX_DYNAMIC || (o.is_flat() && flat >= MAX_FLAT) {
            return false;
        }
        self.world.add(o);
        self.world.physics.step();
        true
    }
    /// Something was taken away.
    pub fn remove(&mut self, id: &str) {
        if let Some(o) = self.world.remove(id) {
            if let Some(n) = o.net {
                self.things.remove(&n);
            }
            self.world.physics.step();
        }
    }

    /// Distance to the first solid thing, for the camera and the build cursor, and which way its surface faces.
    pub fn ray(&self, from: Vector, dir: Vector, max: f32) -> Option<(f32, Vector)> {
        self.cast(from, dir, max, &[]).map(|(_, far, normal)| (far, normal))
    }

    /// The same for a shot, which goes on through the things in `past`: their player has taken or opened them. It says what
    /// it has hit, too. The ground has no id. Beyond the edge of the realm there is nothing to hit.
    pub fn strike(&self, from: Vector, dir: Vector, max: f32, past: &[String]) -> Option<(f32, Vector, &str)> {
        let World { placed, edge, .. } = &self.world;
        let past: Vec<_> = past.iter().filter_map(|id| placed.get(id)).map(|(_, c)| *c).chain(*edge).collect();
        let (hit, far, normal) = self.cast(from, dir, max, &past)?;
        let id = placed.iter().find(|(_, (_, c))| *c == hit).map_or("", |(id, _)| id);
        Some((far, normal, id))
    }

    fn cast(
        &self,
        from: Vector,
        dir: Vector,
        max: f32,
        past: &[ColliderHandle],
    ) -> Option<(ColliderHandle, f32, Vector)> {
        let dir = dir.normalize_or_zero();
        let there = |c, _: &Collider| !past.contains(&c);
        let mut filter = QueryFilter::default().predicate(&there);
        // Never your own car: the camera looks past it.
        if let Some(h) = self.body.car.and_then(|c| self.world.car_body(c)) {
            filter = filter.exclude_rigid_body(h)
        }
        let q = self.world.physics.query_pipeline_with_filter(filter);
        let cast = |from: Vector| {
            let (what, hit) = q.cast_ray_and_get_normal(&Ray::new(from, dir), max, true)?;
            Some((what, hit.time_of_impact, hit.normal))
        };
        let hit = cast(from);
        // A ray right along the grid of the ground can slip through, and people do look that way: they arrive at 0, 0
        // and look straight on. When it ends below the ground, one beside it finds what it has missed.
        let end = from + dir * hit.map_or(max, |(_, far, _)| far);
        let slipped = end.y < height_at(&self.world.manifest.terrain, end.x, end.z) - 0.05;
        if slipped { cast(from + Vector::new(0.003, 0.0, 0.001)).or(hit) } else { hit }
    }

    /// Flat array for the renderer: [spawned, x, y, z, anim, nPlayers,
    /// (id, x, y, z, yaw, anim)…, nThings, (slot, x, y, z, qx, qy, qz, qw)…]
    pub fn view(&self, now_ms: f64, alpha: f32) -> Vec<f32> {
        let alpha = alpha.clamp(0.0, 1.0);
        let mut p = self.prev.lerp(self.body.pos, alpha) + self.error;
        let at = self.clock.map_or(0.0, |c| (now_ms - c) / TICK_MS - DELAY_TICKS);
        let driving = self.body.car.filter(|_| self.body.seat == 0);
        if let Some(q) = self.body.car.filter(|_| self.body.seat > 0).and_then(|c| self.things.get(&c)) {
            // A passenger sits still in the car as it is drawn.
            let (a, b, k) = around(q, at, |s| s.0);
            p = a.1.lerp(b.1, k) + Vector::new(0.0, STAND, 0.0);
        }
        let anim = self.body.animation(&self.emote);
        let mut out = vec![self.spawned as u8 as f32, p.x, p.y, p.z, anim as f32, self.others.len() as f32];
        for (id, q) in &self.others {
            let (a, b, k) = around(q, at, |s| s.0);
            let far = (b.1 - a.1).length() > 4.0; // teleported
            let pos = if far { b.1 } else { a.1.lerp(b.1, k) };
            out.extend([*id as f32, pos.x, pos.y, pos.z, turned(a.2, b.2, k), b.3 as f32]);
        }
        let shown = || self.things.iter().filter(|(s, _)| Some(**s) != driving);
        out.push((shown().count() + driving.is_some() as usize) as f32);
        if let Some(slot) = driving {
            let c = self.world.car_pose(p, turned(self.prev_heading, self.body.heading, alpha));
            let (t, r) = (c.translation, c.rotation);
            out.extend([slot as f32, t.x, t.y, t.z, r.x, r.y, r.z, r.w]);
        }
        for (slot, q) in shown() {
            let (a, b, k) = around(q, at, |s| s.0);
            let (pos, r) = (a.1.lerp(b.1, k), a.2.slerp(b.2, k));
            out.extend([*slot as f32, pos.x, pos.y, pos.z, r.x, r.y, r.z, r.w]);
        }
        out
    }

    /// [slot, seat, heading, speed, pitch, roll] while in a car, otherwise empty. Its nose points up by the pitch, and its
    /// right side is higher than the left one by the roll.
    pub fn car(&self) -> Vec<f32> {
        let b = &self.body;
        let Some(slot) = b.car else { return vec![] };
        let (pitch, roll) = self.world.car_tilt(b.pos, b.heading);
        vec![slot as f32, b.seat as f32, b.heading, b.vel.dot(crate::car::ahead(b.heading)), pitch, roll]
    }
    /// The cars that you can get into from here, nearest first. None while you are in one.
    pub fn cars_near(&self) -> Vec<u16> {
        if self.body.car.is_some() { vec![] } else { self.world.cars_near(&self.body) }
    }
    /// True when there is one.
    pub fn car_near(&self) -> bool {
        !self.cars_near().is_empty()
    }

    /// How you stand, as bits: 1 on something, 2 ducked, 4 ducked only because there is no room to get up, 8 swimming,
    /// 16 just put here and still holding what you held before, which does nothing until you let go of it.
    pub fn stance(&self) -> u8 {
        let b = &self.body;
        let bits = [b.grounded, b.ducked, b.ducked && !self.low, self.world.swims(b), b.stale != 0];
        bits.into_iter().rev().fold(0, |all, bit| all << 1 | bit as u8)
    }

    /// Seconds on the host's clock for what is on screen now.
    pub fn seconds(&self, now_ms: f64) -> f64 {
        self.clock.map_or(0.0, |c| (now_ms - c) / 1000.0 - DELAY_TICKS / 60.0)
    }

    /// How many of our steps the host has not confirmed yet.
    #[cfg(test)]
    pub fn latency_ticks(&self) -> u32 {
        self.pending.len() as u32
    }
}

fn push<T>(q: &mut VecDeque<T>, s: T) {
    q.push_back(s);
    if q.len() > 20 {
        q.pop_front();
    }
}

/// From one angle to another, the short way round.
fn turned(a: f32, b: f32, k: f32) -> f32 {
    use std::f32::consts::{PI, TAU};
    a + ((b - a + PI).rem_euclid(TAU) - PI) * k
}

/// The two samples either side of `at`, and how far between them we are.
fn around<T: Copy>(q: &VecDeque<T>, at: f64, time: impl Fn(&T) -> f64) -> (T, T, f32) {
    let i = q.iter().rposition(|s| time(s) <= at).unwrap_or(0);
    let a = q[i];
    let b = q.get(i + 1).copied().unwrap_or(a);
    let span = time(&b) - time(&a);
    let k = if span > 0.0 { ((at - time(&a)) / span).clamp(0.0, 1.0) } else { 0.0 };
    (a, b, k as f32)
}
