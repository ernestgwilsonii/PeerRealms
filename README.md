# PeerRealms

*Peer to Peer. World to World.*

[![Checks](https://github.com/ernestgwilsonii/PeerRealms/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ernestgwilsonii/PeerRealms/actions/workflows/ci.yml)

**[Play now in your browser][page]**: no account, nothing to install.

![Midtown, a Realm with traffic, seen in the browser](docs/images/midtown.jpg)

**[Quick start](#quick-start)** · **[Play and join](#play-and-join)** · **[Open your own Realm](#open-your-own-realm)** ·
**[Make a Realm](#make-a-realm)** · **[Ask a coding agent](#ask-a-coding-agent)** · **[Develop](#develop)** ·
**[Troubleshooting](#troubleshooting)**

## Overview

PeerRealms is a decentralized, platform-independent network of interconnected virtual worlds built on peer-to-peer
(P2P) technology. Each world operates independently while maintaining the ability to connect with other worlds through
portals called **PeerGates**. Users can explore and travel between worlds regardless of their device, operating system,
or client platform.

In practice: open [a web page][page], pick a name, and you are walking around in 3D with other people. There is no
account, no app store and nothing to install. Build things together, drive a car, or walk through a PeerGate into a Realm
that runs on somebody else's computer. Your own Realm can run in a browser tab.

| ![A stone square in a meadow, four PeerGates and mountains](docs/images/meadow.jpg) | ![A street at night with lit windows](docs/images/downtown.jpg) | ![Neon signs above a dark street](docs/images/neon.jpg) | ![A desert with ruins and two sports cars](docs/images/desert.jpg) |
| :-: | :-: | :-: | :-: |
| Meadow Crossroads | Rain Street | Neon District | Amber Dunes |

Nine Realms come with it. PeerGates join these four, Midtown in the picture above, Tidepool Island, Frostfall and Stunt
Yard. The ninth, Practice Range, is in the list on the start page: there you can try a pistol, a rifle and a bow on targets.

## Core Architecture

| Component           | Purpose             | Description                                                                              |
| ------------------- | ------------------- | ---------------------------------------------------------------------------------------- |
| **PeerRealms**      | The Platform        | The complete ecosystem of interconnected virtual worlds.                                 |
| **Realms**          | Individual Worlds   | Independent virtual environments with their own characteristics, rules, and experiences. |
| **PeerGates**       | Interworld Portals  | Gateways that allow users to travel between connected Realms.                            |
| **Peers**           | Participating Nodes | Devices or systems participating in the peer-to-peer network.                            |
| **Realm Directory** | World Discovery     | A service that enables users to discover, locate, and join available Realms.             |

## Core Principles

- **Decentralized:** Realms can operate independently without relying on a single central host.
- **Platform Independent:** Users can participate from phones, tablets, PCs, and other supported devices.
- **Interconnected:** Realms can establish connections with one another through PeerGates.
- **Autonomous:** Each Realm can maintain its own rules, identity, and environment.
- **Discoverable:** Users can find and explore new Realms through the Realm Directory.
- **Extensible:** Additional Realms can join the ecosystem as it grows.

## The Vision

> A universe of independently operated virtual worlds, connected through a common architecture, where users can freely
> explore, interact, and travel between participating Realms.

### How far it is today

| Principle            | What works now                                                                                                                                                        | What does not yet                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Decentralized        | A Realm runs in a browser tab or on any computer, and visitors connect straight to it                                                                                 | The page has to be loaded from somewhere, and peers find each other through public relays, or one of your own |
| Platform independent | One page for Windows, macOS, Linux, iPhone, iPad and Android, with two thumbs or one, keys and mouse, or a controller                                                                 | Played by people only twice, on an iPhone held upright with two hands, and by programs on Windows. [What has been tried](docs/device-tests.md) |
| Interconnected       | PeerGates join Realms in the same place, on different computers and on servers                                                                                        |                                                                                                               |
| Autonomous           | Every Realm has its own land, weather, rules and builders                                                                                                             | Rules cover building, the number of players and weapons for target practice, not custom games                 |
| Discoverable         | The start page lists the Realms of the place you opened and those you visited before                                                                                  | A directory of the whole network. For now, other Realms are found by link, by address or through a PeerGate   |
| Extensible           | A Realm is one small text file                                                                                                                                        |                                                                                                               |

## Quick start

To play, open the [public page][page]. That is all.

With a copy of your own you can make Realms, keep them open for others, and change anything. You need
[Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/ernestgwilsonii/PeerRealms.git
cd PeerRealms
npm ci
npm start
```

Your browser opens http://localhost:15150. Type a name, choose a character and pick a Realm. Press Ctrl+C in the terminal
to stop. To get a newer version later, stop it first, then type `git pull`, `npm ci` and `npm start`. If another program has
that port, `npm start -- --port 15151` takes the next one, and [docs/server.md](docs/server.md#another-port) says how to keep it.

These commands work in Command Prompt, PowerShell and any Mac or Linux terminal. If PowerShell says that running scripts is
disabled, use Command Prompt, or type `npm.cmd` instead of `npm`. The first start takes longer, because it builds the page.

If [Rust](https://rustup.rs) 1.90 or newer is installed, `npm start` builds the central server too, which takes a few
minutes once. Without Rust everything runs except that server: each Realm then runs in its visitor's own browser tab, and
what you build in one of the Realms on the list is gone when you leave.

## Play and join

Open the [public page][page] or [your own copy](#quick-start), type a name and pick a Realm. On the public page it opens
in your tab, as a copy of your own: press **Invite** to bring friends into it. On a phone, everything that has no button of
its own is under **Actions**, this too. To reach other people's Realms there is:

- **A link** somebody sent you, or a QR code. Open it in any current browser, on a phone or a computer, type a name and
  press **Join this realm**.
- **An address** such as `p2p:meadow~kQ3...`. Paste it into **Visit a friend's realm** on the start page.
- **A PeerGate.** Walk through it. On the other side, one leads back.

| | Computer | Phone or tablet | Controller (Xbox names) |
| --- | --- | --- | --- |
| Walk | W A S D | Left thumb: it brings the stick with it | Left stick |
| Look around | Mouse, after a click on the picture. Or the arrow keys | Right thumb: drag | Right stick |
| Sprint | Shift | Push the stick to its rim | L3: press the left stick |
| Jump | Space | **Jump** | A |
| Crouch, and stand up again | C | **Crouch** | B |
| Do what a button says | E: get into a car, go through a PeerGate | That button | X |
| Choose what to do | Q | **Other** | D-pad Up |
| Drive | W and S go and brake, A and D steer, Space is the handbrake, Shift is faster, H is the horn, E gets out, Q changes seats | The stick steers. **Go**, **Brake**, **Handbrake**, **Boost**, **Horn**, **Get out**, **Seats** | Left stick steers, RT and LT go and brake, A is the handbrake, L3 is faster, Y is the horn, X gets out, D-pad Up changes seats |
| The list of all actions | O | **Actions** | View |
| Build | B, and B again to stop. Choose a piece and click on the picture to aim. Left click or F places, right click or X removes, R turns | **Actions**, then **Build**. **Place**, **Remove**, **Turn**, and **Done** to stop | D-pad Right, and again to stop. RT places, LT removes, Y turns |
| Camera | Wheel: nearer and farther. N: through your own eyes. V: straight ahead | **Actions** | R3: straight ahead. The rest is in **Actions** |
| Talk | Enter or T | **Actions** | **Actions** |
| Wave and more | 1 to 6: wave, dance, cheer, nod, shake your head, clap | **Actions** | **Actions** |
| Back to the start | Backspace | **Actions** | **Actions** |
| Menu | Esc, P or M | **Menu** | Menu |

**Left-handed?** On a phone or tablet press **Menu**, then **Left-handed**: the stick and the buttons change sides. Keys,
buttons, speeds and sizes can be changed under **Settings and help**, and set back. **[docs/controls.md](docs/controls.md)** has every key and
button, more room on an iPhone, and what to do when something does not react.

**Only one hand?** On a phone or tablet the start page asks **How do you play?** Press **One hand**. **Menu** leads there from
the game. One thumb then does everything, also in a car, [in one of three ways](docs/controls.md#with-one-hand): with a stick,
with arrows, or by tapping where to go. The car keeps its speed and its lane by itself. Two hands are what you have until you
choose.

**A controller?** Connect it and press one of its buttons twice. It works on phones too, such as an
[Xbox controller with an iPhone](docs/controls.md#an-xbox-controller-with-an-iphone), in both hands or
[in one](docs/controls.md#a-controller-in-one-hand).

The public page is renewed by hand, so for a while it can be older than this text: it is, if its start page does not ask
**How do you play?** on a phone. Your own copy has what is described here.

The menu also has the graphics setting, if the automatic choice does not suit your device, and turns the sound off. In a
city, the round map in the corner shows the streets, cars, players and PeerGates around you.

## Open your own Realm

|                                                 | How                                        | Who can come in                                  | Runs                       |
| ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------ | -------------------------- |
| [In a browser tab](#from-a-browser-tab)         | **Make your own** on the start page        | Anyone with the link                             | While the tab is open      |
| [From a computer](#from-a-computer)             | `npm run host -- meadow`                   | Anyone with the link                             | While the command runs     |
| [Central server](#from-a-central-server)        | `npm start`, with `--lan` for your Wi-Fi   | Anyone who can reach the server                  | While the server runs      |

The same Realm file works in all three.

### From a browser tab

1. On the start page, under **Make your own**, type a name, choose a landscape and press **Create**.
2. Press **Invite**, on a phone **Actions** and then **Invite friends**. Send the link, or let another phone scan the code.
3. Keep the tab open while they play. You may go on to other Realms yourself: yours stays open until the last friend has
   left it.

The link works for everybody, even when you play on your own copy at `localhost`. Nobody else can open a page there, so
the link leads your friends to the [public page][page], and from there straight into your tab.

Your Realm is stored in this browser and opens in one tab at a time. **Save file** on the start page gives you a copy. Put
that into the `realms` folder to edit it, or to host it with `npm run host -- <file name>`.

### From a computer

This keeps Realms open without a browser, a server or Rust. No port has to be opened in your router.

```bash
npm run host -- meadow island
```

It prints an address and a link for each Realm. Send the link to your friends: it opens the Realm in their browser, on
the [public page][page]. The address is for [PeerGates](docs/realm-files.md#addresses) that lead there.

```
[meadow] open at  p2p:meadow~kQ3...
[meadow] link     https://ernestgwilsonii.github.io/PeerRealms/#p2p:meadow~kQ3...
```

The part after the `~` belongs to your computer and stays the same, because the key behind it is kept in
`.peerrealms/identity.key` in your home folder. Make a copy of that file, and never give it to anyone: whoever has it can
pose as you.

### From a central server

A central server is the most dependable choice for larger groups. It needs [Rust](https://rustup.rs).

| Command                   | Who gets in                                                             |
| ------------------------- | ----------------------------------------------------------------------- |
| `npm start`               | Only this computer                                                      |
| `npm start -- --lan`      | Phones and computers on your Wi-Fi. It shows a QR code                  |
| `npm run realms -- share` | Whoever has the temporary public https link. It needs `cloudflared`     |

- Your firewall may ask about `peerrealms-server` the first time you use `--lan`. Allow it for private networks. If it did
  not ask, [open the port](docs/server.md#phones-on-your-wi-fi) yourself.
- `share` uses a free [Cloudflare tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
  and stops when you press Ctrl+C. While it runs, anyone with the link can come in.
- To run a server for good, put it behind a web server with https, so that your visitors need no port. The steps, with
  examples for Caddy and nginx, are in [docs/server.md](docs/server.md#on-the-internet).
- **Admin key.** Set the environment variable `PEERREALMS_ADMIN` to a secret of at least 8 characters before you start the
  server. On that server's page, open the browser's console, enter `localStorage.admin = 'your secret'` and reload. You can
  now remove what others built, and build in Realms whose rule is `host`.

### Put the page online

The [public page][page] offers the Realms in this repository. A page of your own offers yours, and uses the relays and
servers that you choose. Browsers allow peer-to-peer links only on a page with https, or on `localhost`. The page is a
folder of plain files, so any static web host will do. This makes the folder, `web/dist`:

```bash
npm run build:web
```

On GitHub it is free. In your fork, open the **Actions** tab and allow workflows. Open **Settings > Pages** and set
**Source** to **GitHub Actions**. Then open **Actions > Publish to GitHub Pages** and press **Run workflow**.

When your page is online, write its address into `page` in `web/public/network.json`, beginning with `https://`. The links
that `npm run host` prints, and those from Invite at `localhost`, then lead there. Until then they lead to the public page,
which has neither your models nor your changes.

The page contains every Realm in your `realms` folder, unfinished ones too. It does not follow what you push: press
**Run workflow** again to renew it. Each visitor who opens a Realm from the list gets a copy of their own, and an invite
link brings people together in one.

### When someone cannot connect

Most devices can connect directly. Some mobile and company networks forbid it, and people there need a TURN relay,
which passes the traffic on. None is included. Add one to `iceServers` in `web/public/network.json`, as described
[here](https://developer.mozilla.org/docs/Web/API/RTCIceServer), on the side that sits in the closed network. For a visitor
that is the page they open, which has to be built again. For a host it is the copy that runs `npm run host`. Whoever opens
the page can read this file, with the password in it. A Realm on a central server does not have this problem.

Peers find each other through public [Nostr](https://nostr.com) relays. You can run your own with
`npm run realms -- relay` and put its address into `relays` in the same file. A page with https may only use a secure
address, such as `wss://relay.example.org`, so put the relay behind a web server that adds https. If that runs on the same
computer, set the environment variable `BIND` to `127.0.0.1`, so that nobody can go around it. The page and
`npm run host` must use the same relay, so the links name yours. With a `ws://` relay, which such a page could not use, you
get no link, only the address. To depend on nobody else, change `iceServers` as well: it names STUN servers of Google and
Cloudflare.

## Make a Realm

```bash
npm run realms -- new "My Realm" --biome island
```

This writes `realms/my-realm.json`. Open it in a text editor and save: everyone in the Realm sees the change at once. (With
`npm start` and without Rust, reload the page.) The landscapes are `meadow`, `island`, `desert`, `snow`, `neon` and `city`.
A short file looks like this:

```json
{
  "name": "My Realm",
  "sky": { "time": 16, "weather": "changing" },
  "terrain": { "biome": "meadow", "seed": 7 },
  "objects": [
    { "kind": "sign", "pos": [-5, 1.6, -6], "text": "Welcome" },
    { "kind": "car", "pos": [6, 0, 0], "color": "#c0392b" },
    { "kind": "peergate", "pos": [0, 0, -9], "text": "Neon District", "to": "realm:neon" }
  ]
}
```

A PeerGate's `to` can be another of your Realms (`realm:neon`), a Realm on somebody's computer (`p2p:...`) or one on a server
(`wss://example.org/ws/neon`). **[docs/realm-files.md](docs/realm-files.md)** explains every field, and how to lay out a whole
city with traffic from six numbers.

You can also build inside a Realm, with B or with **Build**, which is under **Actions** on a phone. The central server and
`npm run host` save what people build into its file. A Realm that you made in the browser is kept there.

## Commands

| Command                                          | What it does                                                    |
| ------------------------------------------------ | --------------------------------------------------------------- |
| `npm start`                                      | Builds what is needed, runs the central server and opens the page |
| `npm run host -- <realm> [more]`                 | Opens Realms from this computer, peer to peer                   |
| `npm run realms -- new "Name" [--biome island]`  | Makes a Realm file                                              |
| `npm run realms -- list`                         | Lists your Realms                                               |
| `npm run realms -- check [realm]`                | Says what is wrong in your Realm files                          |
| `npm run realms -- share`                        | Runs the server on a temporary public link                      |
| `npm run realms -- relay [port]`                 | Runs your own meeting point for peers                           |
| `npm run realms -- bots <address> [how many]`    | Sends test players somewhere                                    |
| `npm run realms -- help`                         | Shows all commands, including those that add models and people  |
| `npm run dev`                                    | For developers: everything reloads as you save                  |
| `npm test`                                       | For developers: runs every test. Needs Rust and a graphics card |

The two dashes matter: they pass what follows on to the command. `npm link` gives you the shorter `realms <command>`.

## Ask a coding agent

This repository comes with skills: guides that show a coding agent how things are done here. With
[Claude Code](https://claude.com/claude-code), start `claude` in the project folder and say in your own words what you
want, for example:

- "Start the game and show me Midtown."
- "Make me a village in the snow with a frozen lake, and a gate to Midtown."
- "My friend cannot get into my Realm."

It picks the right skill by itself. You can also type a slash and its name.

| Skill                                                          | What it is for                                                       |
| -------------------------------------------------------------- | -------------------------------------------------------------------- |
| [`/run-peerrealms`](.claude/skills/run-peerrealms/SKILL.md)    | Starting the game, taking pictures of it, driving it with a script   |
| [`/host-realms`](.claude/skills/host-realms/SKILL.md)          | Letting other people in, a page of your own, trouble with connecting |
| [`/make-realm`](.claude/skills/make-realm/SKILL.md)            | Making and changing Realms                                           |
| [`/add-models`](.claude/skills/add-models/SKILL.md)            | Adding 3D models, characters and photographed surfaces               |
| [`/change-rules`](.claude/skills/change-rules/SKILL.md)        | Changing how people, cars and traffic move, and what a Realm can do  |
| [`/change-looks`](.claude/skills/change-looks/SKILL.md)        | Changing light, weather, shapes and sound                            |
| [`/change-controls`](.claude/skills/change-controls/SKILL.md)  | Changing keys, buttons, touch, playing with one hand and controllers  |
| [`/verify`](.claude/skills/verify/SKILL.md)                    | Finding out whether a change works, and writing its test             |

A skill is a text to read. Some have small scripts beside them, but no skill runs anything by itself.
[AGENTS.md](AGENTS.md) leads other agents to them.

## Develop

| Command         | What it does                                                     |
| --------------- | ---------------------------------------------------------------- |
| `npm run dev`   | Opens http://localhost:15160, a page that reloads as you save    |
| `npm run check` | Checks style, types and unit tests, in about two minutes         |

Rust is needed only for the central server and to change the rules of the game. Those rules are a Rust library, compiled to
WebAssembly for browsers, that runs the same way for whoever hosts and whoever visits. The page is TypeScript with
[three.js](https://threejs.org), on WebGPU or WebGL 2.

- **[CONTRIBUTING.md](CONTRIBUTING.md)**: setting up, tests, where things are, and how to add something
- **[docs/architecture.md](docs/architecture.md)**: how the parts work together, and what they say to each other
- **[docs/server.md](docs/server.md)**: ports, settings, several servers, and one on the internet
- **[docs/device-tests.md](docs/device-tests.md)**: which devices the controls have been tried on, and how to try yours
- **[docs/realm-files.md](docs/realm-files.md)**: everything a Realm file can hold

## Safety and privacy

- A Realm is data, never code. Whatever a stranger's Realm or message contains is checked and limited before it is used, and
  shown only as text.
- In a peer-to-peer Realm the host and each visitor can see each other's IP address, as in any direct connection. Visitors
  are not connected to each other. The public relays see the IP address of whoever looks for a Realm or opens one, and
  somebody who knows a Realm's address and writes a program for it could, too. So do the STUN servers of Google and
  Cloudflare, which tell your device its own public address. You can choose others in `web/public/network.json`.
- On a page without a central server, a Realm that you pick from the list runs in your own tab. That is opening one, too.
- The public page is on GitHub Pages. GitHub sees and stores the IP address of whoever opens it.
- A 3D model from another site tells that site the IP address of everyone who enters the Realm. Only whoever runs a Realm
  can add one.
- There are no accounts, no tracking and no cookies. Your name, colour and character go to the host of every Realm you
  enter, or whose PeerGate you come near, and from there to the people inside. The Realms you made and the list of places
  you visited stay in your browser.
- There is no moderation beyond the rules of each Realm: whoever runs it decides. Leave if you do not like it there.

## Troubleshooting

| What you see                                          | What to do                                                                                                                              |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| PowerShell: "running scripts is disabled"             | Use Command Prompt, or type `npm.cmd` instead of `npm`                                                                                    |
| `npm start` says that PeerRealms is already running   | Open the address in the message, or stop the other one with Ctrl+C in its window                                                          |
| `npm start` says that a port is taken                 | Another program uses 15150. Close it, or take the command from the message, such as `npm start -- --port 15151`                           |
| Your name, settings or own Realms are gone            | The browser keeps them for each address, port included. [How to get them back](docs/server.md#another-port)                              |
| Rust says that a linker was not found                 | It needs the C tools of your system. Ubuntu and Debian: `sudo apt install build-essential`. Mac: `xcode-select --install`. Windows: the Visual Studio C++ build tools, which the installer of Rust offers |
| A phone on your Wi-Fi cannot open the page            | Use `npm start -- --lan`, allow the server in your firewall for private networks, and check that the phone is on the same Wi-Fi           |
| **Create** works, but inviting friends does not, on a phone | The page was opened with http. Peer-to-peer links need https: use the [public page][page], or [put your own online](#put-the-page-online)  |
| "That realm is not online"                            | Its host has closed it, lost the connection or let the computer sleep, or there is a typing mistake in the address, where capitals count. If others get in, your network may block the relays: try another one. A page and a host of your own need the same `appId` and `relays` in `network.json` |
| "...the networks blocked a direct connection"         | See [when someone cannot connect](#when-someone-cannot-connect)                                                                          |
| "...its host did not answer"                          | Try again in a minute. If that does not help, reload the page, and ask the host to install the newest version                            |
| The mouse does not turn the view                      | Click on the game first. [More about that](docs/controls.md#when-something-does-not-react)                                                |
| The stick is under the wrong thumb                    | **Menu**, then **Left-handed** or **Right-handed**. If you play with one hand: **Left hand** or **Right hand**                           |
| A key or button does something odd                    | **Menu**, **Settings and help**, **Comfort**, **Reset everything**                                                                       |
| Safari takes much of an iPhone's screen               | In its **Share** menu press **Add to Home Screen**, and open PeerRealms from there                                                       |
| It runs slowly                                        | Choose Medium or Low under Graphics in the menu. On a laptop, plug in the charger and let the browser use the stronger graphics card     |
| The picture stays black or flickers                   | Add `?webgl` to the address, before the `#`, to use the older graphics path                                                              |
| Changes to Rust code have no effect                   | Stop `npm start` with Ctrl+C and start it again. `npm run dev` compiles them by itself                                                   |
| `git pull` refuses because of a file in `realms`      | Somebody has built in one of the examples. Copy that file to a new name, take the old one back with `git restore` and its path, and pull again |
| `npm ci` stops with EPERM                             | PeerRealms is still running. Stop it, then type `npm ci` again                                                                            |

Something else? [Open an issue](https://github.com/ernestgwilsonii/PeerRealms/issues) and say which device and browser you use.

## Licence

[MIT](LICENSE). Models, pictures and libraries by others are listed in [CREDITS.md](CREDITS.md).

---

**PeerRealms**: Independent Worlds. Interconnected Experiences.

*Peer to Peer. World to World.*

[page]: https://ernestgwilsonii.github.io/PeerRealms/
