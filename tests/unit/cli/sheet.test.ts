/** What tools/sheet.mjs does before and after the browser: reading the wishes, and putting the numbers into words. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, Host } from '../../../host/lib/core.mjs'
import { inWords } from '../../../tools/cost.mjs'
import { brightness, together } from '../../../tools/pictures.mjs'
import { readWish, standAt } from '../../../tools/wishes.mjs'
import { root } from '../../helpers/core.ts'
import { start } from '../../helpers/processes.ts'

describe('a wish', () => {
  const sky = { time: 9, fog: 0.2, weather: 'changing' }
  const meadow = { name: 'Meadow', description: 'Rolling hills', sky, terrain: { biome: 'meadow' }, objects: [] }

  it('that is empty shows the Realm as it is, but in steady weather and without words over it', () => {
    const file = { ...meadow, description: '', sky: { ...sky, weather: 'clear' } }
    const asked = { wish: 'as it is', file, view: {}, options: '&quality=medium', js: undefined }
    // Windows PowerShell leaves out a word that is really empty, so the documents say " ".
    for (const wish of ['', ' ']) expect(readWish(wish, meadow)).toEqual(asked)
  })

  it('changes a copy of the Realm', () => {
    const before = structuredClone(meadow)
    const { file } = readWish('time=17.9 weather=rain tint=#ffaa88  biome=snow height=30 name=The_White_Hill', meadow)
    expect(file.sky).toEqual({ time: 17.9, fog: 0.2, weather: 'rain', tint: '#ffaa88' })
    expect(file.terrain).toEqual({ biome: 'snow', height: 30 })
    expect(file.name).toBe('The White Hill')
    expect(meadow).toEqual(before)
  })

  it('says how to look at it', () => {
    expect(readWish('turn=90 tilt=-40 zoom=60 hud', meadow).view).toEqual({ turn: 90, tilt: -40, zoom: 60, hud: true })
    expect(readWish('near', meadow).view).toEqual({ zoom: 0 })
  })

  it.each([
    ['?webgl', 'webgl&quality=high'],
    ['?quality=low&webgl', 'quality=low&webgl'],
  ])('with "%s" opens the page with "%s", so the page never picks a level by itself', (wish, options) => {
    expect(readWish(wish, meadow, 'high').options).toBe(options)
  })

  it('ends where the script for the page begins', () => {
    const { file, js } = readWish('time=7 js: globalThis.time=8 // near', meadow)
    expect([file.sky.time, js]).toEqual([7, ' globalThis.time=8 // near'])
  })

  it.each([
    ['tiem=7', '"tiem=7" means nothing here. There are: time fog tint weather '],
    ['near=3', '"near=3" means nothing here.'],
    ['at=10,1', '"at=10,1" needs numbers, like this: at=10,1,-5'],
    ['at=10,,1', '"at=10,,1" needs numbers, like this: at=10,1,-5'],
    ['turn', '"turn" needs numbers, like this: turn=90'],
    ['zoom=far', '"zoom=far" needs numbers, like this: zoom=60'],
    ['time=25', 'time=25: sky.time: 25 is read as 24'],
    ['time', 'time: does not open: invalid type: string "", expected f32'],
    ['weather=sonw', 'weather=sonw: sky.weather: "sonw" is read as nothing'],
    ['biome=mars', 'biome=mars: terrain.biome: there is no "mars", so it looks like a meadow'],
    ['at=500,1,0', 'at=500,1,0 is past the edge: this Realm is 240 m wide, with 0 in the middle.'],
  ])('with a mistake in it says so: %s', (wish, message) => {
    expect(() => readWish(wish, meadow)).toThrow(message)
  })
})

describe('whoever stands at a place', () => {
  const terrain = { biome: 'meadow', height: 40, seed: 11, flat: 10, size: 300, water: -30 }
  const land = new Client(JSON.stringify({ terrain }))
  /** The top of a hill and the bottom of a valley, with a house on each: floor and roof are 0.2 thick. */
  const [hill, valley] = [
    [52, 108],
    [-52, -40],
  ].map(([x, z]) => ({ x, z, y: 500 - land.ray(x + 0.003, 500, z + 0.001, 0, -1, 0, 1000)[0] }))
  const objects = [hill, valley].flatMap(({ x, y, z }) =>
    [0.1, 3.2].map(up => ({ kind: 'box', pos: [x, y + up, z], size: [7, 0.2, 8] })),
  )
  /** The height of their feet once the real rules have had them for two seconds, and how far they fell. */
  function feet(at: [number, number, number], water = terrain.water) {
    const realm = { terrain: { ...terrain, water }, objects }
    const spawn = standAt(realm, at)
    const host = new Host(JSON.stringify({ ...realm, spawn }))
    const id = host.join('key', 'Ann', '', '', false)
    const visitor = new Client(JSON.stringify(JSON.parse(host.drain()[1]).realm))
    const height = () => visitor.view(0, 1)[2] - 0.87
    const start = height()
    for (let i = 0; i < 120; i++) {
      const packet = visitor.step(0, 0, 0, 0)
      if (packet.length) host.on_input(id, packet)
      if (host.step()) visitor.on_snapshot(host.snapshot(id), (i * 1000) / 60)
    }
    return { feet: height(), fell: start - height() }
  }

  it.each([
    ['a little above the floor of a house on a hill, stands on that floor', hill, 1, 0.2],
    ['below the ground of the hill, stands on the floor as well', hill, -20, 0.2],
    ['high above the hill, stands on the roof', hill, 100, 3.3],
    ['in a house in a valley far below 0, stands on its floor', valley, 1, 0.2],
    ['high above the valley, stands on the roof', valley, 100, 3.3],
  ])('%s', (_, { x, y, z }, up, floor) => {
    const { feet: end, fell } = feet([x, y + up, z])
    expect(end - y).toBeCloseTo(floor, 1)
    expect(fell).toBeLessThan(0.2)
  })

  it('swims where there is water, and does not have to come up from the bottom', () => {
    const { feet: end, fell } = feet([-80, 100, -40], 30)
    expect(end).toBeCloseTo(30 - 0.35 - 0.87, 1)
    expect(Math.abs(fell)).toBeLessThan(0.2)
  })
})

it('the numbers become two lines, with the parts that draw most first', () => {
  const parts = [
    { name: 'self', calls: 2, triangles: 17_000 },
    ...Array.from({ length: 6 }, (_, i) => ({ name: `tree ${i}`, calls: 1, triangles: 900 - i })),
    { name: 'scenery', calls: 11, triangles: 84_400 },
  ]
  const found = { level: 'medium', driver: 'WebGPU', parts, shadows: 5, shaders: 0, loudness: 0.0223 }
  expect(inWords({ ...found, gpu: [21, 20, 400], cpu: [] })).toEqual([
    'medium WebGPU, 19 calls (5 for shadows), 107 k triangles, gpu 21.0 ms, cpu ? ms, 0 new shaders, loudness 22 of 1000',
    'most: scenery 84 k in 11, self 17 k in 2, tree 0 1 k in 1, tree 1 1 k in 1, tree 2 1 k in 1, tree 3 1 k in 1',
  ])
})

describe('pictures', () => {
  const plain = (background: string, height = 40) =>
    sharp({ create: { width: 80, height, channels: 3, background } })
      .png()
      .toBuffer()

  it('are as bright as they look, whatever their colour', async () => {
    const [sky, sea] = [await plain('#fff'), await plain('#00f')]
    const picture = await sharp(await plain('#000', 80))
      .composite([
        { input: sky, left: 0, top: 0 },
        { input: sea, left: 0, top: 40 },
      ])
      .jpeg()
      .toBuffer()
    const [above, below] = await brightness(picture)
    expect(above).toBeGreaterThan(250)
    expect(below).toBeGreaterThan(50)
    expect(below).toBeLessThan(100)
  })

  it('come together in rows, with what was asked for below each', async () => {
    const pictures = await Promise.all(
      ['#f00', '#0f0', '#00f'].map(async colour => ({ wish: 'js: a < b && c', picture: await plain(colour) })),
    )
    const sheet = (await together(pictures, 80, 2)).removeAlpha().raw()
    const { data, info } = await sheet.toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([160, 2 * (40 + 26)])
    const at = (x: number, y: number) => [...data.subarray((y * 160 + x) * 3, (y * 160 + x) * 3 + 3)]
    expect([at(20, 20), at(100, 20), at(20, 86), at(100, 86)]).toEqual([
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
      [0, 0, 0],
    ])
  })
})

describe('the command', () => {
  let folder = ''
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'peerrealms-sheet-'))
    writeFileSync(join(folder, 'broken.json'), '{ "terrain": 5 }')
  })
  afterAll(() => rmSync(folder, { recursive: true }))

  /** Nothing listens on this port. */
  const nowhere = 'http://127.0.0.1:9/'
  const picture = () => join(folder, 'out.jpg')

  it.concurrent.for<[string, () => string[], string]>([
    ['a word that it does not know', () => ['meadow', picture(), 'phone', '', 'tiem=7'], '"tiem=7" means nothing here'],
    ['a Realm that is not there', () => ['medow', picture(), 'phone', ''], `There is no file ${join(root, 'realms')}`],
    ['a Realm that does not open', () => [join(folder, 'broken.json'), picture(), 'phone', ''], 'does not open: inv'],
    ['a picture of an unknown kind', () => ['meadow', join(folder, 'out'), 'phone', ''], 'has to end in .jpg, .png or'],
    ['a site that does not answer', () => ['meadow', picture(), 'phone', ''], `${nowhere} does not answer`],
    ['a screen that it does not know', () => ['meadow', picture(), 'tablet', ''], 'node tools/sheet.mjs <site>'],
  ])('ends with an error that says so, before it opens a browser: %s', async ([, args, why], { onTestFinished }) => {
    const sheet = start('tools/sheet.mjs', [nowhere, ...args()])
    onTestFinished(sheet.stop)
    expect(await sheet.ended).toBe(1)
    expect(sheet.said).toContain(why)
    // No stack trace, and no numbers of a page.
    expect(sheet.said).not.toMatch(/^ {4}at |calls/m)
  })
})
