//! A whole city from a few numbers. Host and visitors lay out the same streets
//! by themselves, so a city costs nothing to send. Who drives there is in
//! [`traffic`](crate::traffic).
use crate::manifest::Object;
use serde::{Deserialize, Serialize};
use std::f32::consts::FRAC_PI_2;

/// The few numbers a city grows from, together with the terrain's seed.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct City {
    /// Blocks along each side; 0 means no city. In the middle of it is an open
    /// square, or a crossing when the number is even.
    pub blocks: u32,
    /// Side of a block and width of a street, in metres.
    pub block: f32,
    /// See `block`.
    pub road: f32,
    /// Height of the tallest towers.
    pub height: f32,
    /// Cars driving about. Half as many again stand parked.
    pub cars: u32,
    /// People on the pavements.
    pub people: u32,
}

/// Pavement above the street.
pub const KERB: f32 = 0.15;
/// Seconds for one round of the traffic lights: go, amber, everyone waits, then the other way.
pub const CYCLE: f32 = 22.0;
const GO: f32 = 8.5;
const AMBER: f32 = 1.5;

/// Where the streets run and when the lights change. The page draws both by
/// itself, and what it draws has to agree with the traffic.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Plan {
    /// Pavement above the street.
    pub kerb: f32,
    /// Seconds for one round of the traffic lights.
    pub cycle: f32,
    /// Seconds of green, at the start of a round.
    pub go: f32,
    /// Seconds of amber after that.
    pub amber: f32,
    /// Side of the whole city; 0 when there is none.
    pub span: f32,
    /// The middle of every street, the same from north to south as from west to east.
    pub streets: Vec<f32>,
    /// Middle of a driving lane, from the middle of the street.
    pub lane: f32,
}

/// Two numbers in, one between 0 and 1 out: the same everywhere, and like chance.
pub(crate) fn hash(a: u32, b: u32) -> f32 {
    let mut h = a.wrapping_mul(0x9E37_79B1) ^ b.wrapping_mul(0x85EB_CA77);
    h = (h ^ (h >> 15)).wrapping_mul(0x2C1B_3C6D);
    h = (h ^ (h >> 12)).wrapping_mul(0x297A_2D39);
    (h ^ (h >> 15)) as f32 / u32::MAX as f32
}
/// Its seed, and how often it was rolled.
pub(crate) struct Dice(pub u32, pub u32);
impl Dice {
    pub fn roll(&mut self) -> f32 {
        self.1 += 1;
        hash(self.0, self.1)
    }
    pub fn between(&mut self, a: f32, b: f32) -> f32 {
        a + self.roll() * (b - a)
    }
    pub fn pick<T: Copy>(&mut self, of: &[T]) -> T {
        of[(self.roll() * of.len() as f32) as usize % of.len()]
    }
}
/// To the centimetre, so that the numbers stay short.
pub(crate) fn round(v: f32) -> f32 {
    (v * 100.0).round() / 100.0
}

impl City {
    /// True when the realm has no city.
    pub fn none(&self) -> bool {
        self.blocks == 0
    }

    /// Brings the numbers within their limits, and leaves out blocks for which
    /// even the largest realm has no room.
    pub fn sanitize(mut self) -> Self {
        let or = |v: f32, lo: f32, hi: f32, d: f32| if v.is_finite() && v > 0.0 { v.clamp(lo, hi) } else { d };
        self.block = or(self.block, 40.0, 90.0, 62.0);
        self.road = or(self.road, 12.0, 20.0, 14.0);
        self.height = or(self.height, 8.0, 160.0, 80.0);
        self.cars = self.cars.min(120);
        self.people = self.people.min(500);
        self.blocks = self.blocks.min(((940.0 - self.road) / self.pitch()) as u32);
        self
    }

    /// From one street to the next.
    pub fn pitch(&self) -> f32 {
        self.block + self.road
    }
    /// Side of the whole city, outer streets included.
    pub fn span(&self) -> f32 {
        self.blocks as f32 * self.pitch() + self.road
    }
    /// Where street number `i` runs.
    pub fn street(&self, i: i32) -> f32 {
        (i as f32 - self.blocks as f32 / 2.0) * self.pitch()
    }
    /// Middle of a driving lane, from the middle of the street.
    pub fn lane(&self) -> f32 {
        self.road * 0.17
    }

    /// What anyone who draws the streets and lights needs to know.
    pub fn plan(&self) -> Plan {
        let last = if self.none() { -1 } else { self.blocks as i32 };
        Plan {
            kerb: KERB,
            cycle: CYCLE,
            go: GO,
            amber: AMBER,
            span: if self.none() { 0.0 } else { self.span() },
            streets: (0..=last).map(|i| self.street(i)).collect(),
            lane: self.lane(),
        }
    }

    /// Everything that never moves, the same for everyone.
    pub fn build(&self, seed: u32) -> Vec<Object> {
        let mut out = vec![];
        let n = self.blocks as i32;
        for bz in 0..n {
            for bx in 0..n {
                let mut d = Dice(seed ^ (bx as u32 * 7919 + bz as u32 * 104_729 + 1), 0);
                let at = (self.street(bx) + self.pitch() / 2.0, self.street(bz) + self.pitch() / 2.0);
                let square = bx == n / 2 && bz == n / 2;
                let park = !square && d.roll() < 0.11;
                self.pavement(&mut out, at);
                self.kerbside(&mut out, &mut d, at);
                if park {
                    self.park(&mut out, &mut d, at)
                }
                if !square && !park {
                    self.houses(&mut out, &mut d, at)
                }
            }
        }
        for (i, o) in out.iter_mut().enumerate() {
            // With a dash, which no id from a file has, so that neither replaces the other.
            o.id = format!("city-{i}");
            o.made = true;
        }
        out
    }

    fn pavement(&self, out: &mut Vec<Object>, (x, z): (f32, f32)) {
        out.push(Object {
            kind: "box".into(),
            pos: [x, KERB - 0.25, z],
            size: [self.block, 0.5, self.block],
            material: "pavement".into(),
            color: "#c9c9c9".into(),
            ..Default::default()
        });
    }

    fn kerbside(&self, out: &mut Vec<Object>, d: &mut Dice, (x, z): (f32, f32)) {
        let half = self.block / 2.0 - 0.75;
        // Three spots for each lamp, which has the middle one. So the lamps are evenly spaced.
        let spots = 3 * (self.block / 27.0).round().max(2.0) as i32;
        for side in 0..4 {
            // `turn` faces the street.
            let turn = side as f32 * FRAC_PI_2;
            let (s, c) = turn.sin_cos();
            for i in 0..spots {
                let along = (i as f32 + 0.5) / spots as f32 * self.block - self.block / 2.0;
                let p = |inset: f32| {
                    [round(x + s * (half - inset) + c * along), KERB, round(z + c * (half - inset) - s * along)]
                };
                let deg = turn.to_degrees();
                let model = |name: &str, size: [f32; 3], inset: f32| Object {
                    kind: "model".into(),
                    url: format!("models/{name}.glb"),
                    pos: p(inset),
                    rot: [0.0, deg, 0.0],
                    size,
                    ..Default::default()
                };
                out.push(if i % 3 == 1 {
                    Object {
                        kind: "lamp".into(),
                        url: "models/street_lamp_01.glb".into(),
                        pos: p(0.0),
                        rot: [0.0, deg, 0.0],
                        size: [0.9, 6.0, 0.5],
                        color: "#ffc58a".into(),
                        ..Default::default()
                    }
                } else {
                    match d.roll() {
                        r if r < 0.62 => {
                            let h = round(d.between(6.0, 9.0));
                            Object {
                                kind: "tree".into(),
                                pos: p(0.35),
                                size: [h / 2.0, h, h / 2.0],
                                ..Default::default()
                            }
                        }
                        r if r < 0.70 => model("fire_hydrant", [0.87, 0.8, 0.32], 0.0),
                        r if r < 0.80 => model("metal_trash_can", [1.85, 0.91, 0.56], 0.2),
                        r if r < 0.86 => model("utility_box_02", [0.92, 1.12, 0.43], 0.2),
                        _ => continue,
                    }
                });
            }
        }
    }

    fn park(&self, out: &mut Vec<Object>, d: &mut Dice, (x, z): (f32, f32)) {
        let half = self.block / 2.0 - 5.0;
        // Four lawns with paths between them.
        for (a, b) in [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
            let w = half - 1.5;
            out.push(Object {
                kind: "box".into(),
                pos: [round(x + a * (1.5 + w / 2.0)), KERB - 0.17, round(z + b * (1.5 + w / 2.0))],
                size: [round(w), 0.5, round(w)],
                material: "lawn".into(),
                ..Default::default()
            });
            for _ in 0..5 {
                let h = round(d.between(7.0, 13.0));
                out.push(Object {
                    kind: "tree".into(),
                    size: [h / 2.0, h, h / 2.0],
                    pos: [
                        round(x + a * d.between(4.0, half - 2.0)),
                        KERB + 0.05,
                        round(z + b * d.between(4.0, half - 2.0)),
                    ],
                    ..Default::default()
                });
            }
        }
        for k in 0..4 {
            let turn = k as f32 * FRAC_PI_2;
            let (s, c) = turn.sin_cos();
            out.push(Object {
                kind: "model".into(),
                url: "models/modular_street_seating.glb".into(),
                size: [4.34, 0.95, 0.77],
                pos: [round(x + s * 9.0 + c * 2.0), KERB, round(z + c * 9.0 - s * 2.0)],
                rot: [0.0, turn.to_degrees() + 90.0, 0.0],
                ..Default::default()
            });
        }
    }

    fn houses(&self, out: &mut Vec<Object>, d: &mut Dice, (x, z): (f32, f32)) {
        let inner = self.block - 9.6;
        let turned = d.roll() < 0.5;
        let middle = 1.0 - (x.hypot(z) / (self.span() * 0.5)).min(1.0);
        for row in [-1.0, 1.0] {
            let depth = inner / 2.0 - if d.roll() < 0.4 { 2.5 } else { 0.0 };
            let mut from = -inner / 2.0;
            while from < inner / 2.0 - 1.0 {
                let left = inner / 2.0 - from;
                let wide = if left < 26.0 { left } else { d.between(12.0, 26.0).min(left - 12.0) };
                let tall = 11.0
                    + (d.roll().powf(1.7) * 0.75 + 0.25) * middle.powf(1.5) * (self.height - 11.0)
                    + d.roll() * 13.0;
                let tall = tall.min(self.height.max(11.0));
                let floors = ((tall - 4.6) / 3.4).round().max(1.0);
                let mut top = 4.6 + floors * 3.4;
                let style = if tall > 42.0 {
                    d.pick(&["glass", "glass", "stone", "concrete"])
                } else {
                    d.pick(&["brick", "brick", "brick", "concrete", "stone"])
                };
                let color = match style {
                    "brick" => d.pick(&["#ffffff", "#d8b9a6", "#c4b3a6", "#e6cdb6"]),
                    "glass" => d.pick(&["#8fb0c8", "#7f98a8", "#a3b8b4", "#6f86a6"]),
                    _ => d.pick(&["#e4ddcf", "#cfc8ba", "#d9cfc4", "#bfc3c6", "#e8dcc2"]),
                };
                let (u, v) = (from + wide / 2.0, row * (inner - depth) / 2.0);
                let mut block = |y: f32, w: f32, h: f32, dp: f32| {
                    let (ox, oz, sx, sz) = if turned { (v, u, dp, w) } else { (u, v, w, dp) };
                    out.push(Object {
                        kind: "building".into(),
                        pos: [round(x + ox), y, round(z + oz)],
                        size: [round(sx), round(h), round(sz)],
                        material: style.into(),
                        color: color.into(),
                        ..Default::default()
                    });
                };
                if tall > 34.0 && wide > 15.0 {
                    // A wide foot with the tower standing back on it.
                    let foot = 4.6 + 3.4 * (2.0 + (floors * 0.18).floor());
                    block(KERB, wide, foot, depth);
                    top -= foot;
                    block(KERB + foot, wide - 5.0, top, depth - 5.0);
                } else {
                    block(KERB, wide, top, depth);
                }
                from += wide;
            }
        }
    }
}

/// What someone driving in this direction sees at a crossing: 0 go, 1 amber,
/// 2 stop. The page draws the lights with this same rule.
pub fn light(node: [i32; 2], dir: u8, seconds: f32) -> u8 {
    let t = (seconds + (node[0] + node[1]) as f32 * 5.0 + (dir % 2) as f32 * CYCLE / 2.0).rem_euclid(CYCLE);
    if t < GO {
        0
    } else if t < GO + AMBER {
        1
    } else {
        2
    }
}
