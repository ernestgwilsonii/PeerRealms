//! Weapons for target practice. They harm nobody. Everybody sees who holds what and where they fire, and a crate or a
//! ball that is hit gets a push.
use crate::sim::World;
use rapier3d::prelude::*;
use serde::{Deserialize, Serialize};

/// Farther than this no shot goes, in metres.
pub const RANGE: f32 = 100.0;
/// How hard a shot pushes, in newton seconds, and how fast it makes light things at most, in metres per second.
const PUSH: f32 = 12.0;
const FASTEST: f32 = 6.0;
/// We look for what a shot has hit from so far before its end until so far past it: things have moved since, in metres.
const BEFORE: f32 = 0.5;
const PAST: f32 = 1.5;

/// What somebody has in their hands.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Held {
    #[default]
    Nothing,
    Pistol,
    Rifle,
    Bow,
    /// A lamp that is off, and one that is on.
    Lamp,
    Light,
    /// Something heavy that takes both arms.
    Barrel,
}

impl Held {
    /// Whether it can be fired.
    pub fn fires(self) -> bool {
        matches!(self, Self::Pistol | Self::Rifle | Self::Bow)
    }
}

impl World {
    /// Somebody fires from here to there. What it hits there gets a push, if it is one that moves. Nobody asks what stands
    /// in between: only their page knows what they have opened or taken. Says whether something was pushed.
    pub fn hit(&mut self, from: Vector, at: Vector) -> bool {
        let way = at - from;
        let (dir, before) = (way.normalize_or_zero(), way.length().min(BEFORE));
        let shot = Ray::new(at - dir * before, dir);
        let solid = self.physics.query_pipeline_with_filter(QueryFilter::default().exclude_sensors());
        let Some((thing, far)) = solid.cast_ray(&shot, before + PAST, true) else { return false };
        let body = self.physics.colliders[thing].parent().and_then(|b| self.physics.bodies.get_mut(b));
        let Some(body) = body.filter(|b| b.is_dynamic()) else { return false };
        let push = PUSH.min(body.mass() * FASTEST);
        body.apply_impulse_at_point(shot.dir * push, shot.point_at(far), true);
        true
    }
}
