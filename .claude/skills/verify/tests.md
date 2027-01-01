# Writing a test

Take the first row that can show the bug. The rows go from fast to slow, and the upper ones say more exactly what is
wrong. Copy the test in that file which is most like yours, and change it.

| The bug is in                                       | The test goes into                                           | Start with                                            |
| --------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------- |
| One part of the page or the game: camera, weather   | `tests/unit/app`, `tests/unit/game`: the file named like the source | A call of that part                                   |
| What a player sees or is told in a Realm            | `tests/unit/game`                                            | `openRealm()` in [setup.ts](../../../tests/unit/game/setup.ts) |
| The controls: a finger, a key, a stick, a place on the screen | `tests/unit/input`: the file named like the source | `open()`, `press()`, `finger()`, `thumb()`, `pad()` in [setup.ts](../../../tests/unit/input/setup.ts), then `step()` |
| How a car drives with one hand | `tests/unit/input`: the file named like the source, or `thumbs.test.ts` | `hand(city({ x: 40.38, z: 24, heading: 0 }), 'arrows')`: a thumb from [hand.ts](../../../tests/helpers/hand.ts) at the wheel of a real car from [ride.ts](../../../tests/helpers/ride.ts) |
| The whole page: keys, buttons, travelling           | [page.test.ts](../../../tests/unit/app/page.test.ts)         | `visit()`, `play()`, `press()`, `tap()` in that file  |
| What a command says or writes                       | [commands.test.ts](../../../tests/unit/cli/commands.test.ts) | `project.run(['list'])`                               |
| What a command starts                               | [programs.test.ts](../../../tests/unit/cli/programs.test.ts) | Its `computer`: nothing is started, only written down |
| The rules                                           | `crates/core/src/tests`, one file for each subject           | `realm()`, `guest()`, `steps()`, `said()` in [mod.rs](../../../crates/core/src/tests/mod.rs). `Link` there is a Host and a Client with a bad connection |
| The central server                                  | `crates/server/tests/server`                                 | `Server::start()`, then `enter()` and `hear()` in [main.rs](../../../crates/server/tests/server/main.rs) |
| A connection: what one end does if the other hangs up, floods or falls silent | [rtc-link.test.ts](../../../tests/unit/net/rtc-link.test.ts) | `connect()` is real, `standIn()` has no network       |
| `npm run host`, relays, PeerGates between computers | [host.test.ts](../../../tests/integration/host.test.ts)      | `computer(files).open()` and `visit()`                |
| What `tools/shot.mjs` or `tools/sheet.mjs` says     | [sheet.test.ts](../../../tests/unit/cli/sheet.test.ts), or with a browser, which CI does not have, [shot.test.ts](../../../tests/integration/shot.test.ts) | `start('tools/sheet.mjs', [...])`                     |
| What only a real browser shows                      | A story in `tests/e2e/stories`                               | One more `check()` where the story does it already    |

## What the helpers do not tell you

- **Nobody is in a Realm before their first step.** What they say or build until then is dropped without a word. In
  Rust `guest()` has taken it and `h.join()` has not. In TypeScript call `visitor.walk()`, or `ann.enter()` and then
  `await realm.pass(0.5)`.
- **The clock stands still** where a file calls `vi.useFakeTimers()`. Only `realm.pass(seconds)`, `play(ms)` and
  `vi.advanceTimersByTime(ms)` move it. An `await` on a pause of your own never ends: "Test timed out".
- **Nothing is drawn.** `drawn(group)` says where things would appear, `shaded(group)` which of them throw a shadow.
  To see how it looks, take a picture: see part 1 of [SKILL.md](SKILL.md#1-see-it-work).
- **`soon()` hides slowness.** It tries for 20 seconds, so that a busy computer fails no test. So a slow detour passes
  too: without the line that hears the other side hang up, a Host still notices, because it gives up the silent
  connection many seconds later. Check the reason and not only the end:
  `toEqual(['(The other side left)'])` found that bug, `toHaveLength(1)` did not.
- **All tests in commands.test.ts share one `project`**, a copy of your working tree without Rust. Remove what your
  test made before its first `expect`, or one red test turns the next ones red.
- **TypeScript tests use the compiled core.** After a change in `crates/core/src` run `npm run build:core -- --fast`,
  or you test the old rules. Leave out `--fast` before a commit.

## So that it passes on every computer

- Never a port number: `ownNetwork()`, `Server::start()` and `start('host/relay.mjs', ['0'], { BIND: '127.0.0.1' })`
  take a free one, on this computer only.
- Never the internet: a script started with `start()` finds no other computer by name. For the test file itself
  `import '../../helpers/offline.mjs'` does the same.
- Never a fixed pause: `await soon(() => expect(...))` for real connections, the clock of the test for time limits.
- Remove folders and stop programs in `onTestFinished()`. Write that right after the line that makes them, before the
  first `expect`: then they also go away when the test fails.
- What comes after the last test of a file finds no page any more: `document is not defined`, and the run fails though
  every test passed. For timers [timers.ts](../../../tests/helpers/timers.ts) sees to that. All else you have to stop.
- When it is green, run it alone with `--repeats=20`.

## One more step in a story

```js
const hears = line => document.getElementById('log').textContent.includes(line)
await ann.types('KeyT', 'hello')
check('what Ann says reaches Bob', await bob.sees(hears, 'Ann: hello'))
```

- `sees()` in [player.mjs](../../../tests/e2e/player.mjs) waits up to 8 seconds until the function is true. It runs
  inside the page, so hand it what it needs from the story as the second argument. `peerrealms` there is the game from
  the inside: see the end of [main.ts](../../../web/src/main.ts).
- Every story also fails when something breaks on the page of a player, or when three.js warns there about a surface.
  Both are in `errors` of the player.
- `fits()` in [layout.mjs](../../../tests/e2e/layout.mjs) checks on eleven screens that no button covers another one, lies
  under the edge or is too small for its words. Stories `phone` and `armoury` call it for each situation. Add yours there.
- `Thumbs`, `Keys` and `Buttons` in [hands.mjs](../../../tests/e2e/hands.mjs) do the same thing by touch, with keys and with
  a gamepad.
- `join('Ann', 'realm:meadow', { delay: 70 })` is somebody far away: every message takes 70 ms longer in each direction. With
  `rate: 30` their screen shows 30 pictures a second.
- A new story is a file in `stories` and its name in the list `all` in [run.mjs](../../../tests/e2e/run.mjs).
- See it fail as well: break the line in the page, and run `npm run test:e2e -- <story>`.
