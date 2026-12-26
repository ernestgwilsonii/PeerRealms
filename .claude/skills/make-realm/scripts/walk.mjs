/**
 * Walks or drives through a Realm file with the real rules of the game. Needs no browser and no server:
 *
 *   node .claude/skills/make-realm/scripts/walk.mjs my-realm 0,8 4,-3 9,-20
 *   node .claude/skills/make-realm/scripts/walk.mjs my-realm drive 0,-40 30,-60
 *
 * From where people arrive it goes in a straight line to each place (x,z) in turn. When it gets stuck it names the
 * object in the way, goes on to the next place, and ends with exit code 1. `run` holds Shift. `drive` first goes to the
 * nearest car and gets in; `drive run` drives as fast as it can.
 */
import { existsSync, readFileSync } from 'node:fs'
import { onFoot } from '../../../../cli/lib/realm-check.mjs'
import { Client, Host } from '../../../../host/lib/core.mjs'

const [realm = '', ...words] = process.argv.slice(2)
const name = realm.replace(/\.json$/, '')
const isPlace = word => /^-?\d*\.?\d+,-?\d*\.?\d+$/.test(word)
const places = words.filter(isPlace).map(w => w.split(',').map(Number))
const buttons = words.includes('run') ? 2 : 0
if (!places.length || words.some(w => !isPlace(w) && !['run', 'drive'].includes(w))) {
  console.error('Usage: node .claude/skills/make-realm/scripts/walk.mjs <realm> [run] [drive] x,z [x,z ...]')
  process.exit(1)
}

const file = new URL(`../../../../realms/${name}.json`, import.meta.url)
if (!existsSync(file)) {
  console.error(`There is no Realm "${name}" in realms`)
  process.exit(1)
}
let host
try {
  host = new Host(readFileSync(file, 'utf8'))
} catch (e) {
  console.error(`${name} does not open: ${e.message}`)
  process.exit(1)
}
const me = host.join('walker', 'Walker', '', '', false)
const client = new Client(JSON.stringify(JSON.parse(host.drain()[1]).realm))
const { objects, terrain } = JSON.parse(client.realm())

let steps = 0
/** One sixtieth of a second, looking to `yaw`. `forward` is 1 at most, `right` steers a car. */
function step(forward, right, yaw) {
  const packet = client.step(right, -forward, yaw, buttons)
  if (packet.length) host.on_input(me, packet)
  if (host.step() || !steps) client.on_snapshot(host.snapshot(me), (steps * 1000) / 60)
  host.drain()
  steps++
}
/** The middle of the body: 0.87 m above the feet. */
const where = () => [...client.view((steps * 1000) / 60, 1).slice(1, 4)]
/** Adding 0 makes "0.0" of what would be "-0.0". */
const short = n => (Math.round(n * 10) / 10 + 0).toFixed(1)
/** @param {number[]} middle */
const show = ([x, y, z]) => `${short(x)}, ${short(z)} (feet at ${short(y - 0.87)})`

/** The number and kind of the object that has this point on its outside. */
function owner(point) {
  const spin = (a, b, angle) => [a * Math.cos(angle) - b * Math.sin(angle), a * Math.sin(angle) + b * Math.cos(angle)]
  const i = objects.findIndex(({ kind, pos, rot = [0, 0, 0], size }) => {
    if (!size) return false
    const half = size.map(s => s / 2)
    const lift = onFoot.includes(kind) ? half[1] : 0
    const [pitch, turn, roll] = rot.map(degrees => (degrees * Math.PI) / 180)
    let [x, y, z] = [point[0] - pos[0], point[1] - pos[1] - lift, point[2] - pos[2]]
    ;[x, z] = spin(x, z, turn)
    ;[y, z] = spin(y, z, -pitch)
    ;[x, y] = spin(x, y, -roll)
    return [x, y, z].every((d, n) => Math.abs(d) < half[n] + 0.05)
  })
  return i < 0
    ? 'the ground, the city or the edge'
    : `objects[${i}], ${objects[i].kind} at ${objects[i].pos.join(', ')}`
}

/**
 * What a person would walk into, anywhere between their ankles and the top of their head.
 * @param {number[]} middle
 */
function ahead([x, y, z], yaw) {
  const [dx, dz] = [-Math.sin(yaw), -Math.cos(yaw)]
  const heights = Array.from({ length: 33 }, (_, i) => (i - 16) / 20)
  const hits = heights.flatMap(up => {
    const [far] = client.ray(x, y + up, z, dx, 0, dz, 6)
    return far > 0 ? [[far, up]] : []
  })
  if (!hits.length) return 'nothing solid ahead: too steep, or a hole'
  // Nobody is stopped by what is lower than half a metre, unless there is no room above it.
  const high = hits.filter(([far, up]) => far < 1 && up > -0.36)
  const [far, up] = (high.length ? high : hits).sort((a, b) => a[0] - b[0])[0]
  return `${far.toFixed(1)} m ahead: ${owner([x + dx * far, y + up, z + dz * far])}`
}

/**
 * Goes there. True when it has arrived.
 * @param {number[]} place x and z
 */
function go([x, z], near, patience = 90) {
  let best = Infinity
  let idle = 0
  while (idle++ < patience) {
    const from = where()
    const left = Math.hypot(x - from[0], z - from[2])
    if (left < near) return true
    if (left < best - 0.25) [best, idle] = [left, 0]
    const yaw = Math.atan2(from[0] - x, from[2] - z)
    const [, , heading, speed] = client.car()
    if (heading === undefined) step(1, 0, yaw)
    else {
      const off = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading))
      step(Math.abs(off) > 0.5 && Math.abs(speed) > 9 ? -0.6 : 1, Math.max(-1, Math.min(1, -off * 2.5)), yaw)
    }
  }
  return false
}

for (let i = 0; i < 30; i++) step(0, 0, 0)
console.log(`${name}: arrives at ${show(where())}, the edge is at ${terrain.size / 2}`)
if (words.includes('drive')) {
  const [x, , z] = where()
  const cars = objects.filter(o => o.kind === 'car').map(o => [o.pos[0], o.pos[2]])
  const [car] = cars.sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z))
  if (car) go(car, 3.5)
  host.on_message(me, '{"t":"use"}')
  for (let i = 0; i < 6; i++) step(0, 0, 0)
  if (!client.car().length) {
    console.log(car ? `does not get to the nearest car, at ${car.join(', ')}` : 'there is no car')
    process.exit(1)
  }
  console.log(`drives the car at ${car.join(', ')}`)
}

let failed = 0
for (const place of places) {
  const driving = client.car().length > 0
  const from = steps
  if (go(place, driving ? 4 : 0.6, driving ? 240 : 90)) {
    console.log(`  ${place.join(',')}: there after ${((steps - from) / 60).toFixed(0)} s, at ${show(where())}`)
    continue
  }
  failed++
  const at = where()
  console.log(
    `  ${place.join(',')}: STUCK at ${show(at)}. ${ahead(at, Math.atan2(at[0] - place[0], at[2] - place[1]))}`,
  )
}
process.exit(failed ? 1 : 0)
