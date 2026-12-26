// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { beyond, land, skyline, woods } from '../../../web/src/game/horizon.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { core } from '../../helpers/core.ts'
import { drawn, realmOf } from './setup.ts'

/** A realm, and the ground you walk on there according to the core. */
function ground(terrain: object) {
  const realm = realmOf({ terrain })
  const client = new core.Client(JSON.stringify(realm))
  return { realm, heights: client.heights(), at: (x: number, z: number) => client.height_at(x, z) }
}
const biomes = ['meadow', 'desert', 'snow', 'island', 'neon', 'city', 'one we do not know']

describe('the land beyond the realm', () => {
  test.each(biomes)('meets the ground you walk on without a step (%s)', biome => {
    const { realm, heights, at } = ground({ biome, size: 200, height: 30, seed: 7 })
    const mesh = land(realm, heights, new THREE.Material())
    const { array } = mesh.geometry.attributes.position
    const around = 4 * (Math.sqrt(heights.length) - 1)
    for (let i = 0; i < around; i++) {
      const [x, y, z] = array.subarray(i * 3, i * 3 + 3)
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeCloseTo(100, 3)
      expect(y).toBeCloseTo(at(x, z), 3)
      // The formula agrees with it, just outside and on the next ring.
      expect(beyond(realm, x * 1.0001, z * 1.0001, y)).toBeCloseTo(y, 1)
      const [ox, oy, oz] = array.subarray((around + i) * 3, (around + i) * 3 + 3)
      expect(Math.abs(oy - y)).toBeLessThan(Math.hypot(ox - x, oz - z) * 1.2)
    }
  })

  test('rises to mountains far away, but sinks into the sea around an island', () => {
    const highest = (biome: string) => {
      const { realm } = ground({ biome })
      const ring = Array.from({ length: 200 }, (_, i) => (i / 100) * Math.PI)
      return Math.max(...ring.map(a => beyond(realm, Math.sin(a) * 1200, Math.cos(a) * 1200, 0)))
    }
    expect(highest('snow')).toBeGreaterThan(150)
    expect(highest('neon')).toBeLessThan(1)
    const { realm } = ground({ biome: 'island', water: 0 })
    for (let a = 0; a < 6.28; a += 0.1) expect(beyond(realm, Math.sin(a) * 200, Math.cos(a) * 200, -2)).toBeLessThan(-1)
  })
})

describe('the woods on the hills', () => {
  const sea = { biome: 'meadow', water: 4, height: 12 }

  test('are the same every time, for everybody', () => {
    const [mine, yours] = [ground(sea), ground(sea)]
    expect(woods(mine.realm, mine.heights, levels.low)).toEqual(woods(yours.realm, yours.heights, levels.low))
    const other = ground({ ...sea, seed: 2 })
    expect(woods(other.realm, other.heights, levels.low)).not.toEqual(woods(mine.realm, mine.heights, levels.low))
  })

  test('stay out of the water', () => {
    const { realm, heights } = ground(sea)
    const lowest = (r: typeof realm) => Math.min(...woods(r, heights, levels.high).map(t => t.y))
    expect(lowest(realm)).toBeGreaterThan(5)
    // Without water, trees do grow down there.
    expect(lowest({ ...realm, terrain: { ...realm.terrain, water: -100 } })).toBeLessThan(4)
  })

  test('stand outside the realm, on the land that is drawn there', () => {
    const { realm, heights, at } = ground({ biome: 'snow', height: 0 })
    const trees = woods(realm, heights, levels.medium)
    expect(trees.length).toBeGreaterThan(500)
    for (const { x, y, z } of trees) {
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(realm.terrain.size / 2)
      expect(y).toBeCloseTo(beyond(realm, x, z, at(0, 0)) - 0.3, 3)
    }
  })

  test('grow where trees grow, and thinner on a phone', () => {
    const count = (biome: string, name: keyof typeof levels) => {
      const { realm, heights } = ground({ biome })
      return woods(realm, heights, levels[name]).length
    }
    expect(['desert', 'neon', 'constructor'].map(biome => count(biome, 'high'))).toEqual([0, 0, 0])
    expect(count('meadow', 'low')).toBeGreaterThan(100)
    expect(count('meadow', 'low')).toBeLessThan(count('meadow', 'medium'))
    expect(count('meadow', 'medium')).toBeLessThan(count('meadow', 'high'))
    expect(new Set(woods(ground({ biome: 'snow' }).realm, ground({}).heights, levels.low).map(t => t.kind))).toEqual(
      new Set(['pine']),
    )
  })
})

test('the towers on the horizon keep their distance from the realm', () => {
  const { realm, heights } = ground({ biome: 'city', size: 1000 })
  const towers = drawn(new THREE.Group().add(skyline(realm, heights, levels.low, 0)))
  expect(towers.length).toBe(120)
  for (const { x, z } of towers) expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(500 + 15)
})
