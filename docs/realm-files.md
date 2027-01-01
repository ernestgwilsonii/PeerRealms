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
the nearest one, but a side of an object and the measures of a city get their default when they are 0 or less. A word
that is not known is replaced or left out. The game says nothing about any of this. The next command does, and it also
finds what is buried, hangs in the air or leads nowhere:

```bash
npm run realms -- check my-realm
```

These mistakes stop a file from opening:

- It is not valid JSON: a comma too many or too few, or a comment.
- An invisible mark stands in front of the first `{`, as some editors on Windows write it. `check` calls it an
  unexpected token. Save the file as UTF-8 without BOM.
- The same field stands twice in one object.
- A value has the wrong type, such as text where a number belongs.
- A position, a size or a rotation does not have exactly three numbers.
- `max_players`, `seed`, `blocks`, `cars` or `people` is negative, a fraction or above 4294967295.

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
- People are 1.7 m tall, 1 m when they crouch, and jump 1.5 m high. They get up steps of 0.5 m, and up a whole flight of
  them if each is at least 0.3 m deep. They walk up slopes of 35 degrees and run up slopes of 40. Cars get over kerbs of
  0.35 m and up slopes of 40 degrees.

## The Realm itself

| Field               | Default       | Allowed                                               | Meaning                                             |
| ------------------- | ------------- | ----------------------------------------------------- | --------------------------------------------------- |
| `name`              | `"New realm"` | 40 characters                                         | Shown on the start page and in the corner           |
| `author`            | empty         | 40 characters                                         | Who made it                                         |
| `description`       | empty         | 200 characters                                        | Shown on the start page                             |
| `spawn`             | `[0, 2, 0]`   | -1000 to 1000 each                                    | Where people arrive, never below the ground         |
| `rules.build`       | `"own"`       | `everyone`, `own`, `host`, `none`                     | Who may build, see [below](#who-may-build)          |
| `rules.max_players` | 32            | 1 to 200                                              | How many people fit                                 |
| `rules.weapons`     | `"none"`      | `practice`, `none`                                    | Whether people have weapons to try on targets, see [below](#weapons-to-practise-with) |
| `sky.time`          | 15            | 0 to 24                                               | Hour of the day; the sun stays there. It gets dark at about 18.2, and light at 5.8 |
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

One file can hold 4,000 objects, of which 200 may move (crates, balls and cars) and 400 may be a `sphere` with unequal
sides. More of these two kinds stay in the file, but nobody sees them. What comes after the 4,000th object is lost as
soon as somebody builds there. The file can be 8 MB in size.

## Objects

Every object has a `kind` and a `pos`, whose three numbers go from -1000 to 1000. The rest is optional. An object
whose kind is not in the list below is left out.

| Field      | Used by                                              | Meaning                                                               |
| ---------- | ---------------------------------------------------- | --------------------------------------------------------------------- |
| `size`     | all                                                  | `[width, height, length]`, up to 200 each                             |
| `rot`      | all                                                  | Rotation. 370 degrees are the same as 10                              |
| `color`    | all but `model`                                      | Colour of the thing, of a tree's leaves or of a PeerGate's light      |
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
| `sphere`   | centre       | 2 x 2 x 2         | A solid ball that stays put. With unequal sides it is flat or long                                  |
| `cylinder` | centre       | 2 x 2 x 2         | A pillar, round or oval                                                                             |
| `ramp`     | centre       | 3 x 1.5 x 4       | A slope                                                                                             |
| `tree`     | foot         | 3 x 6 x 3         | Its height counts. Oak, ash and aspen; pine in snow, cactus in the desert, glowing in neon          |
| `rock`     | centre       | 2 x 1.4 x 2       | A rock                                                                                              |
| `lamp`     | foot         | 0.3 x 3.5 x 0.3   | Shines after dark. Only the nearest ones light up what is around them: 2 on a weak phone, 8 on a good computer. With a `url`, that model becomes its post |
| `crate`    | centre       | 1 x 1 x 1         | Can be pushed around. 0.2 to 6 m                                                                    |
| `ball`     | centre       | 1 x 1 x 1         | Rolls and bounces. 0.2 to 6 m                                                                       |
| `orb`      | centre       | 0.6 x 0.6 x 0.6   | Walk into it for a point. It returns after eight seconds                                            |
| `bounce`   | centre       | 2 x 0.3 x 2       | Throws people into the air                                                                          |
| `sign`     | centre       | 3 x 1.2 x 0.15    | Shows `text` on one line, on both sides, in dark letters if its `color` is bright. 80 characters at most, but more than about 40 get squeezed |
| `peergate` | foot         | 3 x 4 x 0.4       | A way to another Realm                                                                              |
| `model`    | foot         | its own           | A 3D model from `url`, always in the pose of its file                                               |
| `car`      | foot         | always the same   | Seats three. `text` picks the body: `sport` (the default), `sedan`, `suv`, `taxi` or `van`          |
| `building` | foot         | 14 x 21.6 x 12    | Windows, rooms and shops are drawn by themselves                                                    |

A car that has been left alone somewhere for a minute goes back to where the file puts it.

### Materials

`plaster` (the default), `metal`, `wood`, `stone`, `glass` and `glow`.

`brick`, `concrete`, `pavement`, `asphalt`, `corrugated` and `lawn` (short grass) are photo-scanned, and look right on
`box` and `ramp`. A `building` takes `brick`, `concrete` or `glass`.

### 3D models

A `url` is either a file in the shared library, such as `"models/robot.glb"`, which lives in
`web/public/models`, or an `https` address that ends in `.glb`. An address on another site tells that site
the IP address of everyone who visits, and works only if the site allows other pages to load it.

Without a `size` a model keeps its own, and people walk through it. A height alone, as in `[0, 1.2, 0]`, only scales it. With
all three numbers it is solid as well: an invisible box of that size, which people bump into and stand on. If the model
does not load, they see that box in its place.

| Command                                        | What it does                                      |
| ---------------------------------------------- | ------------------------------------------------- |
| `npm run realms -- optimize chair.glb`         | Shrinks a model and adds it to the library        |
| `npm run realms -- fetch wooden_crate_01`      | Adds a free scan from polyhaven.com               |
| `npm run realms -- person Female_Adult_05 Kim` | Adds a character that players can choose          |

The characters are `Female_Adult_01` to `17` and `Male_Adult_01` to `21` of Microsoft Rocketbox, which has
[pictures of them](https://github.com/microsoft/Microsoft-Rocketbox/tree/master/Assets/Avatars/Adults).

`optimize`, and `fetch` for models, need [glTF Transform](https://gltf-transform.dev)
(`npm install -g @gltf-transform/cli`). They say how big the model is, and print a line for your file. A model that had the
same name is replaced, but `car` and `trees` are refused, because the game itself loads those two. Do not copy models into
the library by hand: some hold what the page cannot read. If one is too heavy for phones, `--error 0.01` lets its surface
move by 1% of its size, and `--texture 512` makes its pictures smaller.

`fetch` for surfaces needs [ffmpeg](https://ffmpeg.org). A surface is three pictures in `web/public/textures`: its colour,
its bumps (`_n`) and its roughness (`_r`). It needs all three. Its name has 12 characters at most and must not be taken
yet. Before a file can name it as a `material`, it needs a line in `photos` in `web/src/game/materials.ts`.

`person` downloads about 70 MB for each character into `.cache/peerrealms-people` in your home folder, which you may delete
afterwards.

`npm start` serves the page as it was when it started, so start it again after adding something. `npm run dev` shows it at
once.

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

## Weapons to practise with

With `"weapons": "practice"` in `rules`, everybody who comes in has a pistol, a rifle and a bow. A shot goes 100 m at
most, leaves a mark, and knocks a light `crate` or `ball` over. It never hurts anybody. What has fallen stands up again when
nothing has moved for 8 seconds and nobody is near. What cannot stay where it was built is left where it lies. Some words
have a meaning there when a thing has them as its `id`:

| `id`                   | What people can do                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `target`               | Hit it. Every `id` that begins with this word counts: `target20`, `targethut`             |
| `key`, `lamp`, `crown` | Pick it up, and put it down somewhere else                                                |
| `barrel`               | Carry it in both arms, where it looks like a small keg                                    |
| `chest`                | Open it. Then its `lid` is hidden, and `gem1` to `gem5` are hidden as people take them    |
| `door`                 | Open it once they have the key. Then it is hidden                                         |

Targets can be hit from afar. For the rest, people have to come within 3 m. A thing can have several parts, such as `key`,
`key1` and `key2`: they are hidden together, and the one without a number is the one to come near to. What is hidden can
still be bumped into, so let a door lie flat, on something dark. Everybody opens and takes for themselves: the others
still see it all in its place.
