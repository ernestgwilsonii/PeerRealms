---
name: add-models
description: Gets 3D models, characters and photo textures into PeerRealms. Finds free ones, shrinks them for phones, puts them into a Realm in their real size, makes them solid and credits their makers. Use when somebody has a .glb, .gltf, .fbx, .obj or .blend file, wants a real-looking bench, statue or other object in their world, wants to play as somebody else (avatar, character, skin), wants a marble, wood or tile floor (texture), asks which models are free to use, or when a model is giant, tiny, invisible, lying down, floating, not solid or makes phones slow.
---

# Add models, characters and surfaces

First read [3D models](../../../docs/realm-files.md#3d-models), [objects](../../../docs/realm-files.md#objects) and
[materials](../../../docs/realm-files.md#materials). This page holds what they do not say.

Look at the [licence](#licences-and-credits) before anything else. Ask the person before you download something (say
from where, and how many MB) and before you install glTF Transform or ffmpeg. Keep `npm run dev -- --no-open` running in
the background while you work ([run-peerrealms](../run-peerrealms/SKILL.md)): it shows new files at once.

## A thing: a model

1. **Is it there already?** `node .claude/skills/add-models/scripts/library.mjs` lists the library, with the full `size`
   of each model.
2. **Find one**, if the person has no file. `node .claude/skills/add-models/scripts/find.mjs bench` asks Poly Haven,
   where everything is free, and downloads nothing. It prints ids with metres, polygons and MB. Look at the pictures,
   and let the person choose.
3. **Add it.** After the id you may give it a name of your own. A file keeps its name, so first give a simple one to a
   `scene.gltf`, and to every file with a quote, `$`, `%` or `&` in its name. Put a .gltf from somebody else into a new
   folder, alone with the files that came with it: it can name any file beside it, and `optimize` puts that into the
   library, where everybody can read it.

   ```bash
   npm run realms -- fetch painted_wooden_bench bench
   npm run realms -- optimize 'My Chair.glb'
   ```

   `optimize` reads .glb and .gltf. Have .fbx, .obj, .blend and .stl exported as .glb first, for example from Blender.
   Do not copy files into the library by hand: some hold what the page cannot read. A model that had the same name is
   replaced, and the last lines say so. `car` and `trees` are refused, because the game itself loads those two.
4. **Read what it prints**, and run it again until both are right:
   - The height. Many files are in centimetres: if "95 m high" should be 0.95 m, divide all of `size` by 100.
   - The weight. One piece of furniture should stay below 5,000 triangles, 5 draw calls and 400 KB. If not, add
     `--error 0.01`, then 0.03: its surface may move by 1% or 3% of its size, so look at thin parts afterwards.
     `--texture 512` makes the pictures smaller. `fetch` begins with 0.01 and 512. Every material with a picture is a
     draw call, and only another model helps against that. If the number of triangles hardly falls, each face probably
     has corners of its own, for flat shading. Export the file again without normals (Blender: Data > Mesh > Normals):
     the page shades it flat by itself.
5. **Place it** with the printed line and a `pos` of your own. If it lies on its back, `"rot": [-90, 0, 0]` puts it up.
   It turns around its foot, so raise `pos` by half of the third number of `size`, which is its height now.
6. **Choose what is solid.** The picture only follows the middle number of `size`. All three together are one invisible
   box, and that is what people bump into and stand on, whatever is drawn inside.
   - Crate, barrel, statue: keep the printed `size`. (If the file holds two barrels, the gap is solid as well.)
   - Chair, table, arch, stairs: give only the height, which is not solid, and hide plain boxes inside the shape. For a
     chair one in the seat is enough. People are 0.7 m wide, and a solid backrest leaves them hanging above the seat.
     Whatever is no higher than 0.5 m stops nobody: they walk up onto it.

   ```json
   { "kind": "model", "pos": [0, 0, -4], "size": [0, 0.95, 0], "url": "models/my-chair.glb" },
   { "kind": "box", "pos": [0, 0.42, -4], "size": [0.48, 0.05, 0.48] }
   ```

7. **Try it** in a test Realm (`npm run realms -- new "Chair test"`). Put the thing at `[0, 0, -4]` and let somebody
   fall onto it with `"spawn": [0.2, 3, -4.18]`: the first player after a change of the file arrives 0.2 m left of
   `spawn` and 0.18 m behind it, later ones elsewhere. Look with
   `node tools/shot.mjs "http://localhost:15160/#realm:chair-test" target/chair.png 4`. In the `pos` it prints, x and z are now
   those of the thing, and y minus 0.87 is the height of what carries them: 0 is the ground, 0.45 the seat of this
   chair, 0.95 the top of a full `size`. No line may say `model did not load`, and in the picture no hidden box may
   stick out. Delete the test Realm afterwards.
8. **Credit it** (see below), and run `npm run check`.

**Who sees it.** `npm start` and `share` serve a copy of the page that they make when they start: stop them and start
them again after adding something. Friends get models and characters from the page they opened, not from your Realm. If
that is not your page, they see a plain box instead of a solid model, nothing at all instead of any other model, and you
as a different character ([host-realms](../host-realms/SKILL.md)).

## Somebody to play as: a character

**One more like those on the start screen**, if none of them will do: `npm run realms -- person Female_Adult_05 Kim`
needs no other program, but downloads about 70 MB from GitHub into `.cache/peerrealms-people` in the home folder, which
may be deleted afterwards. It writes `<id>.glb`, `<id>.webp` and an entry in `people.json`, all in `web/public/people`.
The credit is there already. Look at them like this (in PowerShell `$env:EVAL = "..."` first, and then the rest):

```bash
EVAL="localStorage.look='Female_Adult_05'; peerrealms.enter('realm:desert').then(() => new Promise(r => setTimeout(r, 4000)))" node tools/shot.mjs "http://localhost:15160/#realm:meadow" target/kim.png 1
```

**Any other character** (an avatar of their own, VRM, Mixamo, a hero from a game, but also the police officers and
children of Rocketbox) cannot be added like that. Say so before anybody downloads something. All characters share the
moves in `women.glb` and `men.glb`, so a file needs the bones of Rocketbox, two skinned meshes `near` and `far` on one
skeleton, and one material with a colour picture, as `tools/people.mjs` makes them. With other bones they stand there
with their arms out. Without the bone `Bip01`, or on phones without the picture, whoever chose them cannot enter any
Realm. What does work is a statue: add it as a model.

## A floor or a wall: a surface

1. `node .claude/skills/add-models/scripts/find.mjs marble surfaces` finds one. Note its metres per repeat.
2. `npm run realms -- fetch marble_01 marble` adds it: three pictures, all needed. The name may have 12 characters,
   because a Realm keeps no more of it. The command refuses a longer one, and a surface that lacks a picture. From other
   sources you need the same three, as webp in `web/public/textures`: the colour under the name itself, `_n` (a normal
   map of the OpenGL kind) and `_r` (roughness: black shines, white is dull). A photo of the person's own has to be
   square, or it is squeezed, and its edges must fit together: cut it to whole tiles. Its `every` is the metres it
   shows. Add a plain `#8080ff` and a plain grey as the other two.
3. Add `marble: { every: 1.5 },` to `photos` in `web/src/game/materials.ts`, with the metres per repeat. A little more
   hides the repetition. Bare metal also gets `metal: 0.6`.
4. Add the name to [materials](../../../docs/realm-files.md#materials) and to `CREDITS.md`. Leave the comment in
   `manifest.rs` alone: any change in `crates/core` means compiling it again.
5. Try `{ "kind": "box", "pos": [0, 0, 0], "size": [12, 0.2, 12], "material": "marble" }`, look at it, `npm run check`.
   The picture lies still in the Realm and does not turn with the box. So give a tiled floor no `rot`, and put its edges
   at multiples of one tile.

## Licences and credits

The repository and every published page give the file itself to everybody, for any purpose. Its licence must allow that.
(What never leaves the person's computer only has to be allowed for them. Keep it out of commits.)

- **Fine**: CC0, public domain, CC BY, MIT, Apache 2.0. Everything from Poly Haven, [Kenney](https://kenney.nl) (simple
  shapes) and [ambientCG](https://ambientcg.com) (surfaces) is CC0. On Sketchfab read the page of the model itself.
- **Not fine**: NC (not commercial), ND (no changes, and shrinking is one), "personal" or "editorial" use, royalty-free
  licences of shops, Mixamo, anything out of a game or a film, and what names no licence. About SA (share alike) ask the
  owner.
- **The person's own work**: ask whether they made all of it, the pictures inside the model too, whether everybody may
  use it for anything (CC0), and which name to write. For the source write "their own work".

`CREDITS.md` names each file in backticks, without its ending. From Poly Haven add it to "Street furniture" or to
"Ground, walls and roads", with its id if you gave it another name: "`marble` is marble_01". Anything else gets a line
like that of `car`: title, maker, licence and source, both with a link, and that it was changed. CC BY asks for all of
these. For MIT and Apache also put the text of the licence into `LICENSES`. `npm run check` fails while an entry is
missing, for a character too, unless it is one of Rocketbox.

## When it goes wrong

| You see | Because | Do this |
| --- | --- | --- |
| Nothing or a plain box, and `model did not load` | The page has no such file, or another site does not let pages load it | Start `npm start` again. Use the library, not an `https` address |
| Nothing, and no message | The Realm lost the object: its `url` needs `models/` or `https://` in front, `.glb` at the end and no spaces | `npm run check` names the Realm |
| It does not move | The page shows a model in the pose of its file, never its animations | Tell the person |
| `setKTX2Loader must be called` | Its pictures are KTX2 | Export it again with PNG or JPEG pictures |
