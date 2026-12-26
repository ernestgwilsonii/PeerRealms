# PeerRealms: notes for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) for commands, folders and style, [docs/architecture.md](docs/architecture.md)
for how it works, and [docs/realm-files.md](docs/realm-files.md) for the file format.

- `npm run check` after every change. `npm test` before calling work done: it needs Rust, the internet and a graphics
  card, and works on copies of the Realm files.
- Ports: 7777 server, 7780 development page, 7790 relay, 7799 browser tests. Never kill a process by port. Stop the
  one you started.
- Look at what you changed: `node tools/shot.mjs "http://localhost:7780/#realm:meadow" shot.png 6 phone` saves a picture
  and prints fps, draw calls and errors. `GPU=fast` uses the stronger graphics card.
- The rules of the game live in `crates/core` only. Host and Client must run the same step code, or prediction breaks.
- After changing `crates/core/src`, run `npm run build:core` and commit `web/core` too. People without Rust use it.
- Anything new in a Realm file must be checked in `manifest.rs`. Files come from strangers.
- Phones: aim for fewer than about 150 draw calls and 400,000 triangles at medium quality. Draw repeated things together.
- The example Realms come from `node tools/make-realms.mjs`, which overwrites them.
- `npm run realms -- share`, publishing the page and pushing make things public. Ask the owner first.
- Never use the em dash character, in code, text or commit messages. A test looks for it in the files.
