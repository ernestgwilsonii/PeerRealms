# How PeerRealms works

This is for people who want to change the code. To write Realms you only need
[realm-files.md](realm-files.md).

## The big picture

Every Realm has one **Host**. It holds the truth: where everyone is, what has been built, who may do what.
Every visitor has a **Client**, which guesses ahead so that moving feels instant, and corrects itself when
the Host says otherwise. Both are in the same Rust library, `crates/core`. It is compiled to WebAssembly for
browsers and Node.js, and to native code for the server.

```mermaid
flowchart LR
  subgraph V["Visitor: a browser"]
    P["Page (TypeScript, three.js)<br>draws, listens to fingers, keys and gamepads"]
    C["Core: Client<br>predicts, corrects, smooths"]
    P --- C
  end
  subgraph H["Host: a browser tab, a computer or a server"]
    R["Runner<br>60 steps a second"]
    A["Core: Host<br>rules, physics, traffic"]
    F[("Realm file")]
    R --- A
    A --- F
  end
  C <-- "movement: fast, may be lost" --> A
  P <-- "chat, building, joins: always arrive" --> A
```

Visitors talk to the Host only, never to each other. That keeps phones cool, and visitors do not learn
each other's IP address.

The same Host runs in three places:

| Where                        | Code                                    | Connection                      |
| ---------------------------- | --------------------------------------- | ------------------------------- |
| A browser tab                | `web/src/net/tab-host.ts` (WebAssembly) | WebRTC                          |
| A computer, without a window | `host/host.mjs` (WebAssembly in Node.js) | WebRTC                          |
| A central server             | `crates/server` (native Rust)           | WebSocket                       |

They run the same rules, so a Realm file behaves the same in all three.

A Realm made in a browser stays there, in `localStorage`, and one tab at a time can open it: two Hosts would undo what
the other one saves (`claim` in `web/src/app/store.ts`). When its owner follows the link meant for friends, the page
opens the Realm again instead of looking for a Host, unless another tab has it already. While friends are inside, the
Host goes on running even when its owner has walked into another Realm (`running` in `web/src/app/travel.ts`).

## One step, sixty times a second

1. The page reads the controls and gives them to the Client.
2. The Client moves you at once, with the very code the Host will use, and sends the input. Each packet
   repeats the last ten inputs, so a lost packet costs nothing.
3. The Host queues what arrives and plays one input for each step. A player gets sixty steps a second and a
   small reserve, so sending faster does not make anyone run faster. When nothing has come from somebody for a
   quarter of a second, they let go of everything: people stop, stand up and no longer jump, and a car rolls out.
4. After every third step the Host sends each player a snapshot: that player's exact state and the last
   input it has processed, everyone else's position, and whatever moved.
5. The Client goes back to the state in the snapshot and replays the inputs the Host had not seen yet. Nearly
   always it ends up where it already was. If not, the difference is blended away.
6. Other people and moving things are drawn 8 steps (133 ms) in the past, always between two known positions.

This only works while Host and Client run identical code. That is why the rules of movement are in
`crates/core` and nowhere else.

The driver of a car is predicted like a walker. Passengers sit in the car as it is drawn.

## Connections

Everything above a connection sees only a `Link` (`web/src/net/link.ts`): send text that always arrives,
send bytes that may be lost, close. There are three kinds.

**In the same tab.** `pair()` joins the two ends directly. The host of a Realm sits in it this way.

**WebSocket**, to a central server: `/ws/<realm>`. Text frames carry messages and binary frames carry
movement. The first frame is the visitor's hello.

**WebRTC**, to somebody's computer or tab (`web/src/net/p2p.ts`):

1. An address such as `p2p:my-realm~kQ3...` holds the Realm's short name and the Host's public user id.
2. Visitor and Host meet in a room named after both, through [Trystero](https://github.com/dmotz/trystero)
   and a few public Nostr relays, or your own relay. Trystero checks that the other side holds the key that
   belongs to the id, so nobody can pose as the Host. Visitors who meet there refuse each other.
3. There they agree on a direct connection with two channels, `main` (ordered, always arrives) and `fast`
   (unordered, never repeated). The visitor then leaves the meeting room.

One WebRTC message holds 64 KB at most when Node is on one side. Longer texts, such as the welcome to a big
Realm, go in pieces of 16,000 characters: `+` comes before each piece and `=` before the last
(`web/src/net/rtc-link.ts`). Only a Host may send them.

### Messages

JSON, on the channel that always arrives. `t` says which one it is.

| From the player                    | Meaning                                                      |
| ---------------------------------- | ------------------------------------------------------------ |
| `chat` `text`                      | Say something, 200 characters at most                        |
| `emote` `id`                       | A gesture: 0 wave, 1 dance, 2 cheer, 3 yes, 4 no, 5 clap     |
| `place` `obj`                      | Build something ([limits](realm-files.md#who-may-build))     |
| `remove` `id`                      | Take something away                                          |
| `sit` `car` `seat` `request`       | I want to be in this seat of this car                        |
| `out` `car` `request`              | I want to be out of this car                                 |
| `horn`                             | Sound the horn: whoever drives, every 0.3 seconds at most    |
| `use`                              | Into the nearest car, or out of this one, for older pages    |
| `respawn`                          | Back to the start, also out of a car that is shut in         |
| `ping` `at`                        | Answered with `pong` and the same `at`, to measure the delay |

| From the Host                                                       | Meaning                                        |
| ------------------------------------------------------------------- | ---------------------------------------------- |
| `welcome` `id` `tick` `realm` `players` `orbsDown` `canBuild` `can` | You are in, and this is the Realm              |
| `join` `p`, `leave` `id`                                            | Somebody came or went                          |
| `chat` `id` `text`                                                  | Somebody said something                        |
| `add` `obj`, `del` `id`                                             | Something was built or taken away              |
| `orb` `id` `up` `by` `score`                                        | An orb was collected or has returned           |
| `answer` `request` `ok` `why`                                       | What came of `sit` or `out`                    |
| `horn` `car`                                                        | The horn of this car, for everybody            |
| `note` `text`                                                       | A short remark for one player                  |
| `reload`                                                            | The Realm has changed: connect again           |
| `bye` `text`                                                        | The Realm is full or closing                   |

`ping`, `pong`, `reload` and `bye` belong to the connection, like the hello of a visitor. The core never sees them:
`web/src/net/host-runner.ts` and `crates/server` each handle them.

**Cars.** `car` is the number of the car among the things that move, its slot in the snapshots. Seat 0 drives, 1 and 2
ride along. `sit` and `out` say what somebody wants, not what is to change, so asking twice does no harm: whoever has it
already hears yes. `request` is a whole number from 0 to 4,294,967,295 that the page chooses, a new one for every new
wish. The answer has the same one. Whoever asks again with one of their last 8 numbers gets the same answer again, while
nothing happens. No answer comes to what the Host cannot read, or when somebody sends more than 10 messages a second for a
while. When `ok` is false, `why` is one of these:

- `gone`: there is no such car or seat, or they are in another car
- `far`: the car is out of reach, which is 3.8 m to the side and 2.5 m up or down, or behind a wall
- `taken`: somebody else has this seat
- `moving`: the car is faster than 3 m/s. Only passengers can change places then
- `blocked`: there is no room to get out. They need a place to stand beside the car, behind or in front of it, with no
  wall in between, and ground or water at most 2.5 m below the wheels. On a hillside it may be up to 1.45 m above them

When a car is taken away, its people get out in any case, if need be through the roof.

**What they still hold.** Whoever gets a seat, gets out or goes back to the start may be holding a key that was meant for the
place before: running would be gas, and the brake a jump. So the Host notes what they hold at that moment and leaves it out
until they have let go of it once (`Body::heed` in `sim.rs`). Only ducking goes on. The snapshot says what is left out, so
that the Client of the player does the same.

**Old and new.** `can` in the welcome lists what the first Hosts did not understand: `duck` (a button), `seats` (`sit`
and `out`) and `horn`. A page must not send what its Host does not list. An older Host ignores the button for ducking,
for example, so it would go on at full speed with somebody who is slow on their own screen.

Someone who is connected but has not sent any input yet is not in the Realm. That lets a PeerGate connect ahead of
time without showing a stranger standing at the entrance.

### Movement

Bytes, little-endian, on the fast channel. `crates/core/src/net.rs` writes and reads the input packet. A snapshot is
written in `host.rs` and read in `client.rs`.

| Input packet              | Bytes                                                                     |
| ------------------------- | ------------------------------------------------------------------------- |
| kind = 1, count           | 1, 1                                                                      |
| for each input            | number 4, x 1, z 1, direction 2, buttons 1 (1 jump, 2 run, 4 duck)        |

| Snapshot                  | Bytes                                                                     |
| ------------------------- | ------------------------------------------------------------------------- |
| kind = 2, tick, last input | 1, 4, 4                                                                  |
| you                       | position 12, velocity 12, flags 1, car 2, seat 1, heading 4               |
| other players: count      | 2, then for each: id 2, position 12, direction 2, animation 1             |
| moving things: count      | 2, then for each: slot 2, position 12, rotation 8                         |

The flags are 1 on the ground and 2 ducked, and for what they still hold from before 4 jump, 8 run and 32 the direction. The
position of a person is 85 cm above their feet, also while they duck.
The animation says what they are doing: 0 stands, 1 walks, 2 runs, 3 is in the air, 4 to 6 sits in that seat of a car, 7
is ducked and still, 8 is ducked and moves, and from 10 on a gesture. A page shows a number that it does not know as
standing.

Things at rest are sent in turn, a tenth of them each time, so a lost packet or a late arrival always
sorts itself out.

## Controls

Everything between a finger, a key or a stick and a step of the simulation is in `web/src/input`. What people see of it, the
buttons, lists and windows, is in `web/src/app`. [controls.md](controls.md) is the guide for players.

```mermaid
flowchart LR
  T["touch.ts<br>fingers"] --> I
  K["keyboard.ts"] --> I
  M["mouse.ts"] --> I
  G["gamepad.ts"] --> I
  A["actions.ts, bindings.ts<br>what each key means where"] -.-> I
  I["intents.ts<br>who holds or pressed what"] --> C["controls.ts"]
  T -- drags --> L["look.ts<br>the view"]
  M -- movement --> L
  C -- "sticks and arrow keys" --> L
  C -- "for each step: where to, and buttons" --> S["Session, Client"]
  I -- "once for each press" --> P["app/play.ts<br>lists, seats, building, horn"]
```

- **One list.** `actions.ts` has everything that a player can do: what it is called, where it works, what a Realm needs for
  it, and the usual key, mouse button and gamepad button. The help, the settings, the hints, a test for keys that would do
  two things at once and the tables in controls.md come from it.
- **One situation at a time.** `context.ts` decides between walking, building, driving, riding along, a list, the chat, a
  window, travelling and a hidden page. When it changes, everything that is held is let go of, and whatever is still down
  means nothing until it is pressed again. `Intents.round` counts these changes. That is how a trigger never becomes a
  pedal. Only from walking to building and back you walk on. While the answer about a seat is on its way, the Host sees to
  it ([messages](#messages)).
- **A finger keeps its role** from where it came down until it is lifted: the stick, the view or a button. All of them are
  caught by `#play`, which is always there, so a button that disappears takes no finger with it. No button waits for a
  `click`, because browsers send none for a second finger while the first one is down.
- **A way is not a speed.** What a finger or the mouse has moved is added up and used once. Sticks and arrow keys are
  multiplied by the time that has passed. So the view turns alike at every frame rate.
- **One writer each.** What you do to look around turns the view through `look.ts` and nowhere else, and only
  `Controls.read` tells the simulation where you go. Turning never moves you, and walking never turns you. Two helpers turn
  the view besides: the camera behind a moving car (`RoadView` in `web/src/app/camera.ts`) and the choice **One thumb**
  (`Controls.frame`). Both wait while you look around yourself.
- **Buttons have reserved places.** `layout.ts` works them out from two corners, the one of the thumb that walks and the one
  of the thumb that acts, so swapped sides are a mirror image. A place stays empty when its button has nothing to do. A
  button does what it said when your finger came down, or nothing.
- **Asking is not doing.** Getting into a car sends `sit` with a number of its own, and the page shows what the Host answers
  ([messages](#messages)). `requests.ts` sends one request for one tap. What is within reach comes from `cars_near` in the
  core for cars, walls included, and from `web/src/app/interact.ts` for PeerGates.
- **Settings** are checked when they are read (`settings.ts`), because they may be old or broken. What makes no sense gets
  its usual value.

**Show what the controls are doing**, under **Comfort** in the settings, draws the areas and fingers over the game and writes
beside it what came in, what became of it and what the simulation was told. `?debug` in the address does the same. Compare
these three to see where something goes wrong.

### Something new to do

1. Give it an entry in `actions.ts`, and say in `does` in `web/src/app/play.ts` what happens. It is in the help and the
   settings now, and in the list "Actions" if that is its way by touch. If not every Host can do it, it `needs` a name from
   `Ability`, which also has to be in `today` and in what the Host says it can do.
2. A button of its own needs its words in `buttonsFor` and its rank in `placesFor` (both in `web/src/app/buttons.ts`), and
   its place in `layout.ts`.
3. Let the tests say what is missing: `npx vitest run --project unit tests/unit/input tests/unit/app tests/unit/docs`.

### What no Realm has yet

Weapons, tools, things to carry, doors and containers do not exist in any Realm. The controls for them are ready and tested:
move, aim and fire with two thumbs, reload, other ways to fire, a lamp or another tool with a button **Use** where Fire would
be, a bag with groups, piles and quick slots, doors that open once for one tap. But as long as a Realm has nothing of this,
nobody sees any of it, because a button that does nothing is worse than none.

Not even the controls are there for a weapon on a car. It needs a situation of its own in `context.ts` and `actions.ts`, with
keys and buttons that are no pedals.

To add one, give `Controls.mechanics` an object of the type `Mechanics` ([mechanics.ts](../web/src/input/mechanics.ts)).
[armoury.ts](../tests/fixtures/armoury.ts) is a small one for the tests, and the browser story `armoury` plays with it. The
rules behind it belong into `crates/core`, with messages of their own, because only the Host may decide who hits, takes or
loses something.

| What | By touch | Keyboard and mouse | Gamepad |
| ---- | -------- | ------------------ | ------- |
| Fire, or use what you hold | Fire, and slide to aim | Left click or F | RT |
| Aim | Aim | Right click or X | LT |
| Reload | Reload | R | Y |
| Previous weapon | The arrows beside the weapon | Wheel up or [ | LB |
| Next weapon | The arrows beside the weapon | Wheel down or ] | RB |
| Change how your weapon fires | Actions | Actions | Actions |
| Second ability | Actions | B | D-pad Left |
| What you carry | Bag | I | View |
| Put down what is in your hands | Drop | G | D-pad Down |
| Choose a quick slot | Actions | Actions | D-pad Right |
| Quick slots 1 to 10 | | 1 to 9, and 0 | |

## A city from a few numbers

A city is thousands of objects, but its file holds only six numbers and a seed. `crates/core/src/city.rs`
lays out the same streets and buildings on every machine, and marks them `made`: they are never sent and
never saved. Its traffic is real and driven by the Host (`traffic.rs`), so only the cars are sent. Traffic lights
and passers-by are worked out from the number of the step, which the Client knows from the snapshots, so they need
no messages either.

The weather needs none, in any Realm: it is worked out from the clock of each device, and so is the same wherever the
clock is right.

## Drawing

The page uses three.js with WebGPU where that is solid, and WebGL 2 elsewhere. `web/src/game/quality.ts`
picks a level for the device, then lowers the resolution, and after that the level, when frames take too
long.

What keeps phones fast:

- Things that repeat are drawn together, in one call for all of them. Aim for fewer than about 150 calls and
  400,000 triangles at medium quality. Midtown, the heaviest example, draws about a million.
- What throws a shadow is drawn twice, so only what is near does (`shadows.ts`).
- Buildings are drawn in a single call, nearest first, because hidden walls cost the most.
- Trees have three levels of detail.
- Over large areas use `noise.ts` rather than three.js's `mx_noise_float`, which is much slower.
- Lamps share a fixed number of real lights. Changing how many lights there are would recompile every shader.

## Who is trusted

A Realm, its Host and its visitors may all be strangers.

| What comes in                              | Who checks it                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| A Realm file, and every object built later | `manifest.rs`: sizes, counts, names, colours, and where models and PeerGates may point             |
| A visitor's messages and movement          | `host.rs` and `net.rs`: lengths, how often, how far, whether they may build, what and where, and whether a seat is free and the car slow enough |
| A Host's snapshots                         | `net.rs`: every length, and every number. NaN and infinity end the packet, and a place or speed beyond 10,000 is cut down to that |
| A Host's messages                          | `web/src/game/messages.ts`: names, colours, lengths. Realms and objects go through `manifest.rs` again |
| Text from others                           | `text` in `manifest.rs` drops what nobody sees or what turns words around. The page only ever shows it as text, never as HTML |
| Other websites in your browser             | `crates/server/src/guard.rs`: a server for one computer only answers no page from elsewhere        |

Whatever you add to a Realm file must be checked in `manifest.rs` as well.

What strangers can learn:

- Host and visitor see each other's IP address, as in any direct connection. Trystero's check comes only after
  a first connection, so somebody who knows the address of a Realm could also wait in its meeting room and see
  the IP address of whoever comes looking for it.
- The relays and the STUN servers in `web/public/network.json` see the IP address of whoever uses them. So does the page
  named in `page`, but only in a copy with an `appId` of its own: before it makes a link, it asks that page for its `appId`.
- A central server recognises who built something by a private key, which the page makes for each server
  separately (`keyFor` in `web/src/app/store.ts`). Files hold only a fingerprint of it. The admin key goes to the
  server that the page came from, and to no other.

## The compiled core is in the repository

`web/core` holds the core as WebAssembly, so that people without Rust can run and change everything else.
`web/core/build.json` records which source it was built from. A test compares the two, so forgetting to
rebuild is noticed, and CI builds the core from source and runs the tests again with the result. The compiled file
itself is not compared, because another system or version of Rust makes a slightly different one from the same
source.

After a change in `crates/core/src`:

```bash
npm run build:core
```

`npm run dev` does this by itself, in a quick version that is not optimised, and starts the central server again with
the same rules. Run the command above before you commit.
