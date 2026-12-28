---
name: change-looks
description: Changes what people see and hear in PeerRealms, from the light of each hour, sky, haze, weather and mountains to surfaces, shapes, small effects, sound, and how the buttons and words over the game look. Also finds out what makes it slow or choppy on a phone. Compares pictures and numbers from before and after. Use when it is too dark or too bright, when the evening, night, fog, hills or colours look wrong or fake, for wishes like fireflies, falling leaves, louder rain, the shape of a new thing to build, other text or colours on the screen, or when it lags, stutters or got slower. For the hour, weather or fog of a single Realm use make-realm, and for what a button does or where it is use change-controls.
---

# Change what people see and hear

A change here reaches every Realm, including those of other people. If somebody means only one Realm, change its file
instead (`sky.time`, `sky.fog`, `sky.weather`): [make-realm](../make-realm/SKILL.md). New 3D files and photos:
[add-models](../add-models/SKILL.md). What is solid and how things move: [change-rules](../change-rules/SKILL.md). Where
the code is: [folders](../../../CONTRIBUTING.md#where-things-are), and
[how a picture is drawn](../../../docs/architecture.md#drawing).

## The way to work

1. If the page does not run yet, start `npm run dev -- --no-open` in the background
   ([run-peerrealms](../run-peerrealms/SKILL.md)).
2. Before you change anything, take a sheet, one place several times in one picture, and look at it. For light and
   colours take these six hours:

   ```bash
   node tools/sheet.mjs http://localhost:15153/ meadow target/before.jpg phone "time=7" "time=12" "time=17" "time=17.9" "time=18.3" "time=22"
   ```

   Weather, character, level and resolution stay the same, so whatever differs comes from you. The comment at the top
   of [the script](../../../tools/sheet.mjs) lists the other words: weather, landscape, place and direction, how far away
   the camera is, level, WebGL 2, the buttons. A line with `ERROR` is something that broke on the page. If a browser is
   missing, ask the person before you [download it](../../../CONTRIBUTING.md#set-up).
3. Try values before you edit. All that follows `js:` runs in the page, so one sheet can compare several:
   `"time=17.9" "time=17.9 js: peerrealms.session.scenery.base.fill = 2" "time=17.9 js: peerrealms.session.scenery.base.fill = 3"`.
   `base` also has `sun`, `env` (light from the sky), `haze` and `exposure`. From `base` and the weather `follow()` sets
   the lights and `toneMappingExposure` anew for every picture, so changing those does nothing.
4. Change the code, take a second sheet with the same words and another name, and look at both, also at the hours you
   did not mean to change. Go through [the list](#a-good-picture). Something is off: back to 3.
5. Run `npm run check`, then follow [verify](../verify/SKILL.md). Show the person both sheets. Say so if the pictures of
   the README, in `docs/images`, no longer look like the game. Friends see the change only when the page is put online
   again ([host-realms](../host-realms/SKILL.md)), and only the person decides that.

## A good picture

Players asked for this: bright and easy to read, a distance they can believe, smooth on a phone. You can check that:

- The brightness `below` is the ground and what stands on it. Aim for more than 120 at noon, 75 at 7 and at 17, 50 at
  17.9 and 45 after dark (`meadow` and `city`, `phone`). `island` at night, with 28, is as dark as it may get: at 15 you
  only just see the ground, at 5 nothing.
- No hour gets darker than before, unless that was the wish, and at every hour you see your own figure.
- Far ridges are paler than near ones and take the colour of the sky behind them. In clear weather you can still make
  out the last one, and nowhere does the land end in a line.
- It holds at `?quality=low`, `medium` and `high`, and with `?quality=medium&webgl`.
- `meadow` at `medium` stays below [what phones can draw](../../../docs/architecture.md#drawing), with `0 new shaders`.
  Some other Realms are above it already: compare those with your first sheet.

## Where to change what

| Wish | Place in `web/src` | Good to know |
| ---- | ------------------ | ------------ |
| Light of an hour | `lights()` in `game/scenery.ts` | `fill` lifts the ground and what stands on it, but washes out long shadows. `base.exposure` lifts everything, the sky and the PeerGates too. The ground is equally bright at every level, so too dark on a phone is too dark everywhere. Haze and reflections take their colour from the sky by themselves. Lamps, windows and car lights grow with `night`, from 0.25 at 18 to 1 at 18.6 |
| Haze, the distance | `base.haze` and `thin` in `sky()`, same file; for each weather `kinds` in `game/weather.ts` | Compare `"fog=0.1" "fog=0.3" "fog=0.6" "weather=fog"` first: perhaps only that Realm has too little. Look at `"time=17.9 turn=38"` too, straight into the evening sun, where haze has to be as pale as the sky behind it |
| Hills past the edge | `beyond()` in `game/horizon.ts`, colours in `game/ground.ts` | The far land and the ground under your feet are one material: look at both |
| Rain, snow, wind | `game/weather.ts` | Everything else reads the shared numbers in `air`: wet and white ground, clouds, light, sound. Look at 22 too: flakes and drops have to stay lighter than the ground |
| What people hold, shots and their marks | `game/arms`: `models.ts`, `hold.ts` for the arms, `effects.ts` for flash, dust and marks | Look at them in `range`, from your own eyes and as somebody who stands beside you. A mark has to be seen on a target 90 m away |
| Sound | `app/sound.ts`, `WeatherSound` in `game/weather.ts`, `game/engine-sound.ts`, `game/arms/sounds.ts` | No files, only waves and noise. You cannot hear it, so compare `loudness` in the sheet, then ask the person to listen |

## An effect that repeats (fireflies, leaves, sparks)

1. Give it a file of its own in `web/src/game`, built like the drops in `weather.ts`: one `Mesh` with a `count`, where
   every copy finds its place in the shader from `instanceIndex` and `hash`, in a box that moves with the camera. Choose
   a smaller `count` for `medium` and `low`. What the wind carries moves with `air.blown`: `air.wind` times `time` would
   hurl it about whenever the weather changes.
2. Set `frustumCulled = false`. three.js does not know where the shader puts the copies and leaves out all of them as
   soon as the middle of the Realm is behind you.
3. Add it to `this.group` in the constructor of `Scenery`, for example only `if (this.night > 0.5)`. Its shape goes when
   somebody leaves. Pictures, render targets and the shape of an instanced mesh go only if `this.disposables` has them.
4. If it belongs to something that stands there, such as leaves to trees, it also has to know where. `Scenery` does not.
   `trim()` in `game/session.ts` runs when you arrive and after everything that is built or taken away, and hands
   `objects.things` to the grass: do the same there. The trees of a city are among them, those past the edge are in
   `scenery.forest`. If you paint a picture from them, do it only when one of yours has changed.
5. Take a sheet with all three levels, WebGL 2 and `turn=180`. It has to be in every picture, for one more call.
6. Add a Realm with its hour, weather and landscape to [leaving.test.ts](../../../tests/unit/game/leaving.test.ts): it
   only sees what its Realms contain. Run it: `npx vitest run --project unit tests/unit/game/leaving.test.ts`.

## Something new to build: how it looks

[Add a kind of object](../../../CONTRIBUTING.md#how-to) names every place. For the looks you also need to know:

- A shape is one unit in size with its middle at 0. With `base: true` in the palette it stands on 0 instead, and is 1
  high.
- `mergeGeometries` returns `null` unless all parts have the same attributes, and all or none have an index: boxes and
  cylinders go together, boxes and the lumps of rocks do not.
- Its colour goes into `defaults` in `materials.ts`. A flat thing also needs its kind in the list of `clear()` in
  `grass.ts`, or grass grows through it.
- Look at it before the core knows it:
  `"near tilt=-20 js: peerrealms.session.objects.add({ id: 'try', kind: 'table', pos: [1, 0.6, 3], size: [2.2, 0.8, 1.8] })"`.
  Once it is in the palette, `build.test.ts` fails with `undefined` until the core knows it too
  ([change-rules](../change-rules/SKILL.md)).

## Buttons and words over the game

What they look like is in `web/src/hud.css`, lists and windows in `web/src/windows.css`, and both share the colours at the
top of `web/src/style.css`. What stands on a button comes from `web/src/app/buttons.ts`, the lines about the Realm from
`web/src/app/hud.ts`. Where buttons are and what they do: [change-controls](../change-controls/SKILL.md).

- Short words on the button, the full sentence in `ariaLabel`, beginning with the same words. `showStatus` writes
  twice a second: never into `#log` or `#hint`, which screen readers read out at each change.
- What people wrote, a name as well as a text, gets a `<bdi>` of its own. After a Hebrew or Arabic name, a number would
  otherwise land on the wrong side of it.
- Look at it in `city`, the only example with a map, on `small` with
  `"hud" "hud name=WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW"`, then on `upright` and `phone`.
  `"hud js: document.getElementById('b-share').click()"` opens a window. The sheet prints what a screen reader finds.
- `npm run test:e2e -- phone` proves on eleven screens that no button covers another one and that all words fit, but in a
  Realm with a short name and without a map.

## It got slower

1. Take the sheet at `phone`, before and after, and repeat the first wish as the last one: what differs between these
   two is noise. For an older state, with nothing uncommitted: `git switch --detach <commit>`, and `git switch -` back.
2. Calls, triangles and the line `most` hardly vary (a few cars in `city`). They name the part that grew. A new pair of
   shape and surface costs two calls, one of them for its shadow, however many copies there are.
3. `new shaders` above 0 is a stutter while people play: the number of lights changed, or a new surface came. Something that
   comes only later has to be in the scene when `prepare` in `app/view.ts` makes the shaders, even if nobody sees it: `reveal`
   there and `samples` in `game/objects.ts` show how.
4. Only then `gpu` and `cpu`: on a busy computer they can double between two equal pictures. More `gpu` with the same
   triangles comes from the shader of a surface, more `cpu` from work that is done for every picture.
5. Do not judge by `fps`. The page holds it by drawing fewer pixels, so a slower picture first becomes a blurred one.
6. `GPU=fast` before the command takes the strong graphics card of a computer that has two: if that does not help, the
   processor is the limit. `SLOW=4` before `node tools/shot.mjs ...` makes the processor four times slower. In
   PowerShell: `$env:GPU = 'fast'; node ...`, and `$env:GPU = ''` afterwards.

## Traps

- **Day turns into night in one step**, at about 18.2, and back at 5.8 (`night > 0.5`), with other light, sky and haze
  on each side. A change on one side does not reach the other. Near lamps 18.3 is a little darker than 22, because they
  still grow.
- **Shapes and surfaces are made once and shared by all Realms you visit.** With the hour or landscape of one Realm
  built in, they are wrong in the next one.
- **three.js remembers in which scene it made what is shared**, and so would keep that Realm in memory for ever. `forget` in
  `app/view.ts` ends that after each journey. The story `journeys` counts the Realms that are left over.
- **Hiding a lamp, or a group with a lamp in it, makes all shaders anew.** Set its `intensity` to 0.
- **Only `high` has glow and soft corners.** Phones get `medium` or `low`: judge what shines at `medium`.
- **`meadow` and `city` have changing weather.** Two pictures of `tools/shot.mjs` differ by themselves after minutes.
- **Some graphics chips lose parts of letters that are painted on a canvas.** Use `lettering()` in `game/label.ts`, or
  `{ willReadFrequently: true }` as it does.
