//! Cars. The driver's browser and the host run this same code, so steering
//! answers at once and the host still has the last word.
use crate::sim::{Body, DT, Figure, GRAVITY, Input, JUMP_BIT, RUN_BIT, STAND, STEP, World, unpack_angle};
use rapier3d::prelude::*;

/// Marks a shape in the physics as a car.
pub const TAG_CAR: u128 = 3;
/// How many people fit into one car.
pub const SEATS: u8 = 3;
/// Half width, half height and half length of the solid part, and its centre
/// above the wheels' contact points. Kerbs pass underneath.
const HALF: Vector = Vector::new(1.0, 0.4, 2.15);
const LIFT: f32 = 0.78;
const AXLE: f32 = 1.4;
const TRACK: f32 = 0.95;
/// How far its belly is above its wheels' contact points, a little less than that of the solid part.
const BELLY: f32 = 0.3;
/// How far a hill lifts a car in one step, at most.
const LIFTED: f32 = 0.5;

/// How near somebody has to be to a car to get in, in metres.
const REACH: f32 = 3.8;
/// Which parts of the car they look for: with only one, a tree would hide it. As high as people sit in it, because over
/// a wall that goes up to the hips it can still be reached.
const SEEN: [Vector; 3] = [Vector::new(0.0, 1.2, 0.0), Vector::new(0.0, 1.2, 1.7), Vector::new(0.0, 1.2, -1.7)];
/// How far below its wheels there may be ground, in metres. Nobody gets out in mid-air.
const STEP_DOWN: f32 = 2.5;
/// So high above its wheels people get out onto a hillside, when nothing else is left to them. They could jump as high.
const HILLSIDE: [f32; 2] = [1.0, 1.45];

const TOP: f32 = 24.0;
const BOOST: f32 = 34.0;
const REVERSE: f32 = 8.0;
/// Metres per second that a car loses in a second: with nobody on the pedals, when it is slow, and with the brakes
/// pressed all the way.
const ROLL: f32 = 2.5;
const BRAKE: f32 = 22.0;

/// The solid part of a car that stands at the origin.
pub fn collider() -> ColliderBuilder {
    // Lower than the moving shape, so nobody slides under a parked car.
    ColliderBuilder::compound(vec![(
        Pose::from_translation(Vector::new(0.0, 0.62, -0.2)),
        SharedShape::cuboid(HALF.x, 0.52, HALF.z),
    )])
    .user_data(TAG_CAR)
}

/// How far a car reaches from its middle along a line, and to each side of it, when it is turned from that line by so much.
pub fn reach(turned: f32) -> (f32, f32) {
    let (s, c) = turned.sin_cos();
    let (long, wide) = (HALF.z + 0.2, HALF.x);
    (long * c.abs() + wide * s.abs(), long * s.abs() + wide * c.abs())
}

/// One metre in the direction of a heading. Heading 0 looks towards -Z.
pub fn ahead(heading: f32) -> Vector {
    let (s, c) = heading.sin_cos();
    Vector::new(-s, 0.0, -c)
}

/// Which way a car's body points.
pub fn heading_of(r: &Rotation) -> f32 {
    let f = *r * Vector::new(0.0, 0.0, -1.0);
    (-f.x).atan2(-f.z)
}

/// Throws a person who stands in front of a moving car aside.
pub fn knock(b: &mut Body, at: Vector, heading: f32, vel: Vector) {
    let speed = vel.x.hypot(vel.z);
    let f = ahead(heading);
    let right = Vector::new(-f.z, 0.0, f.x);
    let off = b.pos - at;
    let (along, across) = (off.dot(f), off.dot(right));
    if speed > 3.0 && along.abs() < 2.9 && across.abs() < 1.45 && off.y.abs() < 1.3 && off.dot(vel) > 0.0 {
        let side = if across < 0.0 { -1.0 } else { 1.0 };
        b.vel = vel * 0.7 + right * side * (3.0 + speed * 0.3) + Vector::new(0.0, 5.0, 0.0);
        b.grounded = false;
    }
}

/// Only things that never move, and other cars: crates get knocked aside.
fn solid(c: &Collider) -> bool {
    !c.is_sensor() && (c.parent().is_none() || c.user_data == TAG_CAR)
}

impl World {
    /// The car in this network slot. None when the slot is empty or holds something else.
    pub fn car_body(&self, slot: u16) -> Option<RigidBodyHandle> {
        let h = self.slots.get(slot as usize)?.as_ref()?.1;
        let b = self.physics.bodies.get(h)?;
        let c = self.physics.colliders.get(*b.colliders().first()?)?;
        (c.user_data == TAG_CAR).then_some(h)
    }

    /// Height of the ground under a car and how it tilts: (height, pitch, roll).
    fn footing(&self, base: Vector, heading: f32) -> Option<(f32, f32, f32)> {
        let f = ahead(heading);
        let right = Vector::new(-f.z, 0.0, f.x);
        let predicate = |_: ColliderHandle, c: &Collider| !c.is_sensor() && c.parent().is_none();
        let q = self.physics.query_pipeline_with_filter(QueryFilter::default().predicate(&predicate));
        // How high the hill is at this place, if that is above it: a ray that begins inside of the hill finds nothing.
        let ground = &self.physics.colliders[self.ground];
        let hill = |at: Vector| {
            let from_above = Ray::new(at + Vector::Y * 3.0, -Vector::Y);
            ground.shape().cast_ray(ground.position(), &from_above, 3.0, true).map(|t| at.y + 3.0 - t)
        };
        let mut h = [0.0f32; 4];
        let mut found = 0;
        for (i, (along, across)) in
            [(AXLE, -TRACK), (AXLE, TRACK), (-AXLE, -TRACK), (-AXLE, TRACK)].into_iter().enumerate()
        {
            let from = base + f * along + right * across + Vector::new(0.0, 1.1, 0.0);
            let below = || q.cast_ray(&Ray::new(from, -Vector::Y), 4.0, true).map(|(_, t)| from.y - t);
            match hill(from).or_else(below) {
                Some(y) => {
                    h[i] = y;
                    found += 1
                }
                None => h[i] = f32::NAN,
            }
        }
        if found == 0 {
            return None;
        }
        // A wheel over an edge counts as level with the lowest one that is not.
        let low = h.iter().copied().filter(|v| v.is_finite()).fold(f32::MAX, f32::min);
        for v in &mut h {
            if !v.is_finite() {
                *v = low
            }
        }
        let pitch = ((h[0] + h[1] - h[2] - h[3]) / 2.0).atan2(2.0 * AXLE);
        let roll = ((h[1] + h[3] - h[0] - h[2]) / 2.0).atan2(2.0 * TRACK);
        // On a sharp ridge its belly carries it, not its wheels.
        let ridge = hill(base).map_or(f32::MIN, |y| y - BELLY);
        let height = (h.iter().sum::<f32>() / 4.0).max(ridge);
        Some((height, pitch.clamp(-0.7, 0.7), roll.clamp(-0.6, 0.6)))
    }

    /// How a car leans whose driver is at `pos` (character centre): how far its nose points up, and how much higher its
    /// right side is than the left one, in radians.
    pub fn car_tilt(&self, pos: Vector, heading: f32) -> (f32, f32) {
        let base = pos - Vector::new(0.0, STAND, 0.0);
        match self.footing(base, heading) {
            // In the air it keeps level.
            Some((h, pitch, roll)) if base.y - h < 0.6 => (pitch, roll),
            _ => (0.0, 0.0),
        }
    }

    /// Where a car stands when its driver is at `pos`.
    pub fn car_pose(&self, pos: Vector, heading: f32) -> Pose {
        let (pitch, roll) = self.car_tilt(pos, heading);
        let rot =
            Rotation::from_rotation_y(heading) * Rotation::from_rotation_x(pitch) * Rotation::from_rotation_z(roll);
        Pose::from_parts(pos - Vector::new(0.0, STAND, 0.0), rot)
    }

    fn car_box(&self, pos: Vector, heading: f32) -> Pose {
        let p = self.car_pose(pos, heading);
        Pose::from_parts(p.translation + p.rotation * Vector::new(0.0, LIFT, -0.2), p.rotation)
    }

    /// One tick for anybody: on foot, driving, or along for the ride.
    pub fn step_body(&mut self, b: &mut Body, input: &Input) {
        let Some(slot) = b.car else { return self.step_character(b, input) };
        let Some(h) = self.car_body(slot) else {
            b.car = None; // the car was removed
            return;
        };
        if b.seat > 0 {
            let at = self.physics.bodies[h].position();
            b.pos = at.translation + Vector::new(0.0, STAND, 0.0);
            b.heading = heading_of(&at.rotation);
            return;
        }
        self.drive(b, input, h);
    }

    fn drive(&mut self, b: &mut Body, input: &Input, own: RigidBodyHandle) {
        let (gas, steer) = (-(input.z as f32) / 127.0, input.x as f32 / 127.0);
        let hand = input.buttons & JUMP_BIT != 0;
        let wet = b.pos.y - STAND < self.manifest.terrain.water - 0.3;
        let top = if wet {
            4.0
        } else if input.buttons & RUN_BIT != 0 {
            BOOST
        } else {
            TOP
        };

        let f = ahead(b.heading);
        let right = Vector::new(-f.z, 0.0, f.x);
        let mut v = b.vel.dot(f);
        let mut slide = b.vel.dot(right);
        if b.grounded {
            // The further the pedal is pressed, the more it brakes, and never less than nothing pressed would.
            let brakes = (ROLL + (BRAKE - ROLL) * gas.abs()).max(ROLL + v.abs() * 0.5);
            v += DT
                * if hand {
                    -v.signum() * 7.0f32.min(v.abs() / DT)
                } else if gas > 0.05 {
                    if v < 0.0 { brakes } else { gas * 13.0 * (1.0 - v / top) }
                } else if gas < -0.05 {
                    if v > 0.5 { -brakes } else { gas * 8.0 * (1.0 + v / REVERSE) }
                } else {
                    -v * 0.5 - v.signum() * ROLL.min(v.abs() / DT)
                };
            slide *= 1.0 - (if hand { 1.3 } else { 8.0 }) * DT;
            let fast = v.abs();
            let turn =
                steer * v.signum() * (fast / 5.0).min(1.0) * (2.3 / (1.0 + fast / 16.0)) * if hand { 1.5 } else { 1.0 };
            let to = b.heading - turn * DT;
            // Do not swing the tail into a wall.
            if turn != 0.0 && (!self.car_blocked(b.pos, to, own) || self.car_blocked(b.pos, b.heading, own)) {
                b.heading = unpack_angle(crate::sim::pack_angle(to));
            }
            if fast < 0.15 && gas.abs() < 0.05 {
                v = 0.0;
            }
            if slide.abs() < 0.05 {
                slide = 0.0;
            }
        }
        // Momentum stays in the world, the tyres then pull it round: a drift.
        let flat = f * v + right * slide;
        b.vel = Vector::new(flat.x, (b.vel.y - GRAVITY * DT).max(-45.0), flat.z);

        // Sideways and forwards: slide along whatever is in the way.
        let start = self.car_box(b.pos, b.heading);
        let predicate = |_: ColliderHandle, c: &Collider| solid(c);
        let filter = QueryFilter::default().exclude_rigid_body(own).predicate(&predicate);
        // Beside another car the controller would hold this one fast, as it does with people. See `step_character`.
        let none = RigidBodySet::new();
        let q = QueryPipeline { bodies: &none, ..self.physics.query_pipeline_with_filter(filter) };
        // Follow the slope, or every hill would be a wall.
        let along = start.rotation * Vector::new(0.0, 0.0, -1.0);
        let want = if b.grounded {
            Vector::new(flat.x, flat.dot(f) * along.y / along.x.hypot(along.z).max(0.1), flat.z)
        } else {
            flat
        } * DT;
        let mover = rapier3d::control::KinematicCharacterController {
            offset: rapier3d::control::CharacterLength::Absolute(0.03),
            autostep: None,
            snap_to_ground: None,
            slide: true,
            max_slope_climb_angle: 1.5,
            min_slope_slide_angle: 1.5,
            ..Default::default()
        };
        let got = mover.move_shape(DT, &q, &Cuboid::new(HALF), &start, want, |_| {}).translation;
        let (went, meant) = (got.x.hypot(got.z), want.x.hypot(want.z));
        if meant > 0.01 && went < meant * 0.9 {
            b.vel.x = got.x / DT * 0.9;
            b.vel.z = got.z / DT * 0.9;
        }
        // Two cars that move in the same step may be in each other after it. The controller gets a shape out of something
        // only when it does not want to go anywhere, and here it must not get it into a wall instead.
        let there = Pose::from_parts(start.translation + got, start.rotation);
        let others = |_: ColliderHandle, c: &Collider| c.user_data == TAG_CAR;
        let others = q.with_filter(QueryFilter::default().exclude_rigid_body(own).predicate(&others));
        let out = if others.intersect_shape(there, &Cuboid::new(HALF)).next().is_some() {
            let things = |h: ColliderHandle, c: &Collider| h != self.ground && solid(c);
            let things = q.with_filter(QueryFilter::default().exclude_rigid_body(own).predicate(&things));
            mover.move_shape(DT, &things, &Cuboid::new(HALF), &there, Vector::ZERO, |_| {}).translation
        } else {
            Vector::ZERO
        };
        b.pos.x += got.x + out.x;
        b.pos.z += got.z + out.z;

        // Up and down: the wheels decide.
        let base = b.pos.y - STAND;
        let mut y = base + b.vel.y * DT;
        b.grounded = false;
        if let Some((ground, ..)) = self.footing(b.pos - Vector::new(0.0, STAND, 0.0), b.heading)
            && y <= ground
        {
            let climb = (ground - base) / DT;
            // Eased, so a kerb is a bump and a ramp is a launch. But a cliff throws nobody up who hardly moves.
            let before = b.vel.y + GRAVITY * DT;
            let most = (2.0 + b.vel.x.hypot(b.vel.z) * 1.5).min(14.0);
            b.vel.y = if before < climb { before.max(-2.0) + (climb - before.max(-2.0)) * 0.25 } else { climb }
                .clamp(-12.0, most);
            // Up a cliff it takes more than one step.
            y = ground.min(base + LIFTED);
            b.grounded = true;
        }
        b.pos.y = y + STAND;

        if !b.pos.is_finite() || !b.vel.is_finite() || b.pos.y < self.bottom - 60.0 {
            let stale = b.stale | input.held();
            *b = Body { pos: self.spawn_point(0), car: b.car, stale, ..Default::default() };
        }
    }

    fn car_blocked(&self, pos: Vector, heading: f32, own: RigidBodyHandle) -> bool {
        let predicate = |_: ColliderHandle, c: &Collider| solid(c);
        let q = self
            .physics
            .query_pipeline_with_filter(QueryFilter::default().exclude_rigid_body(own).predicate(&predicate));
        q.intersect_shape(self.car_box(pos, heading), &Cuboid::new(HALF * 0.98)).next().is_some()
    }

    /// The cars within reach of somebody who stands here, nearest first. None that is behind a wall.
    pub fn cars_near(&self, b: &Body) -> Vec<u16> {
        let feet = b.pos - Vector::new(0.0, STAND, 0.0);
        let eyes = b.eyes();
        // Walls are what never moves, except for the hills.
        let walls = QueryFilter::only_fixed().exclude_sensors().exclude_collider(self.ground);
        let walls = self.physics.query_pipeline_with_filter(walls);
        let mut near: Vec<(f32, u16)> = (0..self.slots.len() as u16)
            .filter_map(|s| {
                let car = self.physics.bodies[self.car_body(s)?].position();
                let d = car.translation - feet;
                let far = d.x.hypot(d.z);
                let seen = |part| walls.cast_ray(&Ray::new(eyes, *car * part - eyes), 1.0, true).is_none();
                (far < REACH && d.y.abs() < 2.5 && SEEN.into_iter().any(seen)).then_some((far, s))
            })
            .collect();
        near.sort_by(|a, b| a.0.total_cmp(&b.0));
        near.into_iter().map(|(_, s)| s).collect()
    }

    /// The nearest car within reach, for getting in.
    pub fn car_near(&self, b: &Body) -> Option<u16> {
        self.cars_near(b).first().copied()
    }

    /// Where somebody in a car can get out: beside their own seat, or else at the other side, behind or in front.
    /// None when there is no room, or nothing to stand on.
    pub fn way_out(&self, b: &Body) -> Option<Vector> {
        let f = ahead(b.heading);
        let left = Vector::new(f.z, 0.0, -f.x) * 1.7;
        let (own, other) = if b.seat == 1 { (-left, left) } else { (left, -left) };
        let sides = [own, other, f * -3.0, f * 3.2];
        // Level, as under a low ceiling, or up onto what they could step on to. On a steep hill the ground may be
        // higher than that on one side, and on the other the car leans over it.
        let level = sides.into_iter().flat_map(|side| [0.03, 0.25, STEP].map(|up| (up, side)));
        let mut ways = level.chain(HILLSIDE.into_iter().flat_map(|up| sides.map(|side| (up, side))));
        let person = Figure::new(false);
        let all = self.physics.query_pipeline_with_filter(QueryFilter::default().exclude_sensors());
        let mut others = QueryFilter::default().exclude_sensors();
        if let Some(own) = b.car.and_then(|s| self.car_body(s)) {
            others = others.exclude_rigid_body(own)
        }
        let others = self.physics.query_pipeline_with_filter(others);
        ways.find_map(|(up, side)| {
            let from = b.pos + Vector::Y * up;
            let to = from + side;
            let fits = all.intersect_shape(Pose::from_translation(to), &person.shape).next().is_none();
            // Not through a wall to the other side.
            let far = side.length();
            let free = fits && person.room(&others, from, side / far, far, 0.0) >= far;
            // A little to the side, because a ray right along the grid can slip through.
            let feet = to + Vector::new(0.003, -STAND, 0.001);
            let lands = || {
                let deep = STEP_DOWN + up;
                let under = others.cast_ray(&Ray::new(feet, -Vector::Y), deep, true).map(|(what, _)| what);
                if up > STEP {
                    under == Some(self.ground)
                } else {
                    under.is_some() || feet.y - self.manifest.terrain.water < deep
                }
            };
            (free && lands()).then_some(to)
        })
    }

    /// Puts somebody beside their car who has to get out, whether there is room or not.
    pub fn leave_car(&self, b: &mut Body) {
        let pos = self.way_out(b).unwrap_or_else(|| {
            // Through the roof, and when there is something above it as well, only just.
            let roof = b.pos + Vector::new(0.0, 1.65, 0.0);
            let all = self.physics.query_pipeline_with_filter(QueryFilter::default().exclude_sensors());
            let blocked = all.intersect_shape(Pose::from_translation(roof), &Figure::new(false).shape).next().is_some();
            if blocked { b.pos + Vector::new(0.0, 1.85, 0.0) } else { roof }
        });
        *b = Body { pos, ..Default::default() };
    }
}
