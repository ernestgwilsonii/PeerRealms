// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { expect, test } from 'vitest'
import { Car } from '../../../web/src/game/cars.ts'
import { EngineSound } from '../../../web/src/game/engine-sound.ts'
import { silentAudio } from './setup.ts'

const here = new THREE.Vector3()
const car = (x = 0, z = 0, speed = 0) => Object.assign(new Car({ id: 'car', kind: 'car', pos: [x, 0, z] }), { speed })

interface Scene {
  on?: boolean
  /** The car you are in. */
  mine?: Car
  cars?: Car[]
  /** Where you look: 0 is north. */
  yaw?: number
  gas?: boolean
}
/** Somebody who listens. Each call is what they hear after a while in that scene. */
function ears() {
  const { context, heard } = silentAudio()
  const sound = new EngineSound(context)
  return ({ on = true, mine, cars = [], yaw = 0, gas = false }: Scene) => {
    for (let i = 0; i < 200; i++) sound.update(on, mine, cars, here, yaw, gas)
    const all = heard()
    // Your own engine is made of three waves, that of others of one.
    return { mine: all[0], passing: all.at(-1)! }
  }
}

test('the note of your engine climbs in each gear, and drops when the next one comes', () => {
  const pitch = (speed: number) => ears()({ mine: car(0, 0, speed) }).mine.pitch
  for (const [low, high] of [
    [0, 5.9],
    [6, 11.9],
    [12, 18.9],
    [19, 26.9],
    [27, 39],
  ]) {
    expect(pitch(high)).toBeGreaterThan(pitch((low + high) / 2))
    expect(pitch((low + high) / 2)).toBeGreaterThan(pitch(low))
  }
  for (const change of [6, 12, 19, 27]) expect(pitch(change)).toBeLessThan(pitch(change - 0.1) - 10)
  expect(pitch(-5)).toBe(pitch(5))
  expect(pitch(80)).toBe(pitch(40))
})

test('your engine is louder when you give it gas, and silent once you get out', () => {
  const hear = ears()
  const mine = car(0, 0, 10)
  const rolling = hear({ mine }).mine.loud
  expect(rolling).toBeGreaterThan(0)
  expect(hear({ mine, gas: true }).mine.loud).toBeGreaterThan(rolling * 1.5)
  expect(hear({ cars: [mine] }).mine.loud).toBe(0)
})

test('you hear the nearest car that moves, on the side where it is', () => {
  const near = car(8, 0, 10)
  const hear = ears()
  const { passing } = hear({ cars: [car(1, 0, 0), car(-20, 0, 30), near] })
  expect(passing.loud).toBeGreaterThan(0)
  expect(passing.side).toBeGreaterThan(0.5)
  expect(hear({ cars: [near], yaw: Math.PI }).passing.side).toBeLessThan(-0.5)
  expect(hear({ cars: [near], yaw: -Math.PI / 2 }).passing.side).toBeCloseTo(0)
  // Closer is louder, and faster is higher.
  expect(hear({ cars: [car(3, 0, 10)] }).passing.loud).toBeGreaterThan(passing.loud)
  expect(hear({ cars: [car(8, 0, 25)] }).passing.pitch).toBeGreaterThan(passing.pitch)
})

test('a car that stops or drives away falls silent, and yours is never a passer-by', () => {
  const hear = ears()
  const mine = car(0, 0, 10)
  for (const quiet of [{ cars: [car(3, 0, 0)] }, { cars: [car(41, 0, 20)] }, { mine, cars: [mine] }]) {
    expect(hear({ cars: [car(3, 0, 10)] }).passing.loud).toBeGreaterThan(0)
    expect(hear(quiet).passing.loud).toBe(0)
  }
})

test('nothing is heard once the sound is off', () => {
  const hear = ears()
  const street = { mine: car(0, 0, 20), cars: [car(3, 0, 20)] }
  const loud = ({ mine, passing }: ReturnType<typeof hear>) => [mine.loud > 0, passing.loud > 0]
  expect(loud(hear(street))).toEqual([true, true])
  expect(loud(hear({ ...street, on: false }))).toEqual([false, false])
})
