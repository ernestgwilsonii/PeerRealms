# Ports, settings and a server of your own

To play you need nothing from here: `npm start` opens http://localhost:15150, and that is all. This is for whoever finds
that port taken, lets phones in through a firewall, runs several servers, or puts one on the internet.

## Ports

| Port           | Who listens there                                                                              | Who has to reach it                                      |
| -------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 15150          | The central server: the page, the list of its Realms, and the WebSockets into them (`npm start`, `npm run realms -- share`) | Only this computer. With `--lan` also your Wi-Fi |
| 15151 to 15159 | Nobody. They are kept for [more servers](#several-servers) on the same computer                | The same                                                 |
| 15160          | The page of `npm run dev`. Its server is ten below, at 15150                                   | The same                                                 |
| 7790           | A relay of your own (`npm run realms -- relay`), where peers find each other                   | Whoever finds others through it                          |
| 7799           | The browser tests (`npm run test:e2e`)                                                         | Only this computer                                       |
| 443            | Not PeerRealms, but the web server with https [in front of it](#on-the-internet)               | Everybody                                                |

All of them are TCP. The numbers are written down once, in `ports.json`, and every program looks there.

Realms in a browser tab and those of `npm run host` have no port in this list. WebRTC finds a way through by itself, over
UDP and at a new port each time, with the help of the STUN and TURN servers in `web/public/network.json`. Those have ports
of their own, and nothing here changes them.

## Another port

Type it, in any terminal:

```bash
npm start -- --port 15151
```

Or set the environment variable `PEERREALMS_PORT`. In PowerShell and Command Prompt it stays until you close the window:

| Terminal             | What to type                              |
| -------------------- | ----------------------------------------- |
| Mac, Linux, Git Bash | `PEERREALMS_PORT=15151 npm start`         |
| PowerShell           | `$env:PEERREALMS_PORT='15151'; npm start` |
| Command Prompt       | `set PEERREALMS_PORT=15151 && npm start`  |

To keep it, copy the file `.env.example` to `.env` and write it in there. What you type counts most, then the environment,
then that file. `npm run dev` follows as well: its page stays ten above the server.

A server never goes to another port by itself, because everybody would look for it at the old one. It says who has the
port, names the next one that is free, and stops. The addresses, links and codes that it shows always have the port where
it really is. Those that you gave away before, and PeerGates that lead there, keep the old one: change them.

This shows which program has the port:

| Terminal   | What to type                                                                          |
| ---------- | ------------------------------------------------------------------------------------- |
| Mac, Linux | `lsof -i tcp:15150 -s tcp:listen`                                                     |
| PowerShell | `Get-Process -Id (Get-NetTCPConnection -State Listen -LocalPort 15150).OwningProcess` |

Browsers keep your name, your settings and the Realms that you made under **Make your own** for each address by itself, and
the port belongs to it. After a move they are still at the old one: start there once more with `--port`, press **Save file**
beside your Realm, and put that file into the folder `realms`. Until 28 December 2026 the usual port was 7777, and 7780 for
the page of `npm run dev`.

## Settings

| Variable           | What it does                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `PEERREALMS_PORT`  | Where the central server listens                                                             |
| `PEERREALMS_DIR`   | Another folder for your Realm files. It counts from the folder of the project                |
| `PEERREALMS_ADMIN` | The [admin key](../README.md#from-a-central-server)                                          |
| `PEERREALMS_HOME`  | Another folder for the key of `npm run host`                                                 |
| `PEERREALMS_RELAY` | A relay of your own, such as `ws://localhost:7790`                                           |
| `BIND`             | Who can reach that relay: `127.0.0.1` is only this computer                                  |

Every command follows them, but a finished page to put online always has the Realms in the folder `realms`. All of them can
stand in `.env`, which git ignores. The program `peerrealms-server` itself does not read that file. It
knows `PEERREALMS_PORT` and `PEERREALMS_ADMIN`, and has options for the rest: see `--help`.

## Several servers

Each needs a port, and a folder of its own: it saves there what people build, and two on one folder would overwrite each
other's work. This one shows the Realms of another folder:

| Terminal             | What to type                                                     |
| -------------------- | ---------------------------------------------------------------- |
| Mac, Linux, Git Bash | `PEERREALMS_DIR=../others npm start -- --port 15151`             |
| PowerShell           | `$env:PEERREALMS_DIR='../others'; npm start -- --port 15151`     |
| Command Prompt       | `set PEERREALMS_DIR=../others && npm start -- --port 15151`      |

PeerGates lead from one server to another. The gate names the whole address, port included, and leads back as well:

```json
{ "kind": "peergate", "pos": [0, 0, -9], "text": "Harbour", "to": "ws://localhost:15151/ws/harbour" }
```

`localhost` is the computer of whoever stands before the gate. For others write the address that `--lan` shows, or the name
of your server.

## Phones on your Wi-Fi

`npm start -- --lan` shows the address and a code to scan. The firewall of your computer has to let `peerrealms-server` in.
Windows and macOS ask the first time: allow it for private networks. If Windows did not ask, type this in a PowerShell that
you have started as administrator:

```powershell
New-NetFirewallRule -DisplayName PeerRealms -Direction Inbound -Action Allow -Profile Private -Protocol TCP -LocalPort 15150
```

Linux does not ask. On Ubuntu it is `sudo ufw allow 15150/tcp`. On Fedora it is `sudo firewall-cmd --add-port=15150/tcp`,
which holds until the next start.

The code opens a page with http. That is enough to play, but some things need https: the [public page][page] has it.

## On the internet

Visitors come with https to port 443 of a web server, which passes everything on to the central server on the same
computer. So nobody types a port, and all of it is encrypted: the page takes its own address for the WebSocket too, as in
`wss://realms.example.org/ws/meadow`.

1. `npm run build` makes `target/release/peerrealms-server` and the page. It needs [Rust](https://rustup.rs).
2. Start it from the folder of the project, in Command Prompt with backslashes. A service that starts elsewhere needs whole
   paths for the program, `--realms` and `--web` (that is `web/dist`).

   ```bash
   target/release/peerrealms-server --proxy --realms ../my-realms
   ```

   `--proxy` lets it answer under the name of your site. It still listens on this computer only, and that is right: nobody
   should get around the https.
3. Give it a name of its own, such as `realms.example.org`. A subfolder of another site does not work.

   [Caddy](https://caddyserver.com) needs no more than this. It gets the certificate, renews it, and sends visitors from
   http to https:

   ```
   realms.example.org {
     reverse_proxy 127.0.0.1:15150
   }
   ```

   nginx has to be told that WebSockets come through as well. This goes into its `conf.d` folder:

   ```nginx
   map $http_upgrade $connection_upgrade {
     default upgrade;
     ''      close;
   }
   server {
     listen 443 ssl;
     server_name realms.example.org;
     ssl_certificate     /etc/letsencrypt/live/realms.example.org/fullchain.pem;
     ssl_certificate_key /etc/letsencrypt/live/realms.example.org/privkey.pem;
     location / {
       proxy_pass http://127.0.0.1:15150;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection $connection_upgrade;
     }
   }
   ```
4. In the firewall open 443, and 80 for the certificate. Leave 15150 shut.
5. Open `https://realms.example.org/api/realms`: it lists your Realms. PeerGates of others get in with
   `wss://realms.example.org/ws/` and the name of the Realm.

A second server behind the same web server takes another port of this computer and a name of its own.

[page]: https://ernestgwilsonii.github.io/PeerRealms/
