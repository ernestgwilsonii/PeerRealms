// @vitest-environment happy-dom
/** The Realm "Armoury", in which people try weapons, a door and a bag with their own hands. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Inside } from '../../../web/src/main.ts'
import { arm, type Visitor } from '../../fixtures/armed.ts'
import { root } from '../../helpers/core.ts'
import { cameraAt, drawn, openRealm, standIns } from './setup.ts'

const armoury = JSON.parse(readFileSync(join(root, 'tests/fixtures/realms/armoury.json'), 'utf8'))

beforeEach(async () => {
  vi.useFakeTimers()
  await standIns()
})
afterEach(() => void vi.useRealTimers())

/** Somebody who stands there and looks that way. */
async function visit(x: number, z: number, yaw = 0, file = armoury) {
  const realm = openRealm({ ...file, spawn: [x, 1, z] })
  const { session } = (await realm.join()).enter()
  await realm.pass(0.5)
  const told: string[] = []
  const page = {
    session,
    controls: { yaw, mechanics: undefined as Visitor | undefined },
    camera: cameraAt(x, 1.6, z, yaw),
    play: { interact: { tell: (text: string) => told.push(text) } },
  }
  const look = () => arm(page as unknown as Inside)
  look()
  return { page, told, look, session, hands: page.controls.mechanics! }
}
const offers = (hands: Visitor) => hands.targets().map(t => t.does)
let count = 0
const reach = (hands: Visitor, id: string) =>
  hands.ask({ request: ++count, revision: hands.revision, action: 'reach', id })
const pull = { down: true, presses: 1, released: false, cancelled: false, aims: false }

it('offers what is near, first what you look at', async () => {
  const { hands, page } = await visit(4.9, -1.5)
  expect(offers(hands).sort()).toEqual(['Pick up cellar key', 'Pick up oil lamp'])
  const [key, lamp] = hands.targets()
  expect(key.off).toBeLessThan(lamp.off)
  const { x, z } = page.session.position
  expect(key.distance).toBeCloseTo(Math.hypot(4.9 - x, -3 - z), 5)
  page.controls.yaw = Math.PI
  expect(Math.min(...hands.targets().map(t => t.off))).toBeGreaterThan(2)
  expect(offers((await visit(0, 0)).hands)).toEqual([])
})

it('takes away what you take, and opens what you open, for you alone', async () => {
  const { hands, look, session } = await visit(-5, -0.5)
  const { things } = session.objects
  const seen = (id: string) => {
    session.objects.update(0, session.position, 0.1, cameraAt(-5, 2, 0))
    const [x, y, z] = things.get(id)!.pos
    return drawn(session.scene).some(at => Math.hypot(at.x - x, at.y - y, at.z - z) < 0.01)
  }
  expect(offers(hands)).toEqual(['Open door', 'Open chest'])
  expect((await reach(hands, 'open:door')).ok).toBe(false)
  await reach(hands, 'take:key')
  await reach(hands, 'open:door')
  await reach(hands, 'open:chest')
  expect(offers(hands)).toEqual(['Close door', 'Close chest'])
  expect(['key', 'door', 'lid', 'lamp'].map(seen)).toEqual([true, true, true, true])
  look()
  expect(['key', 'door', 'lid', 'lamp'].map(seen)).toEqual([false, false, false, true])
  await reach(hands, 'close:door')
  look()
  expect(seen('door')).toBe(true)
  expect(things.has('key')).toBe(true)
})

it('counts what hits the target', async () => {
  const { hands, page, told } = await visit(0, -4)
  hands.step(pull)
  for (let i = 0; i < 20; i++) hands.step({ ...pull, down: false, presses: 0 })
  page.camera = cameraAt(0, 1.6, -4, 1)
  hands.step(pull)
  expect(told).toEqual(['1 of 1 shots have hit the target', '1 of 2 shots have hit the target'])
})

it('has a lamp that says whether it is on', async () => {
  const { hands, told } = await visit(4.9, -1.5)
  await reach(hands, 'take:lamp')
  await hands.ask({ request: ++count, revision: hands.revision, action: 'equip', id: 'lamp' })
  for (const presses of [1, 0, 1, 0]) hands.step({ ...pull, presses })
  expect([told, hands.shots]).toEqual([['The lamp is on', 'The lamp is off'], []])
})

it('is only in that Realm, and new for whoever comes back', async () => {
  const { page, look, session, hands } = await visit(4.9, -1.5)
  await reach(hands, 'take:key')
  look()
  expect(page.controls.mechanics).toBe(hands)
  const { realm } = session
  session.realm = { ...realm, name: 'Practice Ground' }
  look()
  expect(page.controls.mechanics).toBeUndefined()
  session.realm = realm
  look()
  expect(offers(page.controls.mechanics!).sort()).toEqual(['Pick up cellar key', 'Pick up oil lamp'])

  // Another armoury than ours is left alone.
  const other = { can: [] } as unknown as Visitor
  const elsewhere = await visit(0, 0, 0, { name: 'Elsewhere' })
  elsewhere.page.controls.mechanics = other
  elsewhere.look()
  expect(elsewhere.page.controls.mechanics).toBe(other)
})
