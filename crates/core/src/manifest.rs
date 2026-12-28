//! A realm is DATA, never code. Everything a stranger's computer sends us is
//! parsed into these types and clamped by `sanitize`, so visiting an unknown
//! realm cannot run anything on the visitor's machine.
use crate::city::City;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Most objects in one realm. What a city lays out by itself does not count.
pub const MAX_OBJECTS: usize = 4000;
/// Most of them that may move: crates, balls and cars.
pub const MAX_DYNAMIC: usize = 200;
/// Most of them that may be flat balls. Each has hundreds of corners, and thousands stop a page for many seconds.
pub const MAX_FLAT: usize = 400;
/// Largest realm file, in bytes. Even as many objects as there may be, each with
/// the longest words and addresses, stay well below: what people can build can
/// always be opened again.
pub const MAX_MANIFEST_BYTES: usize = 8_000_000;

/// A whole realm file. Everything in it is optional.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Manifest {
    /// Format version.
    pub peerrealms: u32,
    /// What the place is called.
    pub name: String,
    /// Who made it.
    pub author: String,
    /// A line about it, for the start page.
    pub description: String,
    /// Time of day, haze and weather.
    pub sky: Sky,
    /// The ground, its hills and the water.
    pub terrain: Terrain,
    /// Streets, buildings and traffic, laid out from a few numbers.
    #[serde(skip_serializing_if = "City::none")]
    pub city: City,
    /// Where people arrive. If that is below the ground, they arrive on it.
    pub spawn: [f32; 3],
    /// Who may build, and how many people fit.
    pub rules: Rules,
    /// Everything that stands in the realm.
    pub objects: Vec<Object>,
    /// What the file has on top of what may move or be flat. Nobody meets it, but the host keeps it in the file.
    #[serde(skip)]
    pub left_out: Vec<Object>,
}

/// The sky, and the air under it.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Sky {
    /// Hour of day, 0-24.
    pub time: f32,
    /// Fog thickness, 0 (clear) to 1 (dense).
    pub fog: f32,
    /// CSS hex colour that tints the fog/ambient light. Empty = automatic.
    pub tint: String,
    /// clear | cloudy | fog | rain | storm | snow | changing. Empty = clear.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub weather: String,
}

/// The land a realm lies on, grown from a few numbers.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Terrain {
    /// Side length in metres.
    pub size: f32,
    /// Hill height in metres.
    pub height: f32,
    /// Another number gives other hills, and another city.
    pub seed: u32,
    /// meadow | desert | snow | island | neon | city
    pub biome: String,
    /// Water level; anything below -50 means no water.
    pub water: f32,
    /// Radius around the centre kept level for building.
    pub flat: f32,
}

/// What visitors may do.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Rules {
    /// everyone = anyone adds and removes; own = anyone adds, removes only their
    /// own; host = only the host; none = locked.
    pub build: String,
    /// How many people fit.
    pub max_players: u32,
    /// practice = everybody has a pistol, a rifle and a bow, which harm nobody; none = nobody has any.
    pub weapons: String,
}

/// One thing in a realm.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Object {
    /// Letters and digits. Made up when the file has none.
    pub id: String,
    /// One of [`KINDS`].
    pub kind: String,
    /// Its centre, in metres. For what stands on the ground, such as a tree or a car, its foot.
    pub pos: [f32; 3],
    /// Euler degrees, applied in Y, X, Z order.
    #[serde(skip_serializing_if = "is_zero3")]
    pub rot: [f32; 3],
    /// Width, height and length in metres. What is missing comes from [`default_size`].
    #[serde(skip_serializing_if = "is_zero3")]
    pub size: [f32; 3],
    /// CSS hex colour. Empty = the usual one for its kind.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub color: String,
    /// plaster | metal | wood | stone | glass | glow |
    /// brick | concrete | pavement | asphalt | corrugated (photo-scanned)
    #[serde(skip_serializing_if = "String::is_empty")]
    pub material: String,
    /// The words on a sign or above a PeerGate; for a car, which body it has.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub text: String,
    /// glTF model: a file in the shared library ("models/x.glb") or an https URL.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub url: String,
    /// PeerGate destination: "p2p:name~hostkey", "realm:name" (another realm
    /// on the same host) or "wss://...".
    #[serde(skip_serializing_if = "String::is_empty")]
    pub to: String,
    /// Who placed it, as a [`fingerprint`]. Kept on the host's disk, never sent to players.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub by: String,
    /// Network slot of a moving object; assigned by the host.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub net: Option<u16>,
    /// Laid out by the city, not written in the file.
    #[serde(skip)]
    pub made: bool,
}

fn is_zero3(v: &[f32; 3]) -> bool {
    *v == [0.0; 3]
}

impl Default for Manifest {
    fn default() -> Self {
        Self {
            peerrealms: 1,
            name: "New realm".into(),
            author: String::new(),
            description: String::new(),
            sky: Sky::default(),
            terrain: Terrain::default(),
            city: City::default(),
            spawn: [0.0, 2.0, 0.0],
            rules: Rules::default(),
            objects: vec![],
            left_out: vec![],
        }
    }
}
impl Default for Sky {
    fn default() -> Self {
        Self { time: 15.0, fog: 0.25, tint: String::new(), weather: String::new() }
    }
}
impl Default for Terrain {
    fn default() -> Self {
        Self { size: 240.0, height: 10.0, seed: 1, biome: "meadow".into(), water: -100.0, flat: 24.0 }
    }
}
impl Default for Rules {
    fn default() -> Self {
        Self { build: "own".into(), max_players: 32, weapons: "none".into() }
    }
}

/// Everything an object can be. A new kind also needs a [`default_size`], a
/// collider in `sim.rs`, and something to draw in `web/src/game/objects.ts`.
pub const KINDS: &[&str] = &[
    "box", "sphere", "cylinder", "ramp", "tree", "rock", "lamp", "crate", "ball", "orb", "bounce", "peergate", "sign",
    "model", "car", "building",
];

fn num(v: f32, lo: f32, hi: f32, or: f32) -> f32 {
    if v.is_finite() { v.clamp(lo, hi) } else { or }
}

/// What nobody sees, or what turns the words after it around: with these, one name can pass for another.
fn unseen(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{17b4}' | '\u{17b5}' | '\u{180e}' | '\u{200b}' | '\u{feff}'
        )
        || matches!(c, '\u{200e}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{fff0}'..='\u{fffb}')
}

/// Spaces, and what joins emoji or fills gaps in some scripts: needed there, but nothing by itself.
fn blank(c: char) -> bool {
    c.is_whitespace()
        || matches!(c, '\u{115f}' | '\u{1160}' | '\u{200c}' | '\u{200d}' | '\u{2800}' | '\u{3164}' | '\u{ffa0}')
        || matches!(c, '\u{fe00}'..='\u{fe0f}' | '\u{e0000}'..='\u{e01ef}')
}

/// Words from a stranger, made safe to show: nothing unseen, no spaces around
/// them, and at most `max` characters.
pub fn text(s: &str, max: usize) -> String {
    let words: String = s.chars().filter(|c| !unseen(*c)).take(max).collect();
    if words.chars().all(blank) { String::new() } else { words.trim().into() }
}

/// How a file remembers who built something: enough to know them again, but
/// their key, which is a secret, cannot be worked out from it.
pub fn fingerprint(key: &str) -> String {
    if key.is_empty() {
        return String::new(); // nobody in particular
    }
    Sha256::digest(key)[..16].iter().map(|b| format!("{b:02x}")).collect()
}

fn colour(s: &str) -> String {
    let ok = s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit());
    if ok { s.to_string() } else { String::new() }
}

/// Models come from the shared library or over https, nothing else.
fn model_url(s: &str) -> String {
    let safe = s.len() <= 300 && !s.contains("..") && !s.contains(['\\', '"', '<', ' ']);
    let known = s.starts_with("https://") || (s.starts_with("models/") && !s.contains([':', '%', '?', '#']));
    if safe && known && s.ends_with(".glb") { s.to_string() } else { String::new() }
}

/// A PeerGate can only name another realm, never a web page or script.
pub fn address(s: &str) -> String {
    let known = ["p2p:", "realm:", "ws://", "wss://"].iter().any(|p| s.starts_with(p));
    let clean = s.len() <= 300 && s.chars().all(|c| c.is_ascii_alphanumeric() || ":/~._-[]".contains(c));
    if known && clean { s.to_string() } else { String::new() }
}

impl Object {
    /// Returns None when the object is unusable.
    pub fn sanitize(mut self) -> Option<Self> {
        if !KINDS.contains(&self.kind.as_str()) {
            return None;
        }
        self.id = self.id.chars().filter(|c| c.is_ascii_alphanumeric()).take(24).collect();
        for i in 0..3 {
            self.pos[i] = num(self.pos[i], -1000.0, 1000.0, 0.0);
            // Whole turns change nothing, so 370 degrees are 10.
            self.rot[i] = num(self.rot[i] % 360.0, -360.0, 360.0, 0.0);
            self.size[i] = num(self.size[i], 0.0, 200.0, 0.0);
        }
        let d = default_size(&self.kind);
        for (s, d) in self.size.iter_mut().zip(d) {
            // A line that somebody paints on the floor is thin. It must not become a wall of the usual height.
            *s = if *s > 0.0 { s.max(0.05) } else { d };
        }
        if matches!(self.kind.as_str(), "crate" | "ball") {
            self.size = self.size.map(|s| s.clamp(0.2, 6.0));
        }
        if self.kind == "car" {
            self.size = default_size("car");
        }
        self.color = colour(&self.color);
        self.material = text(&self.material, 12);
        self.text = text(&self.text, 80);
        self.url = model_url(&self.url);
        self.to = address(&self.to);
        self.by = text(&self.by, 32);
        if self.kind == "model" && self.url.is_empty() {
            return None;
        }
        Some(self)
    }

    /// True for what can move. The host tells everyone where such things are.
    pub fn is_dynamic(&self) -> bool {
        matches!(self.kind.as_str(), "crate" | "ball" | "car")
    }

    /// True for a `sphere` whose sides differ. Only this kind is solid with all of its corners.
    pub fn is_flat(&self) -> bool {
        self.kind == "sphere" && self.size != [self.size[0]; 3]
    }
}

/// The size a kind has when the file does not say. A model has none: it keeps its own.
pub fn default_size(kind: &str) -> [f32; 3] {
    match kind {
        "tree" => [3.0, 6.0, 3.0],
        "rock" => [2.0, 1.4, 2.0],
        "lamp" => [0.3, 3.5, 0.3],
        "crate" | "ball" => [1.0, 1.0, 1.0],
        "orb" => [0.6, 0.6, 0.6],
        "bounce" => [2.0, 0.3, 2.0],
        "peergate" => [3.0, 4.0, 0.4],
        "sign" => [3.0, 1.2, 0.15],
        "car" => [2.0, 1.2, 4.4],
        "ramp" => [3.0, 1.5, 4.0],
        "model" => [0.0, 0.0, 0.0],
        "building" => [14.0, 21.6, 12.0],
        _ => [2.0, 2.0, 2.0],
    }
}

impl Manifest {
    /// Reads a realm file and cleans it. The error tells its author what is wrong.
    pub fn parse(json: &str) -> Result<Self, String> {
        Self::read(json, 0)
    }

    /// The same for a realm that its host sends to a visitor. The cars of its
    /// city are in there too, on top of what a file may hold.
    pub fn received(json: &str) -> Result<Self, String> {
        Self::read(json, MAX_DYNAMIC)
    }

    fn read(json: &str, cars: usize) -> Result<Self, String> {
        if json.len() > MAX_MANIFEST_BYTES {
            return Err("realm file is larger than 8 MB".into());
        }
        // Serde would fill in the fields from a list, one after the other.
        if json.trim_start().starts_with('[') {
            return Err("there is a list in it, not a realm".into());
        }
        let m: Manifest = serde_json::from_str(json).map_err(|e| e.to_string())?;
        Ok(m.sanitize(cars))
    }

    /// Brings every value within its limits and leaves out what cannot be used.
    /// Doing it twice changes nothing more. `cars` may come on top of the usual
    /// number of things.
    pub(crate) fn sanitize(mut self, cars: usize) -> Self {
        self.peerrealms = 1;
        self.name = text(&self.name, 40);
        self.author = text(&self.author, 40);
        self.description = text(&self.description, 200);
        self.sky.time = num(self.sky.time, 0.0, 24.0, 15.0);
        self.sky.fog = num(self.sky.fog, 0.0, 1.0, 0.25);
        self.sky.tint = colour(&self.sky.tint);
        if !["clear", "cloudy", "fog", "rain", "storm", "snow", "changing"].contains(&self.sky.weather.as_str()) {
            self.sky.weather.clear();
        }
        let t = &mut self.terrain;
        t.size = num(t.size, 40.0, 1000.0, 240.0);
        t.height = num(t.height, 0.0, 120.0, 10.0);
        t.water = num(t.water, -100.0, 100.0, -100.0);
        t.flat = num(t.flat, 0.0, 500.0, 24.0);
        t.biome = text(&t.biome, 12);
        self.city = self.city.sanitize();
        if !self.city.none() {
            // Room for all of it, on level ground. An island is higher in the middle.
            t.size = t.size.max(self.city.span() + 40.0);
            t.flat = t.flat.max(self.city.span() * 0.72);
            t.water = -100.0;
            if t.biome == "island" {
                t.biome = "meadow".into();
            }
        }
        for v in self.spawn.iter_mut() {
            *v = num(*v, -1000.0, 1000.0, 2.0);
        }
        self.rules.max_players = self.rules.max_players.clamp(1, 200);
        if !["everyone", "own", "host", "none"].contains(&self.rules.build.as_str()) {
            self.rules.build = "own".into();
        }
        if self.rules.weapons != "practice" {
            self.rules.weapons = "none".into();
        }
        let mut seen = std::collections::HashSet::new();
        let (mut dynamic, mut flat, mut auto) = (0usize, 0usize, 0usize);
        let objects = std::mem::take(&mut self.objects);
        for o in objects.into_iter().take(MAX_OBJECTS + cars) {
            let Some(mut o) = o.sanitize() else { continue };
            if o.is_dynamic() {
                dynamic += 1;
                if dynamic > MAX_DYNAMIC + cars {
                    self.left_out.push(o);
                    continue;
                }
            }
            if o.is_flat() {
                flat += 1;
                if flat > MAX_FLAT {
                    self.left_out.push(o);
                    continue;
                }
            }
            while o.id.is_empty() || !seen.insert(o.id.clone()) {
                o.id = format!("a{auto}");
                auto += 1;
            }
            self.objects.push(o);
        }
        self
    }

    /// What players receive: ownership is stripped.
    pub fn public_json(&self) -> String {
        let mut m = self.clone();
        // Visitors lay out the city themselves; only its cars need to be sent.
        m.objects.retain(|o| !o.made || o.is_dynamic());
        for o in &mut m.objects {
            o.by.clear();
        }
        serde_json::to_string(&m).unwrap_or_default()
    }

    /// What is saved to disk, with a line for each object: easy to read, and easy
    /// to compare with an earlier version. Runtime slots are stripped.
    pub fn save_json(&self) -> String {
        let line = |o: &Object| {
            let o = Object { net: None, ..o.clone() };
            format!("\n    {}", serde_json::to_string(&o).unwrap_or_default())
        };
        let lines: Vec<String> = self.objects.iter().filter(|o| !o.made).map(line).collect();
        let empty = Self { objects: vec![], ..self.clone() };
        let file = serde_json::to_string_pretty(&empty).unwrap_or_default();
        let end = if lines.is_empty() { "]\n}\n" } else { "\n  ]\n}\n" };
        // The objects come last, so an empty realm ends with their empty list.
        file.trim_end_matches("]\n}").to_string() + &lines.join(",") + end
    }
}
