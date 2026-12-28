//! The authority for one realm. Runs in the central server (native), in a
//! peer-to-peer host (Node) and in a browser tab (WASM) without changes.
use crate::car::{SEATS, heading_of, knock};
use crate::manifest::{MAX_DYNAMIC, MAX_FLAT, MAX_OBJECTS, Manifest, Object, fingerprint, text};
use crate::net::{SNAPSHOT, Writer, read_inputs};
use crate::sim::{Body, DT, Emote, Input, STAND, World, built_at, pack_angle};
use crate::traffic::Traffic;
use crate::weapons::{Held, RANGE};
use rapier3d::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, VecDeque};

/// Snapshots go out every third tick: 20 per second.
const SNAPSHOT_EVERY: u32 = 3;
/// Seconds before an abandoned car goes back to where it was parked.
const CAR_RETURNS: u32 = 60;
/// Where people practise, what they have knocked over stands up again when all of it has been still for so many seconds.
const STANDS_UP: u32 = 8;
/// What is less than this away from its place has not fallen, in metres. What moves less than this a second is still.
const NUDGED: f32 = 0.2;
const ORB_RESPAWN: u32 = 60 * 8;
/// An orb belongs to the first who comes this near, in metres.
const ORB_REACH: f32 = 1.3;
/// A car stays where it was left as long as somebody is this near, in metres.
const CAR_COMPANY: f32 = 25.0;
/// Nobody gets into a car or out of it, or changes its driver, while it is faster than this, in metres per second.
const STEP_OUT_SPEED: f32 = 3.0;
/// Ticks before the same car can sound its horn again.
const HORN_EVERY: u32 = 18;
/// What moves further away than this is told less often, in metres.
const FAR: f32 = 130.0;
/// How far away people can build, in metres.
const REACH: f32 = 40.0;
/// How long a thing may be that a visitor builds. The largest in the page's menu has six metres.
const LONGEST: f32 = 12.0;
/// Visitors leave this much room around the place where people arrive. Whoever
/// arrives inside a wall can never get out.
const ENTRANCE: f32 = 3.0;

// Whoever plays honestly never notices the limits below. They are there because
// anybody can send anything.

/// Longest message, in bytes. The longest one the page can send has about a third of that.
const LONGEST_MESSAGE: usize = 4000;
/// Messages that somebody may send a second, and at once after a quiet time.
const MESSAGES: f32 = 10.0;
const MESSAGES_AT_ONCE: f32 = 30.0;
/// Steps that somebody may catch up on after a hiccup. Everyone gets sixty a
/// second and no more, so sending them faster does not make anybody faster.
const CATCH_UP: f32 = 20.0;
/// Steps that wait for their turn. With more, their player would only be further behind.
const WAITING: usize = 30;
/// Steps are numbered. A number this far ahead of the last one, ten seconds, is
/// nonsense, unless nothing at all came for the last second.
const AHEAD: u32 = 600;
const SILENCE: u32 = 60;

/// So many of them are remembered, in case somebody asks again.
const ANSWERS: usize = 8;

struct Player {
    /// The fingerprint of their key. What they build is marked with it.
    mark: String,
    /// False while only connected (a PeerGate warming up). They step into the
    /// realm, and others see them, with their first input.
    here: bool,
    admin: bool,
    name: String,
    color: String,
    look: String,
    body: Body,
    /// Their latest step that has been done, and those that wait for their turn.
    last: Input,
    queue: VecDeque<Input>,
    /// Simulation steps this player may still use; stops speed hacks.
    budget: f32,
    /// Ticks since the last step came.
    idle: u32,
    emote: Emote,
    holds: Held,
    score: u32,
    /// Allowance for reliable messages; stops floods.
    chatter: f32,
    /// The numbers of their latest requests about seats, and what came of them.
    answered: VecDeque<(u32, Result<(), Refusal>)>,
}

/// Why somebody does not get into a car, or not out of it.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
enum Refusal {
    /// Somebody else has this seat.
    Taken,
    /// The car is out of reach.
    Far,
    /// It is too fast.
    Moving,
    /// There is no room to get out.
    Blocked,
    /// There is no such car or seat, or they are in another car.
    Gone,
}

/// A reliable message to deliver. `to: None` means everyone.
pub struct Outgoing {
    /// The player it is for.
    pub to: Option<u16>,
    /// What to send them, as text.
    pub json: String,
    /// It is only about this moment, like a snapshot. Whoever has fallen behind can do without it.
    pub brief: bool,
}

/// A running realm. Whoever owns it calls [`Host::step`] sixty times a second,
/// hands it what players send, and delivers what it has to say.
pub struct Host {
    /// The realm itself.
    pub world: World,
    /// Who drives the cars of its city.
    pub traffic: Traffic,
    players: BTreeMap<u16, Player>,
    tick: u32,
    next_player: u16,
    next_object: u32,
    orbs: HashMap<String, u32>,
    /// Cars that are not where they were parked, and for how many seconds nobody has been near them.
    strays: HashMap<u16, u32>,
    /// For how many seconds nothing has moved, while something lies about that was knocked over.
    still: u32,
    /// Where each crate and ball came to rest after it was last put in its place.
    rests: HashMap<RigidBodyHandle, Vector>,
    /// Whether a shot has moved something since then.
    knocked: bool,
    /// When each car last sounded its horn.
    horns: HashMap<u16, u32>,
    outbox: Vec<Outgoing>,
    /// True once something worth saving has changed. Whoever saves it sets it back.
    pub dirty: bool,
}

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
enum FromClient {
    Chat {
        text: String,
    },
    Emote {
        id: u8,
    },
    Place {
        obj: Box<Object>,
    },
    Remove {
        id: String,
    },
    Respawn,
    /// Get into the nearest car, or out of this one. Older pages know nothing else.
    Use,
    /// I want to be in this seat of this car.
    Sit {
        car: u16,
        seat: u8,
        request: u32,
    },
    /// I want to be out of this car.
    Out {
        car: u16,
        request: u32,
    },
    Horn,
    /// This is in my hands now.
    Hold {
        what: Held,
    },
    /// I have fired, and this is where it went.
    Shot {
        at: [f32; 3],
    },
}

impl Host {
    /// Opens a realm file. The error says what is wrong with it.
    pub fn new(manifest_json: &str) -> Result<Self, String> {
        let mut world = World::new(Manifest::parse(manifest_json)?, true);
        Ok(Self {
            traffic: Traffic::new(&mut world),
            world,
            players: BTreeMap::new(),
            tick: 0,
            next_player: 1,
            next_object: 1,
            orbs: HashMap::new(),
            strays: HashMap::new(),
            still: 0,
            rests: HashMap::new(),
            knocked: false,
            horns: HashMap::new(),
            outbox: vec![],
            dirty: false,
        })
    }

    /// `key` tells the host who this is when they come back: a verified public key
    /// from peer to peer, a secret of their browser on a server.
    /// Returns the player id, or None when the realm is full.
    pub fn join(&mut self, key: &str, name: &str, color: &str, look: &str, admin: bool) -> Option<u16> {
        if self.players.len() >= self.world.manifest.rules.max_players as usize {
            return None;
        }
        while self.next_player == 0 || self.players.contains_key(&self.next_player) {
            self.next_player = self.next_player.wrapping_add(1);
        }
        let id = self.next_player;
        self.next_player = self.next_player.wrapping_add(1);
        let mut name = text(name, 20);
        if name.is_empty() {
            name = format!("Guest {id}");
        }
        let color = if color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
            color.to_string()
        } else {
            "#4f8cff".into()
        };
        // Which character they chose. Browsers without that character pick another.
        let look: String = look.chars().filter(|c| c.is_ascii_alphanumeric() || "_-".contains(*c)).take(32).collect();
        let body = Body { pos: self.world.spawn_point(id as u32), ..Default::default() };
        self.players.insert(
            id,
            Player {
                mark: fingerprint(key),
                here: false,
                admin,
                name,
                color,
                look,
                body,
                last: Input::default(),
                queue: VecDeque::new(),
                budget: 10.0,
                idle: 0,
                emote: Emote::default(),
                holds: Held::Nothing,
                score: 0,
                chatter: 20.0,
                answered: VecDeque::new(),
            },
        );
        let down: Vec<&String> = self.orbs.keys().collect();
        let welcome = json!({
            "t": "welcome", "id": id, "tick": self.tick,
            "realm": serde_json::from_str::<Value>(&self.world.manifest.public_json()).unwrap_or_default(),
            "players": self.players.iter().filter(|(i, p)| p.here || **i == id).map(|(i, p)| p.info(*i)).collect::<Vec<_>>(),
            "orbsDown": down, "canBuild": self.may_build(id),
            // What older hosts do not understand. A page asks nothing of them that is not in here.
            "can": ["duck", "seats", "horn"],
        });
        self.send(Some(id), welcome);
        Some(id)
    }

    /// Somebody's connection has ended.
    pub fn leave(&mut self, id: u16) {
        self.park(id);
        if self.players.remove(&id).is_some_and(|p| p.here) {
            self.send(None, json!({"t": "leave", "id": id}));
        }
    }

    /// How many people are in the realm. Someone who is only connected does not count.
    pub fn player_count(&self) -> usize {
        self.players.values().filter(|p| p.here).count()
    }

    fn may_build(&self, id: u16) -> bool {
        match self.world.manifest.rules.build.as_str() {
            "everyone" | "own" => true,
            "host" => self.players.get(&id).is_some_and(|p| p.admin),
            _ => false,
        }
    }

    fn send(&mut self, to: Option<u16>, msg: Value) {
        self.outbox.push(Outgoing { to, json: msg.to_string(), brief: is_brief(&msg) });
    }
    fn send_except(&mut self, id: u16, msg: Value) {
        let (json, brief) = (msg.to_string(), is_brief(&msg));
        for to in self.players.keys().filter(|k| **k != id) {
            self.outbox.push(Outgoing { to: Some(*to), json: json.clone(), brief });
        }
    }

    /// Everything to deliver since the last call, oldest first.
    pub fn drain(&mut self) -> Vec<Outgoing> {
        std::mem::take(&mut self.outbox)
    }

    /// A packet from the fast channel: a player's latest inputs.
    pub fn on_input(&mut self, id: u16, bytes: &[u8]) {
        let Some(p) = self.players.get_mut(&id) else { return };
        let inputs = read_inputs(bytes).unwrap_or_default();
        let arrived = !p.here && !inputs.is_empty();
        p.here |= arrived;
        let info = p.info(id);
        for i in inputs {
            let last = p.latest().seq;
            if i.seq > last && (i.seq - last < AHEAD || p.idle > SILENCE) && p.queue.len() < WAITING {
                p.queue.push_back(i);
            }
        }
        if arrived {
            self.send_except(id, json!({"t": "join", "p": info}));
        }
    }

    /// A message from the reliable channel. What makes no sense is ignored.
    pub fn on_message(&mut self, id: u16, json: &str) {
        if json.len() > LONGEST_MESSAGE {
            return;
        }
        let Some(p) = self.players.get_mut(&id) else { return };
        if p.chatter < 1.0 {
            return;
        }
        p.chatter -= 1.0;
        let Ok(msg) = serde_json::from_str::<FromClient>(json) else { return };
        // What they hold is said only once, and from peer to peer that can overtake their first step.
        if !p.here && !matches!(msg, FromClient::Hold { .. }) {
            return;
        }
        match msg {
            FromClient::Chat { text: t } => {
                let t = text(&t, 200);
                if !t.is_empty() {
                    self.send(None, json!({"t": "chat", "id": id, "text": t}));
                }
            }
            FromClient::Emote { id: e } => p.emote = Emote::new(e),
            FromClient::Respawn => {
                self.park(id);
                let pos = self.world.spawn_point(id as u32);
                self.players.get_mut(&id).unwrap().starts(Body { pos, ..Default::default() });
            }
            FromClient::Use => self.use_car(id),
            FromClient::Sit { car, seat, request } => self.answer(id, request, |h| h.sit(id, car, seat)),
            FromClient::Out { car, request } => self.answer(id, request, |h| h.get_out(id, car)),
            FromClient::Horn => self.horn(id),
            FromClient::Hold { what } => self.hold(id, what),
            FromClient::Shot { at } => self.shot(id, at.into()),
            FromClient::Place { obj } => self.place(id, *obj),
            FromClient::Remove { id: oid } => self.remove(id, &oid),
        }
    }

    /// Does what somebody asks for, and says how that went. Whoever asks again with the same number, because the
    /// answer is late, gets the same answer, and nothing happens twice.
    fn answer(&mut self, id: u16, request: u32, act: impl FnOnce(&mut Self) -> Result<(), Refusal>) {
        let before = self.players[&id].answered.iter().find(|(n, _)| *n == request).map(|(_, went)| *went);
        let went = before.unwrap_or_else(|| {
            let went = act(self);
            let answered = &mut self.players.get_mut(&id).unwrap().answered;
            answered.push_back((request, went));
            if answered.len() > ANSWERS {
                answered.pop_front();
            }
            went
        });
        let mut answer = json!({"t": "answer", "request": request, "ok": went.is_ok()});
        if let Err(why) = went {
            answer["why"] = json!(why);
        }
        self.send(Some(id), answer);
    }

    fn use_car(&mut self, id: u16) {
        let body = self.players[&id].body;
        let refused = if let Some(slot) = body.car {
            match self.get_out(id, slot) {
                Err(Refusal::Moving) => "Slow down to get out",
                Err(Refusal::Blocked) => "No room to get out here",
                _ => return,
            }
        } else {
            let Some(slot) = self.world.car_near(&body) else { return };
            match (0..SEATS).find(|seat| !self.taken(slot, *seat)).map(|seat| self.sit(id, slot, seat)) {
                None => "This car is full",
                Some(Err(Refusal::Moving)) => "Wait until it stops",
                _ => return,
            }
        };
        self.send(Some(id), json!({"t": "note", "text": refused}));
    }

    fn taken(&self, slot: u16, seat: u8) -> bool {
        self.players.values().any(|p| p.body.car == Some(slot) && p.body.seat == seat)
    }

    /// How fast this car is, in metres per second. Without a driver it stands.
    fn speed_of(&self, slot: u16) -> f32 {
        if let Some(d) = self.traffic.of(slot).filter(|d| !d.away) {
            return d.v;
        }
        let driver = self.players.values().find(|p| p.body.car == Some(slot) && p.body.seat == 0);
        driver.map_or(0.0, |p| p.body.vel.length())
    }

    /// Puts somebody into this seat, from outside or from another seat of the same car.
    fn sit(&mut self, id: u16, slot: u16, seat: u8) -> Result<(), Refusal> {
        let me = self.players[&id].body;
        let car = self.world.car_body(slot).filter(|_| seat < SEATS && me.car.is_none_or(|c| c == slot));
        let car = car.ok_or(Refusal::Gone)?;
        if me.car.is_some() && me.seat == seat {
            return Ok(());
        }
        if me.car.is_none() && !self.world.cars_near(&me).contains(&slot) {
            return Err(Refusal::Far);
        }
        if self.taken(slot, seat) {
            return Err(Refusal::Taken);
        }
        // Passengers can change places at any speed.
        let rides_on = me.car.is_some() && me.seat > 0 && seat > 0;
        if !rides_on && self.speed_of(slot) > STEP_OUT_SPEED {
            return Err(Refusal::Moving);
        }
        self.park(id);
        self.traffic.take(slot);
        let at = self.world.physics.bodies[car].position();
        self.players.get_mut(&id).unwrap().starts(Body {
            pos: at.translation + Vector::new(0.0, STAND, 0.0),
            heading: heading_of(&at.rotation),
            car: Some(slot),
            seat,
            grounded: true,
            ..Default::default()
        });
        Ok(())
    }

    /// Lets somebody out of this car, where there is room beside it.
    fn get_out(&mut self, id: u16, slot: u16) -> Result<(), Refusal> {
        let me = self.players[&id].body;
        if self.world.car_body(slot).is_none() || me.car.is_some_and(|c| c != slot) {
            return Err(Refusal::Gone);
        }
        if me.car.is_none() {
            return Ok(());
        }
        if self.speed_of(slot) > STEP_OUT_SPEED {
            return Err(Refusal::Moving);
        }
        let pos = self.world.way_out(&me).ok_or(Refusal::Blocked)?;
        self.park(id);
        self.players.get_mut(&id).unwrap().starts(Body { pos, ..Default::default() });
        Ok(())
    }

    fn horn(&mut self, id: u16) {
        let b = self.players[&id].body;
        let (Some(car), 0) = (b.car, b.seat) else { return };
        if self.horns.get(&car).is_some_and(|at| self.tick - at < HORN_EVERY) {
            return;
        }
        self.horns.insert(car, self.tick);
        self.send(None, json!({"t": "horn", "car": car}));
    }

    fn hold(&mut self, id: u16, what: Held) {
        let p = self.players.get_mut(&id).unwrap();
        if self.world.manifest.rules.weapons == "none" || p.holds == what {
            return;
        }
        p.holds = what;
        // Nobody knows them before their first step. Then `join` says it.
        if p.here {
            self.send_except(id, json!({"t": "hold", "id": id, "what": what}));
        }
    }

    /// Others see it, and what was hit moves. How many shots they have left is their own affair, as long as the weapons
    /// harm nobody.
    fn shot(&mut self, id: u16, at: Vector) {
        let p = &self.players[&id];
        let from = p.body.eyes();
        // A little farther than it goes, because they may be somewhere else already.
        let near = (at - from).length() < RANGE + 10.0;
        if !p.holds.fires() || p.body.car.is_some() || !near {
            return;
        }
        self.players.get_mut(&id).unwrap().emote = Emote::default();
        self.knocked |= self.world.hit(from, at);
        self.send_except(id, json!({"t": "shot", "id": id, "at": at.to_array()}));
    }

    /// A car whose driver goes away stays where it is, wheels on the ground.
    fn park(&mut self, id: u16) {
        let Some(b) = self.players.get(&id).map(|p| p.body) else { return };
        let (Some(slot), 0) = (b.car, b.seat) else { return };
        let Some(h) = self.world.car_body(slot) else { return };
        let mut pose = self.world.car_pose(b.pos, b.heading);
        let filter = QueryFilter::default().exclude_sensors().exclude_rigid_body(h);
        // A little to the side, because a ray right along the grid can slip through.
        let down = Ray::new(b.pos + Vector::new(0.003, 0.0, 0.001), Vector::new(0.0, -1.0, 0.0));
        if !b.grounded
            && let Some((_, t)) = self.world.physics.query_pipeline_with_filter(filter).cast_ray(&down, 200.0, true)
        {
            pose = self.world.car_pose(b.pos - Vector::new(0.0, t - STAND, 0.0), b.heading);
        }
        self.world.physics.bodies[h].set_position(pose, true);
    }

    /// Cars go where their drivers are; whoever is in the way is thrown aside.
    fn move_cars(&mut self) {
        let drivers: Vec<Body> =
            self.players.values().map(|p| p.body).filter(|b| b.car.is_some() && b.seat == 0).collect();
        for d in drivers {
            let Some(h) = d.car.and_then(|s| self.world.car_body(s)) else { continue };
            let pose = self.world.car_pose(d.pos, d.heading);
            self.world.physics.bodies[h].set_next_kinematic_position(pose);
            for p in self.players.values_mut().filter(|p| p.here && p.body.car.is_none()) {
                knock(&mut p.body, d.pos, d.heading, d.vel);
            }
        }
    }

    /// The city's own cars: they keep to the lights and stop for people.
    fn move_traffic(&mut self) {
        if self.traffic.drivers.is_empty() {
            return;
        }
        let mut ahead: Vec<(Vector, bool)> =
            self.players.values().filter(|p| p.here && p.body.car.is_none()).map(|p| (p.body.pos, false)).collect();
        for d in self.traffic.drivers.iter().filter(|d| d.away) {
            if let Some(h) = self.world.car_body(d.slot) {
                ahead.push((self.world.physics.bodies[h].translation(), true))
            }
        }
        // Other cars someone drives, or left standing in the road.
        for b in self
            .players
            .values()
            .map(|p| &p.body)
            .filter(|b| b.car.is_some_and(|s| self.traffic.of(s).is_none()) && b.seat == 0)
        {
            ahead.push((b.pos, true));
        }
        for &slot in self.strays.keys() {
            if self.traffic.of(slot).is_none()
                && let Some(h) = self.world.car_body(slot)
            {
                ahead.push((self.world.physics.bodies[h].translation(), true))
            }
        }
        self.traffic.step(self.tick as f32 * DT, &ahead);
        for (slot, at, heading, v) in self.traffic.poses() {
            let Some(h) = self.world.car_body(slot) else { continue };
            self.world.physics.bodies[h]
                .set_next_kinematic_position(Pose::from_parts(at, Rotation::from_rotation_y(heading)));
            if v < 3.0 {
                continue;
            }
            let vel = crate::car::ahead(heading) * v;
            for p in self.players.values_mut().filter(|p| p.here && p.body.car.is_none()) {
                knock(&mut p.body, at + Vector::new(0.0, STAND, 0.0), heading, vel);
            }
        }
    }

    fn place(&mut self, id: u16, obj: Object) {
        let Some(mut o) = obj.sanitize() else { return };
        let p = &self.players[&id];
        let far = (Vector::from(o.pos) - p.body.pos).length() > REACH;
        let long = o.size.into_iter().fold(0.0, f32::max);
        let spawn = self.world.manifest.spawn;
        let from_entrance = (o.pos[0] - spawn[0]).hypot(o.pos[2] - spawn[2]);
        let m = &self.world.manifest;
        let refuse = if !self.may_build(id) {
            "Building is locked in this realm"
        } else if m.objects.iter().filter(|o| !o.made).count() + m.left_out.len() >= MAX_OBJECTS
            || (o.is_dynamic() && m.objects.iter().filter(|o| o.is_dynamic() && !o.made).count() >= MAX_DYNAMIC)
            || (o.is_flat() && m.objects.iter().filter(|o| o.is_flat()).count() >= MAX_FLAT)
        {
            "This realm is full"
        } else if far {
            "Too far away"
        } else if p.admin {
            "" // The rest is there to protect the realm from its visitors.
        } else if long > LONGEST {
            "That is too large"
        } else if from_entrance < ENTRANCE + long / 2.0 {
            "People arrive here. Build a few steps away"
        } else if o.url.starts_with("https://") {
            // Its site would learn the address of everyone who comes here.
            "Only the host can use models from other sites"
        } else {
            ""
        };
        if !refuse.is_empty() {
            return self.send(Some(id), json!({"t": "note", "text": refuse}));
        }
        o.by = p.mark.clone();
        while o.id.is_empty() || self.world.manifest.objects.iter().any(|x| x.id == o.id) {
            o.id = format!("b{}", self.next_object);
            self.next_object += 1;
        }
        let mut shown = self.world.add(o);
        shown.by.clear();
        self.dirty = true;
        self.send(None, json!({"t": "add", "obj": shown}));
    }

    fn remove(&mut self, id: u16, oid: &str) {
        let p = &self.players[&id];
        let Some(o) = self.world.manifest.objects.iter().find(|o| o.id == oid) else { return };
        if o.made {
            return self.send(Some(id), json!({"t": "note", "text": "That belongs to the city"}));
        }
        let allowed = p.admin && self.world.manifest.rules.build != "none"
            || match self.world.manifest.rules.build.as_str() {
                "everyone" => true,
                "own" => !o.by.is_empty() && o.by == p.mark,
                _ => false,
            };
        if !allowed {
            return self.send(Some(id), json!({"t": "note", "text": "You can only remove things you built"}));
        }
        let slot = o.net;
        if o.kind == "car" {
            for p in self.players.values_mut().filter(|p| p.body.car.is_some() && p.body.car == slot) {
                let mut body = p.body;
                self.world.leave_car(&mut body);
                p.starts(body);
            }
        }
        self.world.remove(oid);
        self.dirty = true;
        self.send(None, json!({"t": "del", "id": oid}));
    }

    /// One 60 Hz step. Returns true when snapshots should be sent.
    pub fn step(&mut self) -> bool {
        self.tick += 1;
        for p in self.players.values_mut().filter(|p| p.here) {
            p.budget = (p.budget + 1.0).min(CATCH_UP);
            p.chatter = (p.chatter + MESSAGES * DT).min(MESSAGES_AT_ONCE);
            // Normally one input per tick; two while catching up after a hiccup.
            let steps = if p.queue.len() > 4 { 2 } else { 1 };
            for _ in 0..steps {
                if p.budget < 1.0 {
                    break;
                }
                if let Some(i) = p.queue.pop_front() {
                    p.budget -= 1.0;
                    p.idle = 0;
                    p.last = i;
                    let i = p.body.heed(&i);
                    p.emote.step(&i);
                    self.world.step_body(&mut p.body, &i);
                } else {
                    // Connection stalled: let them fall and coast to a stop.
                    p.idle += 1;
                    let still = Input { yaw: p.last.yaw, ..Default::default() };
                    p.emote.step(&still);
                    if p.idle > 15 {
                        self.world.step_body(&mut p.body, &still);
                    }
                }
            }
        }
        self.move_cars();
        self.move_traffic();
        self.world.physics.step();
        self.collect_orbs();
        if self.tick.is_multiple_of(60) {
            self.return_cars();
            self.rescue_objects();
            self.stand_up();
        }
        self.tick.is_multiple_of(SNAPSHOT_EVERY)
    }

    fn collect_orbs(&mut self) {
        let tick = self.tick;
        let back: Vec<String> = self.orbs.iter().filter(|(_, t)| **t <= tick).map(|(id, _)| id.clone()).collect();
        for id in back {
            self.orbs.remove(&id);
            self.send(None, json!({"t": "orb", "id": id, "up": true}));
        }
        let mut got = vec![];
        for o in self.world.manifest.objects.iter().filter(|o| o.kind == "orb") {
            if self.orbs.contains_key(&o.id) {
                continue;
            }
            let at = Vector::from(o.pos);
            if let Some((pid, p)) =
                self.players.iter_mut().find(|(_, p)| p.here && (p.body.pos - at).length() < ORB_REACH)
            {
                p.score += 1;
                self.orbs.insert(o.id.clone(), tick + ORB_RESPAWN);
                got.push(json!({"t": "orb", "id": o.id, "up": false, "by": pid, "score": p.score}));
            }
        }
        for g in got {
            self.send(None, g);
        }
    }

    /// Cars that somebody left behind go back to where they were parked, or into the traffic.
    fn return_cars(&mut self) {
        for slot in 0..self.world.slots.len() as u16 {
            let traffic = self.traffic.of(slot).map(|d| d.away);
            if traffic == Some(false) {
                continue;
            }
            let Some(h) = self.world.car_body(slot) else { continue };
            let Some(o) = self.world.manifest.objects.iter().find(|o| o.net == Some(slot)) else { continue };
            let (at, home) = (self.world.physics.bodies[h].translation(), Vector::from(o.pos));
            let wanted = self
                .players
                .values()
                .any(|p| p.body.car == Some(slot) || (p.here && (p.body.pos - at).length() < CAR_COMPANY));
            // The city's cars have no place of their own to stand.
            if traffic.is_none() && (at - home).length() < 1.0 {
                self.strays.remove(&slot);
                continue;
            }
            let alone = self.strays.entry(slot).or_default();
            *alone = if wanted { 0 } else { *alone + 1 };
            if *alone < CAR_RETURNS {
                continue;
            }
            self.strays.remove(&slot);
            if traffic.is_some() {
                let people: Vec<Vector> = self.players.values().filter(|p| p.here).map(|p| p.body.pos).collect();
                self.traffic.give_back(slot, &people);
            } else {
                let turn = Rotation::from_rotation_y(o.rot[1].to_radians());
                self.world.physics.bodies[h].set_position(Pose::from_parts(home, turn), true);
            }
        }
    }

    /// Crates kicked off the edge of the realm come back.
    fn rescue_objects(&mut self) {
        for (id, h) in self.world.slots.iter().flatten() {
            let Some(b) = self.world.physics.bodies.get_mut(*h) else { continue };
            if b.translation().y < self.world.bottom - 30.0
                && let Some(o) = self.world.manifest.objects.iter().find(|o| o.id == *id)
            {
                put_back(b, built_at(o));
            }
        }
    }

    /// Where people practise, crates and balls go back to their places, all at once: one may stand on another. What
    /// cannot stay in its place, because it was built in the air or a car stands there now, is left where it lies until
    /// somebody moves it.
    fn stand_up(&mut self) {
        if self.world.manifest.rules.weapons == "none" {
            return;
        }
        let apart = |a: Vector, b: Vector| (a - b).length() > NUDGED;
        let (mut fallen, mut busy, mut homes) = (false, false, vec![]);
        for (id, h) in self.world.slots.iter().flatten() {
            let mut loose = self.world.manifest.objects.iter().filter(|o| o.kind != "car");
            let Some(o) = loose.find(|o| o.id == *id) else { continue };
            let (b, home) = (&self.world.physics.bodies[*h], Vector::from(o.pos));
            let at = b.translation();
            busy |= b.linvel().length() > NUDGED;
            let near = self.players.values().any(|p| p.here && (p.body.pos - home).length() < 1.5);
            if near || b.is_sleeping() {
                // Whatever falls before it has come to rest may have been knocked over, too.
                self.rests.entry(*h).or_insert(if near || self.knocked { home } else { at });
            }
            if self.rests.get(h).is_some_and(|rest| apart(*rest, home) && !apart(*rest, at)) {
                continue;
            }
            fallen |= apart(at, home);
            // Nobody may stand where something appears.
            busy |= near;
            homes.push((*h, built_at(o)));
        }
        self.still = if fallen && !busy { self.still + 1 } else { 0 };
        if self.still < STANDS_UP {
            return;
        }
        self.still = 0;
        self.knocked = false;
        let bodies = &mut self.world.physics.bodies;
        for (h, home) in homes {
            self.rests.remove(&h);
            put_back(&mut bodies[h], home);
        }
        self.rests.retain(|h, _| bodies.contains(*h));
    }

    /// The state one player needs. Everyone sees the same realm, but gets their own
    /// exact position and the last input we processed for them.
    pub fn snapshot(&self, id: u16) -> Vec<u8> {
        let Some(me) = self.players.get(&id) else { return vec![] };
        let mut w = Writer(Vec::with_capacity(64 + self.players.len() * 17));
        w.u8(SNAPSHOT);
        w.u32(self.tick);
        w.u32(me.last.seq);
        w.vec(me.body.pos);
        w.vec(me.body.vel);
        w.u8(me.body.grounded as u8 | (me.body.ducked as u8) << 1 | me.body.stale << 2);
        w.u16(me.body.car.unwrap_or(u16::MAX));
        w.u8(me.body.seat);
        w.f32(me.body.heading);
        let others = || self.players.iter().filter(|(pid, p)| p.here && **pid != id);
        w.u16(others().count() as u16);
        for (pid, p) in others() {
            w.u16(*pid);
            w.vec(p.body.pos);
            w.i16(if p.body.car.is_some() { pack_angle(p.body.heading) } else { p.last.yaw });
            w.u8(p.body.animation(&p.emote));
        }
        // Moving things, plus a slow rotation through resting ones so late
        // joiners and lost packets always converge.
        let turn = (self.tick / SNAPSHOT_EVERY) as usize % 10;
        let at = w.0.len();
        w.u16(0);
        let mut n = 0u16;
        for (slot, s) in self.world.slots.iter().enumerate() {
            let Some(b) = s.as_ref().and_then(|(_, h)| self.world.physics.bodies.get(*h)) else { continue };
            if b.is_sleeping() && slot % 10 != turn {
                continue;
            }
            let far = (b.translation() - me.body.pos).length() > FAR;
            if far && slot % 4 != (self.tick / SNAPSHOT_EVERY) as usize % 4 {
                continue;
            }
            w.u16(slot as u16);
            w.vec(b.translation());
            w.quat(*b.rotation());
            n += 1;
        }
        w.0[at..at + 2].copy_from_slice(&n.to_le_bytes());
        w.0
    }

    /// Sets a player down somewhere.
    #[cfg(test)]
    pub fn put(&mut self, id: u16, at: Vector) {
        self.players.get_mut(&id).unwrap().body =
            Body { pos: at + Vector::new(0.0, STAND + 0.1, 0.0), ..Default::default() };
    }

    /// The realm file with everything built since, ready to be written to disk.
    pub fn save_json(&self) -> String {
        let mut file = self.world.manifest.clone();
        file.objects.append(&mut file.left_out);
        file.save_json()
    }
}

/// Whether this means nothing any more a moment later.
fn is_brief(msg: &Value) -> bool {
    msg["t"] == "shot" || msg["t"] == "horn"
}

/// To this place, and at rest there.
fn put_back(b: &mut RigidBody, home: Pose) {
    b.set_position(home, true);
    b.set_linvel(Vector::ZERO, true);
    b.set_angvel(Vector::ZERO, true);
}

impl Player {
    /// The latest step that we have from them.
    fn latest(&self) -> Input {
        *self.queue.back().unwrap_or(&self.last)
    }

    /// From now on they are somewhere else. What they hold does nothing there until they let go of it, and neither do
    /// the steps that still wait: they are from before.
    fn starts(&mut self, body: Body) {
        let now = self.latest();
        for i in &mut self.queue {
            *i = Input { seq: i.seq, yaw: i.yaw, ..now };
        }
        self.body = Body { stale: now.held(), ..body };
    }

    fn info(&self, id: u16) -> Value {
        let Self { name, color, look, score, holds, .. } = self;
        json!({"id": id, "name": name, "color": color, "look": look, "score": score, "holds": holds})
    }
}
