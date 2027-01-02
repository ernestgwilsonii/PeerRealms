// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { bodies, Car, Fleet } from '../../../web/src/game/cars.ts'
import { gltf } from '../../../web/src/game/gltf.ts'
import type { Thing } from '../../../web/src/game/types.ts'
import { core } from '../../helpers/core.ts'
import { arrive, cameraAt, drawn, onCard, shaded, standIns } from './setup.ts'

beforeEach(standIns)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const car = (more: Partial<Thing> = {}) => new Car({ id: 'car', kind: 'car', pos: [0, 0, 0], ...more })

/** Drives for a while: metres per second forwards, and radians per second to the left. */
function drive(c: Car, seconds: number, speed: number, turn = 0) {
  const dt = 1 / 60
  for (let i = 0; i < seconds * 60; i++) {
    c.group.rotateY(turn * dt)
    c.group.translateZ(-speed * dt)
    c.update(dt)
  }
}

describe('what a car is like', () => {
  test('its body is the one asked for, or else a sports car', () => {
    for (const text of bodies) expect(car({ text }).style).toBe(text)
    for (const text of ['', undefined, 'tank', 'constructor']) expect(car({ text }).style).toBe('sport')
  })

  test('its paint is the one asked for, or else always the same for the same car', () => {
    expect(car({ color: '#123456' }).paint.getHexString()).toBe('123456')
    const paint = (id: string) => car({ id }).paint.getHexString()
    expect(paint('b7')).toBe(paint('b7'))
    expect(new Set(Array.from({ length: 30 }, (_, i) => paint(`b${i}`))).size).toBeGreaterThan(3)
  })

  test.each(bodies)('there is a place inside for a driver and two friends (%s)', text => {
    const c = car({ text })
    const [wide, , long]: number[] = JSON.parse(new core.Client('{}').add('{"id":"a","kind":"car"}')).size
    const seats = [0, 1, 2].map(n => c.seat(n))
    expect(new Set(seats.map(s => s.join())).size).toBe(3)
    for (const [n, [x, y, z]] of seats.entries()) {
      expect(Math.abs(x)).toBeLessThan(wide / 2)
      expect(Math.abs(z)).toBeLessThan(long / 2)
      expect(c.eyes(n)[1]).toBeGreaterThan(y + 0.4)
    }
    expect(c.seat(9)).toEqual(c.seat(0))
  })
})

describe('driving', () => {
  test('its speed is what you see it do, forwards and backwards', () => {
    const c = car({ rot: [0, 130, 0] })
    drive(c, 1, 14)
    expect(c.speed).toBeCloseTo(14, 1)
    drive(c, 1, -4)
    expect(c.speed).toBeCloseTo(-4, 1)
    drive(c, 1, 0)
    expect(c.speed).toBeCloseTo(0, 1)
  })

  test('it knows for how long it has not moved', () => {
    const c = car()
    drive(c, 3, 0)
    expect(c.stood).toBeCloseTo(3, 1)
    for (const speed of [6, -2]) {
      drive(c, 1, speed)
      expect(c.stood).toBe(0)
    }
    // It trembles a little when somebody gets in.
    for (let i = 0; i < 120; i++) drive(c, 1 / 60, i % 2 ? 0.3 : -0.3)
    expect(c.stood).toBeGreaterThan(1)
    // The page was hidden for a minute, and nobody knows what it has done in the meantime.
    c.update(60)
    expect(c.stood).toBe(0)
    drive(c, 2, 0)
    expect(c.stood).toBeCloseTo(2, 1)
  })

  test('its brake lights shine when it slows down, and while it waits', () => {
    const c = car()
    drive(c, 1, 14)
    expect(c.braking).toBeLessThan(0.05)
    for (let v = 14; v > 0; v -= 0.2) drive(c, 1 / 60, v)
    expect(c.braking).toBeGreaterThan(0.9)
    drive(c, 2, 0)
    expect(c.braking).toBeGreaterThan(0.9)
    drive(c, 1, 14)
    expect(c.braking).toBeLessThan(0.05)
  })

  test('its front wheels point into the bend, also in reverse', () => {
    const c = car()
    drive(c, 1, 10, 0.6)
    expect(c.steer).toBeGreaterThan(0.1)
    drive(c, 1, 10, -0.6)
    expect(c.steer).toBeLessThan(-0.1)
    drive(c, 1, -10, 0.6)
    expect(c.steer).toBeLessThan(-0.1)
    drive(c, 1, 10)
    expect(c.steer).toBeCloseTo(0, 2)
  })

  test('its wheels roll as fast as the road goes by', () => {
    const c = car({ text: 'suv' })
    drive(c, 1, 3)
    const before = c.roll
    drive(c, 0.1, 3)
    expect(before - c.roll).toBeCloseTo(0.3 / c.wheel, 1)
  })

  test('nothing strange happens when no time has passed', () => {
    const c = car()
    c.group.position.x = 5
    c.update(0)
    expect(c.speed).toBe(0)
  })
})

describe('many cars', () => {
  const names = ['body', 'glass', 'wheel', 'bodyFar', 'wheelFar']
  async function fleet(cars: Car[], street = new THREE.Group()) {
    const mesh = (name: string) => Object.assign(new THREE.Mesh(new THREE.BoxGeometry()), { name })
    vi.mocked(gltf.loadAsync).mockResolvedValue({ scene: new THREE.Group().add(...names.map(mesh)) } as never)
    const all = new Fleet(street, 0)
    await arrive()
    return (z = 0, yaw = 0, inside?: Car) => {
      const camera = cameraAt(0, 2, z, yaw)
      const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      const sight = new THREE.Frustum().setFromProjectionMatrix(view, camera.coordinateSystem)
      all.update(1 / 60, cars, camera.position, sight, inside)
      return (street.children as THREE.InstancedMesh[]).filter(m => m.visible).map(m => m.count)
    }
  }
  const row = (text: string, count: number, z: number) =>
    Array.from({ length: count }, (_, i) => car({ id: `${text}${i}`, text, pos: [i - count / 2, 0, z] }))

  test('take one call for each kind of part', async () => {
    const seen = await fleet([...row('sedan', 20, -20), ...row('van', 5, -20)])
    expect(seen().sort((a, b) => a - b)).toEqual([5, 20, 100])
  })

  test('are not drawn behind your back, or beyond where anybody can see', async () => {
    const seen = await fleet(row('sedan', 5, -20))
    expect(seen()).toEqual([5, 20])
    expect(seen(0, Math.PI)).toEqual([])
    expect(seen(200)).toEqual([5]) // too far to see wheels
    expect(seen(600)).toEqual([])
  })

  test('have every part ready before you see it: from near, from afar and from inside', async () => {
    const street = new THREE.Group()
    const cars = [...row('sedan', 2, -20), ...row('sport', 1, -20)]
    const seen = await fleet(cars, street)
    expect(seen(0, Math.PI)).toEqual([])
    const before = [...street.children]
    for (const [z, yaw] of [
      [0, 0],
      [-19, 0],
      [80, 0],
    ])
      for (const inside of [undefined, ...cars]) seen(z, yaw, inside)
    // Near, far and inside: sedans have a body, a cabin and two kinds of wheels; the sports car also has its windows.
    expect(before).toHaveLength(7)
    expect(street.children).toEqual(before)
  })

  test('throw a shadow only where it can be seen', async () => {
    const street = new THREE.Group()
    const seen = await fleet([...row('sedan', 3, -150), ...row('sedan', 4, -20), ...row('sedan', 2, -100)], street)
    expect(seen()).toEqual([9, 4 * 4, 5 * 4]) // bodies, near wheels, far wheels
    const near = (places: THREE.Vector3[]) => places.filter(p => p.z > -30).length
    expect([near(shaded(street)), shaded(street).length]).toEqual([4 * 5, 4 * 5])
    expect([near(drawn(street)), drawn(street).length]).toEqual([4 * 5, 9 * 5])
  })

  test('turn their front wheels into the bend, and show the outside of every wheel', async () => {
    const street = new THREE.Group()
    const c = car({ text: 'suv', pos: [0, 0, -9] })
    const seen = await fleet([c], street)
    drive(c, 1, 10, 0.6)
    expect(seen()).toEqual([1, 4])
    const wheels = onCard((street.children[1] as THREE.InstancedMesh).instanceMatrix)
    const fromInside = c.group.quaternion.clone().invert()
    // The file has the left front wheel, so its outside looks to the left.
    const outsides = c.hubs.map((_, i) => {
      const place = new THREE.Matrix4().fromArray(wheels, i * 16)
      return new THREE.Vector3(-1, 0, 0).transformDirection(place).applyQuaternion(fromInside)
    })
    expect(outsides.map(({ x }) => Math.sign(x))).toEqual(c.hubs.map(([x]) => Math.sign(x)))
    for (const [i, [, , z]] of c.hubs.entries()) {
      const steer = Math.atan(-outsides[i].z / outsides[i].x)
      if (z < 0) expect(steer).toBeGreaterThan(0.1)
      else expect(steer).toBeCloseTo(0)
    }
  })

  test('show their inside only to those who sit in it', async () => {
    const cars = row('sedan', 3, -5)
    const seen = await fleet(cars)
    expect(seen()).toEqual([3, 12])
    expect(seen(0, 0, cars[1])).toEqual([3, 12, 1])
  })
})
