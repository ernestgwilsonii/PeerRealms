---
name: make-realm
description: Creates, changes and checks Realm files, which hold the 3D worlds of PeerRealms, such as landscapes, villages, houses, race tracks, obstacle courses, shooting ranges, cities and the PeerGates (portals) between them. Use when somebody describes a world, map, level or place they want, wants to add, move or remove something in one, wants another hour, weather, light or ground there, wants to decide who may build in it or how many people fit, wants a portal, or says that something floats, is buried, is in the way or cannot be reached. Not for finding 3D models (add-models) or for changing how every Realm looks (change-looks).
---

# Make a Realm

Read [docs/realm-files.md](../../../docs/realm-files.md) first: it has every field, kind, limit and direction. Here is
the rest: the order of work, what plays and looks well, and what goes wrong without a word.

## In this order

1. **Say in three sentences what you will build**: what people see as they arrive, what there is to do, where the
   PeerGates lead. Decide matters of taste yourself: it is easier for people to say what to change in a picture.
2. **Write the right file.**
   - A Realm that exists may come from a script: `realms/my-realm.mjs` beside it, or `tools/make-realms.mjs` for the
     examples of the project. Then change the script and run it, or its next run undoes your work. First look whether
     the file holds more than the script makes: `git diff --stat realms` names examples that somebody has changed. Copy
     those to new names before you run `tools/make-realms.mjs`, because it writes all of them anew and keeps nothing.
   - One that is not in `realms` may be [kept in a browser](../../../README.md#from-a-browser-tab). Ask for its file.
   - A new one of up to about 20 objects: `npm run realms -- new "My Realm" --biome snow`, then edit the JSON.
   - A larger one: write a script. Copy [scripts/starter.mjs](scripts/starter.mjs), a small village with houses to walk
     into, and change it. `on` finds the ground on hills, `at` turns a building with all its parts, `house` makes one.
     Keep the script in `realms`: the game ignores it. It writes the `.json` of the same name anew and keeps only what
     people have built inside the game. So take a name that no file in `realms` has yet.

     ```bash
     cp .claude/skills/make-realm/scripts/starter.mjs realms/my-realm.mjs
     node realms/my-realm.mjs
     ```

3. **Check it** until it says `fine`. It lists what the game changes, leaves out or buries in silence: a plate 0.03
   thick, for example, becomes a block 2 high.

   ```bash
   npm run realms -- check my-realm
   ```

4. **Walk through it** with [scripts/walk.mjs](scripts/walk.mjs): into every house, along every way, to every PeerGate.
   It plays by the rules of the game and needs no browser. It goes in straight lines from `x,z` to `x,z`, so name each
   corner. `STUCK` names the object in the way. `feet at` is the height of the ground, for what you place by hand.

   ```bash
   node .claude/skills/make-realm/scripts/walk.mjs my-realm 3,3 0,-12 0,-18
   node .claude/skills/make-realm/scripts/walk.mjs my-realm drive -8,-12 -14,-30
   ```

5. **Look at it.** Start the game ([run-peerrealms](../run-peerrealms/SKILL.md)) and give the person the address now, so
   that they can watch. Take pictures of the arrival, each main way, one room, and all of it from above. Each wish in
   quotes is one of them:

   ```bash
   node tools/sheet.mjs http://localhost:15150/ my-realm target/looks.jpg phone " " "at=12,1,-20 turn=90" "at=0,100,-6 tilt=-40 zoom=60"
   ```

   `at=x,y,z` puts you on whatever lies below that point: `y` 100 is the ground outside, 1 the floor of a house.
   `turn=0` looks to -z, 90 to -x, 180 back. `tilt=-40` with a `zoom` of 60 to 200 looks from above. One wish alone
   gives a larger picture. Look for tree crowns and walls in front of the camera, dark places, holes, and a bare edge.
6. **Put it right and go back to 3.** Two or three rounds are normal.
7. **Hand it over**: the address, what there is to do, and what you left running. Ask before you commit or push it, or
   let others in ([host-realms](../host-realms/SKILL.md)).

## What makes it good

- **The whole idea is in view on arrival.** People look to -z. Put the largest thing 12 to 25 m ahead, start a way at
  their feet, and put a PeerGate 14 to 22 m away where they see it. Leave 2.5 m around them empty, and 9 m behind them:
  the way back to where they came from appears there.
- **Something to do**: orbs to collect, crates to push, a ball and two goals, a car, a `bounce` below a roof. People
  walk 5 m a second and run 9. Show the way with things, not words: lamps, kerbs in two colours, arrows of `box`es.
- **Weapons, only where somebody asks for them**: `"weapons": "practice"` in `rules`, and things whose `id`
  [has a meaning](../../../docs/realm-files.md#weapons-to-practise-with). `targets` and the functions after it in
  `tools/make-realms.mjs` make the example, `range`. Every target can be seen from where people arrive, and there is
  something to knock down at 8 to 12 m.
- **Hills hide the edge.** Let `flat` reach a little beyond all you build, and make `height` 15 to 25. The hills are that
  high from `flat` x 1.6 + 12 m on, so `size` must be well over twice that. Then put trees on them.
- **An `island` needs room.** It sinks from `size` x 0.24 on, and with `water` 0 its shore is at about `size` x 0.29. So
  make `size` more than four times as far as you build. It has no bays: build a harbour out into the sea.
- **Bright and easy to read, with a distance to believe in**: people asked for that. Start with `fog` 0.12 to 0.3.

## Measures that work

| What          | In metres                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Door          | 1.6 wide, 2.3 high. Nobody gets through 0.7                                                          |
| House         | 7 x 8, walls 2.9 high and 0.3 thick, floor 0.2 high. 4.6 x 5 works. Nobody can enter a `building`    |
| Stairs        | Steps 0.2 high and 0.4 deep, or a `ramp`. Up to 0.5 high nobody has to jump                          |
| Ways          | 2.5 to 3 wide for people, 14 for cars and races. 0.1 high                                            |
| Jumps         | Over 2.5 is easy, 3.5 is the most from a walk, 7 from a run. Up onto 1.3. A `bounce` throws you 6 up |
| Cars          | Get over kerbs of 0.35 and up slopes of 40 degrees. Park them side by side, 3.8 apart                |
| Jump for cars | 30 of straight road, a ramp 6.5 wide, 1.8 high and 9 long, a gap of 4.5, the same ramp turned round  |
| Targets       | 2.6 wide at 12, 3 at 35, 5.4 at 90, or nobody sees them on a phone                                   |
| Knocked down  | Crates of 0.32, 0.1 apart, on a board 0.36 deep. From 0.36 on, a shot hardly moves the lower ones    |
| Trees         | 6 to 11 high, half as wide, 0.15 deep in the ground. 6 from ways: the camera is 5.5 behind you       |
| Lamps         | 10 to 14 apart                                                                                       |

## Light

- **By day the sun is ahead of people who arrive**, except early. At 7.5 it lights the fronts they see, at noon all is
  bright, at 17 the fronts are in the shade.
- **Evening with lit windows**: 17.9 with clear weather has a pink sky, 18.1 with rain or snow a grey one. At 18.3 it is
  night at once.
- At night only the nearest lamps light things up, 2 on a weak phone and 8 on a computer. The others just shine. Help
  with windows and signs of `glow`.
- `snow` as weather hides the mountains, `clear` over snowy ground shows them. `changing` makes two pictures of the same
  place differ, so choose it last.

## Cost

One of each in triangles, at medium quality: `box` 12, `lamp` 300, `crate` 500, `tree` 1,500, `sphere` 2,300, PeerGate
3,200, sedan 23,000, sports car 55,000. A `sign` costs two draw calls, a PeerGate five. So hundreds of boxes and 150
trees are fine, but make strings of lights from small `box`es of `glow`, not from spheres. Below each picture of step 5
the command prints calls and triangles, and which part costs most. Compare them with the
[limits for phones](../../../CONTRIBUTING.md#things-to-keep-in-mind), and with the examples: grass alone takes 144,000,
and all of `island` 343,000.

## Traps

- **Two surfaces in one plane flicker.** Let one stand out by 1 cm, also where the pieces of a road overlap.
- **A window** is a pane of `glow` through the whole wall. On the outside alone it leaves the room dark.
- **A `sphere` is solid inside**, so nobody can walk into a dome. A flat one on posts makes a roof: people walk under it
  and can stand on it.
- **Photo-scanned materials multiply with `color`.** Give them light greys: `pavement` #d9d2c8, `asphalt` #b9b2aa.
  Strong colours are for `plaster` and `wood`. Grey `stone` cannot be seen on snow.
- **Water never freezes.** Ice is one wide `box` of `metal`, 0.5 thick and light blue, sunk into a hollow between the
  hills, which then draw its shore.
- **Rocks in deep water** hang in the air for the check. Put a wide `cylinder` of `stone` under them, its top just below
  their feet.
- **A small town at once**: biome `city` with `"city": { "blocks": 3, "height": 14, "cars": 14, "people": 60 }`. Its
  middle block, 62 m wide, stays free for you. The pavement there is at 0.15, so stand things on that.
