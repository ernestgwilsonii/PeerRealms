// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Car } from '../../../web/src/game/cars.ts'
import { levels, type Quality } from '../../../web/src/game/quality.ts'
import { Town, walkerAt } from '../../../web/src/game/town.ts'
import type { Thing } from '../../../web/src/game/types.ts'
import { type CityPlan, CYCLE, pitchOf, streetAt } from '../../../web/src/shared/city-plan.ts'
import { core } from '../../helpers/core.ts'
import { drawn, openRealm, painted, realmOf, shade, standIns, used } from './setup.ts'

/** A city as the core lays it out. */
function build(plan: object) {
  const realm = realmOf({ city: { blocks: 3, people: 150, ...plan } })
  const client = new core.Client(JSON.stringify(realm))
  return { realm, city: realm.city!, client, things: JSON.parse(client.city()) as Thing[] }
}
const { realm, city, client, things } = build({})

const NOW = 5000
const eye = new THREE.Vector3(0, 3, 0)

beforeEach(standIns)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('people on the pavement', () => {
  const at = new THREE.Vector3()
  const everybody = (check: (p: THREE.Vector3, n: number, t: number) => void) => {
    for (let n = 0; n < city.people; n++)
      for (let t = NOW; t < NOW + 200; t += 9.7) check(walkerAt(city, n, t, at), n, t)
  }
  /** Is this place inside something, or closer to it than `room`? */
  const within = (t: Thing, p: THREE.Vector3, room = 0) =>
    Math.abs(p.x - t.pos[0]) < t.size![0] / 2 + room && Math.abs(p.z - t.pos[2]) < t.size![2] / 2 + room

  test('never walk on the street, and never through what the core has built there', () => {
    const pavements = things.filter(t => t.material === 'pavement')
    const houses = things.filter(t => t.kind === 'building')
    const posts = things.filter(t => ['lamp', 'tree', 'model'].includes(t.kind) && t.pos[1] < 1)
    expect([pavements.length, houses.length > 9, posts.length > 99]).toEqual([9, true, true])
    everybody(p => {
      expect(pavements.some(b => within(b, p, -1))).toBe(true)
      expect(houses.some(h => within(h, p, 0.5))).toBe(false)
      expect(posts.some(o => Math.hypot(o.pos[0] - p.x, o.pos[2] - p.z) < 0.7)).toBe(false)
    })
  })

  test('have their feet on the ground, like a player who stands still', () => {
    const level = '{"terrain":{"height":0}}'
    const host = new core.Host(level)
    const player = new core.Client(level)
    const id = host.join('key', 'Ann', '', '', false)
    host.step()
    player.on_snapshot(host.snapshot(id), 0)
    for (let i = 0; i < 120; i++) player.step(0, 0, 0, 0)
    const height = player.view(0, 1)[2]
    everybody(p => expect(client.ray(p.x, p.y, p.z, 0, -1, 0, 5)[0]).toBeCloseTo(height, 2))
  })

  test('walk at walking pace, around corners too', () => {
    const then = new THREE.Vector3()
    everybody((p, n, t) => {
      const moved = p.distanceTo(walkerAt(city, n, t + 1, then))
      expect(moved).toBeLessThan(1.66)
      expect(moved).toBeGreaterThan(0.85)
    })
  })

  test('are out in every part of the city', () => {
    const blocks = new Set<string>()
    everybody(p => blocks.add([p.x, p.z].map(v => Math.floor(v / pitchOf(city) + city.blocks / 2)).join()))
    expect(blocks.size).toBe(city.blocks ** 2)
  })
})

describe('the people you see', () => {
  /** You, standing still in the city. */
  function visit(me: THREE.Vector3, q: Quality = levels.low, cars: Car[] = []) {
    const town = new Town(realm, things, q, 0)
    let now = NOW
    return {
      town,
      me,
      stay(seconds: number) {
        for (let i = 0; i < seconds * 60; i++) {
          now += 1 / 60
          town.update(1 / 60, now, me, eye, 0, cars, q)
        }
      },
      people: () => town.group.children.filter(c => !(c as THREE.Mesh).isMesh).map(c => c.position),
      /** Where somebody would be if nothing were in the way. */
      path: (n: number) => walkerAt(city, n, now, new THREE.Vector3()),
    }
  }

  test('come one by one, as many as the device can show', () => {
    for (const q of [levels.low, levels.medium]) {
      const { stay, people } = visit(new THREE.Vector3(), q)
      const most = q === levels.low ? 5 : 9
      stay(1 / 60)
      expect(people()).toHaveLength(1)
      stay(2 / 60)
      expect(people()).toHaveLength(3)
      stay(1)
      expect(people()).toHaveLength(most)
    }
  })

  test('are always those nearest to you', () => {
    const { me, stay, people, path } = visit(new THREE.Vector3())
    for (const side of [-110, 110]) {
      me.set(side, 1, side)
      stay(1)
      const all = Array.from({ length: city.people }, (_, n) => path(n).distanceTo(me)).sort((a, b) => a - b)
      expect(people()).toHaveLength(5)
      // Whoever you see already may stay a little longer.
      for (const p of people()) expect(p.distanceTo(me)).toBeLessThan(all[4] + 10)
    }
  })

  test('have no name plates over their heads', () => {
    const { town, stay, people } = visit(new THREE.Vector3())
    stay(1)
    expect(people()).toHaveLength(5)
    const plates: THREE.Object3D[] = []
    town.group.traverseVisible(o => {
      if (o instanceof THREE.Sprite) plates.push(o)
    })
    expect(plates).toEqual([])
  })

  test('step aside for you, and for a car on the pavement', () => {
    // Somebody is about to walk through the place where we stand.
    const ahead = walkerAt(city, 0, NOW + 3, new THREE.Vector3())
    const someone = () => {
      const { stay, people, path } = visit(ahead)
      let nearest = Infinity
      for (let i = 0; i < 240; i++) {
        stay(1 / 60)
        const here = people().sort((a, b) => a.distanceTo(path(0)) - b.distanceTo(path(0)))[0]
        nearest = Math.min(nearest, here.distanceTo(ahead))
      }
      return nearest
    }
    expect(someone()).toBeGreaterThan(0.25)

    const car = new Car({ id: 'car', kind: 'car', pos: [ahead.x, 0.2, ahead.z] })
    const { stay, people } = visit(ahead.clone().add(new THREE.Vector3(9, 0, 9)), levels.low, [car])
    stay(3.5)
    for (const p of people()) expect(Math.hypot(p.x - ahead.x, p.z - ahead.z)).toBeGreaterThan(1.5)
  })
})

describe('the map', () => {
  const me = new THREE.Vector3(10, 1, 20)
  test('has you in the middle, your direction up, cars in their own colour and far PeerGates on the rim', () => {
    const town = new Town(realm, things, levels.low, 0)
    const car = new Car({ id: 'car', kind: 'car', pos: [12, 0, 22], color: '#1f3f6b' })
    town.marks = [
      { x: 30, z: 20, color: '#35c2a0', r: 4 },
      { x: 10, z: 900, color: '#ff4fd8', r: 4 },
    ]
    painted.length = 0
    town.update(1 / 60, NOW, me, eye, 0.7, [car], levels.low)
    const all = (what: string) => painted.filter(([w]) => w === what).map(([, ...how]) => how)
    expect(all('rotate')).toContainEqual([0.7])
    expect(all('translate')).toContainEqual([-10, -20])
    expect(all('translate')).toContainEqual([12, 22])
    expect(used('fillStyle')).toEqual(expect.arrayContaining(['#1f3f6b', '#35c2a0', '#ff4fd8']))
    expect(all('arc').map(([x, z]) => [x, z])).toEqual([
      [30, 20],
      [10, 106],
    ])
  })

  test('is drawn ten times a second at most', () => {
    const town = new Town(realm, things, levels.low, 0)
    painted.length = 0
    for (let i = 0; i < 60; i++) town.update(1 / 60, NOW + i / 60, me, eye, 0, [], levels.low)
    const times = painted.filter(([what]) => what === 'drawImage').length
    expect(times).toBeGreaterThan(5)
    expect(times).toBeLessThanOrEqual(10)
  })
})

/** The traffic lights as they are drawn: for which crossing, for whom, where they stand, and what they show. */
function lightsOf(town: Town, plan: CityPlan) {
  const mesh = town.group.children.find(o => 'isInstancedMesh' in o) as THREE.InstancedMesh
  const { emissiveNode } = mesh.material as THREE.MeshStandardNodeMaterial
  const { position, normal, lamp, shift } = mesh.geometry.attributes
  /** One corner of each lamp, from top to bottom. The pole and all else that is not a lamp is number 0. */
  const lamps = [1, 2, 3].map(n => lamp.array.indexOf(n)).sort((a, b) => position.getY(b) - position.getY(a))
  const front = new THREE.Vector3().fromBufferAttribute(normal as THREE.BufferAttribute, lamps[0])
  return Array.from({ length: mesh.count }, (_, n) => {
    const m = new THREE.Matrix4()
    mesh.getMatrixAt(n, m)
    const { x, z } = new THREE.Vector3().setFromMatrixPosition(m)
    const [i, j] = [x, z].map(v => Math.round(v / pitchOf(plan) + plan.blocks / 2))
    const [dx, dz] = [x - streetAt(plan, i), z - streetAt(plan, j)]
    // Whoever sees its lamps drives this way: north, east, south or west.
    const way = front.clone().negate().transformDirection(m).round()
    return {
      crossing: [i, j] as const,
      way: ['0,-1', '1,0', '0,1', '-1,0'].indexOf(`${way.x},${way.z}`),
      /** Metres from the middle of the crossing, as its drivers see it. */
      ahead: dx * way.x + dz * way.z,
      right: dz * way.x - dx * way.z,
      /** What its lamps show, from top to bottom. */
      shows: () =>
        lamps.map(corner => {
          const [r, g, b] = shade(emissiveNode, { lamp: lamp.getX(corner), shift: shift.getX(n) })
          if (r + g + b < 0.1) return 'dark'
          return g > r ? 'green' : g > r / 4 ? 'amber' : 'red'
        }),
    }
  })
}
/** What the core tells the traffic there, whose cars the host drives. */
const rule = ({ crossing: [i, j], way }: ReturnType<typeof lightsOf>[number], seconds: number) =>
  [
    ['dark', 'dark', 'green'],
    ['dark', 'amber', 'dark'],
    ['red', 'dark', 'dark'],
  ][core.city_light(i, j, way, seconds)]

describe('the traffic lights', () => {
  test('are one for every street that leads to a crossing, off the tarmac', () => {
    const lights = drawn(new Town(realm, things, levels.low, 0).group)
    expect(lights).toHaveLength(4 * city.blocks * (city.blocks + 1))
    const streets = [0, 1, 2, 3].map(i => streetAt(city, i))
    for (const { x, z } of lights)
      for (const at of streets) for (const v of [x, z]) expect(Math.abs(v - at)).toBeGreaterThan(city.road / 2)
  })

  test('stand on the right before the crossing, and look at those who drive towards it', () => {
    const lights = lightsOf(new Town(realm, things, levels.low, 0), city)
    expect(new Set(lights.map(l => [l.crossing, l.way].join())).size).toBe(lights.length)
    for (const { ahead, right } of lights) {
      expect(ahead).toBeLessThan(-city.road / 2)
      expect(right).toBeGreaterThan(city.road / 2)
    }
  })

  test('show at any time what the cars of the core go by', () => {
    const town = new Town(realm, things, levels.low, 0)
    const lights = lightsOf(town, city)
    for (let now = NOW + 0.05; now < NOW + CYCLE; now += 0.5) {
      town.update(1 / 60, now, eye, eye, 0, [], levels.low)
      for (const light of lights)
        expect(light.shows(), `crossing ${light.crossing}, direction ${light.way}, at ${now}`).toEqual(rule(light, now))
    }
  })
})

test('a realm with a city comes with its people and traffic', async () => {
  vi.useFakeTimers()
  vi.advanceTimersByTime(9000) // the page is older than the realm
  const home = openRealm({ city: { blocks: 1, people: 40, cars: 4 }, spawn: [0, 1, 0] })
  const { session } = (await home.join()).enter()
  await home.pass(1)
  expect(session.town?.group.children.length).toBeGreaterThan(5)
  expect(session.objects.cars.size).toBe(6)
  // The cars go where the host drives them.
  const before = [...session.objects.cars.values()].map(c => c.group.position.clone())
  await home.pass(3)
  const moved = [...session.objects.cars.values()].filter((c, i) => c.group.position.distanceTo(before[i]) > 3)
  expect(moved.length).toBeGreaterThan(1)
  // They have driven for four seconds, and the lights are as far.
  for (const light of lightsOf(session.town!, session.realm.city!)) expect(light.shows()).toEqual(rule(light, 4))
  session.dispose()
})
