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
| `hold` `what`                      | This is in my hands now: `nothing`, `pistol`, `rifle`, `bow`, `lamp`, `light` (a lamp that is on) or `barrel` |
| `shot` `at`                        | I have fired, and this is the place where it went            |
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
| `hold` `id` `what`, `shot` `id` `at`                                | The same about somebody else                   |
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
until they have let go of it once (`Body::heed` in `sim.rs`). Only crouching goes on. The snapshot says what is left out, so
that the Client of the player does the same.

**Old and new.** `can` in the welcome lists what the first Hosts did not understand: `duck` (a button), `seats` (`sit`
and `out`) and `horn`. A page must not send what its Host does not list. An older Host ignores the button for crouching,
for example, so it would go on at full speed with somebody who is slow on their own screen.

**Weapons.** `hold` and `shot` count only where the rules of the Realm say `"weapons": "practice"`, and `shot` only from
somebody on foot who holds a pistol, a rifle or a bow, up to 110 m from their eyes. The Host gives a push to what stands
there, if it can move. It does not ask what is in between, because everybody opens doors and takes things only for
themselves: whoever has taken the lamp hits the crate behind it. What somebody holds when another
one comes in is `holds` in the welcome. A Host that does not know weapons leaves the rule out of the Realm that it sends,
so nobody has any there.

Someone who is connected but has not sent any input yet is not in the Realm. That lets a PeerGate connect ahead of
time without showing a stranger standing at the entrance.

### Movement

Bytes, little-endian, on the fast channel. `crates/core/src/net.rs` writes and reads the input packet. A snapshot is
written in `host.rs` and read in `client.rs`.

| Input packet              | Bytes                                                                     |
| ------------------------- | ------------------------------------------------------------------------- |
| kind = 1, count           | 1, 1                                                                      |
| for each input            | number 4, x 1, z 1, direction 2, buttons 1 (1 jump, 2 run, 4 crouch)       |

| Snapshot                  | Bytes                                                                     |
| ------------------------- | ------------------------------------------------------------------------- |
| kind = 2, tick, last input | 1, 4, 4                                                                  |
| you                       | position 12, velocity 12, flags 1, car 2, seat 1, heading 4               |
| other players: count      | 2, then for each: id 2, position 12, direction 2, animation 1             |
| moving things: count      | 2, then for each: slot 2, position 12, rotation 8                         |

The flags are 1 on the ground and 2 crouched, and for what they still hold from before 4 jump, 8 run and 32 the direction. The
position of a person is 85 cm above their feet, also while they crouch.
The animation says what they are doing: 0 stands, 1 walks, 2 runs, 3 is in the air, 4 to 6 sits in that seat of a car, 7
crouches and is still, 8 crouches and moves, from 10 on a gesture, and from 20 on the same gesture by somebody who crouches.
A page shows a number that it does not know as standing.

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
- **A finger keeps its role** from where it came down until it is lifted: the stick, the view or a button. Only a single
  hand may slide from one side arrow straight onto the other. All fingers are caught by `#play`, which is always there, so a
  button that disappears takes no finger with it. No button waits for a `click`, because browsers send none for a second
  finger while the first one is down.
- **A way is not a speed.** What the mouse has moved is added up and used once. The way of a finger is spread evenly over the
  pictures and comes to the same sum (`glide.ts`). For that it is shown 16 to 40 ms late, as this device needs it. Sticks and
  arrow keys are multiplied by the time that has passed. So the view turns alike at every frame rate.
- **One writer each.** What you do to look around turns the view through `look.ts` and nowhere else, and only
  `Controls.read` tells the simulation where you go. With two hands turning never moves you, and walking never turns you. The
  camera behind a moving car turns the view besides (`RoadView` in `web/src/app/camera.ts`), and waits while you look around
  yourself.
- **Buttons have reserved places.** `layout.ts` works them out from two corners, the one of the thumb that walks and the one
  of the thumb that acts, so swapped sides are a mirror image. For one hand `grid.ts` does it. A place stays empty when its
  button has nothing to do. A button does what it said when your finger came down, or nothing.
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
   `Ability`, which also has to be in `common` and in what the Host says it can do.
2. A button of its own needs its words in `buttonsFor` and its rank in `placesFor` (both in `web/src/app/buttons.ts`), and
   its place in `layout.ts`, and in `grid.ts` for one hand. What has none there is in the list.
3. If a single thumb does it in another way than two, say so in `thumb`. It must never need two things at the same time.
4. Let the tests say what is missing: `npx vitest run --project unit tests/unit/input tests/unit/app tests/unit/docs`.

### With one hand

Whoever plays with a single thumb, or holds a controller in one hand, can do one thing at a time. So nothing here has to be
held while something else is pressed, and nothing needs a double tap. The simulation and the Host know nothing of it: they
get the same input as from two hands.

| Where in `web/src/input` | What it does |
| ----- | ------------ |
| `alone.ts` | Puts the others together. `Controls` asks it where two hands have their second stick and the pedals |
| `stride.ts` | On foot: one stick walks and turns, or four arrows do, and **Go** walks on |
| `cruise.ts` | A car that keeps its speed, slows down for a bend, and stands still after one press |
| `ride.ts` | A car as the page knows it: how much room there is before it, on which street it is, and how fast it turns |
| `lane.ts` | The help with driving: holds the lane in a city, brakes before something in the way, and says whether that will go away by itself |
| `past.ts` | The way past something that stands in a street, and whether somebody comes the other way there |
| `guide.ts` | For whoever only taps: straight to a place, or along the streets. An arrow to the side turns at a crossing with it too |
| `grid.ts` | Where everything is, drawn with letters: one picture for each size of the buttons and shape of the screen |
| `halves.ts` | What the buttons on one half of a controller do. Both halves are alike |

What is around a car they learn from `web/src/game/road.ts`, which asks the simulation.

Why it is as it is:

- **The car keeps its speed.** Up for more gas and aside for the wheel at the same time is too much for one thumb: whoever
  steers takes gas away.
- **A small pull means nothing.** A thumb that goes to the side comes down a little with it, and one that trembles does so all
  the time. So the stick brakes from 40 in a hundred on, and stops you on foot from 45 on, and later still while it is pushed
  to the side as well.
- **In a street a tap means a side, and not a place.** On the picture of a phone the next street is only a few points wide.
  Whoever has pressed **Back** wants to get past something. As long as that is no farther away than 15 metres, a tap to the
  side means the way past it there, and right beside the thing is a side already: on a phone held sideways the free road is
  there. Nearer to the middle, or from farther away, a tap is a place. While the car turns round it stands across the street
  for a moment, with a house before it. Nobody wants to go in there, so a tap is no place by then. In the open it is one, and
  the car goes there as soon as it has turned round (`Alone.chase`).
- **In a street an arrow to the side means a side as well.** Whoever holds the lane would undo at once what a third of a second
  does to the wheel. So it is like the lever for the lights that blink: the car turns to that side at the next crossing. That
  counts from the moment at which the arrow goes down, however long it stays there, because a thumb that is slow or trembles
  does not choose how long it presses. Held for longer than a second, the left one leads over to the lane on that side. Whoever
  lets go of it before the car is over the middle of the street has only been slow, and still means the crossing. From the
  other lane the car comes back by itself as soon as there is nothing ahead to get past, or somebody comes towards it
  (`Lane.idles`). After four seconds both arrows steer. In a crossing, when it is too late to turn there (`late` in
  `guide.ts`), and for somebody who has just steered, an arrow turns the wheel at once.
- **One press gets a car past something.** To drive back, steer out, straighten up and steer in again is a lot for one thumb,
  and right before a thing no car can turn away from it. So the car stops three and a half metres before what stays there, and
  the press only names the side. With a stick it is one push to that side, and it does not matter how long the thumb stays
  there (`Alone.levers`): steering by hand needed about two seconds, and half a second more turned the car round. `lineBeside`
  looks for the nearest line along the street on which nothing stands. The car waits until nobody comes on that line (`meets`)
  and follows it. After **Stop** or a list it looks once more, unless its nose is over the middle of the street by then: those
  who come wait for it there, and both would wait for ever (`Lane.looks`). Only behind it does it look even then, when its way
  leads back over its own lane. It comes back into its lane as soon as there is room, and as nothing else stands before it
  until it gets there (`Lane.passed`). Otherwise the lane is the way past that other thing. In a crossing it does not do so
  before its nose points along that street again, or it would go on along the other one. Where one go is not enough, it backs
  up and tries again, up to eight times, a metre farther each time. Without the room behind it for that it goes on only as
  long as it gets any farther or turns. Whoever presses again when it stands begins anew with all of that (`Alone.anew`).
  From a place at the kerb there is only one way out, so **Go** is enough there, and the left arrow and every push are
  like it, also after **Back**. In a crossing nobody is parked, however far to the right the car stands there, so an arrow
  or a push to a side means that side (`isAtKerb` in `alone.ts`). The car also waits for those who come from behind, as it
  does when its way leads from the other side of the street back over its own lane (`comesBack` in `past.ts`). It asks for
  no press either where its own lane is free and only its nose points to something, as in the middle of a crossing
  (`Lane.home`). Where no other way is to be seen right beside the thing, the car stays on the one that it is on, whatever
  somebody presses there. And whoever steers past something with the stick is helped on the side on which the car is when
  they let go (`Lane.chosen`).
- **A corner that somebody has asked for is not forgotten.** The car may have to get past something before that. A corner that
  is still far away by then just stays. One that is near waits until the car is past that thing (`Guide.waits`). Then the car
  turns off there if it still can, which a slow car can for longer, and if nothing stays in the way round that corner.
  Otherwise it takes the next one, and the game says so (`Guide.goesOn`).
- **Half a turn takes as many goes as it needs.** A street with parked cars is seldom wide enough for one. So the car goes back
  two and a half metres with the wheel the other way, and on again, for as long as it gets any farther with that
  (`Alone.shunts`). To tell the driver to drive back first would be worse: others may stand right behind them. On the way
  round the nose does not go where it points, so the car also looks a little along the bend (`Alone.along`), or a corner of it
  would touch what stands there. When it turns off at a crossing it does that only for somebody who drives on in a moment. What
  stays there it can often get round, and would only stop before it. Where all of that gets it no farther, it may touch things,
  no faster than somebody walks.
- **Whoever is impatient still gets there.** The car does such things by itself, and it may begin by going the wrong way, so
  many press again. While it makes its room or turns round, a push ahead, the upper arrow or **Boost** means that it goes on
  from where it is, and the same side once more changes nothing. That is so until the thing is no longer before it
  (`Alone.knows`), because the car may point past it for a moment, and then the same press would mean the next crossing.
  **Stop**, a list and the handbrake only interrupt half a turn: **Go** goes on with it, and so does **Turn round** once more.
- **Whoever has changed their mind gets out of it.** One press to the other side takes back half a turn (`Alone.takesBack`),
  and so do **Back** and a firm pull. Once the car looks along its street the other way, half a turn is as good as done, and a
  side means the next crossing again. On the way past something that is still ahead, the other side means the other side of
  that.
- **A thumb may rest on the stick, and tremble.** Where somebody steers, 30 in a hundred to the side are enough. But what the
  car does by itself only ends from 45 or 60 in a hundred on (`FIRMLY`, `PULLS` and `AGAINST`), and when that lasts for more
  than a tenth of a second (`LASTS`). With 30 there as well, the trembling thumb below ended nine of ten half turns without
  wanting to. Now nearly all of them succeed.
- **The others make room.** Nobody waits longer than two rounds of the lights for those who come along the street, or a street
  full of cars would never let them out. So the traffic does its part, in `crates/core/src/traffic.rs`. It sees the car of a
  player as it really stands, also across the street and with its nose just out of the lane, it leaves room behind it, and
  nobody drives into a crossing when a player stands right behind that.
- **Whoever cannot let go in time still stays on the street.** Where an arrow steers, half a second turns the car by 45 degrees.
  So the help remembers the street, and brings the car back also from the pavement and from a sharper angle (`Lane.street`).
  Near a crossing it does not: whoever turns that far there wants to go round the corner.
- **Nothing overrules the driver.** What the help adds to the wheel gets less the more they turn it, and from 30 in a hundred
  on it is nothing. It looks for what is in the way from the nose of the car on. From its middle a car right beside it would
  count as well, and both would stand there for ever. It looks in four rows between its belly and its roof (`ROWS` in
  `ride.ts`), so closely at the bottom that no lamp post fits between two rays. And it looks along the ground, or every ramp
  would be a wall: that is why the core tells how a car leans (`car_tilt` in `crates/core/src/car.rs`).
- **Whoever stands has to know why.** What is in the way may go by itself, like the car in front at a red light, or it `stays`,
  like a house or an empty car. `Ride.far` asks the simulation for the one or for the other. Then there are the end of the last
  street (`ends`), the edge of the Realm (`atEdge`), a place with no room either way (`tight`), a side or a whole street with
  no way past something (`shut`), and something that the help has not seen, against which the car has pushed for a second and a
  half (`blocked`). `Play.wayOut` has words for each of these, and for what the driver has in their hands. After a while the
  lower arrow is an arrow again, for driving back, and no longer **Stop**.
- **Nobody is asked for a press that they do not need.** Of those who wait for this car most make room themselves within five
  seconds, and at the kerb nobody can do anything about a full lane. So the page first says that the car goes on by itself
  (`Alone.clears`), and says it again when that takes longer than 20 seconds. And as soon as the car goes on, it takes back the
  words that have asked for a press. By then the same press would mean the next crossing.
- **Nobody waits for somebody who waits for them.** Two cars that meet nose to nose would do that for ever, and so would all
  the cars behind one that stands empty in its lane. So somebody at the wheel counts among what stays as well when this car is
  what they wait for, or when they have not moved for 20 seconds (`goes` in `web/src/game/road.ts`). At a red light only about
  one wait in a hundred is longer than that. Then one press gets the car past them too. In a queue it first drives back a
  little, because nobody can turn away from the one right in front of them. Whoever stands at the kerb is in no queue at all,
  so they count after a single second (`isParked`).
- **In a crossing the car makes room by itself.** There two cars wait for each other all the time, as when both turn off to the
  left. So it drives straight back until all of it is out of the crossing and in its lane (`Alone.lets`). Whoever has waited
  drives on, and the car goes after them, round the corner that the driver has asked for. Meanwhile the driver can still ask
  for a corner, or take it back. The car gets out of the way first all the same. It does all this only for somebody who would
  be gone if this car were not there (`then` in `ride.ts`), and so not behind a queue. In the lane for the other direction it
  does so when it is to turn off there, or for somebody who waits in its own one (`Lane.awaits`). For all the others it has to
  get in there. There have to be three metres behind it, and it does not try the same thing twice from the same place: somebody
  may be away, with their car still standing there. Then it creeps past those who stand beside its way round the corner, near
  them no faster than half a metre a second (`creeps` in `alone.ts`), and before those who stand right in its way it offers a
  press. Those who turn off look along their bend, too, so they also wait for a car a little to the side of them (`BENDS` in
  `road.ts`).
- **The others move meanwhile.** Whoever has waited for this car comes after it as soon as it drives back, or drives on. From
  then on nothing says any more that they stand there. So the car keeps its line as long as that is free (`lineBeside`), and on
  its way back into its lane it minds everybody near it, and not only what stays (`crosses` in `lane.ts`). When somebody stands
  before it in the lane for the other direction and its own is free, it needs no press: one short go of a metre or two with
  its nose to the side gets it in there. Beside a row of cars that is not enough. They come after it, so it gets no farther
  than they do each time, is turned more and more, and ends on the pavement. So it does not get that near to the kerb there
  (`KERB` in `alone.ts`), and after one such go it drives straight back instead, onto its line past them (`Alone.goesHome`).
  It does so when nothing stands between it and that line right behind it (`Lane.opens`), and goes back as far as there is
  room.
- **Nobody is pushed out of the way.** In a place at the kerb a car waits for everybody who sits in the cars beside it,
  however long they have stood there (`Alone.sits`), but not for those who have parked before it. It looks back along the
  lane as well. In the first three seconds it also looks back between that and the kerb, and ahead along the kerb: somebody
  right behind it or before it may be leaving their place at the same moment (`meets` in `past.ts`). For half a turn from
  there it waits until nobody comes along either lane. And in a queue it touches nobody, however often somebody drives back
  and on there, unless it stands askew by more than 23 degrees (`ASKEW` in `alone.ts`). Then there may be no other way out.
- **Where there is no room, the car may touch things.** It would never get out otherwise. So it no longer brakes for them when
  it is `tight`, but goes no faster than 2 metres a second, and before somebody who sits in a car no faster than half a metre
  (`isSomebody` in `alone.ts`). That is only between two things that stay there, or when everything else has been of no use.
  Once the car has tried all that it can do by itself (`vain`), arrows and the stick steer.
- **The middle of the view is where no button is.** On a small phone, and with big buttons on every phone, one of them would
  lie on the crosshair. So `layout.ts` says where the middle is, and `View.center` moves the picture there. The camera looks
  the same way as before, so whatever aims with it needs to know nothing. On a phone held upright it goes up a little
  farther than that, so that your figure and your car stand above the buttons. Words that come and go lie above it. Where there
  is no room for that they lie on it, and never on a button, because they often say which one to press.
- **One press counts once, and none counts too early.** Who trembles, or cannot see well what happened, presses again. So a
  second press at the same place within half a second does nothing when the button says something else by then, such as Stop
  instead of Go (`again` in `touch.ts`). And whatever has just come under the thumb hears nothing for a third of a second: a
  list, a window, and the buttons of the game behind them (`tooEarly` in `web/src/app/pages.ts`).
- **A tap may tremble.** The view turns along once a finger is 12 points away from where it came down. It is a tap all the same
  if it never gets farther away than 40 points, ends within 28 and is over in 0.6 seconds. Of a hundred taps of the trembling
  thumb below, 82 to 98 count that way. With the 12 points alone it was 1 to 33. While somebody aims it is those 12 points
  again, because a small drag corrects the aim then.
- **What is out of reach is in the list as well.** `Layout.beyond` names what is more than 70 mm away from the joint of the
  thumb: the top of the screen, and some of the bigger buttons. The button **Actions** itself is nearer than that. Only the
  biggest phones, held sideways and with **Very large** buttons, have it 73 mm away.
- **Whatever goes on by itself ends** with every change of the situation: nobody walks on behind a window. A car brakes when a
  list or the menu opens, because nobody has another hand for the brake, and it rolls out when the page loses the focus.
  Whoever is at the wheel after that is still in the same place, so **Go** leads on past the same thing, and goes on with half
  a turn (`Alone.halt`). Where the car only drives while somebody pushes, what one push has begun ends when they let go.
  Everything begins anew (`Alone.clear`) only for somebody who is somewhere else now (out of the car, in another seat, fallen
  out of the Realm or in another one), or has something else in their hands (another way to move, the keys W, A, S and D, or
  two hands).

The numbers in these files come from a model. Four thumbs drive 870 metres round the blocks of Midtown, in the real
simulation and with this code: a usual one, a slower one, one that trembles and a weak one. They are programs that see late,
move late, shake, and never go straight to the side. The table says how many metres in a hundred they were more than 2.2
metres from the middle of their lane. The kerb is 4.6 metres from it.

| | Usual | Slower | Trembling | Weak |
| - | - | - | - | - |
| Stick | 0 | 0 | 0.2 | 0 |
| Stick, without help | 0 | 0 | 0.6 | 6.2 |
| Arrows | 0 | 0 | 0 | 2.9 |
| Arrows, with one press for each corner and nothing else | 0 | 0 | 0 | 0 |
| Arrows, without help, and at 7 instead of 9 metres a second | 0 | 0.7 | 0 | 1.9 |
| Tapping | 0 | 0 | 0 | 0 |

Then they do the same among 96 other cars, and look at none of them. Without help they touch one to five cars in each round,
and with arrows one round in 12 never ended. With help all of them get round, and in 48 rounds none of them touched a car.

One press to get past something was tried at 826 things somewhere in the lane, cars, boxes and walls, with room for a car on
that side. Each time the car got past without touching anything, and was back in its lane after five seconds. Among those 96
cars it was 417 of 419 times. In the other two it and one of them touched.

`thumbs.test.ts`, `past.test.ts`, `half-turn.test.ts`, `gives-way.test.ts` and `queue.test.ts` repeat a small part of this
with every change of the code. All of it only finds what surely does not work. How it feels, only people can tell.

### Weapons, a bag and doors

People have them only where the [rules](realm-files.md#weapons-to-practise-with) of the Realm say `"weapons": "practice"`, as
in the example Practice Range. Everywhere else none of their buttons are there, because a button that does nothing is worse
than none. Four parts work together:

| Where | What it does |
| ----- | ------------ |
| [mechanics.ts](../web/src/input/mechanics.ts) | All that the controls know: an object that says what is in your hands, in your bag and within reach, and answers what you ask of it. `Controls.mechanics` holds it |
| [armoury.ts](../web/src/practice/armoury.ts) | Decides like a Host, but for you alone: rounds, loading, the bag, the chest, the door. It knows nothing of the page, and the browser story `armoury` plays with it by itself |
| [visitor.ts](../web/src/practice/visitor.ts) | You, in such a Realm. Ties the armoury to the things there by their `id`, hides what you have taken, and fires |
| `web/src/game/arms` | What everybody sees and hears: the weapons, how a body holds them, the shot, its mark, the sounds |

The Host hears only what you hold and where your shots end (`hold` and `shot` in the [messages](#messages)). It tells the
others, and pushes a crate or a ball that was hit (`crates/core/src/weapons.rs`). So nobody can be hurt, and it does no harm
that each page counts its own rounds. A Realm in which people hit each other, or take things from each other, needs rules in
`crates/core` with messages of their own, because only the Host may decide that.

Two things are missing. A second ability of what you hold has its keys (B, D-pad Left and **Actions**), but nothing has one.
And a weapon on a car needs a situation of its own in `context.ts` and `actions.ts`, with keys and buttons that are no
pedals.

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
- A shader that is made while people play is a pause for them. So all that can still come is made ready before they see the
  Realm: other people, what they hold, their shots, and one of each piece that may be built (`prepare` in `app/view.ts`,
  `samples` in `game/session.ts`).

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
