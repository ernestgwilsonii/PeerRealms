---
name: verify
description: Proves that a change to PeerRealms does what it should. Runs the game and looks at the change, picks the checks that fit what was changed, writes a test that fails without the change, explains a red CI, and lists what no test notices before a commit. Use when asked "does it work?", "show me that it works", "is my change all right?", "run the tests", "write a test for this bug", "the tests fail", "CI is red but it works here" or "can I commit this?", and after changing code, a Realm or a document, before calling it done.
---

# Verify a change

A change is verified when you have seen it work in the running game and the checks that fit it are green. You need
both, because no test looks at the picture: with a slip that painted every car black, all tests of `npm run check` stayed
green.

If you have seen it work yourself since the last edit and only want to commit, parts 2 and 4 are enough. "I tried it"
from the person does not count: they looked at the case they had in mind. If CI on GitHub is red, read [ci.md](ci.md).
Before you write a test, read [tests.md](tests.md).

What each command checks and needs: [Checks](../../../CONTRIBUTING.md#checks). Starting and stopping the game, pictures
and playing by script: [run-peerrealms](../run-peerrealms/SKILL.md). A story is one browser test:
`npm run test:e2e -- cars` plays the story `cars`.

## 1. See it work

Skip this only when nobody can notice the change: a comment, a test, a document.

1. Say in one sentence what a player, a builder or somebody at the command line notices now and did not before.
2. If it changes how something looks, take a picture from before as well. Is the change there already? Take it away for
   a moment with `git stash push -u <its files>`, and bring it back with `git stash pop`. The page of `npm run dev`, on
   port 15160, follows by itself. That of `npm start` needs `npm run build:web` after each of the two, or the picture
   still shows the change. If git says "No local changes to save", the change is committed. Then leave out the `pop`,
   which would bring back something older, and use `git switch --detach <commit before it>` and `git switch -` instead.
   A sheet holds hour and weather still, and also takes the path of a Realm file in `target`:

   ```bash
   node tools/sheet.mjs http://localhost:15160/ meadow target/before.jpg phone "at=0,1,6 turn=180 near time=12"
   ```

3. Make sure the new code runs. `npm run dev` follows by itself. A page from `npm start` stays the old one until
   `npm run build:web` and a reload, and new Rust code needs a new start.
4. Look, and save the picture in `target`, which git ignores. With `npm run dev` the port is 15160:

   ```bash
   node tools/shot.mjs "http://localhost:15150/#realm:stunts" target/after.png 4
   ```

   It ends with an error if it did not get in (`never entered:` and why) or if something broke on the page (`PAGE` and
   what). Find the cause of every line with `THREE` in it: often it is the only word about a broken surface. The line
   about `powerPreference` is harmless. If the browser is missing, ask the person before you download one.
5. Open the picture. Is it what you said in step 1? If not, fix it and go back to step 3. Then look in these ways too:

   | You changed                   | Look also |
   | ----------------------------- | --------- |
   | How something is drawn        | With `?webgl` and with `?quality=low`, before the `#`: the stories play only at low quality and never with WebGL 2. At noon and at night. With things that leave out the field you changed, such as `color`: then `defaults` in `materials.ts` decides |
   | Buttons, panels, controls     | With `phone` as the last word (held sideways), and the stories in [change-controls](../change-controls/SKILL.md#the-way-to-work): they try eleven sizes of screens, and thumbs, keys and a gamepad |
   | What others see: moving, cars | With two players: stories `central-server` and `cars`, or a script of your own |
   | Connections, or the rules     | Wherever a Realm can run: stories `central-server`, `browser-tab`, and `computers` for `npm run host` |
   | Ports, or a server behind https | Story `servers`: two servers, a PeerGate between them, and a web server in front |
   | A command                     | Run it, once right and once with a mistake. `new` writes into the real `realms` folder |

6. Show the person the picture, or give them the address and say what to do there. Stop what you started, or say that
   it still runs.

## 2. Run the checks that fit

| You changed           | While you work                                                  | Before you call it done                                      |
| --------------------- | --------------------------------------------------------------- | ------------------------------------------------------------ |
| A document            | `npx vitest run --project unit tests/unit/docs tests/unit/repo` | Nothing more                                                 |
| A Realm file          | `npm run realms -- check <realm>`                               | The walk and the pictures of [make-realm](../make-realm/SKILL.md): `check` finds crates, trees and cars in the air, but no walls or models, and nothing that blocks a door |
| `web`, `cli`, `tools` | `npx vitest run --project unit --changed`                       | `npm run check`, half a minute                               |
| `web/src/net`, `host` | The same                                                        | Also `npm run test:integration`, a minute, and stories `browser-tab` and `computers`, some minutes |
| `crates/core`         | `cargo test -p peerrealms-core`                                 | `npm run build:core`, some minutes, then `npm test`: the page and all TypeScript tests use the compiled core |
| `crates/server`       | `cargo test -p peerrealms-server`                               | `npm run test:rust`, and stories `central-server`, `servers` and `cars` |
| Packages              | `npm run check`                                                 | `npm test`, and pictures from before and after: a new three.js can change every surface |

The middle column takes half a minute at most, but Rust some minutes the first time. `--changed` runs the tests that
import a file you have not committed (after a commit: `--changed HEAD~1`). For what is read or started, and not
imported, it finds none, and ends without an error: documents, Realm files, `web/index.html`, styles, Rust, and programs
such as `cli/realms.mjs`, `tools/sheet.mjs` and `host/host.mjs`. For programs in `cli` and `tools` run
`npx vitest run --project unit tests/unit/cli`, for those in `host` the integration tests.

When a check is red, fix the cause and run that one again before you go on. Tell the person which checks could not run
here, and why.

**At the very end, after any change in code, run all of `npm test` once.** It takes about three quarters of an hour, and
longer the first time, so start it in the background.

## 3. Run one test

```bash
npx vitest run --project unit tests/unit/app/camera.test.ts -t "drifts out"
npx vitest run --project integration tests/integration/host.test.ts -t "two strangers"
cargo test -p peerrealms-core nobody_can_flood
npm run test:e2e -- cars phone
```

- **A name that matches nothing ends without an error**, in vitest and in cargo. Look for `1 passed`. After `-t` comes
  a regular expression, so brackets in a name match nothing.
- In a story, read the first `FAIL`. The later ones mostly follow from it.
- `PICTURES=target/stories` in front lets some stories save pictures there. In PowerShell:
  `$env:PICTURES='target/stories'; npm run test:e2e -- phone`

A test for a bug counts once you have seen it fail for the right reason. Write it before the fix, or take only the fix
away for a moment: `git stash push -u <files of the fix>`, run the test, `git stash pop`, run it again. If git says "No
local changes to save", the fix is committed: leave out the `pop`, which would bring back something older.

## 4. Before a commit

`npm run check` finds em dashes, names of home folders, dead links, versions that disagree, models, textures and
characters without credit, surfaces that lack a picture, and a compiled core that does not fit its source. The rest is up
to you:

- `git status --short`: a new file (`??`) that is needed but not added works here and is red in CI. Pictures and notes
  that you made while working do not belong in a commit.
- `realms` and `web/core`: [Checks](../../../CONTRIBUTING.md#checks) says when to commit them and when to take them
  back. Look at `git diff --stat realms` first and name single files, because `git checkout realms` also throws away
  what somebody changed on purpose.
- `CI=1 GITHUB_REPOSITORY=ernestgwilsonii/PeerRealms npx vitest run --project unit` tells what otherwise only CI says:
  a forgotten `.only`, a core compiled with `--fast`, example Realms that differ from their script. In PowerShell set
  both with `$env:` as above, and remove them afterwards.
- Search README.md, CONTRIBUTING.md, `docs` and `.claude/skills` for the key, command or number you changed. Tests find
  commands, files and names that do not exist, and compare the versions and the tables and examples of Realm files with
  the code. They do not notice a wrong key or number in a sentence. Do the pictures in `docs/images` still look like the
  game?
- No test finds an em dash in the commit message.

Ask the person before you push or open a pull request.

## Traps

- **"Access is denied" when the browser tests build, on Windows.** A server from `npm start` still runs, and its
  program cannot be replaced. Stop yours first.
- **`cargo` is not found, but `npm start` works.** The commands of the project look in `~/.cargo/bin` by themselves.
  `npm run format:rust` and a `cargo` typed by hand do not: put that folder on the `PATH`, or open a new terminal.
- **The first `FAIL` is "a stranger joins it directly" or "a visitor joins computer one".** Maybe no relay on the
  internet could be reached. Run one for this computer only, `BIND=127.0.0.1 npm run realms -- relay`, and the story
  with `PEERREALMS_RELAY=ws://127.0.0.1:7790` in front. If it passes now, your change is not to blame.
- **No Rust here.** `npm run test:e2e` refuses, but with `npm start` running these two play without a server:
  `node tests/e2e/run.mjs http://localhost:15150/ journeys computers`. CI does the Rust part.
- **A story that passes alone fails after others.** Everything stays where somebody has left it, moved cars too. Each story
  has a practice ground of its own, `realm:practice-` with its name, and only `npm run test:e2e` makes them, new each time.
