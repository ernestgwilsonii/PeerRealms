# Realm files

A Realm is one JSON file in the `realms` folder. The file name is the Realm's short name:
`realms/my-realm.json` is `realm:my-realm`. It may hold 1 to 40 small letters, digits and hyphens; a file with
another name is left out, and the terminal says so. A file holds data only, never code, so opening a stranger's
Realm cannot run anything on your device.

Make one with a command, then edit it in any text editor:

```bash
npm run realms -- new "My Realm" --biome island
```

While `npm start`, `npm run dev` or `npm run host` is running, saving the file moves everyone inside
to the new version at once. If the file has a mistake in it, the old version keeps running and the
terminal says what is wrong. (`npm start` on a computer without Rust has no server that could do this. There,
reload the page.)

Everything in a file is optional: what is missing gets its default. A number outside its limits is moved to
the nearest one, but the `size` of an object and the measures of a city get their default when they are 0 or less.
A word that is not known is replaced or left out.

Two kinds of mistake stop a file from opening: the wrong type of value, such as text where a number belongs, and a
fraction or a negative number in `max_players`, `seed`, `blocks`, `cars` or `people`.

## A small example

```json
{
  "name": "My Realm",
  "author": "Ann",
  "description": "A quiet meadow with a way to the neon city",
  "sky": { "time": 16, "fog": 0.2, "weather": "changing" },
  "terrain": { "biome": "meadow", "size": 240, "height": 12, "seed": 7, "flat": 24 },
  "spawn": [0, 1, 6],
  "rules": { "build": "own", "max_players": 32 },
  "objects": [
    { "kind": "sign", "pos": [-5, 1.6, -6], "rot": [0, 25, 0], "text": "Welcome" },
    { "kind": "box", "pos": [-3, 1, -8], "size": [4, 2, 1], "color": "#c96f4a", "material": "plaster" },
    { "kind": "model", "pos": [4, 0, -5], "url": "models/robot.glb" },
    { "kind": "peergate", "pos": [0, 0, -9], "text": "Neon District", "to": "realm:neon" }
  ]
}
```

## Units and directions

- Distances are metres, angles are degrees, colours are written `"#rrggbb"`.
- A position is `[x, y, z]`. `y` is up. The centre of the Realm is `[0, 0, 0]`.
- The level ground around the centre is at `y` = 0. On an `island`, which rises out of the water, it is at 2.6: put
  everything there 2.6 higher, or it is buried.
- New arrivals look towards negative `z`. With no rotation, a car faces that way too, and a ramp has its
  high end there.
- `rot` is `[x, y, z]`. To turn something on the spot, change the middle number.
- People are 1.7 m tall and jump 1.5 m high. They walk up steps of 0.2 m and slopes of 35 degrees, and run up
  steps of 0.5 m.

## The Realm itself

| Field               | Default       | Allowed                                               | Meaning                                             |
| ------------------- | ------------- | ----------------------------------------------------- | --------------------------------------------------- |
| `name`              | `"New realm"` | 40 characters                                         | Shown on the start page and in the corner           |
| `author`            | empty         | 40 characters                                         | Who made it                                         |
| `description`       | empty         | 200 characters                                        | Shown on the start page                             |
| `spawn`             | `[0, 2, 0]`   | -1000 to 1000 each                                    | Where people arrive, never below the ground         |
| `rules.build`       | `"own"`       | `everyone`, `own`, `host`, `none`                     | Who may build, see [below](#who-may-build)          |
| `rules.max_players` | 32            | 1 to 200                                              | How many people fit                                 |
| `sky.time`          | 15            | 0 to 24                                               | Hour of the day; the sun stays there                |
| `sky.fog`           | 0.25          | 0 to 1                                                | How hazy the distance is                            |
| `sky.tint`          | automatic     | a colour                                              | Tints the haze                                      |
| `sky.weather`       | clear         | `clear`, `cloudy`, `fog`, `rain`, `storm`, `snow`, `changing` | `changing` picks a new one about every five minutes. It follows the clock of each device, so it is the same for everyone whose clock is right |
| `terrain.biome`     | `"meadow"`    | `meadow`, `island`, `desert`, `snow`, `neon`, `city`  | Ground, plants, light and what lies past the edge   |
| `terrain.size`      | 240           | 40 to 1000                                            | Length of each side                                 |
| `terrain.height`    | 10            | 0 to 120                                              | Height of the hills                                 |
| `terrain.seed`      | 1             | a whole number, 0 to 4294967295                       | Another number gives other hills                    |
| `terrain.flat`      | 24            | 0 to 500                                              | Ground within this distance of the centre is level  |
| `terrain.water`     | -100          | -100 to 100                                           | Height of the water; below -50 there is none        |

Hills, woods and a skyline are drawn past the edge. They are scenery: an invisible wall stops people at
the edge.

One file can hold 4,000 objects, of which 200 may move (crates, balls and cars), and be 8 MB in size.

## Objects

Every object has a `kind` and a `pos`, whose three numbers go from -1000 to 1000. The rest is optional. An object
whose kind is not in the list below is left out.

| Field      | Used by                                              | Meaning                                                               |
| ---------- | ---------------------------------------------------- | --------------------------------------------------------------------- |
| `size`     | all                                                  | `[width, height, length]`, up to 200 each                             |
| `rot`      | all                                                  | Rotation, -360 to 360                                                 |
| `color`    | most                                                 | Colour of the thing, of a tree's leaves or of a PeerGate's light      |
| `material` | `box`, `sphere`, `cylinder`, `ramp`, `building`      | See [materials](#materials)                                           |
| `text`     | `sign`, `peergate`, `car`                            | Words on a sign or above a PeerGate, or the body of a car             |
| `url`      | `model`, `lamp`                                      | A 3D model                                                            |
| `to`       | `peergate`                                           | Where it leads, see [addresses](#addresses)                           |
| `id`       | all                                                  | Letters and digits, 24 at most. Made for you when it is missing       |

`by` also appears in files. The Host writes it to remember who built something, so that only they can remove it.
It is a fingerprint, so nobody who reads the file can pose as the builder.

### Kinds

| Kind       | `pos` is its | Default size      | What it is                                                                                          |
| ---------- | ------------ | ----------------- | --------------------------------------------------------------------------------------------------- |
| `box`      | centre       | 2 x 2 x 2         | A block. Walls, floors and furniture are made of these                                              |
| `sphere`   | centre       | 2 x 2 x 2         | A solid ball that stays put                                                                         |
| `cylinder` | centre       | 2 x 2 x 2         | A pillar                                                                                            |
| `ramp`     | centre       | 3 x 1.5 x 4       | A slope                                                                                             |
| `tree`     | foot         | 3 x 6 x 3         | Its height counts. Oak, ash and aspen; pine in snow, cactus in the desert, glowing in neon          |
| `rock`     | centre       | 2 x 1.4 x 2       | A rock                                                                                              |
| `lamp`     | foot         | 0.3 x 3.5 x 0.3   | Lights its surroundings after dark. With a `url`, that model becomes its post                       |
| `crate`    | centre       | 1 x 1 x 1         | Can be pushed around. 0.2 to 6 m                                                                    |
| `ball`     | centre       | 1 x 1 x 1         | Rolls and bounces. 0.2 to 6 m                                                                       |
| `orb`      | centre       | 0.6 x 0.6 x 0.6   | Walk into it for a point. It returns after eight seconds                                            |
| `bounce`   | centre       | 2 x 0.3 x 2       | Throws people into the air                                                                          |
| `sign`     | centre       | 3 x 1.2 x 0.15    | Shows `text`, 80 characters at most, on both sides                                                  |
| `peergate` | foot         | 3 x 4 x 0.4       | A way to another Realm                                                                              |
| `model`    | foot         | its own           | Any glTF model from `url`                                                                           |
| `car`      | foot         | always the same   | Seats three. `text` picks the body: `sport` (the default), `sedan`, `suv`, `taxi` or `van`          |
| `building` | foot         | 14 x 21.6 x 12    | Windows, rooms and shops are drawn by themselves                                                    |

A car that has been left alone somewhere for a minute goes back to where the file puts it.

### Materials

`plaster` (the default), `metal`, `wood`, `stone`, `glass` and `glow`.

`brick`, `concrete`, `pavement`, `asphalt` and `corrugated` are photo-scanned, and look right on `box` and
`ramp`. A `building` takes `brick`, `concrete` or `glass`.

### 3D models

A `url` is either a file in the shared library, such as `"models/robot.glb"`, which lives in
`web/public/models`, or an `https` address that ends in `.glb`. An address on another site tells that site
the IP address of everyone who visits, and works only if the site allows other pages to load it.

Give a model a full `size` and it becomes solid, scaled to that height. Without one it keeps its natural
size and people walk through it.

```bash
npm run realms -- optimize chair.glb        # shrink a model and add it to the library
npm run realms -- fetch wooden_crate_01     # add a free scan from polyhaven.com
npm run realms -- person Female_Adult_05 Kim    # add a character that players can choose
```

The characters are `Female_Adult_01` to `17` and `Male_Adult_01` to `21` of Microsoft Rocketbox, which has
[pictures of them](https://github.com/microsoft/Microsoft-Rocketbox/tree/master/Assets/Avatars/Adults).

`optimize`, and `fetch` for models, need [glTF Transform](https://gltf-transform.dev)
(`npm install -g @gltf-transform/cli`). `fetch` for surfaces needs [ffmpeg](https://ffmpeg.org), and a new surface
also needs a line in `photos` in `web/src/game/materials.ts` before a file can name it as a `material`.

Phones slow down with too many different things on screen. Repeating the same model many times is cheap;
many different ones are not.

## A whole city

A `city` lays out streets, buildings, parks, traffic lights, traffic and passers-by from a few numbers and
the terrain's `seed`. Every device builds the same city by itself, so a big one costs nothing to send. With an odd
number of blocks, the one in the middle stays open for your own objects. With an even number a crossing is in the
middle, and people arrive among the cars unless you move `spawn`.

```json
{
  "name": "Midtown",
  "sky": { "time": 17, "weather": "changing" },
  "terrain": { "biome": "city", "seed": 5 },
  "city": { "blocks": 5, "cars": 60, "people": 200, "height": 80 }
}
```

| Field    | Default | Allowed                                             | Meaning                                       |
| -------- | ------- | --------------------------------------------------- | --------------------------------------------- |
| `blocks` | 0       | 0 to 12 at the default widths; 0 means no city      | Blocks along each side                        |
| `block`  | 62      | 40 to 90                                            | Width of a block                              |
| `road`   | 14      | 12 to 20                                            | Width of a street                             |
| `height` | 80      | 8 to 160                                            | Height of the tallest towers                  |
| `cars`   | 0       | 0 to 120                                            | Cars driving about. Half as many again are parked |
| `people` | 0       | 0 to 500                                            | People on the pavements. Only those nearby are drawn |

The terrain grows to fit the city, is level under it, and has no water, so an `island` becomes a `meadow`. Step in
front of a moving car and it stops for you; then you can take it.

## PeerGates

A PeerGate leads to the address in `to`. As you come near, it connects ahead of time, so that walking
through takes no wait. If the other Realm is not online, the PeerGate says so and stays shut.

Every Realm you reach through a PeerGate has one that leads back.

### Addresses

| Address                     | Leads to                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| `realm:neon`                | Another Realm with the same host or on the same server                                         |
| `p2p:name~hostkey`          | A Realm on somebody's computer or in their browser tab. The key proves that it is really theirs |
| `wss://example.org/ws/name` | A Realm on a central server. A page on `https` can only reach `wss`, not `ws`                  |

The host prints its `p2p:` addresses when it starts, and Invite shows the address of the Realm you are in.

## Who may build

| `rules.build` | Who may add things | Who may remove things                                  |
| ------------- | ------------------ | ------------------------------------------------------ |
| `everyone`    | everyone           | everyone                                               |
| `own`         | everyone           | the one who built it, and the host                     |
| `host`        | the host           | the host                                               |
| `none`        | nobody             | nobody                                                 |

The host is you, when the Realm runs in your own browser tab, or anyone who has the admin key of the
[central server](../README.md#from-a-central-server) that it runs on. To change a Realm that was opened with `npm run host`,
edit its file.

Everybody builds at most 40 m away from where they stand. Visitors also leave 3 m free around the place where
people arrive, so that nobody is walled in, build nothing longer than 12 m, and cannot use models from other
sites.

The central server and `npm run host` save what people build into the file about two seconds later, so keep a copy
of a Realm you care about. If you edit the file in that moment, your edit wins. A Realm that was made in a browser is
kept in that browser. On a page without a server, a Realm from the list runs in the tab of whoever opens it, and
what is built there is gone when the last one leaves.
