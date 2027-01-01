---
name: change-rules
description: Changes the rules and physics of a PeerRealms game in crates/core (Rust), with all that must follow in the server, the page, the documents and the compiled core. Use when people should walk, run, jump, swim or drive differently, for gravity, traffic, limits (how far, how many, how often), a new kind of object that does something, a new field in Realm files, or a new message between players and Host. Also when somebody jerks or rubber-bands back while walking, when people cannot play together after an update, or when a test asks for npm run build:core.
---

# Change the rules of the game

The rules are Rust, in `crates/core`, and run twice: in the Host, which decides, and in every page, which guesses ahead
([how](../../../docs/architecture.md#one-step-sixty-times-a-second)). So page, documents and compiled core must follow.

Look first whether a Realm file can do it already ([fields](../../../docs/realm-files.md#the-realm-itself),
[kinds](../../../docs/realm-files.md#kinds)): then [make-realm](../make-realm/SKILL.md) is enough. For looks and sound
use [change-looks](../change-looks/SKILL.md), for keys and buttons [change-controls](../change-controls/SKILL.md).

## From the idea to the commit

1. **Is Rust here?** `cargo --version` and `wasm-bindgen --version` must both answer. If not, tell the person that
   changing the rules needs Rust, show what [Set up](../../../CONTRIBUTING.md#set-up) installs, and wait for their yes.
2. **Write a test** in `crates/core/src/tests`, one file for each subject. A new file needs its line `mod name;` in
   `mod.rs`: without it no test in it runs, and `cargo test` still ends with `ok`. So look at the number of tests that
   passed. In `mod.rs`, `Alone` is one person without a network, `Link` a Host and a page with a delay and lost packets
   between them.
3. **Change the rule.** Run the tests with a word in their name, then all of them, without the word:
   `cargo test -p peerrealms-core --lib jump`. The first time takes minutes, later ones seconds.
4. **See it.** Run `npm run dev -- --no-open` in the background and give the person http://localhost:15160. How you look
   yourself is in [run-peerrealms](../run-peerrealms/SKILL.md). Every saved `.rs` file is compiled: `The new rules are
   running.` means that the open page has them too, `The old rules stay.` that it failed.
5. **Finish.** Stop `npm run dev`, which leaves only a quick core in `web/core`. Then, in this order, because any change
   in `crates/core/src` outside `tests`, even a comment or a line break, makes the compiled core outdated:

   ```bash
   npm run format:rust
   npm run build:core
   npm run check
   npm run test:rust
   ```

   `build:core` takes minutes: run it in the background. After it `web/core/build.json` must say `"optimised": true`.
   Your own computer accepts a quick core in all checks, GitHub does not. For the rest before a commit use
   [verify](../verify/SKILL.md).

## What must follow

**A number** is at the top of `sim.rs` (people, gravity), `car.rs`, `city.rs`, `weapons.rs` (how far and how hard a shot
goes), `host.rs` (what is allowed) or `manifest.rs` (what a file may hold). How many rounds a weapon has and how fast it
fires is in `web/src/practice/armoury.ts`.

- The height of a jump is `JUMP` squared, divided by twice `GRAVITY`. For twice the height multiply `JUMP` by 1.41, not
  by 2. `GRAVITY` also pulls cars and crates.
- A red test repeats the old number (write the new one), has a Realm too small for faster people (give it a larger
  `size`), or holds a promise, such as that nobody stumbles (then your rule is wrong). Find out which.
- No test looks at numbers in sentences, nor at the copies that the page has of some limits. Search for the old one. How
  far away people can build, for example: `git grep -nwI 40 -- README.md docs web/src web/index.html`

**A new kind of object.** [How to](../../../CONTRIBUTING.md#how-to) lists the places. Put the name into `KINDS` first:
then `cargo test` asks for its solid shape and, after `npm run build:core -- --fast`, `npm run check` for its picture
and its row in the document. Nothing asks for the rest:

- `default_size` (else it is 2 x 2 x 2) and, in `web/src/game`, its usual colour in `defaults` of `materials.ts` (else
  grey), `palette` in `build.ts`, and `clear` in `grass.ts` if it lies flat on the ground (else grass grows through it);
- what it does: in `step_character` in `sim.rs`, or in `drive` in `car.rs`. The step knows a thing by the `user_data` of
  its collider, as with `TAG_BOUNCE`. `hits` only has what a moving person touches. To know what somebody stands on,
  cast a ray down from them, and mind the line that sets the speed of whoever stands still to zero;
- how somebody looks who does something new: a number of its own in `animation` in `sim.rs`, and its move in `clipFor`
  in `web/src/game/avatars.ts`. With a number that has no move there, people stand still, even in the air;
- `heavy` in `cli/lib/realm-check.mjs`, if it must not hang in the air.

**A new field in Realm files.** It goes into `manifest.rs`. Its default must do what the game did before: then old Realms
stay as they are. The step reads it from `self.manifest`, and every page gets it when it enters.

- Clean it in `sanitize`, a number with `num(value, least, most, usual)`. If you forget, `1e39` in a file makes a Realm
  that nobody can enter, and no test in Rust notices it before you have done the next point.
- By hand: a row in `numbers_stay_within_their_limits` (the file in `cleaned` above it needs the field too), and the
  field in `RealmFile` or `Thing` in `web/src/game/types.ts`. In `robustness.rs` a line in `assert_clean`, and the field
  in `odd_realm` above it (for an object: in `odd_object`). Without the field there, the line checks nothing.
- The tests ask for a Realm's field in [the table](../../../docs/realm-files.md#the-realm-itself) and compare default
  and limits.
- About a field of an object they ask nothing. Add it to [Objects](../../../docs/realm-files.md#objects) yourself, and
  give it `skip_serializing_if` as its neighbours have.

**A new message.** To the Host: `FromClient` in `host.rs`, and the compiler shows what is missing. From the Host:
`self.send(None, json!({..}))` to everybody, `Some(id)` to one. Older pages and Hosts ignore what they do not know.

- The page needs it in the type `FromHost`, in `read` (both in `web/src/game/messages.ts`) and in `change` in
  `session.ts`. Without a case in both functions the message disappears, and nothing tells you.
- By hand: `kinds` in `tests/unit/game/hostile-host.test.ts`, and [Messages](../../../docs/architecture.md#messages).
- `hello`, `ping`, `pong`, `reload` and `bye` never reach the core. `web/src/net/host-runner.ts` and
  `crates/server/src` each handle them, and pass everything else on.

**Something that people can ask for**, by a message or a button of the simulation. A Host from before does not know it, and
a button that does nothing is worse than none. Add its name to `can` in the welcome (`host.rs`), and to `Ability` and
`common` in `web/src/input/actions.ts`: then the page shows its button, and only where the Host can do it. For what one
wants and only one can get, copy `sit`: the Host answers each request by its number, and a second one with the same number
does nothing.

**One more value in the snapshot**, for what changes all the time or what the next step depends on. `Host::snapshot` in
`host.rs` writes it, `Client::read` in `client.rs` reads it, a function in `wasm.rs` gives it to the page.

- Put it at the very end and read it with `unwrap_or`. Anywhere else, people with an older page or Host cannot play.
- These repeat the format: `read_snapshot` in `crates/core/src/tests/mod.rs`, beside it `snapshot` in `robustness.rs`
  and `the_bytes_of_a_packet_stay_the_same` in `net.rs`, and [Movement](../../../docs/architecture.md#movement).
- `broken_snapshots_are_ignored` in the same `net.rs` cuts a snapshot off after every byte and expects a no. Your value
  may be missing, so let the cuts stop where it begins.
- `cargo test` never looks at `wasm.rs`. `npm run build:core` and `npm run test:rust` do.

## Nobody may jerk back

After every snapshot the page plays your last steps again. It ends in the same place only if what happens to a person
depends on nothing but the Realm, their `Body` and their input: no chance, no clock, nothing that only the Host knows.
`self.authority` is for crates and balls, which the Host alone moves. What a rule has to remember goes into `Body` and
into the snapshot. In `World` it would count every step that is played again.

The tests that exist stay green when only the Host knows what your new thing does. Copy
`a_bounce_pad_throws_you_where_the_host_will_put_you` in `crates/core/src/tests/client.rs` for it. Then write
`self.authority &&` in front of your rule for a moment: the copy must turn red.

**Somebody says that they jerk back.** Count how often the Host puts them elsewhere: with the script below and their
Realm file, and in the console of their page (F12) with `peerrealms.session.client.corrections()`, before and after five
seconds of walking over open ground.

- The first row of the script is not 0: this code has a rule in two versions. Look for it with a `Link` test.
- Only the page counts, and goes on counting: page and Host are not of the same version. Load the page again, or bring
  the Host up to date and start it again.
- It counts 1 to 4 now and then: the connection ([host-realms](../host-realms/SKILL.md)) or the picture
  ([change-looks](../change-looks/SKILL.md)) stood still for more than a quarter of a second. Delay and lost packets
  alone do not raise the number.
- It counts nothing: the rules are fine, it is the picture.

## Somebody is somewhere else all at once

Into a car, out of it, back to the start: for such a change use `starts` in `host.rs`, and never set `body` yourself. What they
hold at that moment was meant for the place before, and does nothing until they let go of it. Otherwise the car drives off
under whoever ran up to it, and the brake becomes a jump. A new button needs its bit in `Input::held` in `sim.rs`, which also
says what the flags in the snapshot mean.

## Up the stairs, but not over the fence

`way_up` in `crates/core/src/sim.rs` decides what is a step. With a small change there people soon climb fences, or hang on
stairs, but only in ways that nobody thinks of at first: slantwise along a wall, with the stick of a phone pushed half
way, running, or from another starting place. `WAYS` and the tests beside it in `crates/core/src/tests/movement.rs` try
these, so give each new shape to them. All of it runs 60 times a second for every person: one more move for whoever leans
on a wall nearly doubled what 100 of them cost the Host.

A car finds the ground with `footing` in `car.rs`: a hill from above, everything that is built only from just over its wheels.
From above it would climb houses, and from the wheels alone it sinks into steep hills. The tests in
`crates/core/src/tests/cars.rs` try slopes, ridges, kerbs and the foot of a cliff.

## The cars that drive about in a city

Only the Host moves them, in `traffic.rs`, and everybody else is told where they are. So their rules may know what only the
Host knows, and nobody jerks back. They learn of players in `move_traffic` in `host.rs`: of a car as it stands, with its
heading, and of people on foot as a place. Each new reason to wait can make two of them wait for each other, and then whole
streets behind them. Run `cargo test -p peerrealms-core --lib traffic`: it crowds small towns, lets somebody stand in the
middle of a crossing, and looks whether all of them get going again and none drives into another one.

Somebody who drives with one hand relies on them: the help with driving waits until nobody comes, so if the traffic never
leaves a gap, that car stands there for good. After a change play `npm run test:e2e -- one-lap in-the-way`.

## Old pages and new Hosts

An open page keeps its rules until it is loaded again, even when the server comes back with new ones, and friends bring
pages and Hosts of another age. After `npm run build:core` let them meet:
`node .claude/skills/change-rules/scripts/meet.mjs realms/meadow.json`

Take a Realm file that has the new thing in front of `spawn`, towards negative z. Old is the core of the last commit, or
of the one you name after the file. The first row must be 0, unless they push crates. In the others:

- Numbers above 0: people jerk until page and Host have the same version. A new rule of movement does that. Tell the
  person. Putting a new page online is for [host-realms](../host-realms/SKILL.md), and needs their yes.
- `cannot read` above 0: people see nothing move, or never arrive. Put the new bytes at the end of the snapshot.
- If they cannot play together at all, raise `PROTOCOL` in `web/src/net/p2p.ts`, and both places that hold it in
  `tests/unit/net/door.test.ts`. Old pages then say that the Host may run another version. A central server never asks.
