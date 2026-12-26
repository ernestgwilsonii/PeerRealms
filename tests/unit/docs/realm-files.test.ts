/** The documents make promises about Realm files. The real core is asked whether they are true. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, test } from 'vitest'
import { onFoot } from '../../../cli/lib/realm-check.mjs'
import { palette } from '../../../web/src/game/build.ts'
import { core, kinds, root } from '../../helpers/core.ts'

const text = readFileSync(join(root, 'docs/realm-files.md'), 'utf8')
const clean = (file: object) => JSON.parse(core.clean_realm(JSON.stringify(file)))

/** The rows of the first table after a heading, without the header. */
function tableAfter(heading: string) {
  const start = text.indexOf(`\n${heading}\n`)
  if (start < 0) throw new Error(`docs/realm-files.md has no heading "${heading}"`)
  const lines = text.slice(start).split('\n')
  const top = lines.findIndex(l => l.startsWith('|'))
  const size = lines.slice(top).findIndex(l => !l.startsWith('|'))
  return lines.slice(top + 2, top + size).map(l =>
    l
      .split('|')
      .slice(1, -1)
      .map(cell => cell.replaceAll('`', '').trim()),
  )
}

/** `get(file, 'sky.time')` and a file with only that field. */
const get = (file: any, path: string) => path.split('.').reduce((o, k) => o?.[k], file)
const only = (path: string, value: unknown) =>
  path.split('.').reduceRight<any>((inner, name) => ({ [name]: inner }), value)

const fields = tableAfter('## The Realm itself')
const city = tableAfter('## A whole city')
const limits = (allowed: string) => (/^(-?[\d.]+) to ([\d.]+)/.exec(allowed) ?? []).slice(1).map(Number)

describe.each([
  ['README.md', 1],
  ['docs/realm-files.md', 2],
])('the examples in %s', (document, count) => {
  const blocks = readFileSync(join(root, document), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)
  const examples = [...blocks].map(m => JSON.parse(m[1])).map(file => [file.name, file])

  it('are found', () => expect(examples).toHaveLength(count))

  it.each(examples)('%s keeps every value it was written with', (_, file) => {
    const objects = (file.objects ?? []).map((o: object) => expect.objectContaining(o))
    expect(clean(file)).toMatchObject({ ...file, objects })
  })

  it.each(examples)('%s buries nothing in the ground', (_, file) => {
    const ground = new core.Client(JSON.stringify(file))
    for (const { kind, pos, size } of clean(file).objects) {
      const lowest = pos[1] - (onFoot.includes(kind) ? 0 : size[1] / 2)
      expect(lowest, kind).toBeGreaterThan(ground.height_at(pos[0], pos[2]) - 0.01)
    }
  })
})

test.each([
  ['an island', 'island', 2.6],
  ['any other landscape', 'meadow', 0],
])('the level ground on %s is where they say', (_, biome, height) => {
  expect(new core.Client(JSON.stringify({ terrain: { biome } })).height_at(3, -4)).toBeCloseTo(height)
})

test('a measure of 0 or less gets its default, and any other number the nearest limit', () => {
  const { objects, city, terrain } = clean({
    objects: [{ kind: 'box', size: [0, 900, -3] }],
    city: { blocks: 2, block: 0, road: 1, height: -5 },
    terrain: { height: -5 },
  })
  expect(objects[0].size).toEqual([2, 200, 2])
  expect(city).toMatchObject({ block: 62, road: 12, height: 80 })
  expect(terrain.height).toBe(0)
})

test.each([
  { name: 5 },
  { terrain: { size: '240' } },
  ...[-1, 1.5].flatMap(n => [
    { rules: { max_players: n } },
    { terrain: { seed: n } },
    { city: { blocks: n } },
    { city: { cars: n } },
    { city: { people: n } },
  ]),
])('a file with %j does not open', file => expect(() => clean(file)).toThrow(/line 1/))

test('an object whose kind is not in the list is left out', () => {
  const kinds = ['box', 'dragon', undefined].map(kind => ({ kind }))
  expect(clean({ objects: kinds }).objects).toHaveLength(1)
})

describe('the tables in docs/realm-files.md', () => {
  it('describe every field of a realm, and none that does not exist', () => {
    const { objects: _, peerrealms: __, ...file } = clean({ sky: { weather: 'rain' } })
    const names = Object.entries<any>(file).flatMap(([k, v]) =>
      v.constructor === Object ? Object.keys(v).map(n => `${k}.${n}`) : [k],
    )
    expect(fields.map(([field]) => field).sort()).toEqual(names.sort())
  })

  it.each(fields.filter(([, value]) => /^["[\d-]/.test(value)))('%s is %s when left out', (field, value) => {
    expect(get(clean({}), field)).toEqual(JSON.parse(value))
  })

  it.each(fields.filter(([, , allowed]) => limits(allowed).length))('%s keeps to its limits', (field, _, allowed) => {
    const [low, high] = limits(allowed)
    const kept = (v: number) => [get(clean(only(field, field === 'spawn' ? [v, v, v] : v)), field)].flat()[0]
    expect([kept(low), kept(high)]).toEqual([low, high])
    // The seed fills all of a 32 bit number: there is nothing above it.
    if (field !== 'terrain.seed') expect(kept(high + 1000)).toBe(high)
    if (low < 0) expect(kept(low - 1000)).toBe(low)
  })

  it.each(city.filter(([field]) => field !== 'blocks'))('a city has %s %s, from %s', (field, value, allowed) => {
    const [low, high] = limits(allowed)
    const built = (more: object) => clean({ city: { blocks: 2, ...more } }).city[field]
    expect([built({}), built({ [field]: low || 1 }), built({ [field]: high + 1000 })]).toEqual([+value, low || 1, high])
  })

  it('a city has at most as many blocks as they say', () => {
    const [, high] = limits(city.find(([field]) => field === 'blocks')![2])
    expect(clean({ city: { blocks: 1000 } }).city.blocks).toBe(high)
  })

  it('name every kind of object', () => {
    expect(kinds.length).toBeGreaterThan(10)
    expect(tableAfter('### Kinds').map(([kind]) => kind)).toEqual(expect.arrayContaining(kinds))
  })

  it.each(tableAfter('### Kinds'))('the pos of a %s is its %s, and it measures %s', (kind, pos, size) => {
    const [o] = clean({ objects: [{ kind, url: 'models/robot.glb' }] }).objects
    expect(o.kind).toBe(kind)
    if (/^[\d.]+ x/.test(size)) expect(o.size.map((v: number) => +v.toFixed(2))).toEqual(size.split(' x ').map(Number))
    // The check and the build tool say it once more.
    const isFoot = pos === 'foot'
    expect(onFoot.includes(kind)).toBe(isFoot)
    for (const { kind: built, base = false } of palette) if (built === kind) expect(base).toBe(isFoot)
  })

  it.each(fields.find(([field]) => field === 'sky.weather')![2].split(', '))('the weather %s exists', weather => {
    expect(clean({ sky: { weather } }).sky.weather).toBe(weather)
  })
})
