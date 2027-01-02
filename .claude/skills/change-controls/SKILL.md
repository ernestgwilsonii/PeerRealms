---
name: change-controls
description: Changes how people play PeerRealms with their thumbs, with a single hand or thumb, with keyboard and mouse, or with a gamepad such as an Xbox controller. Covers keys and buttons, their names and places on the screen, the stick, looking around, driving with one thumb, the settings, the list of actions and the hints, and how to try all of that, also on a real phone. Use when a key or button should do something else or something new, when a thumb does not reach or hit a button, when buttons cover each other or the iPhone's edge, when walking, looking, driving or firing sticks, drifts, jumps or fires twice, when a gamepad is not recognised, or when somebody asks which key does what, for the left hand, for playing with one hand or limited mobility, or for bigger buttons. For how fast people walk or how a car brakes use change-rules.
---

# Change the controls

How they work inside: [Controls](../../../docs/architecture.md#controls). What players read:
[controls.md](../../../docs/controls.md). Which devices have been tried: [device-tests.md](../../../docs/device-tests.md).
Read the first one before you change anything. If somebody only wants something else for themselves, the game does that
already: **Menu**, then **Left-handed**, **One hand** or **Controller**, and other keys, bigger buttons and all the rest in
the [settings](../../../docs/controls.md#settings).

## Where to change what

Everything is in `web/src/input`, unless the table says otherwise.

| Wish | Place | Good to know |
| ---- | ----- | ------------ |
| Another usual key, gamepad button or name | The entry in `actions.ts` | Help, settings, hints and list follow. Whoever has chosen a key themselves keeps it |
| Something new to do | [Something new to do](../../../docs/architecture.md#something-new-to-do) | It needs a way for thumbs, keys and gamepad. The list "Actions" is enough |
| When a button shows, and what it says | `buttonsFor` and `placesFor` in `web/src/app/buttons.ts` | What is not there now shows no button. Its place stays empty |
| Where buttons are, and how big | `above` and `around` in `layout.ts`. For one hand the pictures in `grid.ts` | Measured from the corner of a thumb, so the other side follows. At least 48 points, 8 apart. For one hand usually 56, 12 apart, and never below 48. What its thumb does not reach (`beyond`) is in the list "Actions" too, so that button itself has to be near |
| How far the view turns, dead zones, the sprint at the rim | `look.ts`, `axes.ts` | What is dragged is a way, a stick is a speed. Never multiply a way by time |
| How evenly the view follows a finger | `glide.ts` | It shows the finger 16 to 40 ms late, because the glass and the screen do not keep the same time, and learns from the steps how late it has to be. The sum stays the same |
| What a finger may do | `touch.ts`, `fingers.ts` | A finger keeps its role until it is lifted. Only one hand may slide from one side arrow onto the other |
| Which gamepads are known, and the names on their buttons | `gamepad.ts`, `names.ts` | For one that the browser does not know, players say themselves what is where: `web/src/app/capture.ts` |
| How a single hand walks and turns | `stride.ts` | One stick, or arrows. Whatever would have to be held goes on by itself instead |
| How a car drives with one thumb | `cruise.ts`: speed. `lane.ts`: keeps to its lane, brakes in time. `past.ts`: gets past something. `guide.ts`: taps on a place, and turning at crossings. `alone.ts`: what a press of an arrow, a push of the stick or a tap means there | The numbers were measured with four model thumbs, a slow one, a trembling one and a weak one among them. `thumbs.test.ts` lets them drive round a block, and `past.test.ts` past parked cars and walls. `half-turn.test.ts`, `gives-way.test.ts` and `queue.test.ts` have the places with other people in them, or with little room |
| What is in the way of a car, and what the player reads then | `web/src/game/road.ts` asks the simulation, `WAYS` and `wayOut` in `web/src/app/play.ts` have the words | A car that waits at a red light goes by itself, a house does not, nor does a car that waits for yours. Say which, and how to get away, for each way to play |
| What the buttons on half a gamepad do | `halves.ts` | The same places on both halves. Nothing has to be pressed together |
| The questions on the start page and in the menu | `web/src/app/hands.ts` | Two hands are what everybody has until they choose |
| Pages with **More** instead of scrolling | `web/src/app/pages.ts` | Every list and window for one hand goes through it. What the edge would cut off comes on the next page |
| A new setting | `settings.ts` with its usual value and its check, then a line in `web/src/app/controls-window.ts` | It is read from a browser that may hold anything, so check it |
| Weapons, a lamp, doors, a bag | [Weapons, a bag and doors](../../../docs/architecture.md#weapons-a-bag-and-doors) | Only Practice Range has them (`#realm:range`), and they hurt nobody |

## The way to work

1. **Say it for everybody.** What does a player do after the change with thumbs, with keys and with a gamepad? And
   somebody who has one hand for all of it: with a stick, with arrows, by tapping a place, or with half a gamepad? For them
   nothing may take two fingers at once, a long press or a double tap, and all that they do must fit under one thumb. If
   the person named only one way, choose the others yourself and tell them.
2. **See it as it is.** `npm start -- --practice --no-open` in the background gives a game with two more Realms: "Practice
   Ground" has a marked floor, a PeerGate, a low roof and cars, and in "Practice Street" nobody else drives and three things
   stand in the way of a car. For weapons, a door and a bag go to "Practice Range". Nothing that is built there is kept. It
   needs Rust. Add `?debug` before the `#` to see areas, fingers and what the simulation is told.
3. **Write the test first**, in the file in `tests/unit/input` or `tests/unit/app` with the name of the source. `open()`,
   `press()`, `finger()`, `thumb()`, `pad()` and `step()` in [setup.ts](../../../tests/unit/input/setup.ts) play a whole
   screen. For a button that covers another one add the size of that screen to `screens` in
   [layout.test.ts](../../../tests/unit/input/layout.test.ts) and [layout.mjs](../../../tests/e2e/layout.mjs).
4. **Change it**, and run `npx vitest run --project unit tests/unit/input tests/unit/app tests/unit/docs`. A new or changed
   entry in `actions.ts` turns the tables in controls.md red. Correct them by hand: they are there to be read.
5. **Play it in a browser:**

   | You changed | Stories |
   | ----------- | ------- |
   | Fingers, the stick, looking around | `thumbs one-thumb phone rates` |
   | Buttons, their places, words on them | `phone one-thumb settings armoury`, with `PICTURES=target`, and look at the pictures |
   | Playing with one hand | `one-thumb one-lap in-the-way one-stick one-arrows one-tap left-half right-half` |
   | Keys, mouse | `desk no-mouse only-keys own-keys` |
   | Gamepads | `gamepad phone-pad only-gamepad left-half right-half` |
   | Something in the settings | `options settings own-keys` |
   | `actions.ts`, or a list | `only-thumbs only-keys only-gamepad`, and for one hand `one-stick one-arrows one-tap left-half right-half`: they do all that is in it, and name what they cannot reach |
   | Weapons, and what people see of them | `range armoury` |
   | Cars and seats | `cars seats held phone` |
   | What is held when something changes: windows, PeerGates, turning the phone, getting into a car | `long settings held` |

   `npm run test:e2e -- thumbs phone rates` plays three of them. `CHANNEL=chrome` or `CHANNEL=msedge` in front takes the
   browser that is installed. `ENGINE=webkit` takes Safari's relative, for `taps no-mouse only-keys own-keys gamepad cars`,
   and for one hand `one-arrows one-tap one-lap in-the-way left-half right-half phone-pad`, which need nothing but taps.
   In PowerShell: `$env:ENGINE='webkit'; npm run test:e2e -- taps`.
6. **Finish** with [verify](../verify/SKILL.md). Put a new key or button into controls.md and the
   [short table](../../../README.md#play-and-join) of the README, if it is one of those that everybody needs.
7. **Say what nobody has tried.** A program is no thumb. In [device-tests.md](../../../docs/device-tests.md) set every line
   of a real device that your change concerns back to Untested, and ask the person whether they can try it.

## On a real phone

Ask the person first, because it lets everybody in their Wi-Fi in: `npm start -- --lan --practice`. They scan the code and go
through [the list](../../../docs/device-tests.md#try-your-own-device). Without https the browser draws with WebGL 2 and does
not keep the screen on. Gamepads work there as well: Chrome, Edge and Safari show them to such a page.

If something is wrong only there, ask for a screenshot with **Show what the controls are doing**, under **Comfort** in the
settings. Compare three things in it: what came in (fingers and their roles), what became of it (axes, actions) and what
the simulation was told. The first that is wrong names the file: `touch.ts` or `viewport.ts`, `intents.ts`, `controls.ts`.

To know how long a touch takes to show, before and after:
`node .claude/skills/change-controls/scripts/response.mjs` ([script](scripts/response.mjs)).

## Traps

- **A second finger gets no `click`.** While one thumb holds the stick, browsers send a click for no other finger. In the
  first version no button but Jump worked while somebody walked. Give a button `data-do` and an action, and never a
  listener for `click`.
- **Safari zooms into a text field with letters under 16 points, and stays there.** Everything is then beside the finger.
- **Every system has letters of its own**, and those of an iPhone are wider than those of Windows. A word that just fits
  here is cut off there. `fit` in `overlay.ts` makes the letters of a button smaller before they touch the rim, and the
  stories `phone`, `one-thumb` and `armoury` try every screen with wider letters.
- **An iPhone tells its new size late after it was turned**, up to two seconds. `viewport.ts` asks several times. Read sizes
  from `controls.viewport.stage`, never from `innerWidth`.
- **The lower edge and the corners belong to the phone.** What is covered comes from `env(safe-area-inset-...)`. Sideways it
  differs from side to side, so try both ways round.
- **A key held while a window opens** must not do anything behind it, and nothing when the window closes. Everything held is
  let go of when `context` changes, except between walking and building. What is still down has to be pressed again.
- **The answer about a seat takes its time**, a quarter of a second from far away. Until it is there, the page plays on foot
  or in the old seat, and what is held is still sent. Leaving that out is up to the Host
  ([why](../../../docs/architecture.md#messages)). A new button of the simulation needs its bit in `Input::held` in
  `sim.rs`, or it works in the car at once. Story `held` plays all of this with a slow connection.
- **A slow page hears of many mouse movements in one go.** `mouse.ts` takes them apart, because a single one of more than 600
  points is a mistake of the browser and does not count. Without https browsers do not tell the parts.
- **A gamepad counts only once it was seen at rest.** In a test plug it in, wait, and push then. Browsers show it to a page
  only after a button was pressed there.
- **Keys are places.** Compare `code`, never `key`: `KeyW` is Z on a French keyboard. `keyName` in `names.ts` says what is
  printed on it.
- **Playwright's WebKit knows one finger, and it only taps.** That a story passes there says nothing about two thumbs, or
  about a stick, on an iPhone.
  `document.hidden` never becomes true in a browser without a window, so the tests make that event up.
- **Who has one hand presses again, and later than you think.** The same place says Go now and Stop a moment later. A
  second press at the same place within half a second does nothing when the button says something else by then (`again` in
  `touch.ts`), and whatever has just come under the thumb hears nothing for a third of a second (`tooEarly` in
  `web/src/app/pages.ts`): a list, a window, and the buttons of the game once these have closed. A test has to wait as well:
  `chooses` and `back` in [one-hand.mjs](../../../tests/e2e/one-hand.mjs) do.
- **With one hand, the middle of the view is not that of the screen.** It moves to where no button lies on the crosshair. Take
  it from `controls.layout.middle`, never half of the width or the height. The camera knows it already, so `project` and
  `unproject` are right.
- **What goes on by itself has to end by itself.** Walking on and a car's speed end with a list, a window, a PeerGate, a
  turned phone, another app and a gamepad that is gone. Whoever adds something like it puts its end into `halt` in
  `alone.ts`. What may still be true after a list, such as on which side the car gets past something, ends in `clear`.
- **A car that has stopped by itself has to say why.** Otherwise it looks broken. `Cruise` knows whether it waits (`waits`),
  whether that will ever end (`halts`, `stuck`) and whether it has pushed in vain (`blocked`).
- **Whatever a car does by itself, somebody presses something in the middle of it.** Nearly all faults of driving with one thumb
  were found there. So try each new thing with the same press once more, the other side, Stop and Go, Back and Go, a list, the
  handbrake, and a thumb that trembles on the stick (`rests` in [street.ts](../../../tests/helpers/street.ts)), early
  and late, with little room, and in a Realm without streets. It has to go on, or say why not.
- **The loop has only one `ride`,** and fills it anew for each step. Keep its numbers, never the object.
- **A stopwatch lies on a busy computer.** Measure speeds in steps of the simulation, as `pace()` in
  [player.mjs](../../../tests/e2e/player.mjs) does.
