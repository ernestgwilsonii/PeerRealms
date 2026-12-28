//! A room is a realm that is running: its rules (the core's `Host`), the ways
//! to reach its players, and its file, all on one thread. A room starts with its
//! first visitor and then stays, also when everybody has left.
use crate::directory;
use axum::extract::ws::Message;
use peerrealms_core::host::Host;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::mpsc::error::TryRecvError;
use tokio::sync::{mpsc, oneshot};

/// The way to one player: what goes in here is sent to their browser.
pub type Out = mpsc::Sender<Message>;
/// The way into a room. It closes when the room's thread ends.
pub type Door = mpsc::UnboundedSender<Cmd>;

/// Somebody who wants to come in.
#[derive(Default)]
pub struct Visitor {
    /// A private token the browser keeps; it marks which objects are theirs.
    pub key: String,
    pub name: String,
    pub color: String,
    /// Which character they chose.
    pub look: String,
    pub admin: bool,
}

/// A player's place in a room. Player numbers start again when the file changes,
/// so a seat also says which version it belongs to: whoever is still connected
/// to the old one must not speak for the newcomer who got the same number.
#[derive(Clone, Copy, Debug, Default)]
pub struct Seat {
    version: u32,
    player: u16,
}

pub enum Cmd {
    /// The answer is None when the realm is full.
    Join {
        visitor: Visitor,
        out: Out,
        reply: oneshot::Sender<Option<Seat>>,
    },
    Input(Seat, Vec<u8>),
    Text(Seat, String),
    Leave(Seat),
    /// The server stops. The answer comes when everything is in the file.
    Save(oneshot::Sender<()>),
}

/// All rooms of this server.
pub struct Rooms {
    /// Where the realm files are.
    pub dir: PathBuf,
    running: Mutex<HashMap<String, Door>>,
}

impl Rooms {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, running: Mutex::default() }
    }

    /// Finds the running room or starts it. None means that there is no such
    /// realm, or that its file is broken.
    pub fn find_or_start(&self, name: &str) -> Option<Door> {
        // A realm that crashes while it starts must not lock people out of the others.
        let mut running = self.running.lock().unwrap_or_else(PoisonError::into_inner);
        // A closed door is all that is left of a room that crashed: start it again.
        if let Some(door) = running.get(name).filter(|d| !d.is_closed()) {
            return Some(door.clone());
        }
        let room = Room::open(name, directory::find(&self.dir, name)?)?;
        let (door, inbox) = mpsc::unbounded_channel();
        println!("[{name}] started");
        // Should it ever crash, the message says which realm it was.
        let thread = std::thread::Builder::new().name(name.into());
        thread.spawn(move || room.run(inbox)).expect("could not start a thread");
        running.insert(name.into(), door.clone());
        Some(door)
    }

    /// Saves what is not in the files yet, in every room.
    pub async fn save(&self) {
        let doors: Vec<Door> = self.running.lock().unwrap_or_else(PoisonError::into_inner).values().cloned().collect();
        for door in doors {
            let (done, saved) = oneshot::channel();
            let _ = door.send(Cmd::Save(done));
            let _ = saved.await;
        }
    }
}

struct Room {
    name: String,
    file: PathBuf,
    /// The version of the file that is running, and the last one this room looked at. They
    /// differ while there is a mistake in the file.
    running: Option<SystemTime>,
    seen: Option<SystemTime>,
    host: Host,
    /// Counts the times the file was read again.
    version: u32,
    players: HashMap<u16, Out>,
    /// Since when something people built is not in the file yet.
    unsaved: Option<Instant>,
}

impl Room {
    fn open(name: &str, file: PathBuf) -> Option<Self> {
        let (running, host) = read(&file);
        let host = host.map_err(|e| eprintln!("[{name}] {e}")).ok()?;
        let (name, players) = (name.into(), HashMap::new());
        Some(Self { name, file, running, seen: running, host, version: 0, players, unsaved: None })
    }

    /// The room's thread: a precise 60 Hz loop.
    fn run(mut self, mut inbox: mpsc::UnboundedReceiver<Cmd>) {
        let step = Duration::from_nanos(1_000_000_000 / 60);
        let mut next = Instant::now();
        let mut looked = Instant::now();
        loop {
            loop {
                match inbox.try_recv() {
                    Ok(cmd) => self.handle(cmd),
                    Err(TryRecvError::Empty) => break,
                    // The server has stopped.
                    Err(TryRecvError::Disconnected) => return,
                }
            }

            // With nobody here, a slower beat will do.
            if self.players.is_empty() && self.unsaved.is_none() && !self.host.dirty {
                std::thread::sleep(Duration::from_millis(40));
                next = Instant::now();
            }
            self.step();
            if looked.elapsed() > Duration::from_millis(400) {
                looked = Instant::now();
                self.look_after_file();
            }

            next += step;
            let now = Instant::now();
            if next > now {
                std::thread::sleep(next - now);
            } else if now - next > Duration::from_millis(250) {
                next = now; // the PC slept; don't try to catch up
            }
        }
    }

    fn handle(&mut self, cmd: Cmd) {
        match cmd {
            Cmd::Join { visitor: v, out, reply } => {
                let id = self.host.join(&v.key, &v.name, &v.color, &v.look, v.admin);
                if let Some(id) = id {
                    self.players.insert(id, out);
                    println!("[{}] + player {id} ({} here)", self.name, self.players.len());
                }
                // They may have hung up while waiting.
                if reply.send(id.map(|player| Seat { version: self.version, player })).is_err()
                    && let Some(id) = id
                {
                    self.leave(id);
                }
            }
            Cmd::Input(seat, _) | Cmd::Text(seat, _) | Cmd::Leave(seat) if seat.version != self.version => {}
            Cmd::Input(seat, bytes) => self.host.on_input(seat.player, &bytes),
            Cmd::Text(seat, text) if text.starts_with(r#"{"t":"ping""#) => {
                if let Some(out) = self.players.get(&seat.player) {
                    let _ = out.try_send(Message::text(text.replacen("ping", "pong", 1)));
                }
            }
            Cmd::Text(seat, text) => self.host.on_message(seat.player, &text),
            Cmd::Leave(seat) => self.leave(seat.player),
            Cmd::Save(done) => {
                // What you changed in the file in the meantime still comes first.
                if (self.unsaved.is_some() || self.host.dirty) && modified(&self.file) == self.seen {
                    self.save();
                }
                let _ = done.send(());
            }
        }
    }

    fn leave(&mut self, id: u16) {
        self.host.leave(id);
        self.players.remove(&id);
        println!("[{}] - player {id} ({} here)", self.name, self.players.len());
    }

    /// Moves the realm on by one step and tells the players about it.
    fn step(&mut self) {
        let send_state = self.host.step();
        // Where people are and what they do is only about this moment: skip it for anyone falling behind.
        let keeps_up = |out: &mpsc::Sender<Message>| out.capacity() > 200;
        for o in self.host.drain() {
            let m = Message::text(o.json);
            let to: Vec<u16> = o.to.map_or_else(|| self.players.keys().copied().collect(), |id| vec![id]);
            for id in to {
                let Some(out) = self.players.get(&id).filter(|out| !o.brief || keeps_up(out)) else { continue };
                // A full queue means the connection is dead: dropping `out` closes it.
                if out.try_send(m.clone()).is_err() {
                    self.players.remove(&id);
                }
            }
        }
        if send_state {
            for (id, out) in self.players.iter().filter(|(_, out)| keeps_up(out)) {
                let _ = out.try_send(Message::binary(self.host.snapshot(*id)));
            }
        }
    }

    /// Takes over what you changed in the file, or saves what players built.
    fn look_after_file(&mut self) {
        if std::mem::take(&mut self.host.dirty) {
            // Counted from the first change: people who never pause must be saved too.
            self.unsaved.get_or_insert_with(Instant::now);
        }
        if modified(&self.file) != self.seen {
            // Looked at first, because saving would wipe out your edit.
            self.reload();
        } else if self.unsaved.is_some_and(|since| since.elapsed() > Duration::from_secs(2)) {
            self.save();
        }
    }

    /// Writes a copy first and then swaps it in, so the file is always whole.
    fn save(&mut self) {
        if self.seen.is_some() && self.seen != self.running {
            return; // your edit has a mistake in it, but is worth more than what people built
        }
        let copy = self.file.with_extension("tmp");
        match std::fs::write(&copy, self.host.save_json()).and_then(|()| std::fs::rename(&copy, &self.file)) {
            Ok(()) => {
                self.unsaved = None;
                self.running = modified(&self.file);
                self.seen = self.running;
            }
            Err(e) => {
                eprintln!("[{}] could not save, will try again: {e}", self.name);
                self.unsaved = Some(Instant::now());
            }
        }
    }

    /// You edited the file: everyone reconnects into the new version.
    fn reload(&mut self) {
        let (seen, host) = read(&self.file);
        self.seen = seen;
        match host {
            Ok(host) => {
                println!("[{}] file changed, reloading", self.name);
                for out in self.players.values() {
                    let _ = out.try_send(Message::text(r#"{"t":"reload"}"#));
                }
                self.players.clear();
                self.host = host;
                self.running = seen;
                self.version += 1;
                self.unsaved = None;
            }
            Err(e) => {
                eprintln!("[{}] keeping the old version, and saving nothing, until the file is mended: {e}", self.name)
            }
        }
    }
}

/// Reads a realm file, and when it was last changed. The time comes first, so
/// that an edit in between is noticed the next time.
fn read(file: &Path) -> (Option<SystemTime>, Result<Host, String>) {
    let stamp = modified(file);
    (stamp, std::fs::read_to_string(file).map_err(|e| e.to_string()).and_then(|json| Host::new(&json)))
}

fn modified(file: &Path) -> Option<SystemTime> {
    std::fs::metadata(file).and_then(|m| m.modified()).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use peerrealms_core::net::{Reader, write_inputs};
    use peerrealms_core::sim::Input;
    use std::sync::Arc;
    use std::task::{Context, Wake};
    use tempfile::TempDir;

    /// A room without its thread: it only moves when the test says so.
    fn open(realm: &str) -> (TempDir, Room) {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("plaza.json");
        edit(&file, realm, 1);
        let room = Room::open("plaza", file).unwrap();
        (dir, room)
    }

    /// Changes the file at a time of its own, because file systems may see two
    /// quick edits as one.
    fn edit(file: &Path, realm: &str, time: u64) {
        std::fs::write(file, realm).unwrap();
        let time = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000_000 + time);
        std::fs::File::options().write(true).open(file).unwrap().set_modified(time).unwrap();
    }

    /// Somebody comes in and takes a first step, so that they count as here.
    fn join(room: &mut Room, name: &str) -> (Seat, mpsc::Receiver<Message>) {
        let (out, inbox) = mpsc::channel(256);
        let (reply, mut seat) = oneshot::channel();
        let visitor = Visitor { name: name.into(), ..Default::default() };
        room.handle(Cmd::Join { visitor, out, reply });
        let seat = seat.try_recv().unwrap().expect("the realm is full");
        walk(room, seat, Input { seq: 1, ..Default::default() });
        (seat, inbox)
    }

    fn walk(room: &mut Room, seat: Seat, input: Input) {
        room.handle(Cmd::Input(seat, write_inputs(&[input])));
    }

    /// Where this player stands on the map, as they are told.
    fn place(room: &Room, seat: Seat) -> (f32, f32) {
        // First come the kind of packet, the time and the last step.
        let at = Reader(&room.host.snapshot(seat.player)[9..]).vec().unwrap();
        (at.x, at.z)
    }

    fn say(room: &mut Room, seat: Seat, text: &str) {
        room.handle(Cmd::Text(seat, format!(r#"{{"t":"chat","text":"{text}"}}"#)));
    }

    fn build(room: &mut Room, seat: Seat) {
        room.handle(Cmd::Text(seat, r#"{"t":"place","obj":{"id":"mine","kind":"box","pos":[5,1,5]}}"#.into()));
    }

    /// Lets a change get old enough to be saved, without the wait.
    fn two_seconds_later(room: &mut Room) {
        room.look_after_file();
        room.unsaved = room.unsaved.and_then(|since| since.checked_sub(Duration::from_secs(3)));
        room.look_after_file();
    }

    /// Everything a player was told since the last time, except about movement.
    fn heard(inbox: &mut mpsc::Receiver<Message>) -> String {
        std::iter::from_fn(|| inbox.try_recv().ok())
            .filter_map(|m| if let Message::Text(text) = m { Some(text.to_string()) } else { None })
            .collect()
    }

    #[test]
    fn everybody_comes_into_the_same_room() {
        let (dir, _) = open("{}");
        let rooms = Rooms::new(dir.path().into());
        let door = rooms.find_or_start("plaza").unwrap();
        assert!(door.same_channel(&rooms.find_or_start("plaza").unwrap()));
        assert!(rooms.find_or_start("nowhere").is_none());
    }

    #[test]
    fn a_room_that_crashed_is_started_again() {
        let (dir, _) = open("{}");
        let rooms = Rooms::new(dir.path().into());
        let (door, inbox) = mpsc::unbounded_channel::<Cmd>();
        let thread = std::thread::spawn(move || {
            let _inbox = inbox;
            panic!("this room crashes on purpose");
        });
        assert!(thread.join().is_err());
        rooms.running.lock().unwrap().insert("plaza".into(), door);

        let door = rooms.find_or_start("plaza").unwrap();
        let (reply, seat) = oneshot::channel();
        let join = Cmd::Join { visitor: Visitor::default(), out: mpsc::channel(256).0, reply };
        assert!(door.send(join).is_ok() && seat.blocking_recv().unwrap().is_some(), "nobody answers the door");
    }

    #[test]
    fn a_realm_that_crashes_while_it_starts_does_not_close_the_others() {
        let (dir, _) = open("{}");
        let rooms = Rooms::new(dir.path().into());
        let start = || {
            let _lock = rooms.running.lock().unwrap();
            panic!("this start crashes on purpose");
        };
        assert!(std::thread::scope(|s| s.spawn(start).join().is_err()));
        assert!(rooms.find_or_start("plaza").is_some());
    }

    /// Somebody comes into a room that runs by itself. Says how many steps it has taken until then.
    fn visit(door: &Door) -> (u32, mpsc::Receiver<Message>) {
        let (out, mut inbox) = mpsc::channel(256);
        let (reply, _seat) = oneshot::channel();
        door.send(Cmd::Join { visitor: Visitor::default(), out, reply }).unwrap();
        let Some(Message::Text(welcome)) = inbox.blocking_recv() else { panic!("no welcome") };
        let welcome: serde_json::Value = serde_json::from_str(&welcome).unwrap();
        (welcome["tick"].as_u64().unwrap() as u32, inbox)
    }

    #[test]
    fn a_room_with_somebody_in_it_takes_sixty_steps_a_second() {
        let (dir, _) = open("{}");
        let more_than_fifty = || {
            let door = Rooms::new(dir.path().into()).find_or_start("plaza").unwrap();
            let start = Instant::now();
            let (before, _ann) = visit(&door);
            std::thread::sleep(Duration::from_millis(400));
            (visit(&door).0 - before) * Duration::from_millis(20) > start.elapsed()
        };
        // A busy computer may hold it up for a moment, so it has many tries.
        assert!((0..50).any(|_| more_than_fifty()));
    }

    // The next two look at how many steps a room takes at most. A busy computer only makes it fewer.

    #[test]
    fn a_room_with_nobody_in_it_takes_it_slowly() {
        let (dir, _) = open("{}");
        let start = Instant::now();
        let door = Rooms::new(dir.path().into()).find_or_start("plaza").unwrap();
        std::thread::sleep(Duration::from_millis(400));
        let (steps, _) = visit(&door);
        assert!(steps * Duration::from_millis(40) <= start.elapsed(), "{steps} steps in {:?}", start.elapsed());
    }

    #[test]
    fn after_the_computer_slept_a_room_carries_on_from_now() {
        const SLEEP: Duration = Duration::from_millis(600);
        /// The thread of the room calls this when it sends something, and then stands still.
        struct Asleep;
        impl Wake for Asleep {
            fn wake(self: Arc<Self>) {
                std::thread::sleep(SLEEP);
            }
        }

        let (dir, _) = open("{}");
        let start = Instant::now();
        let door = Rooms::new(dir.path().into()).find_or_start("plaza").unwrap();
        let (_, mut inbox) = visit(&door);
        let asleep = Arc::new(Asleep).into();
        while inbox.poll_recv(&mut Context::from_waker(&asleep)).is_ready() {}
        std::thread::sleep(SLEEP + Duration::from_millis(300));
        let (steps, _) = visit(&door);
        let awake = start.elapsed() - SLEEP;
        // One step may come at the start, and one on waking up.
        assert!(steps <= (awake.as_secs_f32() * 60.0) as u32 + 2, "{steps} steps in {awake:?}");
    }

    #[test]
    fn a_connection_to_the_old_version_does_not_speak_for_a_newcomer() {
        let (_dir, mut room) = open("{}");
        let (old, _) = join(&mut room, "Old");
        edit(&room.file, "{}", 2);
        room.look_after_file();
        let (new, mut inbox) = join(&mut room, "New");
        assert_eq!(old.player, new.player, "this test is about two players with the same number");

        say(&mut room, new, "hello");
        say(&mut room, old, "boo");
        let spot = place(&room, new);
        for seq in 2..60 {
            walk(&mut room, old, Input { seq, z: -127, ..Default::default() });
            room.step();
        }
        assert_eq!(place(&room, new), spot, "moved by somebody else's steps");
        room.handle(Cmd::Leave(old));
        room.step();
        let heard = heard(&mut inbox);
        assert!(heard.contains("hello") && !heard.contains("boo"), "{heard}");
        assert!(room.players.contains_key(&new.player), "sent away by somebody else's goodbye");
    }

    #[test]
    fn somebody_who_hangs_up_before_the_answer_takes_no_place() {
        let (_dir, mut room) = open(r#"{"rules": {"max_players": 1}}"#);
        let (reply, _) = oneshot::channel();
        room.handle(Cmd::Join { visitor: Visitor::default(), out: mpsc::channel(256).0, reply });
        join(&mut room, "Ann");
    }

    #[test]
    fn whoever_falls_behind_misses_movement_but_not_what_is_said() {
        let (_dir, mut room) = open("{}");
        let (ann, mut inbox) = join(&mut room, "Ann");
        for _ in 0..60 * 20 {
            room.step();
        }
        say(&mut room, ann, "still there?");
        room.step();
        assert!(heard(&mut inbox).contains("still there?"));
    }

    #[test]
    fn whoever_falls_behind_is_not_sent_away_because_others_fire() {
        let (_dir, mut room) = open(r#"{"rules": {"weapons": "practice"}}"#);
        let (_, mut stuck) = join(&mut room, "Stuck");
        let (ann, _inbox) = join(&mut room, "Ann");
        room.handle(Cmd::Text(ann, r#"{"t":"hold","what":"rifle"}"#.into()));
        // As fast as a rifle fires. Says how much of it the one with the bad connection gets to know.
        let mut fires = |n: i32| {
            for i in 0..n {
                room.handle(Cmd::Text(ann, format!(r#"{{"t":"shot","at":[{i},1,-5]}}"#)));
                for _ in 0..6 {
                    room.step();
                }
            }
            heard(&mut stuck).matches("shot").count()
        };
        assert_eq!(fires(5), 5);
        // More than there is room for, and they take nothing in meanwhile.
        assert!((10..100).contains(&fires(400)));
        assert_eq!(fires(5), 5, "they are still there, and see again what happens");
    }

    #[test]
    fn a_player_who_takes_nothing_in_is_let_go_and_the_others_play_on() {
        let (_dir, mut room) = open("{}");
        let (_, mut stuck) = join(&mut room, "Stuck");
        let (bob, mut inbox) = join(&mut room, "Bob");
        for n in 0..300 {
            say(&mut room, bob, &format!("number {n}."));
            // As much as anybody may say in this time.
            for _ in 0..6 {
                room.step();
            }
            assert!(heard(&mut inbox).contains(&format!("number {n}.")));
        }
        heard(&mut stuck);
        assert_eq!(stuck.try_recv(), Err(TryRecvError::Disconnected));
    }

    #[test]
    fn saving_does_not_look_like_an_edit() {
        let (_dir, mut room) = open("{}");
        let (ann, mut inbox) = join(&mut room, "Ann");
        build(&mut room, ann);
        two_seconds_later(&mut room);
        assert!(std::fs::read_to_string(&room.file).unwrap().contains("mine"));
        room.look_after_file();
        assert!(!heard(&mut inbox).contains("reload"));
    }

    #[test]
    fn an_edit_is_not_overwritten_with_what_somebody_has_just_built() {
        let (_dir, mut room) = open("{}");
        let (ann, mut inbox) = join(&mut room, "Ann");
        build(&mut room, ann);
        let edited = r#"{"name": "Plaza Nova"}"#;
        edit(&room.file, edited, 2);
        two_seconds_later(&mut room);
        assert!(heard(&mut inbox).contains("reload"));
        assert_eq!(std::fs::read_to_string(&room.file).unwrap(), edited);
    }

    #[test]
    fn an_edit_with_a_mistake_in_it_is_not_overwritten_either() {
        let (_dir, mut room) = open("{}");
        let (ann, mut inbox) = join(&mut room, "Ann");
        let edited = r#"{"name": "Plaza Nova",}"#;
        edit(&room.file, edited, 2);
        room.look_after_file();
        build(&mut room, ann);
        two_seconds_later(&mut room);
        assert_eq!(std::fs::read_to_string(&room.file).unwrap(), edited);
        assert!(!heard(&mut inbox).contains("reload"), "people can stay until it is mended");
        edit(&room.file, r#"{"name": "Plaza Nova"}"#, 3);
        room.look_after_file();
        assert!(heard(&mut inbox).contains("reload"));
    }

    #[test]
    fn a_save_that_fails_is_tried_again() {
        let (_dir, mut room) = open("{}");
        let (ann, _inbox) = join(&mut room, "Ann");
        build(&mut room, ann);
        // Something is in the way of the copy.
        let copy = room.file.with_extension("tmp");
        std::fs::create_dir(&copy).unwrap();
        two_seconds_later(&mut room);
        assert_eq!(std::fs::read_to_string(&room.file).unwrap(), "{}");
        std::fs::remove_dir(&copy).unwrap();
        two_seconds_later(&mut room);
        assert!(std::fs::read_to_string(&room.file).unwrap().contains("mine"));
    }
}
