# Contributing

Bug reports, Realms, fixes and ideas are all welcome. For anything large, open an issue first, so that nobody
does work that cannot be merged.

[docs/architecture.md](docs/architecture.md) explains how the parts work together, and
[docs/realm-files.md](docs/realm-files.md) lists everything a Realm file can hold. The help that is needed most: play on a
real phone, and say what is wrong. [docs/device-tests.md](docs/device-tests.md#try-your-own-device) has the steps.

## Set up

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/ernestgwilsonii/PeerRealms.git
cd PeerRealms
npm ci
npm run dev
```

The game opens at http://localhost:15160. Saving a TypeScript file, a style or a Realm file updates it at once. For a second
copy of the project beside it there is `npm run dev -- --port 15180`. [docs/server.md](docs/server.md#ports) lists all ports.
In code they come from `ports.json`: no program has one of its own.

**Rust** is needed only for the central server (`crates/server`) and to change the rules of the game
(`crates/core`). Everything else works without it, because the compiled core is in the repository.

```bash
# After installing Rust 1.90 or newer from https://rustup.rs
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
```

On Windows, Rust also asks for the Visual Studio build tools; its installer offers to get them. With Rust
installed, `npm run dev` runs the central server too. When you save a `.rs` file it compiles the core and the
server and starts the server again, so that both follow the new rules. That takes some minutes the first time and
about half a minute later on.

**Browser tests** need a browser of their own, once:

```bash
npx playwright install chromium
```

On Linux it is `npx playwright install --with-deps chromium`, which also gets the libraries it needs, as administrator.

## Checks

| Command                    | What it checks                                                     | Needs                            |
| -------------------------- | ------------------------------------------------------------------ | -------------------------------- |
| `npm run check`            | Style, types and unit tests                                        | nothing else, about half a minute |
| `npm run test:integration` | Real hosts, relays and visitors talking to each other, and `tools/shot.mjs` if Playwright is there | a network connection, but not the internet |
| `npm run test:rust`        | The rules of the game and the server, and the style of the Rust code | Rust                           |
| `npm run test:e2e`         | Real browsers playing together: cars, peer-to-peer links, thumbs, one hand, keys and a gamepad | Rust, Playwright, internet, a graphics card, about 40 minutes |
| `npm test`                 | All of the above                                                   | all of the above                 |

`npm run format` puts the code in the right style (`npm run format:rust` for Rust), `npm run test:watch`
repeats the unit tests as you type, and `npm run test:coverage` shows which lines no unit or integration test
reaches. Programs that the tests start as processes of their own (`host`, `cli`) count as not reached.

CI runs everything that needs no browser on every pull request, on Linux, Windows and macOS. Please run the
browser tests yourself when you change something people see, or anything about connections. They are told as
stories, in `tests/e2e/stories`, and `npm run test:e2e -- cars` plays a single one. Two of them can do without Rust, on a
page that is running already: `node tests/e2e/run.mjs http://localhost:15150/ journeys computers`. `CHANNEL=chrome` or
`CHANNEL=msedge` in front plays in the browser that is installed, and `ENGINE=webkit` in
[Safari's relative](docs/device-tests.md#in-safaris-relative). In PowerShell: `$env:ENGINE='webkit'; npm run test:e2e`.
`npm start -- --practice` lets you play yourself where the stories about the controls take place, and keeps nothing of what
you build.

Two folders need a look before you commit:

- **`web/core`.** If you changed `crates/core`, run `npm run build:core`, which takes some minutes, and commit
  `web/core` with your change. A test fails when the two do not match. If you did not, take it back with
  `git checkout web/core`: another system or version of Rust makes a slightly different file from the same source.
- **`realms`.** What you build while you try something is saved there. `git diff --stat realms` names the files. Take
  back each one by its name, such as `git restore realms/meadow.json`: `git checkout realms` would also throw away what
  somebody changed on purpose. CI notices when the examples are not what `node tools/make-realms.mjs` makes.

## Where things are

| Folder              | What is in it                                                                      |
| ------------------- | ---------------------------------------------------------------------------------- |
| `crates/core`       | Rust: the rules. Realm files, physics, cars, the city and its traffic, prediction, the Host |
| `crates/server`     | Rust: the central server                                                           |
| `web/src/app`       | The page: start screen, travelling, sound, buttons, lists and windows, the frame loop |
| `web/src/input`     | The controls: fingers, keys, mouse, gamepads, one hand and its help with driving, settings, and where the buttons are |
| `web/src/game`      | What a Realm looks like: scenery, weather, objects, people, cars, building, weapons |
| `web/src/practice`  | What people have in their hands and in their bag in Practice Range, and what each weapon does |
| `web/src/net`       | Connections: WebSocket, WebRTC, and a Realm inside a browser tab                   |
| `web/src/shared`    | Small pieces that both the page and the commands use                               |
| `web/core`          | The compiled core. Made by `npm run build:core`; do not edit                       |
| `web/public`        | Models, characters, textures and network settings                                  |
| `realms`            | The Realms that come with the project                                              |
| `host`              | Opening Realms from a computer, a signalling relay, and test players               |
| `cli`               | The `realms` command                                                               |
| `tools`             | Building the core, testing the Rust code, making the example Realms, preparing models, pictures of the game |
| `tests`             | `unit`, `integration` and `e2e`, in `helpers` what tests share, and in `fixtures` the Realms to practise in. The tests of the Rust code are in `crates` |
| `.claude/skills`    | Guides for coding agents, one for each kind of job                                 |

## Style

- Tools decide the layout: [Biome](https://biomejs.dev) for TypeScript, JavaScript and CSS, `rustfmt` and `clippy`
  for Rust.
- Plain names, short comments that say why rather than what, and no code that nothing uses.
- Do not use the em dash character, in code or in text. A test looks for it.
- In text, a place is a Realm, a gate between Realms is a PeerGate, and a device that takes part is a Peer. In
  Rust, `World` means only the physics world inside a Realm.
- Every bug fix comes with a test that fails without it.

## Things to keep in mind

- **Rules live in `crates/core` and nowhere else.** Host and Client must run identical code, or people jerk back
  as they walk. The one exception is `web/src/practice`: what you have in your bag there concerns nobody else.
- **Files and messages come from strangers.** Anything new in a Realm file is checked in `manifest.rs`; text
  from others is shown as text, never as HTML.
- **Phones are the slowest players.** Draw repeated things together. Aim for fewer than about 150 draw calls and
  400,000 triangles at medium quality. Midtown, the heaviest example, draws about a million.

## How to

**Add a kind of object.** Add its name to `KINDS` and its size to `default_size` in `manifest.rs`, and its solid
shape to `collider_for` in `sim.rs`. Draw it in `web/src/game/objects.ts`: a new form goes into `shapes.ts`, a
new surface into `materials.ts`, with its usual colour in `defaults` there. If it lies flat on the ground, name it in
`clear` in `grass.ts`, or grass grows through it. Add it to `palette` in `build.ts` so that people can build it, with
`colored: true` if they may choose its colour, and to the table of kinds in `docs/realm-files.md`. If its `pos` is its
foot and not its centre, it also needs `base: true` in `palette` and its name in `onFoot` in `cli/lib/realm-check.mjs`.
If it must not hang in the air, name it in `heavy` there. Tests go through `KINDS` and fail without its solid shape, its
picture and its row in the table, and when that row says something else about its foot. Nothing reminds you of the rest.

**Add something that players can do, or another key.** [Something new to do](docs/architecture.md#something-new-to-do) has the
places. It needs a way for thumbs, for keys and for a gamepad.

**Add a model, a character or a surface.** [3D models](docs/realm-files.md#3d-models) has the commands, and the skill
[add-models](.claude/skills/add-models/SKILL.md) every step, with where to find free ones and what goes into `CREDITS.md`.

**Change the streets of the city.** `crates/core/src/city.rs` and `web/src/shared/city-plan.ts` must agree. A
test compares them.

**Add an example Realm.** Make it with `npm run realms -- new "Name"` and edit the file. The ones that came with
the project are written by `node tools/make-realms.mjs`, which overwrites them, so change that script if you
want to change one of those.

**See what you did.** With `npm run dev` running:

```bash
node tools/shot.mjs "http://localhost:15160/#realm:meadow" target/shot.png 6 phone
```

This opens a Realm for six seconds, saves a picture, and prints the frame rate, the number of draw calls and any
errors. It ends with an error if it does not get in, or if something breaks on the page. The last word is `desktop`,
`phone` or `webkit`. Git ignores `target`, so pictures can stay there. Compare draw calls and triangles rather than frame
rates: the page draws fewer pixels to hold its frame rate, and other programs disturb it.

The next command shows one Realm several times in one picture: at another hour, in other weather, from above.

```bash
node tools/sheet.mjs http://localhost:15160/ meadow target/sheet.jpg phone "time=12" "time=18.5 weather=rain" "at=0,1,0 tilt=-40 zoom=60"
```

The comment at the top of each tool says what else it can do. These can be added to an address, before the `#`:

| Option                               | Effect                                             |
| ------------------------------------ | -------------------------------------------------- |
| `?quality=low`, `medium` or `high`   | Fixes the level of detail                          |
| `?webgl`                             | WebGL 2 instead of WebGPU                          |
| `?bot`                               | Walks around by itself                             |
| `?name=Ann`                          | Fills in a name                                    |
| `?debug`                             | Shows what the controls are doing                  |
| `?relay=ws://localhost:7790`         | Meets through your own relay (`npm run realms -- relay`). Can be given more than once. Links from Invite then have it too |

**Write a skill for coding agents.** A skill is a file `SKILL.md` in a folder of its own in `.claude/skills`. It says how
one kind of job is done here: the steps, how to see that each one worked, and the traps that somebody has really walked
into. Facts stay in the documents, and the skill links to them. Its `description` is all that an agent knows before it
opens the file, so write into it when to use the skill, in words that people really say. Then name it in `README.md` and
`AGENTS.md`. When you change something that a skill describes, change the skill too: tests notice commands, files and names
that no longer exist, but not a step that has become wrong.

**Try it with a crowd.** This sends twenty test players to a Realm for ten seconds and reports how they fared:

```bash
npm run realms -- bots ws://localhost:15150/ws/meadow 20 10
```

**Try hosting without your own key and Realms.** `npm run host` uses the key in your home folder, saves what visitors build
in `realms`, and meets them through the public relays. Environment variables change that:

| Variable           | Effect                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `PEERREALMS_HOME`  | Another folder for the key                                                                   |
| `PEERREALMS_DIR`   | Another folder for the Realm files                                                           |
| `PEERREALMS_RELAY` | Your own relay, such as `ws://localhost:7790`. The test players use it too                   |
| `BIND`             | Where your own relay listens. `127.0.0.1` keeps it to this computer                          |

## Security problems

Please do not describe one in a public issue. Open an issue that only asks for a private way to get in touch, or
use "Report a vulnerability" on the repository's Security tab if it is there.

## Pull requests

Keep each one to a single subject, say what changes for a player or a developer, and add a picture if it changes
how something looks. By contributing you agree that your work is published under the project's
[MIT licence](LICENSE). Add models, pictures and sounds only if their licence allows it, and list them in
[CREDITS.md](CREDITS.md).
