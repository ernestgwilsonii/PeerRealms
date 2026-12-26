/** Reads the wishes that tools/sheet.mjs gets: what they change about a Realm, and how they look at it. */
import { Problem } from '../cli/lib/problem.mjs'
import { mistakes } from '../cli/lib/realm-check.mjs'
import { Client } from '../host/lib/core.mjs'

const sky = ['time', 'fog', 'tint', 'weather']
const terrain = ['biome', 'size', 'height', 'seed', 'flat', 'water']
/** Words that need numbers, each with an example. */
const examples = { at: 'at=10,1,-5', turn: 'turn=90', tilt: 'tilt=-20', zoom: 'zoom=60' }
const words = [...sky, ...terrain, ...Object.keys(examples), 'near', 'hud', 'name', '?', 'js:']

/** One value of the sky or the terrain. The game would put a wrong one right without a word. */
function readValue(word, part, name, value) {
  const known = value === '' || Number.isNaN(+value) ? value : +value
  const [wrong] = mistakes(JSON.stringify({ [part]: { [name]: known } }), {})
  if (wrong) throw new Problem(`${word}: ${wrong}`)
  return known
}

/** As many numbers as in the example. A single one comes without a list. */
function readNumbers(word, value, example) {
  const all = value.split(',').map(n => (n === '' ? Number.NaN : +n))
  if (all.length !== example.split(',').length || all.some(Number.isNaN))
    throw new Problem(`"${word}" needs numbers, like this: ${example}`)
  return all.length > 1 ? all : all[0]
}

/**
 * Where somebody starts who is to stand on what lies below a place, or on the ground when the place is in it. That is
 * right above it: from high up they would still be falling when the picture is taken.
 */
export function standAt(file, [x, y, z]) {
  const land = new Client(JSON.stringify(file))
  const { size, water } = JSON.parse(land.realm()).terrain
  if (Math.max(Math.abs(x), Math.abs(z)) > size / 2)
    throw new Problem(`at=${x},${y},${z} is past the edge: this Realm is ${size} m wide, with 0 in the middle.`)
  const above = Math.max(y, land.height_at(x, z) + 1)
  // A little to the side, because a ray right along the grid of the ground can slip through.
  const [down = 0] = land.ray(x + 0.003, above, z + 0.001, 0, -1, 0, above + 1000)
  // The middle of a body is 0.87 m above its feet. In the water it is 0.35 m below the surface.
  return [x, Math.max(above - down + 0.95, water - 0.35), z]
}

/**
 * The Realm as a wish wants it, how to look at it, the options for the address, and what to run in the page. `level`
 * is the quality if the wish names none.
 */
export function readWish(wish, realm, level = 'medium') {
  const [, before, js] = wish.match(/^(.*?)(?:\bjs:(.*))?$/s)
  const file = structuredClone(realm)
  // It would cover the middle of the picture, and other weather every few minutes would spoil the comparison.
  file.description = ''
  file.sky = { ...file.sky }
  file.terrain = { ...file.terrain }
  if (file.sky.weather === 'changing') file.sky.weather = 'clear'
  const view = {}
  let options = ''
  for (const word of before.split(/\s+/).filter(Boolean)) {
    const [name, value = ''] = word.split(/=(.*)/s)
    if (word.startsWith('?')) options = word.slice(1)
    else if (sky.includes(name)) file.sky[name] = readValue(word, 'sky', name, value)
    else if (terrain.includes(name)) file.terrain[name] = readValue(word, 'terrain', name, value)
    else if (Object.hasOwn(examples, name)) view[name] = readNumbers(word, value, examples[name])
    else if (name === 'name') file.name = value.replaceAll('_', ' ')
    else if (word === 'near') view.zoom = 0
    else if (word === 'hud') view.hud = true
    else throw new Problem(`"${word}" means nothing here. There are: ${words.join(' ')}`)
  }
  // Without this the page picks a level by itself, and another one when it is slow.
  if (!/\bquality=/.test(options)) options += `&quality=${level}`
  if (view.at) file.spawn = standAt(file, view.at)
  return { wish: wish.trim() || 'as it is', file, view, options, js }
}
