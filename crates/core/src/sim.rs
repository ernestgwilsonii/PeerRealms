//! The physical world and how a character moves in it. The browser (prediction),
//! a peer-to-peer host and the central server all run exactly this code.
use crate::manifest::{Manifest, Object, Terrain};
use rapier3d::control::{CharacterAutostep, CharacterLength, KinematicCharacterController};
use rapier3d::parry::query::ShapeCastOptions;
use rapier3d::parry::shape::Capsule;
use rapier3d::parry::utils::Array2;
use rapier3d::prelude::*;
use std::collections::HashMap;

/// Length of one step, in seconds.
pub const DT: f32 = 1.0 / 60.0;
/// A person is a capsule: half of its straight part, without the round ends.
pub const HALF_HEIGHT: f32 = 0.5;
/// The same of somebody who ducks: 1 m tall instead of 1.7 m.
pub const DUCKED_HALF_HEIGHT: f32 = 0.15;
/// How wide that capsule is, from its middle.
pub const RADIUS: f32 = 0.35;
/// Character centre above the ground when standing.
pub const STAND: f32 = HALF_HEIGHT + RADIUS;
/// The eyes above that centre: of somebody who stands, and of somebody who ducks.
pub const EYES: [f32; 2] = [0.72, 0.02];
/// How far people are kept off everything solid. Without it they would get stuck on edges.
pub const GAP: f32 = 0.02;

const WALK: f32 = 5.0;
const RUN: f32 = 9.0;
const SNEAK: f32 = 2.5;
const SWIM: f32 = 3.2;
const JUMP: f32 = 8.0;
const BOUNCE: f32 = 16.0;
/// Twice the real thing, so that a jump feels quick.
pub const GRAVITY: f32 = 21.0;

/// Steps up to this height stop nobody. For anything higher people have to jump.
pub const STEP: f32 = 0.5;
/// How much the normal of a surface points up when people hardly notice its slope: up to 25 degrees.
const LEVEL: f32 = 0.9;

const TAG_BOUNCE: u128 = 2;

/// Button: jump, or the hand brake in a car.
pub const JUMP_BIT: u8 = 1;
/// Button: run, or more speed in a car.
pub const RUN_BIT: u8 = 2;
/// Button: duck for as long as it is held. Means nothing in a car or in the water.
pub const DUCK_BIT: u8 = 4;
/// Stands for the direction in [`Input::held`]. No button has it.
pub const WAY_BIT: u8 = 8;

/// One 60th of a second of player intent, quantised so both ends agree.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Input {
    /// Counts up by one with every step.
    pub seq: u32,
    /// Left (-127) to right (127).
    pub x: i8,
    /// Forwards (-127) to back (127).
    pub z: i8,
    /// Where the camera looks, see [`pack_angle`].
    pub yaw: i16,
    /// [`JUMP_BIT`], [`RUN_BIT`] and [`DUCK_BIT`].
    pub buttons: u8,
}

impl Input {
    /// From the controls: `x` and `z` from -1 to 1, `yaw` in radians.
    pub fn new(seq: u32, x: f32, z: f32, yaw: f32, buttons: u8) -> Self {
        // Rounded, not cut off: that would make everybody slower who goes slantwise.
        let q = |v: f32| (if v.is_finite() { v.clamp(-1.0, 1.0) } else { 0.0 } * 127.0).round() as i8;
        Self { seq, x: q(x), z: q(z), yaw: pack_angle(yaw), buttons }
    }

    /// What is held that does something at once: the buttons without the one for ducking, and [`WAY_BIT`].
    pub fn held(&self) -> u8 {
        let way = if self.x == 0 && self.z == 0 { 0 } else { WAY_BIT };
        self.buttons & (JUMP_BIT | RUN_BIT) | way
    }
}

/// An angle in radians as two bytes, for the network.
pub fn pack_angle(a: f32) -> i16 {
    use std::f32::consts::PI;
    if !a.is_finite() {
        return 0;
    }
    let w = (a + PI).rem_euclid(2.0 * PI) - PI;
    (w / PI * 32767.0) as i16
}
/// The angle that [`pack_angle`] packed, between minus half a turn and half a turn.
pub fn unpack_angle(a: i16) -> f32 {
    a as f32 / 32767.0 * std::f32::consts::PI
}

/// How a person stands or moves: exactly what is predicted and corrected.
#[derive(Clone, Copy, Debug, Default)]
pub struct Body {
    /// The middle of the body, [`STAND`] above the feet.
    pub pos: Vector,
    /// Metres per second.
    pub vel: Vector,
    /// Has something underfoot.
    pub grounded: bool,
    /// Is only 1 m tall just now, with the feet and `pos` where they would be otherwise.
    pub ducked: bool,
    /// Network slot of the car you are in; seat 0 drives.
    pub car: Option<u16>,
    /// Which seat of that car.
    pub seat: u8,
    /// Where that car points.
    pub heading: f32,
    /// What they have held since they were put here, see [`Input::held`]. It was meant for the place before: running is
    /// no gas, and the brake is no jump. So it does nothing until they let go of it and press again.
    pub stale: u8,
}

impl Body {
    /// Where they see from.
    pub fn eyes(&self) -> Vector {
        self.pos + Vector::Y * EYES[self.ducked as usize]
    }

    /// What counts of a step of theirs. For every step that they have made themselves.
    pub fn heed(&mut self, i: &Input) -> Input {
        self.stale &= i.held();
        let (x, z) = if self.stale & WAY_BIT == 0 { (i.x, i.z) } else { (0, 0) };
        Input { x, z, buttons: i.buttons & !self.stale, ..*i }
    }

    /// What there is to see of it, as the number of an animation: 0 stands, 1 walks,
    /// 2 runs, 3 is in the air, 4 to 6 sits in that seat of a car, 7 is ducked and still,
    /// 8 is ducked and moves, from 10 on a gesture, and from 20 on the same while ducked.
    pub fn animation(&self, emote: &Emote) -> u8 {
        let speed = self.vel.x.hypot(self.vel.z);
        let flies = !self.grounded && self.vel.y.abs() > 2.5;
        let low = self.ducked && !flies;
        if self.car.is_some() {
            4 + self.seat
        } else if emote.left > 0 && (low || !self.ducked) {
            emote.id + if low { 20 } else { 10 }
        } else if low {
            7 + (speed > 0.6) as u8
        } else if flies {
            3
        } else if speed > 6.5 {
            2
        } else if speed > 0.6 {
            1
        } else {
            0
        }
    }
}

/// A gesture. It lasts three seconds, or until you walk or fire.
#[derive(Clone, Copy, Debug, Default)]
pub struct Emote {
    id: u8,
    /// Steps until it is over.
    left: u8,
}

impl Emote {
    /// 0 wave, 1 dance, 2 cheer, 3 yes, 4 no, 5 clap. There are no others.
    pub fn new(id: u8) -> Self {
        Self { id: id.min(5), left: 180 }
    }
    /// One tick of whoever makes it.
    pub fn step(&mut self, input: &Input) {
        self.left = if input.x == 0 && input.z == 0 { self.left.saturating_sub(1) } else { 0 };
    }
}

/// What is solid about a person: a capsule that stands where their feet are.
pub(crate) struct Figure {
    pub shape: Capsule,
    /// From the place of the person to the middle of the capsule.
    pub middle: Vector,
}

impl Figure {
    pub fn new(ducked: bool) -> Self {
        let half = if ducked { DUCKED_HALF_HEIGHT } else { HALF_HEIGHT };
        Self { shape: Capsule::new_y(half, RADIUS), middle: Vector::Y * (half - HALF_HEIGHT) }
    }

    /// How far it can go this way until something is this near, and at most how far. What it is inside of already
    /// does not count when it gets out of there.
    pub fn room(&self, walls: &QueryPipeline, from: Vector, way: Vector, far: f32, gap: f32) -> f32 {
        let options = ShapeCastOptions {
            target_distance: gap,
            max_time_of_impact: far,
            stop_at_penetration: false,
            ..Default::default()
        };
        let hit = walls.cast_shape(&Pose::from_translation(from + self.middle), way, &self.shape, options);
        hit.map_or(far, |(_, hit)| hit.time_of_impact)
    }

    /// Is it inside of something, by more than a hair?
    fn stuck(&self, walls: &QueryPipeline, at: Vector) -> bool {
        let thinner = Capsule { radius: self.shape.radius - 0.005, ..self.shape };
        walls.intersect_shape(Pose::from_translation(at + self.middle), &thinner).next().is_some()
    }

    /// Is there room for somebody who is ducked here to get up? On the way there a low figure passes every
    /// place that a tall one fills.
    fn can_get_up(walls: &QueryPipeline, at: Vector) -> bool {
        let up = 2.0 * (HALF_HEIGHT - DUCKED_HALF_HEIGHT) + GAP;
        Self::new(true).room(walls, at, Vector::Y, up, 0.0) >= up
    }

    /// How far somebody who stands here has to go up to get over this edge, if it is the edge of a step: with
    /// level ground on top, at most `STEP` above their feet, and room for them. `there` points to the edge.
    fn way_up(&self, walls: &QueryPipeline, from: Vector, edge: Vector, there: Vector) -> Option<f32> {
        let above = Vector::new(edge.x, from.y - STAND + STEP, edge.z) + there * 0.03;
        let (_, top) = walls.cast_ray_and_get_normal(&Ray::new(above, -Vector::Y), STEP, true)?;
        // Inside of something higher the ray ends where it began.
        let is_step = top.time_of_impact > 0.0 && top.normal.y > LEVEL;
        let up = STEP - top.time_of_impact + GAP * 1.1;
        // This far on they stand on its edge and do not slip off. Between the rails of a fence, and on a narrow
        // ledge before a wall, they never get that far.
        let on = (edge - from).dot(there) - 0.14;
        let fits = || {
            self.room(walls, from, Vector::Y, up, 0.0) >= up
                && self.room(walls, from + Vector::Y * up, there, on, 0.0) >= on
        };
        (is_step && fits()).then_some(up)
    }
}

/// Everything solid in a realm, and the rules for moving through it.
pub struct World {
    /// The realm as it is now, with what was built since it opened.
    pub manifest: Manifest,
    /// The physics engine. Knows shapes and where they are, nothing else.
    pub physics: PhysicsWorld,
    controller: KinematicCharacterController,
    pub(crate) placed: HashMap<String, (Option<RigidBodyHandle>, ColliderHandle)>,
    /// Moving objects by network slot.
    pub slots: Vec<Option<(String, RigidBodyHandle)>>,
    /// True on the host, where crates and balls really move.
    authority: bool,
    pub(crate) ground: ColliderHandle,
    /// The walls around the realm. Nobody sees them.
    pub(crate) edge: [ColliderHandle; 4],
    /// Height of the lowest ground. Whatever is far below it has fallen out of the realm.
    pub bottom: f32,
}

impl World {
    /// Builds the ground, the walls around it, the city and every object.
    /// `authority` is true for the host, whose word counts.
    pub fn new(manifest: Manifest, authority: bool) -> Self {
        let mut physics = PhysicsWorld::new();
        physics.gravity = Vector::new(0.0, -GRAVITY, 0.0);
        physics.integration_parameters.dt = DT;
        let t = &manifest.terrain;
        let n = terrain_res(t);
        let heights = terrain_heights(t);
        let bottom = heights.iter().copied().fold(0.0, f32::min);
        // Rapier wants rows along z, columns along x.
        let grid = Array2::from_fn(n, n, |z, x| heights[z * n + x]);
        let ground = physics
            .insert_collider(ColliderBuilder::heightfield(grid, Vector::new(t.size, 1.0, t.size)).friction(0.9), None);
        // The land drawn past the edge is only scenery: nobody walks off.
        let edge = [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)].map(|(x, z)| {
            let (reach, thick) = (t.size / 2.0, 2.0);
            let half = if x != 0.0 { (thick, reach + 4.0) } else { (reach + 4.0, thick) };
            physics.insert_collider(
                ColliderBuilder::cuboid(half.0, 400.0, half.1).friction(0.0).translation(Vector::new(
                    x * (reach + thick - 0.5),
                    0.0,
                    z * (reach + thick - 0.5),
                )),
                None,
            )
        });
        let mut world = Self {
            manifest: Manifest { objects: vec![], ..manifest.clone() },
            physics,
            // What people get from these numbers in practice: slopes of 35 degrees when they
            // walk, and of 40 when they run. For steps see `step_character`.
            controller: KinematicCharacterController {
                offset: CharacterLength::Absolute(GAP),
                autostep: Some(CharacterAutostep {
                    max_height: CharacterLength::Absolute(0.45),
                    min_width: CharacterLength::Absolute(0.2),
                    include_dynamic_bodies: true,
                }),
                max_slope_climb_angle: 50f32.to_radians(),
                min_slope_slide_angle: 50f32.to_radians(),
                snap_to_ground: Some(CharacterLength::Absolute(0.3)),
                ..Default::default()
            },
            placed: HashMap::new(),
            slots: vec![],
            authority,
            ground,
            edge,
            bottom,
        };
        let city = manifest.city.build(t.seed);
        for o in manifest.objects.into_iter().chain(city) {
            world.add(o);
        }
        world.physics.step();
        world
    }

    /// Adds an object; on the host this also assigns its network slot.
    pub fn add(&mut self, mut o: Object) -> Object {
        self.remove(&o.id.clone());
        if self.authority {
            o.net = None; // whatever a file or a player says
        }
        if let Some(shape) = collider_for(&o) {
            let pose = built_at(&o);
            if o.is_dynamic() {
                let body = if o.kind == "car" {
                    RigidBodyBuilder::kinematic_position_based()
                } else if self.authority {
                    RigidBodyBuilder::dynamic().linear_damping(0.2).angular_damping(0.6).ccd_enabled(true)
                } else {
                    RigidBodyBuilder::kinematic_position_based()
                };
                let (b, c) = self.physics.insert(body.pose(pose), shape.density(60.0));
                let slot = if self.authority {
                    let free = self.slots.iter().position(Option::is_none).unwrap_or(self.slots.len());
                    o.net = Some(free as u16);
                    free
                } else {
                    o.net.unwrap_or(u16::MAX) as usize
                };
                if slot < crate::manifest::MAX_DYNAMIC * 2 {
                    if self.slots.len() <= slot {
                        self.slots.resize(slot + 1, None);
                    }
                    self.slots[slot] = Some((o.id.clone(), b));
                }
                self.placed.insert(o.id.clone(), (Some(b), c));
            } else {
                let c = self.physics.insert_collider(shape.position(pose), None);
                self.placed.insert(o.id.clone(), (None, c));
            }
        }
        self.manifest.objects.push(o.clone());
        o
    }

    /// Takes an object out and returns it. None when there is no such object.
    pub fn remove(&mut self, id: &str) -> Option<Object> {
        let i = self.manifest.objects.iter().position(|o| o.id == id)?;
        match self.placed.remove(id) {
            Some((Some(b), _)) => {
                self.physics.remove_body(b);
            }
            Some((None, c)) => {
                self.physics.remove_collider(c);
            }
            None => {}
        }
        for s in &mut self.slots {
            if s.as_ref().is_some_and(|(sid, _)| sid == id) {
                *s = None;
            }
        }
        Some(self.manifest.objects.swap_remove(i))
    }

    /// Where person number `n` arrives.
    pub fn spawn_point(&self, n: u32) -> Vector {
        let s = self.manifest.spawn;
        // Fan players out so they don't stack on one spot.
        let a = n as f32 * 2.4;
        let r = 0.8 * (n % 9) as f32 / 3.0;
        let (x, z) = (s[0] + a.cos() * r, s[2] + a.sin() * r);
        // The ground itself, not `height_at`: on a hill the two differ between the
        // points of its grid, and somebody who starts under the ground falls for ever.
        // A little to the side, because a ray right along the grid can slip through.
        let ground = &self.physics.colliders[self.ground];
        let down = Ray::new(Vector::new(x + 0.003, 500.0, z + 0.001), Vector::new(0.0, -1.0, 0.0));
        let hit = ground.shape().cast_ray(ground.position(), &down, 1000.0, true);
        let ground = hit.map_or_else(|| height_at(&self.manifest.terrain, x, z), |t| 500.0 - t);
        Vector::new(x, s[1].max(ground + STAND + 0.1), z)
    }

    /// Does the water carry somebody who is here on their own feet?
    pub fn swims(&self, b: &Body) -> bool {
        b.car.is_none() && b.pos.y < self.manifest.terrain.water - 0.2
    }

    /// Advances one character by one tick.
    pub fn step_character(&mut self, b: &mut Body, input: &Input) {
        let water = self.manifest.terrain.water;
        let swimming = self.swims(b);
        let bodies = self.physics.query_pipeline_with_filter(QueryFilter::default().exclude_sensors());
        // Beside a body that we place and the physics does not move (a car, and on a page
        // every crate), the controller holds people fast instead of letting them slide
        // along. So it is told that there are no bodies here, only walls.
        let none = RigidBodySet::new();
        let walls = QueryPipeline { bodies: &none, ..bodies };

        // Anybody can duck at once, but under a table nobody gets up. They do so as soon as they have room.
        let low = input.buttons & DUCK_BIT != 0 && !swimming;
        b.ducked = low || b.ducked && !Figure::can_get_up(&walls, b.pos);
        let figure = Figure::new(b.ducked);

        let (sin, cos) = unpack_angle(input.yaw).sin_cos();
        let (x, z) = (input.x as f32 / 127.0, input.z as f32 / 127.0);
        // Camera looks down -Z at yaw 0.
        let mut wish = Vector::new(x * cos + z * sin, 0.0, -x * sin + z * cos);
        let len = wish.length();
        if len > 1.0 {
            wish /= len;
        }
        let run = input.buttons & RUN_BIT != 0;
        wish *= if swimming {
            SWIM
        } else if b.ducked {
            SNEAK
        } else if run {
            RUN
        } else {
            WALK
        };

        let grip = if b.grounded || swimming { 14.0 } else { 3.5 };
        let k = (grip * DT).min(1.0);
        b.vel.x += (wish.x - b.vel.x) * k;
        b.vel.z += (wish.z - b.vel.z) * k;

        let jump = input.buttons & JUMP_BIT != 0;
        if swimming {
            // Float up to the surface; hold jump to climb out.
            let target = if jump { 4.5 } else { ((water - 0.35 - b.pos.y) * 2.0).clamp(-1.0, 2.5) };
            b.vel.y += (target - b.vel.y) * 0.12;
        } else {
            if b.grounded && b.vel.y <= 0.0 {
                b.vel.y = -1.0;
            }
            if jump && b.grounded {
                b.vel.y = JUMP;
                b.grounded = false;
            }
            b.vel.y = (b.vel.y - GRAVITY * DT).max(-45.0);
        }

        // Standing still means standing still: without this, gravity's push into
        // a slope turns into a slow slide downhill.
        if b.grounded && !jump && len < 0.01 && b.vel.x.hypot(b.vel.z) < 0.4 {
            b.vel = Vector::ZERO;
        }

        // Upward motion must not snap back to the floor.
        self.controller.snap_to_ground = (b.vel.y <= 0.0 && !swimming).then_some(CharacterLength::Absolute(0.3));
        let mut hits: Vec<ColliderHandle> = vec![];
        let mut go = |queries: &QueryPipeline, start: Vector, vel: Vector| {
            // What is in the way, and in which direction. And what is under them, and where that rises: gentle
            // slopes, the rim of a step, and through rounding even level ground.
            let (mut in_the_way, mut underfoot, mut pushed) = (vec![], vec![], false);
            let start = Pose::from_translation(start + figure.middle);
            let moved = self.controller.move_shape(DT, queries, &figure.shape, &start, vel * DT, |c| {
                hits.push(c.handle);
                let normal = c.hit.normal1;
                let there = -Vector::new(normal.x, 0.0, normal.z).normalize_or_zero();
                if normal.y <= LEVEL {
                    in_the_way.push((c.handle, c.hit.witness1, there, normal.y));
                } else {
                    underfoot.push(there);
                }
                let body = self.physics.colliders[c.handle].parent().map(|p| &self.physics.bodies[p]);
                // Rounding gives even a parked car a tiny speed.
                pushed |= body.is_some_and(|b| b.is_kinematic() && b.linvel().length() > 0.01);
            });
            (moved, in_the_way, underfoot, pushed)
        };
        let want = Vector::new(b.vel.x, 0.0, b.vel.z);
        let (mut moved, in_the_way, underfoot, pushed) = go(&walls, b.pos, b.vel);
        // They wanted to go in this direction, and got less than half as far.
        let falls_short = |way: Vector| want.dot(way) > 0.0 && moved.translation.dot(way) < want.dot(way) * DT * 0.5;
        // What walls leave of their way: nothing for those who walk right against one.
        let along = in_the_way.iter().fold(want, |way, (_, _, wall, _)| way - *wall * way.dot(*wall).max(0.0));
        let up = in_the_way
            .iter()
            // Crates and cars are no steps: they give way, or drive off.
            .filter(|(thing, _, there, _)| falls_short(*there) && self.physics.colliders[*thing].parent().is_none())
            .filter_map(|&(_, edge, there, _)| figure.way_up(&walls, b.pos, edge, there))
            .reduce(f32::max);
        let held = |way: Vector| along.dot(way) > 0.1 && falls_short(way);
        let upright = in_the_way.iter().all(|(.., y)| y.abs() < 0.01);
        if pushed {
            // A car on the move does take people along.
            (moved, ..) = go(&bodies, b.pos, b.vel);
        } else if b.grounded
            && let Some(up) = up
        {
            // The controller lifts people only over things that they walk against fast enough.
            // A step stops nobody: they go up beside it, on over its edge, and down again.
            let above = b.pos + Vector::Y * up;
            (moved, ..) = go(&walls, above, want);
            moved.translation.y += up;
            moved.grounded = true;
        } else if b.grounded && (underfoot.iter().any(|up| held(*up)) || upright && held(along.normalize_or_zero())) {
            // Gravity pushes whoever creeps up a gentle slope, or over a low edge, down again as fast as they go. And
            // now and then the controller takes a rounding error on level ground, or on a step beside a wall, for a
            // slope and holds people fast. Without that push they walk on.
            (moved, ..) = go(&walls, b.pos, want);
        }
        // And down again to what is under them now, but not so near that the engine holds them fast.
        let rise = moved.translation.y;
        if b.vel.y <= 0.0 && rise > 0.0 {
            let down = figure.room(&walls, b.pos + moved.translation, -Vector::Y, rise + GAP, 0.0) - GAP * 1.1;
            moved.translation.y -= down.max(0.0);
        }
        // Now and then the engine overlooks what people walk against and lets them into it. It also pushes everybody
        // out who is inside of something and stands still.
        let there = b.pos + moved.translation;
        let inside = figure.stuck(&walls, there);
        let sinks = b.grounded && moved.translation.y < 0.0;
        if (inside || sinks) && figure.stuck(&walls, b.pos) {
            // When something is built over them, it would push them into the ground. Instead they duck where they can.
            if b.grounded && !Figure::can_get_up(&walls, b.pos) {
                moved.translation.y = moved.translation.y.max(0.0);
                b.ducked |= !Figure::new(true).stuck(&walls, b.pos);
            }
        } else if inside {
            let (out, ..) = go(&walls, there, Vector::ZERO);
            moved.translation += out.translation;
        }
        let wanted_y = b.vel.y * DT;
        b.pos += moved.translation;
        b.grounded = moved.grounded && b.vel.y <= 0.0;
        // Head hit a ceiling.
        if wanted_y > 0.0 && moved.translation.y < wanted_y * 0.3 {
            b.vel.y = 0.0;
        }
        // Running into a wall kills the speed towards it; a crate or ball gives way.
        let movable = hits.iter().any(|h| self.physics.colliders.get(*h).is_some_and(|c| c.parent().is_some()));
        let flat = Vector::new(moved.translation.x, 0.0, moved.translation.z) / DT;
        if !movable && want.length() > 0.5 && flat.length() < want.length() * 0.5 {
            b.vel.x = flat.x;
            b.vel.z = flat.z;
        }

        for h in hits {
            let Some(c) = self.physics.colliders.get(h) else { continue };
            if c.user_data == TAG_BOUNCE && c.translation().y < b.pos.y - STAND * 0.5 {
                b.vel.y = BOUNCE;
                b.grounded = false;
            } else if self.authority
                && let Some(body) = c.parent().and_then(|p| self.physics.bodies.get_mut(p))
                && body.is_dynamic()
            {
                // Shove crates and balls along at walking pace.
                let mut dir = body.translation() - b.pos;
                dir.y = 0.0;
                let dir = dir.normalize_or_zero();
                let push = want.dot(dir).max(0.0);
                let short = push - body.linvel().dot(dir);
                if short > 0.0 {
                    let v = body.linvel() + dir * short;
                    body.set_linvel(v, true);
                }
            }
        }

        // A bad spot (fell through, NaN from a broken file): start again.
        if !b.pos.is_finite() || b.pos.y < self.bottom - 60.0 {
            *b = Body { pos: self.spawn_point(0), stale: b.stale | input.held(), ..Default::default() };
        }
    }
}

/// The place and the turn that an object was built with.
pub fn built_at(o: &Object) -> Pose {
    let r = o.rot.map(f32::to_radians);
    let turn = Rotation::from_rotation_y(r[1]) * Rotation::from_rotation_x(r[0]) * Rotation::from_rotation_z(r[2]);
    Pose::from_parts(Vector::from(o.pos), turn)
}

/// Something round whose sides differ, from the points and triangles of one that measures 1 m each way. The page
/// stretches its own in the same way, and those too have 32 corners around.
fn stretched((mut points, triangles): (Vec<Vector>, Vec<[u32; 3]>), size: [f32; 3]) -> Option<SharedShape> {
    points.iter_mut().for_each(|p| *p *= Vector::from(size));
    SharedShape::convex_mesh(points, &triangles)
}

/// Something upright that is round, or oval when its width and length differ.
fn pillar(size: [f32; 3]) -> Option<ColliderBuilder> {
    let h = size.map(|s| s * 0.5);
    if size[0] == size[2] {
        return Some(ColliderBuilder::cylinder(h[1], h[0]));
    }
    let oval = stretched(Cylinder::new(0.5, 0.5).to_trimesh(32), size)?;
    // Where a face has more than four corners, the engine looks only at four that are side by side, and
    // crates lying on it would rock for ever. So the oval is filled with boxes that reach its edge.
    let boxes = [(0.38, 0.92), (0.7, 0.7), (0.92, 0.38)].map(|(x, z)| SharedShape::cuboid(h[0] * x, h[1], h[2] * z));
    Some(ColliderBuilder::compound(boxes.into_iter().chain([oval]).map(|part| (Pose::IDENTITY, part)).collect()))
}

fn collider_for(o: &Object) -> Option<ColliderBuilder> {
    let h = o.size.map(|s| s * 0.5);
    Some(match o.kind.as_str() {
        "box" | "sign" => ColliderBuilder::cuboid(h[0], h[1], h[2]),
        "crate" => ColliderBuilder::cuboid(h[0], h[1], h[2]).friction(0.6),
        "sphere" if !o.is_flat() => ColliderBuilder::ball(h[0]),
        "sphere" => ColliderBuilder::new(stretched(Ball::new(0.5).to_trimesh(32, 10), o.size)?),
        "ball" => ColliderBuilder::ball(h[0]).restitution(0.75).friction(0.4),
        "cylinder" => pillar(o.size)?,
        "ramp" => {
            // Wedge: high edge at -Z.
            let p = |x: f32, y: f32, z: f32| Vector::new(x * h[0], y * h[1], z * h[2]);
            ColliderBuilder::convex_hull(&[
                p(-1., -1., -1.),
                p(1., -1., -1.),
                p(-1., -1., 1.),
                p(1., -1., 1.),
                p(-1., 1., -1.),
                p(1., 1., -1.),
            ])?
        }
        // Objects that stand on the ground: `pos` is their base.
        "tree" => ColliderBuilder::compound(vec![(
            Pose::from_translation(Vector::new(0.0, h[1] * 0.6, 0.0)),
            SharedShape::cylinder(h[1] * 0.6, 0.06 * o.size[1]),
        )]),
        "lamp" => ColliderBuilder::compound(vec![(
            Pose::from_translation(Vector::new(0.0, h[1], 0.0)),
            SharedShape::cylinder(h[1], 0.12),
        )]),
        "car" => crate::car::collider(),
        "rock" => ColliderBuilder::cuboid(h[0] * 0.75, h[1] * 0.85, h[2] * 0.75),
        "bounce" => pillar(o.size)?.user_data(TAG_BOUNCE),
        "building" => ColliderBuilder::compound(vec![(
            Pose::from_translation(Vector::new(0.0, h[1], 0.0)),
            SharedShape::cuboid(h[0], h[1], h[2]),
        )]),
        "model" if o.size.iter().all(|s| *s > 0.05) => ColliderBuilder::compound(vec![(
            Pose::from_translation(Vector::new(0.0, h[1], 0.0)),
            SharedShape::cuboid(h[0], h[1], h[2]),
        )]),
        _ => return None,
    })
}

// ---- terrain -------------------------------------------------------------

/// Points along each side of the ground: one every two metres, or fewer when it is very large.
pub fn terrain_res(t: &Terrain) -> usize {
    ((t.size / 2.0) as usize + 1).clamp(33, 257)
}

/// Row-major heights, row = z, column = x. Also used to draw the ground, so
/// what you see is exactly what you walk on.
pub fn terrain_heights(t: &Terrain) -> Vec<f32> {
    let n = terrain_res(t);
    let at = |i: usize| (i as f32 / (n - 1) as f32 - 0.5) * t.size;
    (0..n * n).map(|i| height_at(t, at(i % n), at(i / n))).collect()
}

fn hash(x: i32, y: i32, seed: u32) -> f32 {
    let mut h = (x as u32).wrapping_mul(0x9E37_79B1) ^ (y as u32).wrapping_mul(0x85EB_CA77) ^ seed;
    h = (h ^ (h >> 15)).wrapping_mul(0x2C1B_3C6D);
    h = (h ^ (h >> 12)).wrapping_mul(0x297A_2D39);
    (h ^ (h >> 15)) as f32 / u32::MAX as f32
}

fn noise(x: f32, y: f32, seed: u32) -> f32 {
    let (ix, iy) = (x.floor(), y.floor());
    let s = |t: f32| t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
    let (fx, fy) = (s(x - ix), s(y - iy));
    let (ix, iy) = (ix as i32, iy as i32);
    let mix = |a: f32, b: f32, t: f32| a + (b - a) * t;
    mix(
        mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), fx),
        mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), fx),
        fy,
    )
}

fn smooth(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a).max(1e-4)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Height of the hills at one place, straight from the numbers in the file.
pub fn height_at(t: &Terrain, x: f32, z: f32) -> f32 {
    let (mut amp, mut freq, mut sum, mut total) = (1.0, 1.0 / 58.0, 0.0, 0.0);
    for i in 0..5 {
        sum += noise(x * freq, z * freq, t.seed.wrapping_add(i * 1013)) * amp;
        total += amp;
        amp *= 0.46;
        freq *= 2.1;
    }
    let mut n = sum / total * 2.0 - 1.0;
    let r = (x * x + z * z).sqrt();
    match t.biome.as_str() {
        // Long ridged dunes.
        "desert" => n = 1.0 - (noise(x / 46.0, z / 90.0, t.seed) * 2.0 - 1.0).abs() * 1.4 + n * 0.25 - 0.5,
        // Sharper peaks.
        "snow" => n = n.signum() * n.abs().powf(0.8) * 1.3,
        _ => {}
    }
    let open = smooth(t.flat, t.flat * 1.6 + 12.0, r);
    let mut h = n * t.height * open;
    if t.biome == "island" {
        let shore = smooth(t.size * 0.24, t.size * 0.42, r);
        h = h.max(-0.5) * (1.0 - shore) + 2.6 - shore * (t.height * 0.6 + 9.0);
    }
    h
}
