// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ground } from '../../../web/src/game/ground.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { Scenery } from '../../../web/src/game/scenery.ts'
import type { Thing } from '../../../web/src/game/types.ts'
import { water } from '../../../web/src/game/water.ts'
import { air } from '../../../web/src/game/weather.ts'
import { core } from '../../helpers/core.ts'
import { painted, realmOf, renderer, shade, standIns } from './setup.ts'

beforeEach(standIns)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function look(parts: object) {
  const realm = realmOf(parts)
  const client = new core.Client(JSON.stringify(realm))
  const at = (x: number, z: number) => client.height_at(x, z)
  return { realm, heights: client.heights(), at }
}
function scenery(parts: object, quality = levels.low) {
  const { realm, heights } = look(parts)
  return new Scenery(new THREE.Scene(), renderer(), realm, heights, quality)
}

describe('the light', () => {
  test('goes from day to night with the hour of the realm', () => {
    const night = (time: number) => scenery({ sky: { time } }).night
    expect([9, 12, 15].map(night)).toEqual([0, 0, 0])
    expect([0, 3, 21, 24].map(night)).toEqual([1, 1, 1, 1])
    expect(night(18)).toBeGreaterThan(0)
    expect(night(18)).toBeLessThan(1)
  })

  test('is brighter by day, and dimmer under clouds', () => {
    const sun = (time: number, weather: string) => {
      const s = scenery({ sky: { time, weather } })
      s.follow(new THREE.Vector3(), 1 / 60, new THREE.Vector3(), () => false)
      return s.sun.intensity
    }
    expect(sun(12, 'clear')).toBeGreaterThan(sun(0, 'clear'))
    expect(sun(12, 'storm')).toBeLessThan(sun(12, 'clear') / 2)
  })

  test('is weaker at night than at dusk, but strong enough to see where you walk', () => {
    /** On level ground with no lamp near. The sun and the moon are too low to add much to it. */
    const onGround = (time: number) => {
      const { realm, heights } = look({ sky: { time } })
      const card = renderer()
      const s = new Scenery(new THREE.Scene(), card, realm, heights, levels.low)
      s.follow(new THREE.Vector3(), 1 / 60, new THREE.Vector3(), () => false)
      const fill = s.group.children.find(o => o instanceof THREE.HemisphereLight)!
      const [red, green, blue] = fill.color.toArray()
      return (0.21 * red + 0.72 * green + 0.07 * blue) * fill.intensity * card.toneMappingExposure
    }
    expect(onGround(22)).toBeLessThan(onGround(17.9))
    expect(onGround(22)).toBeGreaterThan(onGround(17.9) / 2)
  })
})

describe('the haze', () => {
  /** Its colour in front of a sky that has this colour at the horizon. */
  const haze = (time: number, sky: number[]) => {
    const { realm, heights } = look({ sky: { time } })
    const scene = new THREE.Scene()
    const me = new THREE.Vector3()
    new Scenery(scene, renderer(), realm, heights, levels.low).follow(me, 1 / 60, me, () => false)
    return shade((scene.fogNode as any).rawInputs[0], {}, sky)
  }

  test('is as blue as the sky at noon', () => {
    const [red, green, blue] = haze(12, [5, 10, 13])
    expect(red / blue).toBeCloseTo(5 / 13)
    expect(green / blue).toBeCloseTo(10 / 13)
  })

  test('is pale towards the evening sun, where the sky is so bright that the screen shows it nearly white', () => {
    const [red, , blue] = haze(17.9, [21, 4.4, 1.8])
    expect(blue).toBeGreaterThan(red / 2)
  })
})

test('fog hides what is far away, which you see on a clear day', () => {
  const me = new THREE.Vector3(0, 1, 0)
  const thickness = (weather: string) => {
    const { realm, heights } = look({ sky: { weather } })
    const scene = new THREE.Scene()
    new Scenery(scene, renderer(), realm, heights, levels.low).follow(me, 1 / 60, me, () => false)
    // It is the only number in the shader of the haze that can change, besides those of the sky.
    const found: number[] = []
    scene.fogNode!.traverse((n: any) => {
      if (n.isUniformNode && typeof n.value === 'number' && !Object.values(air).includes(n)) found.push(n.value)
    })
    expect(found).toHaveLength(1)
    return found[0]
  }
  expect(thickness('fog')).toBeGreaterThan(thickness('clear') * 10)
})

describe('in the rain', () => {
  /** How rough a surface is at this height, from 0, a mirror, to 1. */
  const roughness = (surface: THREE.Material, y = 0) =>
    shade((surface as THREE.MeshStandardNodeMaterial).roughnessNode, {}, [1, 1, 1], new THREE.Vector3(0, y, 0))[0]
  /** The same on a dry day with a clear sky, and in a storm that has lasted for a while. */
  const dryAndWet = (what: () => number) =>
    [0, 1].map(value => {
      air.cloud.value = air.wet.value = value
      return what()
    })
  afterEach(() => {
    air.cloud.value = air.wet.value = 0
  })

  test('puddles mirror the sky, but there are none on the bed of a lake', () => {
    const { realm, heights } = look({ terrain: { water: 1 } })
    const [land] = ground(realm, heights, levels.low, 0)
    const at = (y: number) => dryAndWet(() => roughness(land.material as THREE.Material, y))
    const [dry, wet] = at(2)
    expect(dry).toBeGreaterThan(0.9)
    expect(wet).toBeLessThan(0.1)
    const [, bed] = at(0)
    expect(bed).toBeGreaterThan(0.5)
  })

  test('the sea is no mirror, because it can only show the sun of a clear day', () => {
    const [clear, covered] = dryAndWet(() => roughness(water(realmOf({}), new THREE.Texture(), 0).material))
    expect(clear).toBeLessThan(0.1)
    expect(covered).toBeGreaterThan(0.5)
  })
})

describe('after a walk of 200 metres', () => {
  const me = new THREE.Vector3(120, 1, -160)
  /** The scenery around somebody who has arrived in the middle and has walked there since. */
  const walk = (to = me) => {
    const s = scenery({ terrain: { size: 500 } })
    for (const at of [new THREE.Vector3(), to]) s.follow(at, 1 / 60, at, () => false)
    s.group.updateMatrixWorld()
    return s
  }

  test('there are still shadows around you, which fall the same way', () => {
    const { sun } = walk()
    // As three.js does before it draws them.
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.updateMatrices(sun)
    const shaded = sun.shadow.getFrustum()
    for (const [x, z] of [
      [0, 0],
      [20, 0],
      [-20, 0],
      [0, 20],
      [0, -20],
    ])
      expect(shaded.containsPoint(new THREE.Vector3(me.x + x, me.y, me.z + z))).toBe(true)
    const way = (s: THREE.DirectionalLight) => s.position.clone().sub(s.target.position).normalize()
    expect(way(sun).distanceTo(way(walk(new THREE.Vector3()).sun))).toBeCloseTo(0)
  })

  test('there is still grass around you', () => {
    // Its shader plants it around the one place that it is told.
    const { colorNode } = walk().grass!.mesh.material as THREE.MeshStandardNodeMaterial
    const places: number[][] = []
    colorNode!.traverse((n: any) => {
      if (n.value instanceof THREE.Vector3) places.push(n.value.toArray())
    })
    expect(places).toEqual([me.toArray()])
  })
})

describe('the ground', () => {
  const corners = (m: THREE.Mesh) => m.geometry.attributes.position as THREE.BufferAttribute

  test('you see is the ground you walk on', () => {
    const { realm, heights, at } = look({ terrain: { height: 40, size: 120, seed: 3 } })
    const [, ...tiles] = ground(realm, heights, levels.low, 0)
    const seen = new Set<string>()
    for (const tile of tiles) {
      const p = corners(tile)
      for (let i = 0; i < p.count; i++) {
        expect(p.getY(i)).toBeCloseTo(at(p.getX(i), p.getZ(i)), 2)
        seen.add(`${p.getX(i)},${p.getZ(i)}`)
      }
    }
    // Without a hole anywhere.
    expect(seen.size).toBe(heights.length)
  })

  test('costs two triangles where it is level', () => {
    const { realm, heights } = look({ terrain: { height: 0, size: 1000 } })
    const [, ...tiles] = ground(realm, heights, levels.low, 0)
    expect(tiles.map(t => t.geometry.index?.count)).toEqual([6])
  })
})

describe('water', () => {
  const sea = (water: number) =>
    scenery({ terrain: { water } }).group.children.find(o => o.scale.x > 2000 && o.scale.y === 1)

  test('is as high as the realm says, and reaches the horizon', () => {
    expect(sea(1.5)?.position.y).toBe(1.5)
    expect(sea(-3)?.position.y).toBe(-3)
  })

  test('is left out where the realm has none', () => expect(sea(-100)).toBeUndefined())
})

describe('grass', () => {
  test('grows where the land is green, and as thick as the device can bear', () => {
    const blades = (biome: string, quality = levels.low) => scenery({ terrain: { biome } }, quality).blades?.count
    expect(['desert', 'neon', 'city'].map(b => blades(b))).toEqual([undefined, undefined, undefined])
    expect(blades('meadow')).toBe(levels.low.grass)
    expect(blades('meadow', levels.high)).toBe(levels.high.grass)
  })

  test('stays off everything that stands on the ground, but not what hangs above it', () => {
    const { realm, heights, at } = look({ terrain: { height: 0, size: 100 } })
    const { grass } = new Scenery(new THREE.Scene(), renderer(), realm, heights, levels.low)
    const floor = { kind: 'box', size: [4, 0.4, 6] } as const
    const things = [
      { ...floor, id: 'floor', pos: [10, 0.2, -20] },
      { ...floor, id: 'bridge', pos: [0, 4, 0] },
      { id: 'gate', kind: 'peergate', pos: [-5, 0, 30], size: [3, 4, 0.4] },
      { id: 'rug', kind: 'cylinder', pos: [20, 0.1, 5], size: [4, 0.2, 2] },
      { id: 'tree', kind: 'tree', pos: [7, 0, 7] },
    ] as unknown as Thing[]
    painted.length = 0
    grass?.clear(things, at)
    // The canvas shows 100 metres in 512 dots, seen from above.
    const places = painted.filter(([what]) => what === 'setTransform').map(([, , , , , x, y]) => [x, y])
    expect(places).toEqual([
      [0, 0],
      ...[
        [10, -20],
        [-5, 30],
        [20, 5],
      ].map(p => p.map(v => 256 + v * 5.12)),
    ])
    expect(painted).toContainEqual(['fillRect', -2, -3, 4, 6])
    expect(painted).toContainEqual(['ellipse', 0, 0, 2, 1, 0, 0, 7])
  })
})
