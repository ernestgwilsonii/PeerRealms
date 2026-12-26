//! Cars. The driver's browser and the host run this same code, so steering
//! answers at once and the host still has the last word.
use crate::sim::{Body, DT, GRAVITY, Input, JUMP_BIT, RUN_BIT, STAND, World, unpack_angle};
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

const TOP: f32 = 24.0;
const BOOST: f32 = 34.0;
const REVERSE: f32 = 8.0;

/// The solid part of a car that stands at the origin.
pub fn collider() -> ColliderBuilder {
    // Lower than the moving shape, so nobody slides under a parked car.
    ColliderBuilder::compound(vec![(
        Pose::from_translation(Vector::new(0.0, 0.62, -0.2)),
        SharedShape::cuboid(HALF.x, 0.52, HALF.z),
    )])
    .user_data(TAG_CAR)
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
        let mut h = [0.0f32; 4];
        let mut found = 0;
        for (i, (along, across)) in
            [(AXLE, -TRACK), (AXLE, TRACK), (-AXLE, -TRACK), (-AXLE, TRACK)].into_iter().enumerate()
        {
            let from = base + f * along + right * across + Vector::new(0.0, 1.1, 0.0);
            match q.cast_ray(&Ray::new(from, Vector::new(0.0, -1.0, 0.0)), 4.0, true) {
                Some((_, t)) => {
                    h[i] = from.y - t;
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
        Some((h.iter().sum::<f32>() / 4.0, pitch.clamp(-0.7, 0.7), roll.clamp(-0.6, 0.6)))
    }

    /// Where a car stands when its driver is at `pos` (character centre).
    pub fn car_pose(&self, pos: Vector, heading: f32) -> Pose {
        let base = pos - Vector::new(0.0, STAND, 0.0);
        let (pitch, roll) = match self.footing(base, heading) {
            // In the air it keeps level.
            Some((h, p, r)) if base.y - h < 0.6 => (p, r),
            _ => (0.0, 0.0),
        };
        let rot =
            Rotation::from_rotation_y(heading) * Rotation::from_rotation_x(pitch) * Rotation::from_rotation_z(roll);
        Pose::from_parts(base, rot)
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
            v += DT
                * if hand {
                    -v.signum() * 7.0f32.min(v.abs() / DT)
                } else if gas > 0.05 {
                    if v < 0.0 { 22.0 } else { gas * 13.0 * (1.0 - v / top) }
                } else if gas < -0.05 {
                    if v > 0.5 { -22.0 } else { gas * 8.0 * (1.0 + v / REVERSE) }
                } else {
                    -v * 0.5 - v.signum() * 2.5f32.min(v.abs() / DT)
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
        let q = self.physics.query_pipeline_with_filter(filter);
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
        b.pos.x += got.x;
        b.pos.z += got.z;
        let (went, meant) = (got.x.hypot(got.z), want.x.hypot(want.z));
        if meant > 0.01 && went < meant * 0.9 {
            b.vel.x = got.x / DT * 0.9;
            b.vel.z = got.z / DT * 0.9;
        }

        // Up and down: the wheels decide.
        let base = b.pos.y - STAND;
        let mut y = base + b.vel.y * DT;
        b.grounded = false;
        if let Some((ground, ..)) = self.footing(b.pos - Vector::new(0.0, STAND, 0.0), b.heading)
            && y <= ground
        {
            let climb = (ground - base) / DT;
            // Eased, so a kerb is a bump and a ramp is a launch.
            let before = b.vel.y + GRAVITY * DT;
            b.vel.y = if before < climb { before.max(-2.0) + (climb - before.max(-2.0)) * 0.25 } else { climb }
                .clamp(-12.0, 14.0);
            y = ground;
            b.grounded = true;
        }
        b.pos.y = y + STAND;

        if !b.pos.is_finite() || !b.vel.is_finite() || b.pos.y < self.bottom - 60.0 {
            *b = Body { pos: self.spawn_point(0), car: b.car, ..Default::default() };
        }
    }

    fn car_blocked(&self, pos: Vector, heading: f32, own: RigidBodyHandle) -> bool {
        let predicate = |_: ColliderHandle, c: &Collider| solid(c);
        let q = self
            .physics
            .query_pipeline_with_filter(QueryFilter::default().exclude_rigid_body(own).predicate(&predicate));
        q.intersect_shape(self.car_box(pos, heading), &Cuboid::new(HALF * 0.98)).next().is_some()
    }

    /// The nearest car within reach, for getting in.
    pub fn car_near(&self, pos: Vector) -> Option<u16> {
        let feet = pos - Vector::new(0.0, STAND, 0.0);
        (0..self.slots.len() as u16)
            .filter_map(|s| {
                let at = self.physics.bodies[self.car_body(s)?].translation();
                let d = at - feet;
                (d.x.hypot(d.z) < 3.8 && d.y.abs() < 2.5).then_some((s, d.x.hypot(d.z)))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(s, _)| s)
    }

    /// Steps out beside the car, wherever there is room.
    pub fn leave_car(&self, b: &mut Body) {
        let f = ahead(b.heading);
        let right = Vector::new(-f.z, 0.0, f.x);
        let person = Capsule::new_y(crate::sim::HALF_HEIGHT, crate::sim::RADIUS);
        let own = b.car.and_then(|s| self.car_body(s));
        let q = self.physics.query_pipeline_with_filter(QueryFilter::default().exclude_sensors());
        let mut walls = QueryFilter::default().exclude_sensors();
        if let Some(h) = own {
            walls = walls.exclude_rigid_body(h)
        }
        let walls = self.physics.query_pipeline_with_filter(walls);
        let up = Vector::new(0.0, 0.25, 0.0);
        let out = [right * -1.7, right * 1.7, f * -3.0, f * 3.2, Vector::new(0.0, 1.4, 0.0)].into_iter().find(|d| {
            let clear = q.intersect_shape(Pose::from_translation(b.pos + *d + up), &person).next().is_none();
            // Not through a wall to the other side.
            clear && walls.cast_ray(&Ray::new(b.pos + up, d.normalize()), d.length(), true).is_none()
        });
        *b = Body { pos: b.pos + out.unwrap_or(Vector::new(0.0, 1.6, 0.0)) + up, ..Default::default() };
    }
}
