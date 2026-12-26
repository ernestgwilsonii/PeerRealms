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
    P["Page (TypeScript, three.js)<br>draws, listens to keys and touch"]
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
   small reserve, so sending faster does not make anyone run faster.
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
| `use`                              | Get into the nearest car, or out of this one                 |
| `respawn`                          | Back to the start                                            |
| `ping` `at`                        | Answered with `pong` and the same `at`, to measure the delay |

| From the Host                                                       | Meaning                                        |
| ------------------------------------------------------------------- | ---------------------------------------------- |
| `welcome` `id` `tick` `realm` `players` `orbsDown` `canBuild`       | You are in, and this is the Realm              |
| `join` `p`, `leave` `id`                                            | Somebody came or went                          |
| `chat` `id` `text`                                                  | Somebody said something                        |
| `add` `obj`, `del` `id`                                             | Something was built or taken away              |
| `orb` `id` `up` `by` `score`                                        | An orb was collected or has returned           |
| `note` `text`                                                       | A short remark for one player                  |
| `reload`                                                            | The Realm has changed: connect again           |
| `bye` `text`                                                        | The Realm is full or closing                   |

`ping`, `pong`, `reload` and `bye` belong to the connection, like the hello of a visitor. The core never sees them:
`web/src/net/host-runner.ts` and `crates/server` each handle them.

Someone who is connected but has not sent any input yet is not in the Realm. That lets a PeerGate connect ahead of
time without showing a stranger standing at the entrance.

### Movement

Bytes, little-endian, on the fast channel. `crates/core/src/net.rs` writes and reads the input packet. A snapshot is
written in `host.rs` and read in `client.rs`.

| Input packet              | Bytes                                                                     |
| ------------------------- | ------------------------------------------------------------------------- |
| kind = 1, count           | 1, 1                                                                      |
| for each input            | number 4, x 1, z 1, direction 2, buttons 1 (1 jump, 2 run)                |

| Snapshot                  | Bytes                                                                     |
| ------------------------- | ------------------------------------------------------------------------- |
| kind = 2, tick, last input | 1, 4, 4                                                                  |
| you                       | position 12, velocity 12, on the ground 1, car 2, seat 1, heading 4       |
| other players: count      | 2, then for each: id 2, position 12, direction 2, animation 1             |
| moving things: count      | 2, then for each: slot 2, position 12, rotation 8                         |

Things at rest are sent in turn, a tenth of them each time, so a lost packet or a late arrival always
sorts itself out.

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
| A visitor's messages and movement          | `host.rs` and `net.rs`: lengths, how often, how far, whether they may build, and what and where    |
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
