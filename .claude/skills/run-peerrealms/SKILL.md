---
name: run-peerrealms
description: Starts the PeerRealms game on this computer and gives out the link, stops it without leaving anything behind, takes pictures of a Realm (as on a phone, from above, at night) with frame rate and errors, and plays in it from a small script, alone or as two people. Use when somebody wants to play, start, launch, open, try, see, show, screenshot, film, measure or stop the game or its page, asks what a Realm looks like, whether it is slow or shows errors, or when a port is taken or a server was left running. To let other people in, use host-realms. For checks before a commit, use verify.
---

# Run PeerRealms

Type all commands in the project folder. Ask before you install anything: Node.js, Rust, the browser for the pictures.

## Start

1. If there is no `node_modules` folder: `npm ci`. Rust is not needed to play.
2. Start the game in the background:

   ```bash
   npm start -- --no-open
   ```

3. Wait until its output says `On this computer:  http://localhost:15150/`, or until it ends and its last lines say why.
   With Rust on the computer the first start compiles for some minutes. Do not look for the word `error` meanwhile:
   names of packages contain it.
4. Give the person the link and the first steps: type a name, pick a Realm, walk with W A S D, click on the picture to
   look around with the mouse, get into a car with E. [Play and join](../../../README.md#play-and-join) has the rest.
5. Say that it runs until you stop it. To play without you they type `npm start` in this folder, and Ctrl+C ends it.
   The link works on this computer only. For friends and phones there is
   [host-realms](../host-realms/SKILL.md).

**The port is taken.** If the message says `PeerRealms is already running`, give the person the address in it, and do not
stop that game, because somebody may be in it. If another program has the port, the message names the next one that is free:
`npm start -- --no-open --port 15151`. Give out the address with that port. [All ports](../../../docs/server.md#ports).

**To try the controls, or to build without a trace.** `npm start -- --practice --no-open` plays on copies of the Realms and
throws them away at the end. It has two more: "Practice Ground", with a marked floor, a PeerGate, a low roof and cars, and
"Practice Street", where nobody else drives and three things stand in the way. It needs Rust.

**You are changing the code.** Stop `npm start`, use `npm run dev -- --no-open` and wait for `Ctrl+C stops.` Changes
show by themselves at http://localhost:15160/ (127.0.0.1 may not answer). http://localhost:15150/ keeps the last build. If
somebody else uses one of these two ports, add `--port 15180`: it moves both, the server to 15170.

## Stop

End the background task with the tool that started it, and check that the address no longer answers. PowerShell needs
more than 2 seconds for `localhost`. With a shorter limit a running game looks stopped.

Without such a tool, start `node cli/realms.mjs serve --no-open` (or `dev`) instead of npm, and end that one process. On
Windows other processes stand between npm and the game: when you end npm, the game lives on and keeps its port.

If one was left behind, look up which process has the port. It is `node cli/realms.mjs` or its child, a server whose
command line names the folder it belongs to. End `node cli/realms.mjs` by its process id, and the rest goes with it. Do
that only if you have started it: somebody may be playing on another copy. On Windows end the `node.exe`. A `cmd.exe`
has the same words: if you end only that one, the game goes on.

## Take a picture

```bash
node tools/shot.mjs "http://localhost:15150/#realm:snow" target/snow.png 6 phone
```

Look at the picture before you say anything about it. Git ignores `target/`, so pictures and scripts can stay there.

- After `realm:` comes the name of the file, not the title. `npm run realms -- list` shows both.
- It waits 6 seconds. Take more if the welcome text of the Realm is still in the picture.
- `phone` can also be `desktop`, or `webkit` for the browser of an iPhone.
- Something to press first, such as the menu: set the environment variable `EVAL` to
  `document.getElementById("b-menu").click()`. The page runs it just before the picture.
- It ends with an error if it did not get in (`never entered:` and why) or if something broke on the page (`PAGE` and
  what). Of the other lines at the end the one about `powerPreference` is harmless.

**At another hour, in other weather, from another place or from above.** This changes no file and leaves the welcome
text out. Each wish in quotes is one picture, and all of them come into one file:

```bash
node tools/sheet.mjs http://localhost:15150/ snow target/sheet.jpg phone "time=18" "time=18.5" "at=0,1,0 tilt=-40 zoom=60"
```

- `time=18` is sunset, or a grey day under clouds, and `time=18.5` night, with the lamps lit.
- From far away fog and snow hide much. Then add `fog=0 weather=clear`.
- Shadows, grass and lamp light are only drawn around the player. To see something far away, stand beside it:
  `"at=40,1,-60 turn=90"`. The comment at the top of [the script](../../../tools/sheet.mjs) explains all the words.

## Say how fast it is

Run the same command with 20 seconds, and twice, because other programs disturb it. The page draws fewer pixels until it
holds the frame rate, so 60 fps alone says little. Read these together:

- `size` is the width it draws, about 1290 for `phone` and 1440 for `desktop` if nothing was lowered. Where that does
  not help enough, `quality` goes down too.
- `calls` and `tris` hardly depend on the computer. Compare these before and after a change.
- `phone` has the screen of a phone, but the speed of this computer. Say so. `SLOW=4` slows the processor down, as an
  estimate. On a real phone the frame rate stands in the upper left corner.
- `gpu` is the card that drew it. A laptop with two takes the weaker one, unless you set `GPU=fast`, for scripts of your
  own as well. In PowerShell: `$env:GPU='fast'; node tools/shot.mjs ...; Remove-Item Env:GPU`.

## Play from a script

Save this as `target/car.mjs` and run `node target/car.mjs`:

```js
import { Player } from '../tests/e2e/player.mjs'

const site = 'http://localhost:15150/?quality=medium'
const ann = await Player.open(site, 'Ann', 'realm:stunts')
try {
  console.log('inside', await ann.arrives('Stunt Yard')) // the title here, the name of the file above
  let car = 0
  while (car < 6 && !(await ann.getsIn(car))) car++
  await ann.hold(['KeyW'], 2000)
  await ann.page.screenshot({ path: 'target/car.png' })
  console.log('seat', await ann.seat(), await ann.look(), ann.errors) // seat 0 is at the wheel, -1 is on foot
} finally {
  await ann.browser.close()
}
```

Two people at once, one waving to the other, with or without a central server:

```bash
node .claude/skills/run-peerrealms/scripts/wave.mjs http://localhost:15150/
```

Then look at `target/wave.png`. For anything else that needs two people, copy from [the script](scripts/wave.mjs).

[Player](../../../tests/e2e/player.mjs) also walks through PeerGates and talks. `ann.page` is the page in Playwright.

**A film.** Give `Player.open` a fourth argument, `{ viewport: size, recordVideo: { dir: 'target', size } }` with a `size`
such as `{ width: 1280, height: 720 }`, and `await cam.page.context().close()` before you close the browser.

- The best camera is one more player, `cam`. `await cam.films([4, 2, 9], [0, 1, 6])` shows the second place, seen from
  the first, without buttons and words. Before that, `cam.page.evaluate(() => { peerrealms.controls.zoom = 0 })` takes
  the camera person out of the picture.
- To choose a character, open the page without a Realm: `Player.open(site, 'Ann')`. Then
  `ann.page.evaluate(() => { localStorage.look = 'Male_Adult_17' })` and `ann.goes(site, 'realm:stunts')`.
- For another hour or other weather, copy the Realm file into a new folder, change its `sky` there, and open that folder
  on a second port. This needs the server that `npm start` builds with Rust:
  `target/release/peerrealms-server --bind 127.0.0.1 --port 15151 --realms target/night --web web/dist`

## Traps

- **Failures are quiet in a script.** `arrives` answers false after 45 seconds and `getsIn` after 5 seconds of walking,
  so print and read both. What went wrong on her page is in `ann.errors`.
- **The game remembers.** A car stays where a script left it until nobody has been near it for a minute. So the script
  above tries one after the other. Start the game again to have everything back in its place.
- **Alone in the same Realm.** Without a central server (`npm start` says so) two browsers that both open `realm:meadow`
  are in two separate Realms. The second one needs the address of the first, as in `wave.mjs`.
- **Building changes files.** With a central server, what a player builds is saved in `realms/`. Look at `git status`
  before and after. Take back only a file that was unchanged before, by its name: `git restore realms/meadow.json`.
- **`npm ci` while the game runs** fails halfway with EPERM on Windows and leaves half of the packages. Stop the game,
  then run it again.
