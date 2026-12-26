# PeerRealms

*Peer to Peer. World to World.*

[![Checks](https://github.com/ernestgwilsonii/PeerRealms/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ernestgwilsonii/PeerRealms/actions/workflows/ci.yml)

![Midtown, a Realm with traffic, seen in the browser](docs/images/midtown.jpg)

**[Quick start](#quick-start)** · **[Play and join](#play-and-join)** · **[Open your own Realm](#open-your-own-realm)** ·
**[Make a Realm](#make-a-realm)** · **[Develop](#develop)** · **[Troubleshooting](#troubleshooting)**

## Overview

PeerRealms is a decentralized, platform-independent network of interconnected virtual worlds built on peer-to-peer
(P2P) technology. Each world operates independently while maintaining the ability to connect with other worlds through
portals called **PeerGates**. Users can explore and travel between worlds regardless of their device, operating system,
or client platform.

In practice: open a web page, pick a name, and you are walking around in 3D with other people. There is no account, no
app store and nothing to install. Build things together, drive a car, or walk through a PeerGate into a Realm that runs
on somebody else's computer. Your own Realm can run in a browser tab.

| ![A stone square in a meadow, four PeerGates and mountains](docs/images/meadow.jpg) | ![A street at night with lit windows](docs/images/downtown.jpg) | ![Neon signs above a dark street](docs/images/neon.jpg) | ![A desert with ruins and two sports cars](docs/images/desert.jpg) |
| :-: | :-: | :-: | :-: |
| Meadow Crossroads | Rain Street | Neon District | Amber Dunes |

Eight Realms come with it, joined by PeerGates: these four, Midtown in the picture above, Tidepool Island, Frostfall and
Stunt Yard.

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
| Platform independent | One page for Windows, macOS, Linux, iPhone, iPad and Android                                                                                                          | Played so far on Windows and iPhone. Reports from other devices are welcome                                   |
| Interconnected       | PeerGates join Realms in the same place, on different computers and on servers                                                                                        |                                                                                                               |
| Autonomous           | Every Realm has its own land, weather, rules and builders                                                                                                             | Rules cover building and the number of players, not custom games                                              |
| Discoverable         | The start page lists the Realms of the place you opened and those you visited before                                                                                  | A directory of the whole network. For now, other Realms are found by link, by address or through a PeerGate   |
| Extensible           | A Realm is one small text file                                                                                                                                        |                                                                                                               |

## Quick start

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.18 or newer.

```bash
git clone https://github.com/ernestgwilsonii/PeerRealms.git
cd PeerRealms
npm ci
npm start
```

Your browser opens http://localhost:7777. Type a name, choose a character and pick a Realm. Press Ctrl+C in the terminal
to stop. To get a newer version later: `git pull`, `npm ci`, `npm start`.

These commands work in Command Prompt, PowerShell and any Mac or Linux terminal. If PowerShell says that running scripts is
disabled, use Command Prompt, or type `npm.cmd` instead of `npm`. The first start takes longer, because it builds the page.

If [Rust](https://rustup.rs) 1.90 or newer is installed, `npm start` builds the central server too, which takes a few
minutes once. Without Rust everything runs except that server: each Realm then runs in its visitor's own browser tab, and
what you build in one of the Realms on the list is gone when you leave.

## Play and join

You need a PeerRealms page: the one behind a link that somebody sent you, or [your own copy](#quick-start). There is no
public page yet. Its start page lists the Realms that come with it. To reach other people's Realms there is:

- **A link** somebody sent you, or a QR code. Open it in any current browser, on a phone or a computer, type a name and
  press **Join this realm**.
- **An address** such as `p2p:meadow~kQ3...`. Paste it into **Visit a friend's realm** on the start page.
- **A PeerGate.** Walk through it. On the other side, one leads back.

|                | Computer                                          | Phone or tablet                       | Gamepad       |
| -------------- | ------------------------------------------------- | ------------------------------------- | ------------- |
| Walk           | W A S D or the arrow keys                         | Left thumb                            | Left stick    |
| Look           | Mouse, after a click on the picture. Esc frees it | Right thumb                           | Right stick   |
| Run            | Shift                                             | Push the left thumb far               | Right trigger |
| Jump           | Space                                             | **Jump**                              | A             |
| Use a car      | E, to get in or out                               | **Drive** and **Get out**             | X             |
| Drive          | W and S go and brake, A and D steer, Shift is faster, Space drifts | Left thumb, and **Brake** to drift | Left stick |
| Closer, further | Mouse wheel. V looks through your own eyes       |                                       |               |
| Build          | B, choose a piece, click to aim and click to place. Right click or X removes, R turns | **Build**, then **Place**, **Remove**, **Turn** | |
| Talk           | Enter or T                                        | The line at the bottom                |               |
| Wave and more  | 1 to 6: wave, dance, cheer, yes, no, clap         |                                       |               |
| Back to the start | Backspace                                      |                                       |               |
| Menu           | M                                                 | **Menu**                              |               |

The menu also has the graphics setting, if the automatic choice does not suit your device, and turns the sound off. In a
city, the round map in the corner shows the streets, cars, players and PeerGates around you.

## Open your own Realm

|                                                 | How                                        | Who can come in                                  | Runs                       |
| ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------ | -------------------------- |
| [In a browser tab](#from-a-browser-tab)         | **Make your own** on the start page        | Anyone with the link                             | While the tab is open      |
| [From a computer](#from-a-computer)             | `npm run host -- meadow`                   | Anyone with the address                          | While the command runs     |
| [Central server](#from-a-central-server)        | `npm start`, with `--lan` for your Wi-Fi   | Anyone who can reach the server                  | While the server runs      |

The same Realm file works in all three.

### From a browser tab

1. On the start page, under **Make your own**, type a name, choose a landscape and press **Create**.
2. Press **Invite** and send the link, or let a phone scan the code.
3. Keep the tab open while they play. You may go on to other Realms yourself: yours stays open until the last friend has
   left it.

The link starts with the address of the page you are on. A link to `localhost` works only on your own computer, so there
Invite shows the address of the Realm instead. Friends can paste it into **Visit a friend's realm** on a page of their own.
To send links, [put the page online](#put-the-page-online).

Your Realm is stored in this browser and opens in one tab at a time. **Save file** on the start page gives you a copy. Put
that into the `realms` folder to edit it, or to host it with `npm run host -- <file name>`.

### From a computer

This keeps Realms open without a browser, a server or Rust. No port has to be opened in your router.

```bash
npm run host -- meadow island
```

It prints an address for each Realm. Visitors paste it into **Visit a friend's realm**, or you send them the address of a
page that is online with `#` and the Realm's address behind it:

```
https://your-page.example/#p2p:meadow~kQ3...
```

The part after the `~` belongs to your computer and stays the same, because the key behind it is kept in
`.peerrealms/identity.key` in your home folder. Make a copy of that file, and never give it to anyone: whoever has it can
pose as you.

### From a central server

A central server is the most dependable choice for larger groups. It needs [Rust](https://rustup.rs).

```bash
npm start                      # only on this computer
npm start -- --lan             # phones and computers on your Wi-Fi, with a QR code
npm run realms -- share        # a temporary public https link; needs cloudflared
```

- Your firewall may ask about `peerrealms-server` the first time you use `--lan`. Allow it for private networks.
- `share` uses a free [Cloudflare tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
  and stops when you press Ctrl+C. While it runs, anyone with the link can come in.
- To run your own server for good, build it with `npm run build` and start
  `target/release/peerrealms-server --proxy --port 7777` from the project folder, behind a web server on the same computer
  that adds https and passes WebSockets on. `--help` lists the options.
- **Admin key.** Set the environment variable `PEERREALMS_ADMIN` to a secret of at least 8 characters before you start the
  server. On that server's page, open the browser's console, enter `localStorage.admin = 'your secret'` and reload. You can
  now remove what others built, and build in Realms whose rule is `host`.

### Put the page online

Browsers allow peer-to-peer links only on a page with https, or on `localhost`. The page is a folder of plain files, so any
static web host will do:

```bash
npm run build:web              # makes the folder web/dist
```

On GitHub it is free. In your fork, open the **Actions** tab and allow workflows. Open **Settings > Pages** and set
**Source** to **GitHub Actions**. Then open **Actions > Publish to GitHub Pages** and press **Run workflow**.

The page contains the Realms in your `realms` folder. Each visitor who opens one from the list gets a copy of their own, and
an invite link brings people together in one.

### When someone cannot connect

Most devices can connect directly. Some mobile and company networks forbid it, and people there need a TURN relay,
which passes the traffic on. None is included. Add one to `iceServers` in `web/public/network.json`, as described
[here](https://developer.mozilla.org/docs/Web/API/RTCIceServer), and build the page again. A Realm on a central server does
not have this problem.

Peers find each other through public [Nostr](https://nostr.com) relays. You can run your own with
`npm run realms -- relay` and put its address into `relays` in the same file. A page with https may only use a secure
address, such as `wss://relay.example.org`, so put the relay behind a web server that adds https. The page and `npm run host`
must use the same relay. To depend on nobody else, change `iceServers` as well: it names STUN servers of Google and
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

You can also build inside a Realm, with B or the **Build** button. The central server and `npm run host` save what people
build into its file. A Realm that you made in the browser is kept there.

## Commands

| Command                                          | What it does                                                    |
| ------------------------------------------------ | --------------------------------------------------------------- |
| `npm start`                                      | Builds what is needed, runs the central server and opens the page |
| `npm run host -- <realm> [more]`                 | Opens Realms from this computer, peer to peer                   |
| `npm run realms -- new "Name" [--biome island]`  | Makes a Realm file                                              |
| `npm run realms -- list`                         | Lists your Realms                                               |
| `npm run realms -- share`                        | Runs the server on a temporary public link                      |
| `npm run realms -- relay [port]`                 | Runs your own meeting point for peers                           |
| `npm run realms -- bots <address> [how many]`    | Sends test players somewhere                                    |
| `npm run realms -- help`                         | Shows all commands, including those that add models and people  |
| `npm run dev`                                    | For developers: everything reloads as you save                  |
| `npm test`                                       | For developers: runs every test. Needs Rust and a graphics card |

The two dashes matter: they pass what follows on to the command. `npm link` gives you the shorter `realms <command>`.

## Develop

```bash
npm run dev            # http://localhost:7780, reloads as you save
npm run check          # style, types and unit tests, in about half a minute
```

Rust is needed only for the central server and to change the rules of the game. Those rules are a Rust library, compiled to
WebAssembly for browsers, that runs the same way for whoever hosts and whoever visits. The page is TypeScript with
[three.js](https://threejs.org), on WebGPU or WebGL 2.

- **[CONTRIBUTING.md](CONTRIBUTING.md)**: setting up, tests, where things are, and how to add something
- **[docs/architecture.md](docs/architecture.md)**: how the parts work together, and what they say to each other
- **[docs/realm-files.md](docs/realm-files.md)**: everything a Realm file can hold

## Safety and privacy

- A Realm is data, never code. Whatever a stranger's Realm or message contains is checked and limited before it is used, and
  shown only as text.
- In a peer-to-peer Realm the host and each visitor can see each other's IP address, as in any direct connection. Visitors
  are not connected to each other. The public relays see the IP address of whoever looks for a Realm or opens one, and
  somebody who knows a Realm's address and writes a program for it could, too. So do the STUN servers of Google and
  Cloudflare, which tell your device its own public address. You can choose others in `web/public/network.json`.
- On a page without a central server, a Realm that you pick from the list runs in your own tab. That is opening one, too.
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
| `npm start` says that a port is taken                 | Something else uses 7777, perhaps PeerRealms in another window. Close it, or use `npm start -- --port 7800`                               |
| Rust says that a linker was not found                 | It needs the C tools of your system. Ubuntu and Debian: `sudo apt install build-essential`. Mac: `xcode-select --install`. Windows: the Visual Studio C++ build tools, which the installer of Rust offers |
| A phone on your Wi-Fi cannot open the page            | Use `npm start -- --lan`, allow the server in your firewall for private networks, and check that the phone is on the same Wi-Fi           |
| **Create** works, but **Invite** does not on a phone  | The page was opened with http. Peer-to-peer links need https: [put the page online](#put-the-page-online)                                |
| "That realm is not online"                            | Its host has closed it or lost the connection, or there is a typing mistake in the address                                               |
| "...the networks blocked a direct connection"         | See [when someone cannot connect](#when-someone-cannot-connect)                                                                          |
| "...its host did not answer"                          | Try again in a minute. If that does not help, reload the page, and ask the host to install the newest version                            |
| It runs slowly                                        | Choose Medium or Low under Graphics in the menu. On a laptop, plug in the charger and let the browser use the stronger graphics card     |
| The picture stays black or flickers                   | Add `?webgl` to the address, before the `#`, to use the older graphics path                                                              |
| Changes to Rust code have no effect                   | Stop `npm start` with Ctrl+C and start it again. `npm run dev` compiles them by itself                                                   |

Something else? [Open an issue](https://github.com/ernestgwilsonii/PeerRealms/issues) and say which device and browser you use.

## Licence

[MIT](LICENSE). Models, pictures and libraries by others are listed in [CREDITS.md](CREDITS.md).

---

**PeerRealms**: Independent Worlds. Interconnected Experiences.

*Peer to Peer. World to World.*
