//! JavaScript-facing API. Coarse on purpose: bytes and flat arrays only.
use crate::{city, client, host, manifest, sim, weapons};
use rapier3d::prelude::Vector;
use wasm_bindgen::prelude::*;

/// Runs a realm: call `step` sixty times a second, then deliver what `drain` and `snapshot` give.
#[wasm_bindgen]
pub struct Host(host::Host);

#[wasm_bindgen]
impl Host {
    /// Opens a realm file. Throws when it cannot be read.
    #[wasm_bindgen(constructor)]
    pub fn new(manifest_json: &str) -> Result<Host, JsError> {
        host::Host::new(manifest_json).map(Host).map_err(|e| JsError::new(&e))
    }
    /// Lets somebody in: a player id, or 0 when the realm is full.
    pub fn join(&mut self, key: &str, name: &str, color: &str, look: &str, admin: bool) -> u16 {
        self.0.join(key, name, color, look, admin).unwrap_or(0)
    }
    /// Somebody's connection has ended.
    pub fn leave(&mut self, id: u16) {
        self.0.leave(id)
    }
    /// A packet from a player's `Client.step`.
    pub fn on_input(&mut self, id: u16, bytes: &[u8]) {
        self.0.on_input(id, bytes)
    }
    /// A message from a player: chat, building and so on.
    pub fn on_message(&mut self, id: u16, json: &str) {
        self.0.on_message(id, json)
    }
    /// One 60th of a second. True when it is time to send everyone their snapshot.
    pub fn step(&mut self) -> bool {
        self.0.step()
    }
    /// The packet for this player's `Client.on_snapshot`.
    pub fn snapshot(&self, id: u16) -> Vec<u8> {
        self.0.snapshot(id)
    }
    /// Alternating [recipient id or "0" for everyone, message JSON].
    pub fn drain(&mut self) -> Vec<String> {
        self.0.drain().into_iter().flat_map(|o| [o.to.unwrap_or(0).to_string(), o.json]).collect()
    }
    /// The realm file with everything built since.
    pub fn save_json(&self) -> String {
        self.0.save_json()
    }
    /// True once after each change worth saving.
    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.0.dirty)
    }
}

/// One player's side: moves them at once and corrects itself when the host disagrees.
#[wasm_bindgen]
pub struct Client(client::Client);

#[wasm_bindgen]
impl Client {
    /// Starts from the realm in the host's welcome message. Throws when it cannot be read.
    #[wasm_bindgen(constructor)]
    pub fn new(manifest_json: &str) -> Result<Client, JsError> {
        client::Client::new(manifest_json).map(Client).map_err(|e| JsError::new(&e))
    }
    /// The realm as JSON, cleaned: every value in it is safe to use.
    pub fn realm(&self) -> String {
        self.0.world.manifest.public_json()
    }
    /// One 60th of a second. `x` and `z` go from -1 to 1, `yaw` is in radians, buttons: 1 jump,
    /// 2 run, 4 duck. Only a host whose welcome message has "duck" in `can` knows the last one.
    /// Returns the packet for the host, empty until the first snapshot has arrived.
    pub fn step(&mut self, x: f32, z: f32, yaw: f32, buttons: u8) -> Vec<u8> {
        self.0.step(x, z, yaw, buttons)
    }
    /// Starts gesture 0 to 5, for your own eyes. The host needs a message of its own.
    pub fn emote(&mut self, id: u8) {
        self.0.emote(id)
    }
    /// Ends it. The host does the same when it hears of a shot.
    pub fn end_emote(&mut self) {
        self.0.end_emote()
    }
    /// Takes in a packet from the host. False when it was late, repeated or broken.
    pub fn on_snapshot(&mut self, bytes: &[u8], now_ms: f64) -> bool {
        self.0.on_snapshot(bytes, now_ms)
    }
    /// What to draw now: [here, x, y, z, animation, players, then for each: id, x, y, z, yaw, animation,
    /// things, then for each: slot, x, y, z, qx, qy, qz, qw]. `alpha` from 0 to 1 says how far we are
    /// between the last step and the next.
    pub fn view(&self, now_ms: f64, alpha: f32) -> Vec<f32> {
        self.0.view(now_ms, alpha)
    }
    /// Returns the cleaned object as JSON, or "" when it was refused.
    pub fn add(&mut self, json: &str) -> String {
        let Some(o) = serde_json::from_str::<manifest::Object>(json).ok().and_then(manifest::Object::sanitize) else {
            return String::new();
        };
        let out = serde_json::to_string(&o).unwrap_or_default();
        if self.0.add(o) { out } else { String::new() }
    }
    /// Something was taken away.
    pub fn remove(&mut self, id: &str) {
        self.0.remove(id)
    }
    /// Looks from a point in a direction: [distance, nx, ny, nz] of the first solid thing, or empty.
    #[allow(
        clippy::too_many_arguments,
        reason = "plain numbers cross over without a JavaScript object for each vector"
    )]
    pub fn ray(&self, x: f32, y: f32, z: f32, dx: f32, dy: f32, dz: f32, max: f32) -> Vec<f32> {
        self.0
            .ray(Vector::new(x, y, z), Vector::new(dx, dy, dz), max)
            .map(|(d, n)| vec![d, n.x, n.y, n.z])
            .unwrap_or_default()
    }
    /// What a shot hits, as JSON: [distance, nx, ny, nz, id of the thing], or "" for nothing at all. The ground has no id.
    /// It goes on through the things in `past`, because you have taken or opened them.
    #[allow(
        clippy::too_many_arguments,
        reason = "plain numbers cross over without a JavaScript object for each vector"
    )]
    pub fn strike(&self, x: f32, y: f32, z: f32, dx: f32, dy: f32, dz: f32, max: f32, past: Vec<String>) -> String {
        self.0
            .strike(Vector::new(x, y, z), Vector::new(dx, dy, dz), max, &past)
            .map(|(far, n, id)| serde_json::json!([far, n.x, n.y, n.z, id]).to_string())
            .unwrap_or_default()
    }
    /// Heights of the ground, row by row along x, as many rows as columns.
    pub fn heights(&self) -> Vec<f32> {
        sim::terrain_heights(&self.0.world.manifest.terrain)
    }
    /// Height of the ground at one place.
    pub fn height_at(&self, x: f32, z: f32) -> f32 {
        sim::height_at(&self.0.world.manifest.terrain, x, z)
    }
    /// [slot, seat, heading, speed, pitch, roll] while in a car, otherwise empty. Its nose points up by the pitch, and its
    /// right side is higher than the left one by the roll.
    pub fn car(&self) -> Vec<f32> {
        self.0.car()
    }
    /// True when you are close enough to a car to get in.
    pub fn car_near(&self) -> bool {
        self.0.car_near()
    }
    /// The slots of all cars that you can get into from here, nearest first. Empty while you are in one.
    pub fn cars_near(&self) -> Vec<u16> {
        self.0.cars_near()
    }
    /// How you stand after the latest step, as bits: 1 on something, 2 ducked, 4 ducked only because
    /// there is no room to get up, 8 swimming, 16 just put here and still holding what you held before.
    pub fn stance(&self) -> u8 {
        self.0.stance()
    }
    /// Seconds on the host's clock for what is on screen now.
    pub fn seconds(&self, now_ms: f64) -> f64 {
        self.0.seconds(now_ms)
    }
    /// The parts of the city that never move, as a JSON list of objects.
    pub fn city(&self) -> String {
        let made: Vec<_> = self.0.world.manifest.objects.iter().filter(|o| o.made).collect();
        serde_json::to_string(&made).unwrap_or_default()
    }
    /// How often the host put us somewhere else than predicted.
    pub fn corrections(&self) -> u32 {
        self.0.corrections
    }
}

/// Cleans a realm file somebody opens. What comes back looks like one that a host saved. Throws
/// when it isn't one.
#[wasm_bindgen]
pub fn clean_realm(json: &str) -> Result<String, JsError> {
    Ok(manifest::Manifest::parse(json).map_err(|e| JsError::new(&e))?.save_json())
}
/// Words from a stranger, made safe to show, and cut after `most` characters.
#[wasm_bindgen]
pub fn clean_text(s: &str, most: usize) -> String {
    manifest::text(s, most)
}
/// The address if it names a realm, otherwise "". Web pages and scripts are never let through.
#[wasm_bindgen]
pub fn clean_address(s: &str) -> String {
    manifest::address(s)
}
/// How far a person's middle, which is the place that everything here gives, is above what they stand on.
#[wasm_bindgen]
pub fn stand_height() -> f32 {
    sim::STAND + sim::GAP
}
/// From the middle of a body up to its eyes, in metres. Crouched, they are lower.
#[wasm_bindgen]
pub fn eye_height(ducked: bool) -> f32 {
    sim::EYES[ducked as usize]
}
/// Farther than this no shot goes, in metres.
#[wasm_bindgen]
pub fn shot_range() -> f32 {
    weapons::RANGE
}
/// Where a realm's streets run and when its lights change, as JSON:
/// {kerb, cycle, go, amber, span, streets, lane}. Without a city there are no streets.
/// The page has rules of its own for this, and a test compares them with these two.
#[wasm_bindgen]
pub fn city_plan(manifest_json: &str) -> Result<String, JsError> {
    let realm = manifest::Manifest::parse(manifest_json).map_err(|e| JsError::new(&e))?;
    Ok(serde_json::to_string(&realm.city.plan()).unwrap_or_default())
}
/// What someone driving in direction `dir` (0 north, 1 east, 2 south, 3 west) sees at
/// crossing `i`, `j`: 0 go, 1 amber, 2 stop.
#[wasm_bindgen]
pub fn city_light(i: i32, j: i32, dir: u8, seconds: f32) -> u8 {
    city::light([i, j], dir, seconds)
}
