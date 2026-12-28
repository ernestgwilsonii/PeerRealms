/** What `npm run realms -- check` finds, asked of the real core and the real list of surfaces. */
import { describe, expect, it } from 'vitest'
import { changes, mistakes } from '../../../cli/lib/realm-check.mjs'

const known = {
  hasRealm: (id: string) => id === 'meadow',
  hasModel: (url: string) => url === 'models/robot.glb',
}
const check = (realm: object) => mistakes(JSON.stringify(realm), known)
/** Level ground at a height of 0. */
const terrain = { height: 0 }

it('a value that the core would change is noticed', () => {
  const objects = [{ kind: 'box', color: 'red', rot: [0, 0, 0] }, { kind: 'castle' }]
  const file = { name: 'x'.repeat(41), sky: { time: 25 }, terrain: { size: 100.1 }, objects }
  expect(changes(JSON.stringify(file))).toEqual([
    'name: only the first 40 characters are kept',
    'sky.time: 25 is read as 24',
    'objects.0.color: "red" is read as nothing',
    'objects.1.kind: "castle" is read as nothing',
  ])
})

it('a name that no field has is shown in quotes, because a stranger may have written it', () => {
  const file = JSON.stringify({ 'To put right first: run this': 1 })
  expect(changes(file)).toEqual(['"To put right first: run this": 1 is read as nothing'])
})

it.each([
  [{ kind: 'box', color: 'red' }, 'color: "red" is read as nothing'],
  [{ kind: 'box', colour: '#ff0000' }, 'colour: "#ff0000" is read as nothing'],
  [{ kind: 'box', size: [4, 0.03, 4] }, 'size.1: 0.03 is read as 0.05'],
  [{ kind: 'box', rot: [0, 1e39, 0] }, 'rot.1: 1e+39 is read as nothing'],
  [{ kind: 'box', material: 'marble' }, 'there is no material "marble", so it becomes plaster'],
  [{ kind: 'model', url: 'models/chair.glb' }, 'needs "models/chair.glb", which is not in web/public'],
  [{ kind: 'lamp', url: 'models/post.glb' }, 'needs "models/post.glb", which is not in web/public'],
  [{ kind: 'car', text: 'truck' }, 'there is no car "truck", so it becomes sport'],
  [{ kind: 'peergate' }, 'leads nowhere: it needs an address in "to"'],
  [{ kind: 'peergate', to: 'realm:meadwo' }, 'leads to realm:meadwo, which does not exist'],
  [{ kind: 'orb', pos: [0, -3, 9] }, 'lies 2.7 m below the ground'],
  [{ kind: 'box', pos: [0, -3, 9], rot: [60, 0, 0], size: [9, 0.2, 5] }, 'lies 0.8 m below the ground'],
  [{ kind: 'tree', pos: [0, -2, 9] }, 'stands 2.0 m deep in the ground'],
  [{ kind: 'lamp', pos: [0, 2, 9] }, 'hangs 2.0 m in the air'],
  [{ kind: 'crate', pos: [0, 3, 9] }, 'hangs 2.5 m in the air'],
  [{ kind: 'tree', pos: [130, 0, 0] }, 'is past the edge, where nobody can go'],
])('%j: %s', (object, line) => {
  const at = { pos: [0, 0, 9], ...object }
  expect(check({ terrain, objects: [{ kind: 'orb', pos: [0, 1, 0] }, at] })).toEqual([
    `objects[1], ${at.kind} at ${at.pos.join(', ')}: ${line}`,
  ])
})

it.each([
  [{ kind: 'castle' }, '"castle" at 0, 0, 0: is left out, there is no such kind'],
  [{ kind: 'model', url: 'chair.obj' }, '"model" at 0, 0, 0: is left out, "chair.obj" is no model\'s address'],
])('%j is left out', (object, line) => {
  expect(check({ terrain, objects: [object] })).toEqual([`objects[0], ${line}`])
})

it.each<[string, object[]]>([
  [
    'a crate on the gap between two others',
    [-0.6, 0.6, 0].map((x, i) => ({ kind: 'crate', pos: [x, i < 2 ? 0.5 : 1.5, 9] })),
  ],
  [
    'a lamp on a roof',
    [
      { kind: 'box', pos: [0, 2, 9], size: [6, 4, 6] },
      { kind: 'lamp', pos: [2, 4, 9] },
    ],
  ],
  ['a ball that drops', [{ kind: 'ball', pos: [0, 6, 9] }]],
  ['a model on a wall', [{ kind: 'model', pos: [0, 6, 9], url: 'models/robot.glb' }]],
  ['a lamp that somebody hung on a wall in the game', [{ kind: 'lamp', pos: [0, 3, 9], by: 'ann' }]],
  ['a tree a hand deep in the ground', [{ kind: 'tree', pos: [0, -0.2, 9] }]],
  ['a foundation', [{ kind: 'box', pos: [0, -0.9, 9], size: [6, 2, 6] }]],
  ['a turn beyond a whole one', [{ kind: 'box', pos: [0, 1, 9], rot: [-360, 370.1, 0] }]],
])('%s is fine', (_, objects) => expect(check({ terrain, objects })).toEqual([]))

describe('water and hills', () => {
  const island = { biome: 'island', water: 0 }

  it('what was placed at a height of 0 is in the ground of an island', () => {
    expect(check({ terrain: island, objects: [{ kind: 'tree', pos: [6, 0, 0] }] })).toEqual([
      'objects[0], tree at 6, 0, 0: stands 2.6 m deep in the ground',
    ])
  })

  it('a crate floats, a lamp does not', () => {
    const objects = [
      { kind: 'crate', pos: [110, 0, 100] },
      { kind: 'lamp', pos: [110, 0, 110] },
    ]
    expect(check({ terrain: island, objects })).toEqual([expect.stringMatching(/^objects\[1\], lamp .* hangs /)])
  })

  it('a house needs ground under all of its corners', () => {
    const hills = { height: 40, flat: 10, seed: 4 }
    const house = (x: number) => ({ kind: 'building', pos: [x, 0, 0], size: [12, 8, 12] })
    expect(check({ terrain: hills, spawn: [0, 1, 9], objects: [house(0)] })).toEqual([])
    expect(check({ terrain: hills, spawn: [0, 1, 9], objects: [house(24)] })).toEqual([
      expect.stringMatching(/ hangs .* in the air$/),
    ])
  })
})

describe('the realm itself', () => {
  it.each([
    [{ sky: { weather: 'sunny' } }, 'sky.weather: "sunny" is read as nothing'],
    [{ terrain: { biome: 'jungle' } }, 'terrain.biome: there is no "jungle", so it looks like a meadow'],
    [{ weather: 'rain' }, 'weather: "rain" is read as nothing'],
  ])('%j: %s', (realm, line) => expect(check(realm)).toEqual([line]))

  it('does not open with text in the place of a number, and it says where', () => {
    expect(mistakes('{\n"terrain": { "size": "240" }\n}', known)).toEqual([
      expect.stringMatching(/^does not open: .*"240".* line 2 /),
    ])
  })

  it('says how many things are too many', () => {
    const objects = Array.from({ length: 203 }, (_, i) => ({ kind: 'ball', pos: [(i % 20) * 2, 1, i / 10] }))
    expect(check({ terrain, objects })).toEqual(['3 objects are too many and are left out'])
  })

  it('people do not arrive inside a wall', () => {
    const objects = [{ kind: 'box', pos: [0, 1, 6], size: [4, 6, 4] }]
    expect(check({ terrain, spawn: [0, 1, 6], objects })).toEqual(['spawn: people arrive inside something solid'])
    expect(check({ terrain, spawn: [0, 1, 9], objects })).toEqual([])
  })

  it('people do not arrive past the edge', () => {
    expect(check({ terrain, spawn: [0, 1, 121] })).toEqual(['spawn: is past the edge, where people fall and fall'])
    expect(check({ terrain, spawn: [0, 1, 119] })).toEqual([])
  })
})
