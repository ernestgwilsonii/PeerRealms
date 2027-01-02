# Which devices the controls have been tried on

**On a real phone these controls have been played twice so far**, on [an iPhone held upright](#on-an-iphone), and never yet
with one hand or with a controller. All the rest of this page, as of 2 January 2027, was found by programs that play in
real browsers on one computer with Windows 11. They notice a button that does nothing, a finger that sticks, or a press that
counts twice. They cannot tell whether a thumb reaches a button, what an iPhone does with a finger near its edge, or how it
feels. The two play tests on a phone found seven things that thousands of these checks had not.

If you have a phone, a quarter of an hour of yours is worth more than all of them:
[Try your own device](#try-your-own-device).

**[Real devices](#real-devices)** · **[On an iPhone](#on-an-iphone)** · **[Played by programs](#played-by-programs)** ·
**[Try your own device](#try-your-own-device)** · **[Numbers](#numbers)** · **[Repeat it](#repeat-it)**

In the tables **Pass** and **Fail** are results, **Untested** can be tried and nobody has, and **Unavailable** means that
there was no such device or browser to try it on.

## Real devices

There is one client, the web page. Nobody has made an app for iOS, Android or a desktop.

| Device | Result | Why, and what is known |
| ------ | ------ | ---------------------- |
| An iPhone held upright, with two hands | Played twice | [What came of it](#on-an-iphone) |
| Any phone with one hand | Untested | Made after the second play test. Programs play it with a single finger, and [models of four thumbs](architecture.md#with-one-hand) drive round a block |
| An Xbox controller paired with an iPhone | Untested | Programs play with one that they make up, on the screen of a phone. How to pair it comes from the pages of Apple and Microsoft |
| iPhone 17 Pro Max, all six ways to hold it, in Safari and from the Home Screen | Untested | The first thing to do. Until then the controls are not finished |
| A smaller iPhone | Untested | The same |
| Android phone | Unavailable | Programs play on its sizes, in the browser engine that Chrome has there too |
| iPad, Android tablet, a computer with keys and a touch screen | Unavailable | Programs change between fingers, keys and gamepad while they play |
| Windows, by hand | Untested | Programs play in Chrome and Edge |
| macOS with Safari, Chrome or Firefox | Unavailable | Unit tests run on macOS for every change. Programs play in [Safari's relative](#in-safaris-relative), but on Windows |
| Linux with a browser | Unavailable | The same |
| Firefox | Unavailable | It was not on the computer. The page uses nothing that Firefox lacks, but nobody has looked |
| Gamepads of Xbox, PlayStation, Nintendo and others | Unavailable | Programs play with a gamepad that they make up, once with the usual numbers of its buttons and once with strange ones |

An iPhone 17 Pro Max has 440 x 956 points. From the Home Screen the game gets all of them, and the phone covers 62 at the
top and 34 at the bottom. In a tab of Safari about 440 x 796 are left. These numbers come from published lists and not from
a measurement of ours. The programs play on these sizes and on smaller ones, down to 320 x 568, upright and sideways.

## On an iPhone

On 28 December 2026 these controls were played on a real phone for the first time: an iPhone held upright, with the server
on a computer in the same Wi-Fi. The places of the stick and the buttons were good for a right-handed person. Six things
were not.

| What was wrong | What it is like now |
| -------------- | ------------------- |
| Whoever fired saw no weapon in their hands, nothing fly, and no mark where it hit | Everybody sees all of it, and hears it: in the Realm Practice Range |
| Building had no way out but another weapon | **Done** ends it, the bright button beside **Actions** |
| Nobody would find how to swap the sides for a left-handed person | **Left-handed** is in the menu |
| The view stuttered now and then when a thumb went from the stick to looking around | What people see for the first time is prepared before they come in, and a drag is spread evenly over the pictures |
| **Duck** was the wrong word | It is **Crouch** |
| Whoever waved while they crouched did not wave | Every gesture works then, and programs now do all there is while they crouch |

The version with these changes was played on the same day, and was much better for somebody who plays with two hands. But it
took both of them: nobody could drive a car with a single thumb. That is what [With one hand](controls.md#with-one-hand) is for.
No real hand has tried that yet, and people with one hand or with limited mobility will know best what is still wrong with it.

## Played by programs

Each line is one of the exercises, T01 to T16, that these controls were made for. The browsers were the Chromium 161 of
Playwright 1.66, Google Chrome 159 and Microsoft Edge 159, on Windows 11. A phone is played by the same browsers with a
phone's screen and up to three fingers. The last column names the stories, which are in `tests/e2e/stories`.

| | Exercise | Phone | Keys and mouse | Gamepad | Story |
| - | -------- | ----- | -------------- | ------- | ----- |
| T01 | Walk sideways, turn, and walk round a PeerGate while looking up and down | Pass, held in six ways | Pass | Pass | `thumbs`, `desk`, `gamepad` |
| T02 | Walk first or look first, and lift either thumb | Pass, held in six ways | | | `thumbs` |
| T03 | Begin at any edge, push to the rim, at an angle, back, let go | Pass | | Pass | `phone`, `gamepad` |
| T04 | Jump and crouch while walking, stand up under a low roof | Pass | Pass, without the roof | Pass, without the roof | `phone`, `desk`, `gamepad` |
| T05 | Aim with the thumb that fires, look around across Fire, lose the trigger | Pass ¹ | | | `armoury` |
| T06 | Single shots, a rifle, reload, another weapon with the trigger held, empty | Pass ¹ | Pass ¹ | Pass ¹ | `armoury`, `only-keys`, `only-gamepad` |
| T07 | A door, two things in one place, another target while you press | Pass ¹ | Pass ¹ | Pass ¹ | `armoury`, `only-keys`, `only-gamepad` |
| T08 | Turn the phone in the middle of it, swap sides, another app, the keyboard | Pass, with made-up events | | | `settings`, `long` |
| T09 | The bag while walking and firing: scroll, use, split, drop | Pass ¹ | Pass ¹ | Pass ¹ | `armoury`, `only-keys`, `only-gamepad` |
| T10 | Get into a car with something held down, drive, look, brake, reverse, change seats, get out, also where there is no room | Pass | Pass, without walls | Pass, without walls | `phone`, `held`, `cars`, `seats`, `only-keys`, `only-gamepad` |
| T11 | Lose the mouse, do without it, chat, scroll the bag | | Pass ¹ | | `desk`, `no-mouse`, `armoury` |
| T12 | Unplug the gamepad while walking, driving and firing, go on with a thumb, windows | | | Pass ¹ | `gamepad`, `armoury` |
| T13 | Own places for buttons, load the page again, another size, PeerGates again and again | Pass | | | `settings`, `long` |
| T14 | Two people want one seat or one thing, a request comes twice, somebody drops out | Pass ¹, together with a computer | Pass ¹, together with a phone | | `seats`, `armoury` |
| T15 | The same at 30, 60 and 120 pictures a second | Pass | Pass | Pass | `rates` |
| T16 | All there is, with one of them alone, standing and crouched | Pass, 57 actions | Pass, 67 actions | Pass, 57 actions | `only-thumbs`, `only-keys`, `only-gamepad` |
| | The same [with one hand](controls.md#with-one-hand): a single finger, or half of a controller | Pass, 59 actions with the stick, 59 with arrows, 56 with taps | | Pass, 59 actions with each half | `one-stick`, `one-arrows`, `one-tap`, `left-half`, `right-half` |
| | One hand is chosen on the start page. Everything fits on eleven screens. On a phone held upright, with buttons of the usual size, all of it lies within 70 mm of where the thumb begins, except the map and what is also under **Actions**: **Menu**, **Crouch** and what you carry. Whatever goes on by itself ends with Stop, a list, the menu, another app or a turn of the phone | Pass, in all three ways and with both hands | | | `one-thumb` |
| | One thumb drives round a block of a city with traffic, and stays in its lane | Pass, one corner in each of the three ways | | | `one-lap` |
| | In the way stand a car in which somebody sits and does not drive on, a wall and a box. Your car stops before each, the page says how to go on, and one push, one press or one tap gets it past and back into its lane | Pass, one of them in each of the three ways | | | `in-the-way` |
| | A controller is paired with a phone: the start page says how, nothing lies on the picture while it is used, a touch brings the buttons back, and so does an empty battery | Pass | | Pass | `phone-pad` |
| | In Practice Range: a weapon in the hands, the shot, its mark, and what others see of it. Targets, crates, a lamp, a key, a chest, a hatch, a barrel | Pass | Pass, as the one who looks on | | `range` |
| | The other options: a stick that stays in its place, a Sprint button, Crouch and Sprint in both ways, looking faster or the other way up, contrast, calm camera, another key or button, and all that after loading the page again | Pass | Pass | Pass, another button and a slider | `options`, `own-keys`, `gamepad` |

¹ With weapons, a door and a bag that the test itself puts into a Realm without any, so that it can empty a rifle or take
something away ([how](architecture.md#weapons-a-bag-and-doors)).

An empty field is something that has no meaning there, such as a second thumb on a keyboard. About 2,800 unit tests of the
controls, and 1,600 of the page around them, try what hardly ever happens: fingers in any order, a press and a release
between two steps, an end that the browser never tells about.

### In Safari's relative

Playwright has a WebKit of its own, version 27.2 here, the engine that Safari is made of. It knows only one finger at a time,
which can tap but not drag, and never gives the mouse to a page. Everything that is possible there passes as well: single
taps (`taps`), one hand with arrows or by tapping places (`one-arrows`, `one-tap`, `one-lap`, `in-the-way`), one hand on a
controller (`left-half`, `right-half`), a phone with a controller (`phone-pad`), keys and dragging without the mouse
(`no-mouse`, `only-keys`, `own-keys`), a gamepad (`gamepad`, `only-gamepad`), and cars, PeerGates, the central server and the
city (`cars`, `journeys`, `central-server`, `city`). That is a good sign for a Mac. About a stick on the glass, or two thumbs,
it says nothing.

## Try your own device

You need a computer with the project and [Rust](https://rustup.rs), and a phone in the same Wi-Fi.

1. On the computer, type `npm start -- --lan --practice`. It shows a square code. The firewall may ask whether other
   devices may reach the program.
2. Point the camera of the phone at the code and open the page. Type a name and choose **Practice Ground**.
3. Go through the list below, and hold the phone in all six ways: upright, sideways with the camera on the left, and
   sideways with the camera on the right, each with the stick on the left and on the right. **Left-handed** and
   **Right-handed** in the menu change the stick.
4. Do it once in the browser and once from the Home Screen. In Safari that is **Share**, then **Add to Home Screen**.

What you build there is thrown away, so nothing can go wrong. This page comes without https. Browsers then draw with
WebGL 2 instead of WebGPU, and do not keep the screen on while you play with a gamepad. To try these two, use the
[public page](https://ernestgwilsonii.github.io/PeerRealms/). It is renewed by hand, so it can be older than this list: it
is, if its start page does not ask **How do you play?** on a phone.

| | Do this | It is right when |
| - | ------- | ---------------- |
| T01 | Walk to the side only. Turn only. Then walk round the PeerGate, look at it all the time, and up and down as well | Walking turns nothing, turning walks nowhere, and the PeerGate stays in view |
| T02 | Walk, then look around as well. Then begin with looking. Lift one thumb, later the other one | The other one goes on, and the view never jumps when a thumb comes back |
| T03 | Put the left thumb down near each edge of its corner. Push slowly to the rim, go round, come back, let go | Nothing moves before you push. It gets faster evenly, sprints at the rim, and stops at once |
| T04 | Jump and crouch while you walk. Crouch under the low roof and touch **Stand** | One jump for each press, and you go on walking. Under the roof you read that there is no room |
| T05 | In the **Practice Range**: walk, hold **Fire** and drag. Then look around with a drag that crosses **Fire**. Then hold **Fire** and lock the phone | One thumb aims and fires, a drag that only crosses fires nothing, and nothing fires when you come back |
| T06 | In the Practice Range: fire all three weapons, reload, change the weapon with **Fire** held, and shoot until one is empty | You see the weapon in your hands, the shot and its mark. One press of the pistol is one shot, and the bow shoots when you let go. The next weapon waits for a new press, and an empty one clicks and loads |
| T07 | In the Practice Range: take the key and not the lamp beside it. Open and close the hatch | You get what the button or the list says, and once |
| T08 | Turn the phone with both thumbs on it. Go to another app, lock the phone, come back. Say something and close the keyboard | Nothing walks or turns by itself, the buttons are where you see them, and you never have to load the page again |
| T09 | In the Practice Range: take the crown from its pillar. Open **Bag** while you walk. Scroll, eat an apple, split the others, drop the crown, first with **Cancel** | Nobody walks or fires behind the bag, the numbers are right, and nothing gets lost |
| T10 | Keep the left thumb on the stick, pushed forward, while you get into a car. Drive, look around, brake, reverse, change seats, get out. Then get into the car between the walls and out again | It drives only after a new press of **Go**, reverses only after a second press of **Brake**, and says why you cannot get out between the walls |
| Low | Crouch, and then wave, build, fire, pick something up and carry the barrel | All of it works as if you stood. You get up only for **Jump**, and at the rim of the stick you stay low |
| Soft | Go from the stick to looking around and back, many times, as soon as you have come in | The view follows your thumb evenly, without a hitch |

**With one hand.** Press **Menu**, then **One hand**, and put the other hand away. Hold the phone upright, as it is best for
you. Do this with **Stick**, **Arrows** and **Tap a place**, and with the hand that you would use.

| | Do this | It is right when |
| - | ------- | ---------------- |
| One 1 | Walk round the PeerGate, jump, turn round, look up and down | Your thumb reaches all of it, and your grip stays as it is |
| One 2 | Get into a car, press **Go** or the upper arrow, drive round the marked floor, stop, back up, get out | The car goes on by itself, and you only steer |
| One 3 | In **Midtown** drive round a block, then the other way round. With arrows, one press for each corner is enough | It stays in its lane, and gets round each corner that you want |
| One 4 | In **Practice Street** get into the car and drive on, to the right where the street ends, and on. A car, a wall and a box stand in your way | The car stops before each of them, and the page says how to go on. One push of the stick, one press of an arrow or one tap gets you past, and back into your lane |
| One 5 | Build a wall and take it away. Open **Actions**, go to its end, and wave. Change something in the settings | You never have to scroll, and nothing is pressed that you did not mean |
| One 6 | In the **Practice Range** fire at the targets, and take another weapon | You hit what you aim at, and need no second finger for it |
| One 7 | Tap twice, quickly, beside the buttons: on the start page, in the menu, in **Settings and help** and in the game | Nothing gets bigger. If it does, one hand cannot make it small again |

The public page has no Practice Street. There, take one of the two cars of Midtown into the street, leave it in its lane, walk
back, and drive up to it with the other.

**With a controller.** Pair it with the phone, as in [An Xbox controller with an iPhone](controls.md#an-xbox-controller-with-an-iphone).

| | Do this | It is right when |
| - | ------- | ---------------- |
| Pad 1 | Press **Controller** on the start page, and then a button of it twice | The page says that it is connected, and which kind it is |
| Pad 2 | Walk, look around, drive, open the menu. Touch the glass. Switch the controller off | Nothing lies on the picture, the touch brings the buttons back, and switching off does so too |
| Pad 3 | Choose **Left hand** or **Right hand**, and do all of it once more with that half | One hand is enough for all of it |
| Pad 4 | On the public page, tap the screen once, and then play for three minutes without touching the glass | The phone does not go dark. If you leave out the tap, the game asks for it |

Then answer what no program can. Do your thumbs reach everything without shifting your grip? Does the phone take a finger near
the edge for itself? Does it get warm, and does the number of pictures a second, in the corner, stay up?

Please send what you find as an [issue](https://github.com/ernestgwilsonii/PeerRealms/issues), also when all is well. Copy
the table, write Pass or Fail into it, and add which phone it is, its iOS or Android, the browser and the date. A screenshot
with **Show what the controls are doing**, under **Comfort** in the settings, tells the size of the screen and what is
covered.

```
| | Upright, stick left | Upright, stick right | Camera left, stick left | Camera left, stick right | Camera right, stick left | Camera right, stick right |
| - | - | - | - | - | - | - |
| T01 | | | | | | |
| T02 | | | | | | |
| T03 | | | | | | |
| T04 | | | | | | |
| T05 | | | | | | |
| T06 | | | | | | |
| T07 | | | | | | |
| T08 | | | | | | |
| T09 | | | | | | |
| T10 | | | | | | |
| Low | | | | | | |
| Soft | | | | | | |

| | Stick | Arrows | Tap a place |
| - | - | - | - |
| One 1 | | | |
| One 2 | | | |
| One 3 | | | |
| One 4 | | | |
| One 5 | | | |
| One 6 | | | |
| One 7 | | | |

| | Result |
| - | - |
| Pad 1 | |
| Pad 2 | |
| Pad 3 | |
| Pad 4 | |
```

**On a computer:** click on the game, press Esc, click again. Then hold the left button and drag, without a click before.
Write something in the chat with W, F and Space in it. Go to another window with W held down and come back.

**With a gamepad:** walk, look, drive with half a trigger, and go through the menu. Then switch it off while you drive. The
car has to roll out, and nothing may move when the gamepad comes back.

## Numbers

**The same at every picture rate (T15).** A page that gets exactly 30, 60 or 120 pictures a second, Chromium 161, the same
thumbs, keys and sticks. More than three in a hundred away from the first column is a fault.

| | 30 | 60 | 120 |
| - | -- | -- | --- |
| Walking, metres a second | 4.97 | 4.99 | 4.97 |
| Walking at an angle | 4.95 | 4.98 | 5.00 |
| Sprinting | 8.93 | 9.00 | 8.96 |
| Stick half way | 2.20 | 2.20 | 2.20 |
| Stick at its rim | 8.93 | 8.88 | 8.94 |
| Arrow key, degrees a second | 154.7 | 154.7 | 154.7 |
| Right stick of a gamepad, half way | 63.7 | 62.6 | 63.7 |
| A drag of 100 points, told in 1, 10 or 40 parts, degrees | 46.154 | 46.154 | 46.154 |
| A mouse that moves 300 points, told in 1, 10 or 40 parts, degrees | 37.815 | 37.815 | 37.815 |
| One press of Jump | 1 jump, 1.46 m | 1 jump, 1.46 m | 1 jump, 1.46 m |
| Trigger held for 120 steps: rifle, pistol | 20 shots, 1 shot | 20 shots, 1 shot | 20 shots, 1 shot |

**How long a touch takes to show.** From the moment at which the browser has the touch until the end of the first picture in
which something has changed. Chromium 161 as a phone with 390 x 844 points at three dots each, medium quality, on the weaker
graphics card of a laptop, at about 60 pictures a second. The middle and the slowest twentieth of 72 tries in three rounds, in
milliseconds. From round to round the slowest twentieth changes by up to 15, so these differences mean nothing. A real
phone adds the time of its glass and its screen.

| | These controls | Those of before 27 December 2026 |
| - | -------------- | -------------------------------- |
| Looking around | 49, 55 | 49, 59 |
| Walking | 51, 67 | 49, 63 |
| Jumping | 47, 64 | 48, 64 |

With a processor four times slower it is 50, 80 for looking around, 56, 78 for walking and 51, 69 for jumping, against 48, 66
and 50, 68 and 50, 86 before. The page works about 1.5 ms for each picture. All the rest is waiting for the graphics card and
the screen. That first picture shows only the beginning of a drag: each part of it comes 16 to 40 ms late, on purpose, so that
the view goes as evenly as the finger.

**How even the pictures are.** Somebody comes into Meadow Crossroads and at once turns round for the first time. Chromium 161
as an upright phone with WebGL 2, on the stronger graphics card, where a picture lasts 6.1 ms. In the version that was played
on the iPhone, four pictures of that turn took 115, 115, 188 and 218 ms, because something came into sight for the first time.
Now the longest one takes 6.8 ms, and nothing is made while people turn.

**A long evening.** After 200 turns of the phone and 100 windows there are as many listeners and elements as before, and
memory went from 17.0 to 17.5 MB. 88 PeerGates took it from 19.2 to 21.4 MB, the last 22 of them only 0.1. One tap is still
one press. The story `long` counts all this in shorter rounds.

**What the tests reach.** The unit and integration tests run 99.9 % of the lines and 99.7 % of the branches of
`web/src/input`, and 99.6 % and 97.8 % of `web/src/app`. Of everything together it is 97.2 % and 95.8 %. That leaves out the
rules in Rust, which have about 270 tests of their own, the style sheets, and the stories above, which reach more than is counted.
Programs that start as a process of their own, `cli/realms.mjs` and `host/*.mjs`, count as not reached.

## Repeat it

| Command                                           | What it does                                                  |
| ------------------------------------------------- | ------------------------------------------------------------- |
| `npm run check`                                   | Style, types and unit tests, in about two minutes             |
| `npm run test:e2e`                                | All stories. It needs Rust, Playwright and a graphics card    |
| `npm run test:e2e -- thumbs phone rates`          | Some of them                                                  |
| `CHANNEL=msedge npm run test:e2e -- thumbs phone` | In the Edge that is installed. `chrome` takes your Chrome     |
| `ENGINE=webkit npm run test:e2e -- taps no-mouse` | In Safari's relative, after `npx playwright install webkit`   |
| `PICTURES=target npm run test:e2e -- phone`       | Keeps some pictures                                           |
| `npm run test:coverage`                           | Which lines no test reaches                                   |

In PowerShell the words in capitals come first, for example `$env:CHANNEL='msedge'; npm run test:e2e -- thumbs phone`, and
stay until you close the window or type `$env:CHANNEL=''`.

Most stories about the controls begin on a copy of the same Realm, [practice.json](../tests/fixtures/realms/practice.json): a
marked floor, a PeerGate, a low roof, cars, and one of them shut in. Story `in-the-way` has
[a street](../tests/fixtures/realms/practice-street.json) of its own, `one-lap` and `city` play in Midtown, and `range` in
Practice Range. Weapons, the door and the bag are in [armoury.ts](../web/src/practice/armoury.ts). How long a touch takes to
show is measured by [a script](../.claude/skills/change-controls/scripts/response.mjs) that says at its top how to start it.
