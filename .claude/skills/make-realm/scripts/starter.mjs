/**
 * A small village, written by a script: a start for your own. It works only from the realms folder. Copy it there as
 * realms/my-place.mjs, run `node realms/my-place.mjs`, and it writes realms/my-place.json beside itself. Then change it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { realmText } from '../cli/lib/realm-files.mjs'
import { Client } from '../host/lib/core.mjs'

const realm = {
  name: 'My Place',
  description: 'A line that people read as they arrive',
  sky: { time: 7.5, fog: 0.15, weather: 'clear' },
  terrain: { biome: 'meadow', size: 240, height: 18, seed: 8, flat: 36 },
  spawn: [0, 1, 15],
}

/** The land without anything on it, to ask how high it is. */
const land = new Client(JSON.stringify({ terrain: realm.terrain }))
const round = v => Math.round(v * 100) / 100
/** A place on the ground, hills included, or `up` metres above it. */
const on = (x, z, up = 0) => [x, land.height_at(x, z) + up, z].map(round)

let dice = 1
/** Chance, but the same each time the script runs. */
const between = (a, b) => {
  dice = (dice * 16807) % 2147483647
  return round(a + (dice / 2147483647) * (b - a))
}

/**
 * For the parts of something that stands at x, z and is turned: [to its right, up, to its front]. `rot` is that of the
 * part before the whole is turned. Parts keep their tilt, because the middle number of `rot` is applied last.
 */
function at(x, z, turn) {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
  const y = land.height_at(x, z)
  return (kind, [dx, dy, dz], size, look, [rx, ry, rz] = [0, 0, 0]) => ({
    kind,
    pos: [x + dx * cos + dz * sin, y + dy, z - dx * sin + dz * cos].map(round),
    rot: [rx, turn + ry, rz].map(round),
    size: size.map(round),
    ...look,
  })
}

/** A house to walk into, with light in its windows: w wide, d deep, walls h high. Its door faces +z when `turn` is 0. */
function house(x, z, turn, color, { w = 7, d = 8, h = 2.9, gable = 2.6, roof = '#6d4a3a' } = {}) {
  const put = at(x, z, turn)
  const wall = { color, material: 'wood' }
  const trim = { color: '#f1ead9', material: 'wood' }
  const both = [-1, 1]
  const eaves = w / 2 + 0.6
  const slope = Math.atan2(gable, w / 2)
  const window = (dx, dz, ry) => [
    put('box', [dx, 1.75, dz], [1.2, 1.2, 0.36], { color: '#ffb760', material: 'glow' }, [0, ry, 0]),
    put('box', [dx, 1.75, dz], [0.08, 1.2, 0.42], trim, [0, ry, 0]),
    put('box', [dx, 1.75, dz], [1.2, 0.08, 0.42], trim, [0, ry, 0]),
    put('box', [dx, 1.08, dz], [1.5, 0.12, 0.6], trim, [0, ry, 0]),
  ]
  return [
    put('box', [0, 0.1, 0], [w, 0.2, d], { color: '#6f4d33', material: 'wood' }),
    put('box', [0, 0.2 + h / 2, 0.15 - d / 2], [w, h, 0.3], wall),
    ...both.map(k => put('box', [k * (w / 2 - 0.15), 0.2 + h / 2, 0], [0.3, h, d - 0.6], wall)),
    // The front leaves a door open, 1.6 m wide and 2.3 m high.
    ...both.map(k => put('box', [k * (w / 4 + 0.4), 0.2 + h / 2, d / 2 - 0.15], [w / 2 - 0.8, h, 0.3], wall)),
    put('box', [0, 0.2 + (h + 2.3) / 2, d / 2 - 0.15], [1.6, h - 2.3, 0.3], wall),
    // A frame, or nobody sees from afar that this is the door.
    ...both.map(k => put('box', [k * 0.88, 1.3, d / 2 - 0.1], [0.16, 2.2, 0.5], trim)),
    put('box', [0, 2.5, d / 2 - 0.1], [1.92, 0.2, 0.5], trim),
    // Each gable is two thin ramps with their high ends together.
    ...both.flatMap(f =>
      both.map(k =>
        put('ramp', [(k * w) / 4, 0.2 + h + gable / 2, f * (d / 2 - 0.15)], [0.3, gable, w / 2], wall, [0, k * 90, 0]),
      ),
    ),
    ...both.map(k =>
      put(
        'box',
        [(k * eaves) / 2, 0.35 + h + gable - (eaves / 2) * Math.tan(slope), 0],
        [eaves / Math.cos(slope), 0.25, d + 1.4],
        { color: roof, material: 'wood' },
        [0, 0, (-k * slope * 180) / Math.PI],
      ),
    ),
    ...both.flatMap(k => [...window(k * (w / 4 + 0.45), d / 2 - 0.15, 0), ...window(k * (w / 2 - 0.15), 0, 90)]),
    put('lamp', [w / 2 - 0.7, 0.2, 0.7 - d / 2], [0.2, 2.1, 0.2], { color: '#ffc27a' }),
    put('box', [-1.4, 0.95, -1], [1, 0.1, 1.8], { color: '#a87d52', material: 'wood' }),
    put('box', [-1.4, 0.55, -1], [0.2, 0.7, 1.2], trim),
  ]
}

const paving = { color: '#d9d2c8', material: 'pavement' }
const objects = [
  // What people see first: a tall tree on the square, and a house behind it.
  { kind: 'tree', pos: on(0, 0), size: [7, 12, 7] },
  { kind: 'cylinder', pos: on(0, 0, 0.15), size: [4, 0.3, 4], material: 'stone' },
  { kind: 'cylinder', pos: on(0, 0), size: [16, 0.12, 16], ...paving },
  { kind: 'box', pos: on(0, 12), size: [3, 0.1, 10], ...paving },
  { kind: 'box', pos: on(0, -10), size: [3, 0.1, 8], ...paving },
  ...house(0, -18, 0, '#8a5a3c'),
  ...house(-15, 3, 80, '#b0483a'),
  ...house(15, 3, 280, '#4f6f86'),
  { kind: 'peergate', pos: on(10, -10), rot: [0, -25, 0], text: 'Meadow Crossroads', to: 'realm:meadow' },
  { kind: 'car', pos: on(-8, -3), text: 'suv', color: '#d9a441' },
  ...[-5, 5].flatMap(x => [on(x, 9), on(x, -9)]).map(pos => ({ kind: 'lamp', pos, color: '#ffc27a' })),
]
// Woods on the hills, clear of the village.
for (let i = 0; i < 130; i++) {
  const [way, far, tall] = [between(0, 2 * Math.PI), between(34, 112), between(6, 11)]
  objects.push({
    kind: 'tree',
    pos: on(Math.cos(way) * far, Math.sin(way) * far, -0.15),
    size: [tall / 2, tall, tall / 2],
  })
}

// What people have built in there meanwhile stays: the game marks it with `by`.
const file = import.meta.filename.replace(/mjs$/, 'json')
const built = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).objects.filter(o => o.by) : []
writeFileSync(file, realmText({ ...realm, objects: [...objects, ...built] }))
console.log(`${objects.length} objects, and ${built.length} built by people`)
