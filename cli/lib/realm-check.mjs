/**
 * What is wrong with a Realm file. The core puts a file right without a word: it moves numbers to their limits, leaves
 * out what it does not know, and lets things lie below the ground. This says so.
 */
import { Client, clean_realm } from '../../host/lib/core.mjs'
import { bodies } from '../../web/src/game/cars.ts'
import { surfaceOf } from '../../web/src/game/materials.ts'
import { isBiome } from '../../web/src/shared/new-realm.ts'
import { quoted } from './words.mjs'

const show = value => (typeof value === 'string' ? quoted(value) : (value ?? 'nothing'))

/** Every value in a file that the core reads differently, such as "sky.time: 25 is read as 24". */
export function changes(file) {
  const compare = (written, read, path) => {
    if (written !== null && typeof written === 'object')
      return Object.keys(written).flatMap(key => compare(written[key], read?.[key], [...path, key]))
    // The core leaves out what is zero or empty, and whole turns. Its numbers are half as precise as JavaScript's.
    const whole = path.at(-2) === 'rot' ? 360 : Infinity
    const same =
      typeof written === 'number' ? Math.fround(written) % whole === Math.fround(read ?? 0) : written === (read ?? '')
    if (same) return []
    const name = path.map(key => (/^\w+$/.test(key) ? key : quoted(key))).join('.')
    if (read && typeof written === 'string' && written.startsWith(read))
      return [`${name}: only the first ${read.length} characters are kept`]
    return [`${name}: ${show(written)} is read as ${show(read)}`]
  }
  return compare(JSON.parse(file), JSON.parse(clean_realm(file)), [])
}

/** People place things by eye. What stands wrong by more than this, in metres, is a mistake. */
const LITTLE = 0.5
/** Kinds whose `pos` is their foot. That of all others is their centre. */
export const onFoot = ['tree', 'lamp', 'peergate', 'model', 'car', 'building']
/** Kinds that need something under them. Walls, roofs, signs and orbs may hang, and models on a wall do. */
const heavy = ['tree', 'lamp', 'peergate', 'car', 'building', 'crate', 'ball', 'rock']
const metres = n => `${n.toFixed(1)} m`

/** What is wrong with where an object stands. `ground` is a Client that is in this Realm. */
function standing({ kind, pos: [x, y, z], rot = [0, 0, 0], size = [0, 0, 0] }, terrain, ground) {
  if (Math.max(Math.abs(x), Math.abs(z)) > terrain.size / 2) return ['is past the edge, where nobody can go']
  const [pitch, turn, roll] = rot.map(degrees => (degrees * Math.PI) / 180)
  const [w, h, l] = size
  const tall =
    Math.abs(Math.cos(pitch) * Math.sin(roll)) * w +
    Math.abs(Math.cos(pitch) * Math.cos(roll)) * h +
    Math.abs(Math.sin(pitch)) * l
  const foot = onFoot.includes(kind) ? y : y - tall / 2

  // Under its middle and its corners. One is enough for a crate that lies on two others. A house needs them all.
  const spread = { crate: 0.4, building: 0.5 }[kind] ?? 0
  const under = [
    [0, 0],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ].map(([a, b]) => {
    const [dx, dz] = [a * w * spread, b * l * spread]
    const px = x + dx * Math.cos(turn) + dz * Math.sin(turn)
    const pz = z - dx * Math.sin(turn) + dz * Math.cos(turn)
    const above = foot - ground.height_at(px, pz)
    // Below the ground there is nothing to look for.
    const [down = above] = above > LITTLE ? ground.ray(px, foot - 0.01, pz, 0, -1, 0, above) : []
    return { above, gap: Math.min(above, down) }
  })
  const deep = -under[0].above
  const wet = terrain.water - foot
  const gaps = under.map(u => u.gap)
  const gap = kind === 'building' ? Math.max(...gaps) : Math.min(...gaps)

  // A model without a size has its own, which is not known here.
  if (deep > (tall || LITTLE)) return [`lies ${metres(deep - tall)} below the ground`]
  if (!heavy.includes(kind)) return []
  if (deep > LITTLE && kind !== 'rock') return [`stands ${metres(deep)} deep in the ground`]
  if (['crate', 'ball'].includes(kind) && wet > -LITTLE) return [] // They float.
  if (wet > LITTLE && kind !== 'rock') return [`stands ${metres(wet)} deep in the water`]
  // A ball may drop and bounce.
  if (gap > LITTLE && kind !== 'ball') return [`hangs ${metres(gap)} in the air`]
  return []
}

/** What is wrong with one object, whose cleaned copy is `kept`. */
function* about(written, kept, { terrain, ground, hasRealm, hasModel }) {
  const { kind, material = '', text = '', url = '', to = '' } = kept
  yield* changes(JSON.stringify({ objects: [written] })).map(line => line.replace('objects.0.', ''))
  if (surfaceOf(material) !== material && material)
    yield `there is no material ${quoted(material)}, so it becomes plaster`
  if (kind === 'car' && text && !bodies.includes(text)) yield `there is no car ${quoted(text)}, so it becomes sport`
  if (kind === 'peergate' && !to) yield 'leads nowhere: it needs an address in "to"'
  if (to.startsWith('realm:') && !hasRealm(to.slice('realm:'.length))) yield `leads to ${to}, which does not exist`
  if (url.startsWith('models/') && !hasModel(url)) yield `needs ${quoted(url)}, which is not in web/public`
  // What people built in the game may hang: on a wall, or where somebody took away what was below it.
  if (!written.by) yield* standing(kept, terrain, ground)
}

/**
 * Everything to put right in the text of a Realm file, a line for each. `hasRealm` knows the names of the other
 * Realms, and `hasModel` what is in the library.
 */
export function mistakes(file, known) {
  let ground
  try {
    ground = new Client(file)
  } catch (e) {
    return [`does not open: ${e.message}`]
  }
  const { objects = [], ...rest } = JSON.parse(file)
  const { terrain, spawn, objects: all } = JSON.parse(clean_realm(file))
  const found = changes(JSON.stringify(rest))
  if (!isBiome(terrain.biome))
    found.push(`terrain.biome: there is no ${quoted(terrain.biome)}, so it looks like a meadow`)

  let usable = 0
  for (const [i, written] of objects.entries()) {
    const [kept] = JSON.parse(clean_realm(JSON.stringify({ objects: [written] }))).objects
    const name = `objects[${i}], ${kept?.kind ?? quoted(written.kind ?? '')} at ${(written.pos ?? [0, 0, 0]).join(', ')}`
    if (kept) usable++
    if (!kept && written.kind === 'model')
      found.push(`${name}: is left out, ${quoted(written.url ?? '')} is no model's address`)
    else if (!kept) found.push(`${name}: is left out, there is no such kind`)
    else for (const line of about(written, kept, { ...known, terrain, ground })) found.push(`${name}: ${line}`)
  }
  if (all.length < usable) found.push(`${usable - all.length} objects are too many and are left out`)

  const [x, y, z] = spawn
  if (Math.max(Math.abs(x), Math.abs(z)) > terrain.size / 2)
    found.push('spawn: is past the edge, where people fall and fall')
  else if (ground.ray(x, Math.max(y, ground.height_at(x, z) + 1), z, 0, 1, 0, 1)[0] === 0)
    found.push('spawn: people arrive inside something solid')
  return found
}
