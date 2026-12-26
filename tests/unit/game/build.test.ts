// @vitest-environment happy-dom
import type * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Builder, type Piece, palette } from '../../../web/src/game/build.ts'
import { surfaceOf } from '../../../web/src/game/materials.ts'
import type { Thing } from '../../../web/src/game/types.ts'
import { core } from '../../helpers/core.ts'
import { cameraAt, openRealm, standIns } from './setup.ts'

beforeEach(async () => {
  await standIns()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const pieces = palette.map(p => [p.name, p] as const)
const piece = (name: string) => palette.find(p => p.name === name)!
/** How high its lowest point is. The realm keeps the foot of some pieces, and the middle of all others. */
const foot = (p: Piece, thing: Thing) => thing.pos[1] - (p.base ? 0 : p.size![1] / 2)

/** Somebody in a real realm with the build tool in hand. */
async function workshop(objects: object[] = [], build = 'own') {
  const realm = openRealm({ spawn: [0, 1, 0], rules: { build }, objects })
  const visit = (await realm.join()).enter()
  await realm.pass(0.2)
  const { session } = visit
  const builder = new Builder()
  builder.on = true
  const before = new Set(session.scene.children)
  const look = (from: [number, number, number], at: [number, number, number]) => {
    const camera = cameraAt(...from)
    camera.lookAt(...at)
    camera.updateMatrixWorld()
    builder.update(session, camera)
    return camera
  }
  return {
    session,
    builder,
    look,
    /** The see-through block that the tool puts into the scene. */
    preview: () => session.scene.children.find(o => !before.has(o)) as THREE.Mesh | undefined,
    told: visit.told,
    /** Aims from here to there, places the piece, and returns what the realm made of it. */
    async place(what: Piece, at: [number, number, number], from: [number, number, number] = [0, 3, 4]) {
      const before = new Set(session.objects.things.keys())
      builder.piece = what
      look(from, at)
      await builder.place(session)
      await realm.pass(0.1)
      return [...session.objects.things.values()].find(t => !before.has(t.id))
    },
    async remove(at: [number, number, number], from: [number, number, number] = [0, 3, 4]) {
      builder.remove(session, look(from, at))
      await realm.pass(0.1)
    },
    pass: realm.pass,
  }
}

describe('every piece in the palette', () => {
  test.each(pieces)('is known to the core exactly as it is (%s)', (_, { kind, size, material }) => {
    const thing = { id: 'a', kind, pos: [1, 2, 3], size, ...(material && { material }) }
    expect(JSON.parse(new core.Client('{}').add(JSON.stringify(thing)))).toEqual(thing)
    expect(surfaceOf(material)).toBe(material ?? 'plaster')
  })

  test.each(pieces)('ends up on the ground where you point (%s)', async (_, p) => {
    const { session, place } = await workshop()
    const thing = await place(p, [2, 0, -6])
    expect(thing).toMatchObject({ kind: p.kind, size: p.size })
    expect([thing?.pos[0], thing?.pos[2]]).toEqual([2, -6])
    // Orbs float at the height of your chest.
    expect(foot(p, thing!)).toBeCloseTo(p.kind === 'orb' ? 0.7 : 0, 2)
    if (['box', 'cylinder', 'crate', 'ball', 'bounce', 'sign'].includes(p.kind))
      expect(20 - session.client.ray(2, 20, -6, 0, -1, 0, 40)[0]).toBeCloseTo(p.size![1], 1)
  })

  test('takes the chosen colour, unless it has a look of its own', async () => {
    const { builder, place } = await workshop()
    builder.color = '#123456'
    const colored: string[] = []
    for (const [i, p] of palette.entries()) {
      const thing = await place(p, [i * 2 - 18, 0, -9])
      if (thing?.color === '#123456') colored.push(p.name)
    }
    expect(colored).toEqual(['Block', 'Wall', 'Floor', 'Ramp', 'Pillar', 'Glass', 'Glow', 'Car', 'Ball'])
  })
})

describe('the preview', () => {
  test.each(pieces)('shows where a piece will be, how large, and which way round (%s)', async (_, p) => {
    const { builder, place, preview } = await workshop()
    builder.turn = 90
    const thing = (await place(p, [6, 0, -8]))!
    const { position, rotation, scale } = preview()!
    expect(scale.toArray()).toEqual(thing.size)
    expect([thing.rot, rotation.y]).toEqual([[0, 90, 0], expect.closeTo(Math.PI / 2)])
    expect([position.x, position.z]).toEqual([thing.pos[0], thing.pos[2]])
    expect(position.y - scale.y / 2).toBeCloseTo(foot(p, thing), 1)
  })

  test('is gone while you point at nothing, and when you put the tool away', async () => {
    const { builder, look, preview } = await workshop()
    const shown = () => !!preview()?.visible
    look([0, 3, 4], [2, 0, -6])
    expect(shown()).toBe(true)
    look([0, 3, 4], [0, 90, -9])
    expect(shown()).toBe(false)
    look([0, 3, 4], [2, 0, -6])
    expect(shown()).toBe(true)
    builder.on = false
    look([0, 3, 4], [2, 0, -6])
    expect(shown()).toBe(false)
  })
})

describe('placing', () => {
  const wall = { id: 'wall', kind: 'box', pos: [0, 2, -8], size: [8, 4, 1] }

  test('rests a piece against the wall you point at', async () => {
    const { place } = await workshop([wall])
    const thing = (await place(piece('Block'), [1, 2, -7.5], [1, 2, 2]))!
    const gap = thing.pos[2] - 1 - -7.5
    expect(Math.abs(gap)).toBeLessThanOrEqual(0.25)
  })

  test('puts a piece on top of what stands there', async () => {
    const { place } = await workshop([wall])
    expect((await place(piece('Block'), [1, 4, -8], [1, 9, -7]))?.pos).toEqual([1, 5, -8])
  })

  test.each(['Block', 'Orb'])('hangs a piece under a ceiling, not into it (%s)', async name => {
    const { place } = await workshop([{ id: 'ceiling', kind: 'box', pos: [0, 6, -8], size: [8, 1, 8] }])
    const thing = (await place(piece(name), [1, 5.5, -8], [1, 2, -2]))!
    expect(foot(piece(name), thing) + thing.size![1]).toBeCloseTo(5.5, 2)
  })

  test('turns a piece, and leaves room for its longer side', async () => {
    const { builder, place } = await workshop([wall])
    builder.turn = 90
    const thing = (await place(piece('Wall'), [1, 2, -7.5], [1, 2, 2]))!
    expect(thing.rot).toEqual([0, 90, 0])
    // Four metres long, now away from the wall.
    expect(Math.abs(thing.pos[2] - 2 - -7.5)).toBeLessThanOrEqual(0.25)
  })

  test('needs something to point at, and the tool in hand', async () => {
    const { builder, place } = await workshop()
    expect(await place(piece('Block'), [0, 90, -9])).toBeUndefined()
    builder.on = false
    expect(await place(piece('Block'), [2, 0, -6])).toBeUndefined()
  })

  test('asks for the words on a sign and the address of a PeerGate', async () => {
    const { builder, place } = await workshop()
    builder.ask = async kind => (kind === 'sign' ? { text: 'Hello' } : { text: 'Garden', to: 'realm:garden' })
    expect((await place(piece('Sign'), [2, 0, -6]))?.text).toBe('Hello')
    expect(await place(piece('PeerGate'), [-3, 0, -6])).toMatchObject({ text: 'Garden', to: 'realm:garden' })
    // The player thought better of it.
    builder.ask = async () => undefined
    expect(await place(piece('Sign'), [6, 0, -6])).toBeUndefined()
  })

  test('is up to the host', async () => {
    const { place, told } = await workshop([], 'none')
    expect(await place(piece('Block'), [2, 0, -6])).toBeUndefined()
    expect(told).toEqual([['note', 'Building is locked in this realm']])
  })
})

describe('removing', () => {
  test('takes away what you built and point at, but not the work of others', async () => {
    const { session, place, remove, told } = await workshop([{ id: 'old', kind: 'box', pos: [-4, 1, -6] }])
    const mine = (await place(piece('Block'), [2, 0, -6])) as Thing
    await remove([2, 1, -6])
    expect(session.objects.things.has(mine.id)).toBe(false)
    expect(session.client.ray(2, 20, -6, 0, -1, 0, 40)[0]).toBeCloseTo(20, 1)
    await remove([-4, 1, -6])
    expect(session.objects.things.has('old')).toBe(true)
    expect(told).toEqual([['note', 'You can only remove things you built']])
  })

  test('says nothing to the host when you point at your own way back', async () => {
    const { session, remove, pass, told } = await workshop([], 'everyone')
    session.addReturnGate('realm:meadow', 'Meadow')
    await pass(0.1)
    const pick = vi.spyOn(session.objects, 'pick')
    const send = vi.spyOn(session, 'send')
    await remove([0, 2, 7], [0, 2, 1])
    expect(pick).toHaveReturnedWith({ id: '', distance: expect.closeTo(6, 1) })
    expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ t: 'remove' }))
    expect(session.objects.gates.has('back')).toBe(true)
    expect(told).toEqual([])
  })
})
