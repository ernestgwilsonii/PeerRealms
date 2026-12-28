// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Fires } from '../../../../web/src/game/arms/held.ts'
import type { Struck } from '../../../../web/src/game/arms/shooting.ts'
import { Avatar } from '../../../../web/src/game/avatars.ts'
import { gltf } from '../../../../web/src/game/gltf.ts'
import { root } from '../../../helpers/core.ts'
import { cameraAt, drawn, openRealm, standIns, type Visit } from '../setup.ts'

// Pictures need a browser. This takes the place of what loads them, and all else in the files is real.
gltf.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }) as never)

beforeEach(async () => {
  await standIns()
  vi.mocked(gltf.loadAsync).mockImplementation(url => {
    const { buffer, byteOffset, byteLength } = readFileSync(join(root, 'web/public', url))
    return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
  })
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Spot = [number, number, number]

/** How far their eyes are above the middle of their body, when somebody stands and when they crouch. */
const [STANDS, CROUCHES] = [0.72, 0.02]

/** Ten metres to the north, unless told otherwise, and as wide as a house. */
const wall = (far = 10, more: object = {}) => ({
  id: 'wall',
  kind: 'box',
  pos: [0, 4, -far - 0.5],
  size: [30, 8, 1],
  ...more,
})

const door = { id: 'door', kind: 'box', pos: [0, 2, -3], size: [2, 4, 0.2] }

function look(from: THREE.Vector3, goal: THREE.Vector3) {
  const camera = cameraAt(from.x, from.y, from.z)
  camera.lookAt(goal)
  camera.updateMatrixWorld()
  return camera
}

/** The next pictures on somebody's screen, sixty in a second. */
function watch({ session }: Visit, pictures = 1, camera = cameraAt(0, 2, 5)) {
  for (let i = 0; i < pictures; i++) session.shooting!.update(1 / 60, camera, 716)
}

const eyesOf = ({ session }: Visit) => session.position.clone().add({ x: 0, y: STANDS, z: 0 })

/** What was heard of the shots, in order, such as ['fires', 'pistol', at, true] and ['lands', 'wood', at]. */
const heard = ({ told }: Visit) => told.filter(([what]) => what === 'fires' || what === 'lands')

const round = ({ x, y, z }: THREE.Vector3) => [x, y, z].map(n => Math.round(n * 10) / 10).join(' ')
/** Each place where there is still something to see of the shots when bullets and dust are gone. */
function marks(v: Visit) {
  watch(v, 120)
  return [...new Set(drawn(v.session.shooting!.effects.group).map(round))]
}

/** People who practise among these things. Ann is the first of them. */
async function practice(objects: object[] = [], file: object = {}, names = ['Ann']) {
  const realm = openRealm({ spawn: [0, 1, 0], rules: { weapons: 'practice' }, objects, ...file })
  const visits: Visit[] = []
  for (const name of names) visits.push((await realm.join(name)).enter())
  await Promise.all(visits.map(({ session }) => session.dressed))
  await realm.pass(0.2)
  const [ann, ben] = visits
  return {
    realm,
    ann,
    ben,
    /** Fires with this place in the crosshair, and says what the shot has hit once it is there. */
    shoot(goal: Spot, { by = ann, from = eyesOf(by), high = STANDS, what = 'pistol' as Fires } = {}) {
      const land = vi.fn<(hit: Struck) => void>()
      const camera = look(from, new THREE.Vector3(...goal))
      by.session.shooting!.fire(what, camera, high, 0, land)
      for (let i = 0; i < 300 && !land.mock.calls.length; i++) watch(by, 1, camera)
      return land.mock.calls[0][0]
    },
  }
}

describe('your shot', () => {
  /** Beside your head and behind it, as you see yourself when you aim. */
  const shoulder = new THREE.Vector3(0.55, 1.9, 2.6)

  test.each([
    ['through your own eyes', 2],
    ['through your own eyes', 60],
    ['over your shoulder', 2],
    ['over your shoulder', 60],
  ])('hits what is behind the crosshair, seen %s, %d m away', async (seen, far) => {
    const { shoot, ann } = await practice([wall(far)])
    const hit = shoot([1, 1.4, -far], { from: seen === 'over your shoulder' ? shoulder : eyesOf(ann) })
    expect(hit.at.distanceTo(new THREE.Vector3(1, 1.4, -far))).toBeLessThan(0.01)
    expect(hit.normal?.toArray()).toEqual([0, 0, 1])
    expect(hit.thing?.id).toBe('wall')
  })

  test('is not stopped by what is behind you, though the camera looks through it', async () => {
    const post = { id: 'post', kind: 'box', pos: [0.55, 2, 1.4], size: [0.2, 4, 0.2] }
    const { shoot } = await practice([post, wall()])
    expect(shoot([0.55, 1.5, -10], { from: shoulder }).thing?.id).toBe('wall')
  })

  test('is stopped by what is right in front of you, though the camera looks past it', async () => {
    const post = { id: 'post', kind: 'box', pos: [-0.1, 2, -1], size: [0.3, 4, 0.1] }
    const { shoot } = await practice([post, wall()])
    expect(shoot([0.55, 1.5, -10], { from: shoulder }).thing?.id).toBe('post')
  })

  test('comes from your eyes, so a low wall stops it when you crouch behind it', async () => {
    const low = { id: 'low', kind: 'box', pos: [0, 0.6, -1.5], size: [4, 1.2, 0.2] }
    const { shoot } = await practice([low, wall()])
    expect(shoot([0.55, 1.5, -10], { from: shoulder }).thing?.id).toBe('wall')
    expect(shoot([0.55, 1.5, -10], { from: shoulder, high: CROUCHES }).thing?.id).toBe('low')
  })

  test.each([
    ['is still hit', 98, 'wall'],
    ['is out of reach', 101, undefined],
  ])('ends after 100 m, also through an open door, so what %s from %d m away', async (_, far, id) => {
    const { shoot, ann } = await practice([door, wall(far, { size: [90, 8, 1] })])
    ann.session.objects.hide('door', true)
    ann.frame()
    const { at, normal, thing } = shoot([0, 2, -far])
    expect(thing?.id).toBe(id)
    expect(!!normal).toBe(!!id)
    if (!id) expect(at.distanceTo(eyesOf(ann))).toBeCloseTo(100)
  })

  test('goes through what you have opened or taken, and hits what is behind it', async () => {
    const crown = { id: 'crown', kind: 'cylinder', pos: [0, 1.5, -5], size: [0.5, 1, 0.5] }
    const { shoot, ann } = await practice([door, crown, wall()])
    const goal: Spot = [0, 1.5, -10]
    /** What you hit there with these things gone. */
    const without = (...gone: string[]) => {
      for (const id of ['door', 'crown']) ann.session.objects.hide(id, gone.includes(id))
      ann.frame()
      return shoot(goal)
    }
    expect(without().thing?.id).toBe('door')
    expect(without('door').thing?.id).toBe('crown')
    const { at, thing } = without('door', 'crown')
    expect(thing?.id).toBe('wall')
    expect(at.distanceTo(new THREE.Vector3(...goal))).toBeLessThan(0.01)
    expect(without('crown').thing?.id).toBe('door')
  })

  test.each<[string, object, object[], Spot, string | undefined, Spot]>([
    [
      'the table that a key lay on',
      { kind: 'box', pos: [0, 1.05, -4], size: [0.3, 0.1, 0.3] },
      [{ id: 'table', kind: 'box', pos: [0, 0.5, -4], size: [2, 1, 2] }],
      [0, 1, -4],
      'table',
      [0, 1, 0],
    ],
    [
      'the ground that a barrel stood on',
      { kind: 'cylinder', pos: [0, 0.4, -4], size: [0.6, 0.8, 0.6] },
      [],
      [0, 0, -4],
      undefined,
      [0, 1, 0],
    ],
    [
      'the wall right behind a door',
      { kind: 'box', pos: [0, 2, -3], size: [2, 4, 0.2] },
      [{ id: 'back', kind: 'box', pos: [0, 2, -3.2], size: [2, 4, 0.2] }],
      [0.4, 1.4, -3.1],
      'back',
      [0, 0, 1],
    ],
  ])('hits %s, once that is gone for you', async (_, gone, objects, goal, id, normal) => {
    const { shoot, ann } = await practice([{ id: 'gone', ...gone }, ...objects])
    expect(shoot(goal).thing?.id).toBe('gone')
    ann.session.objects.hide('gone', true)
    ann.frame()
    ann.told.length = 0
    const hit = shoot(goal)
    expect([hit.thing?.id, hit.normal?.toArray().map(Math.round)]).toEqual([id, normal])
    expect(hit.at.distanceTo(new THREE.Vector3(...goal))).toBeLessThan(0.01)
    expect(heard(ann).slice(1)).toEqual([['lands', id ? 'stone' : 'ground', hit.at]])
  })

  test('leaves nothing in the air where the realm ends, though nobody gets past that', async () => {
    const { shoot, ann } = await practice([], { terrain: { size: 120 } })
    const { client } = ann.session
    const eyes = eyesOf(ann)
    expect(client.ray(eyes.x, eyes.y, eyes.z, 0, 0, -1, 100)[0]).toBeLessThan(62)
    const { normal, thing } = shoot([0, 12, -60])
    expect([normal, thing, marks(ann), heard(ann).length]).toEqual([undefined, undefined, [], 1])
  })

  test('strays to all sides alike, but never further than it may', async () => {
    const { ann } = await practice([wall(10, { pos: [10.5, 4, 0], size: [1, 8, 30] })])
    const shooting = ann.session.shooting!
    const eyes = eyesOf(ann)
    const camera = look(eyes, new THREE.Vector3(10, eyes.y, eyes.z))
    const land = vi.fn<(hit: Struck) => void>()
    // Numbers that are spread as evenly as chance would do it in the end.
    const chance = vi.spyOn(Math, 'random')
    const even = [1, 3, 5, 7].map(n => n / 8)
    for (const one of even)
      for (const other of even) {
        chance.mockReturnValueOnce(one).mockReturnValueOnce(other)
        shooting.fire('pistol', camera, STANDS, 0.02, land)
      }
    watch(ann, 30, camera)
    // 2 cm for each metre.
    const most = 0.02 * (10 - eyes.x)
    const places = land.mock.calls.map(([{ at }]) => [at.z - eyes.z, at.y - eyes.y])
    const far = places.map(([aside, up]) => Math.hypot(aside, up) / most)
    expect(far).toHaveLength(16)
    expect(Math.max(...far)).toBeLessThan(1)
    expect(Math.max(...far)).toBeGreaterThan(0.9)
    // The inner half of the way to the edge is a quarter of the circle.
    expect(far.filter(share => share < 0.5)).toHaveLength(4)
    for (const [side, height] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ])
      expect(places.filter(([aside, up]) => aside * side > 0 && up * height > 0)).toHaveLength(4)
  })

  test('is heard at once, and where it hits only when it gets there, an arrow later than a bullet', async () => {
    const { ann } = await practice([wall(40, { material: 'wood' })])
    const camera = look(eyesOf(ann), new THREE.Vector3(0, 2, -40))
    const takes = (what: Fires) => {
      const land = vi.fn<(hit: Struck) => void>()
      ann.told.length = 0
      ann.session.shooting!.fire(what, camera, STANDS, 0, land)
      watch(ann, 1, camera)
      expect(heard(ann).map(([on, how, , mine]) => [on, how, mine])).toEqual([['fires', what, true]])
      let pictures = 1
      for (; pictures < 300 && !land.mock.calls.length; pictures++) {
        expect(heard(ann)).toHaveLength(1)
        watch(ann, 1, camera)
      }
      watch(ann, 60, camera)
      expect(land).toHaveBeenCalledOnce()
      expect(heard(ann).slice(1)).toEqual([['lands', 'wood', land.mock.calls[0][0].at]])
      return pictures / 60
    }
    const [bullet, arrow] = [takes('rifle'), takes('bow')]
    expect(bullet).toBeGreaterThan(0.1)
    expect(arrow).toBeGreaterThan(2 * bullet)
    expect(arrow).toBeLessThan(2)
  })

  test('is told to the host, with the place where it ended', async () => {
    const { shoot, ann } = await practice([wall()])
    const said = vi.spyOn(ann.session.link, 'sendText')
    const shots = [shoot([1, 1.4, -10]), shoot([1, 90, -10])]
    expect(said.mock.calls.map(([text]) => JSON.parse(text))).toEqual(
      shots.map(({ at }) => ({ t: 'shot', at: at.toArray() })),
    )
  })

  test('is none before the host has told who you are', async () => {
    const realm = openRealm({ rules: { weapons: 'practice' } })
    const ann = await realm.join('Ann')
    ann.session.players.clear()
    ann.enter()
    const said = vi.spyOn(ann.session.link, 'sendText')
    ann.session.shooting!.fire('pistol', cameraAt(0, 2, 0), STANDS, 0)
    watch(ann, 60)
    expect(said).not.toHaveBeenCalled()
    expect(heard(ann)).toEqual([])
  })
})

describe('what somebody else fires', () => {
  /** Ann with a pistol, and Ben who sees what she does. */
  async function two(objects: object[]) {
    const range = await practice(objects, {}, ['Ann', 'Ben'])
    const { realm, ann, ben, shoot } = range
    ann.session.hands({ what: 'pistol', pitch: 0 })
    await realm.pass(0.1)
    const firing = vi.spyOn(ben.session.shooting!.effects, 'fire')
    /** What he sees of her last shot, and what he hears of where it hits. */
    const seen = () => {
      firing.mockClear()
      ben.told.length = 0
      watch(ben, 120)
      expect(firing).toHaveBeenCalledOnce()
      const [{ to, normal }] = firing.mock.calls[0]
      return { to, normal, lands: heard(ben).slice(1), marks: marks(ben) }
    }
    return {
      ...range,
      /** She fires at this place. */
      async fires(goal: Spot) {
        const { at } = shoot(goal)
        await realm.pass(0.1)
        return { hers: at, ...seen() }
      },
      /** The host says that she has hit this place. */
      told(at: Spot) {
        ben.session.link.onText(JSON.stringify({ t: 'shot', id: ann.session.id, at }))
        return seen()
      },
    }
  }

  /** Everybody as this visitor sees them, themselves first. */
  function figures(v: Visit) {
    const drawn = vi.spyOn(Avatar.prototype, 'update')
    v.frame()
    const all = drawn.mock.contexts as Avatar[]
    drawn.mockRestore()
    return all
  }
  /** Whose weapon still jumps from a shot. */
  const jumps = (v: Visit) => figures(v).map(({ kick }) => kick > 0)

  test('comes from their hands, hits what they have hit, and is heard once, with what they hold', async () => {
    const { realm, ann, ben } = await practice([wall(40, { material: 'wood' })], {}, ['Ann', 'Ben'])
    const { position } = ann.session
    const goal = new THREE.Vector3(1, 1.4, -40)
    for (const what of ['pistol', 'rifle', 'bow'] as const) {
      ann.session.hands({ what, pitch: 0, up: true })
      await realm.pass(0.6)
      ann.told.length = ben.told.length = 0
      ann.session.shooting!.fire(what, look(eyesOf(ann), goal), STANDS, 0)
      await realm.pass(0.1)
      expect([jumps(ann), jumps(ben)]).toEqual([
        [true, false],
        [false, true],
      ])
      for (const v of [ann, ben]) {
        watch(v, 120)
        const [[, weapon, from, mine], ...more] = heard(v) as [string, Fires, THREE.Vector3, boolean][]
        expect([weapon, mine]).toEqual([what, v === ann])
        // As high as a chin, and in front of them.
        const hands = from.clone().sub(position)
        expect(hands.y).toBeGreaterThan(0.5)
        expect(hands.y).toBeLessThan(0.8)
        expect(-hands.z).toBeGreaterThan(0.4)
        expect(-hands.z).toBeLessThan(1)
        expect(Math.abs(hands.x)).toBeLessThan(0.2)
        expect(more).toEqual([['lands', 'wood', expect.anything()]])
        expect((more[0][2] as THREE.Vector3).distanceTo(goal)).toBeLessThan(0.01)
      }
    }
  })

  test('is on the surface that they have hit, also when you stand where you do not see it', async () => {
    const corner = { id: 'corner', kind: 'box', pos: [4, 2, -5], size: [4, 4, 1] }
    const { realm, ben, shoot, told } = await two([corner, wall()])
    ben.keys.x = 1
    await realm.pass(2)
    ben.keys.x = 0
    expect(shoot([0, 1.5, -10], { by: ben }).thing?.id).toBe('corner')
    const { to, lands } = told([0, 1.5, -10])
    expect(to.distanceTo(new THREE.Vector3(0, 1.5, -10))).toBeLessThan(0.01)
    expect(lands).toEqual([['lands', 'stone', to]])
  })

  test('leaves nothing in the air when there is nothing for you', async () => {
    const { ben, fires } = await two([door, wall()])
    const [shut, sky] = [await fires([0.5, 1.5, -2.9]), await fires([0.5, 90, -2.9])]
    expect(shut).toMatchObject({ lands: [['lands', 'stone', shut.to]], marks: ['0.5 1.5 -2.9'] })
    expect(sky).toMatchObject({ lands: [], marks: shut.marks })
    ben.session.objects.hide('door', true)
    ben.frame()
    const open = await fires([0.5, 1.5, -2.9])
    expect(open).toMatchObject({ lands: [], marks: [] })
    for (const { hers, to } of [shut, sky, open]) expect(to.distanceTo(hers)).toBeLessThan(0.01)
  })

  test.each([
    ['standing', [1, 1.5, -10], { lands: [['lands', 'stone', expect.anything()]], marks: ['1 1.5 -10'] }],
    ['crouching', [1, 0.8, -1.4], { lands: [['lands', 'stone', expect.anything()]], marks: ['1 0.8 -1.4'] }],
  ])('starts at their eyes, so it passes over something low, or not: %s', async (how, goal, seen) => {
    const low = { id: 'low', kind: 'box', pos: [0, 0.6, -1.5], size: [6, 1.2, 0.2] }
    const { realm, ann, ben, told } = await two([low, wall()])
    ann.keys.buttons = how === 'crouching' ? 4 : 0
    await realm.pass(1)
    expect(figures(ben).map(({ crouches }) => crouches)).toEqual([false, how === 'crouching'])
    const { lands, marks } = told(goal as Spot)
    expect({ lands, marks }).toEqual(seen)
  })

  test('is not played in one picture for you when your page was hidden while they fired', async () => {
    const { ann, ben } = await two([wall()])
    const firing = vi.spyOn(ben.session.shooting!.effects, 'fire')
    const { id } = ann.session
    for (let i = 0; i < 1000; i++) {
      const at = [-10 + i / 50, 1.5, -10]
      ben.session.link.onText(JSON.stringify({ t: 'shot', id, at }))
    }
    watch(ben)
    // The last ones, and one of your own after all of them.
    expect(firing).toHaveBeenCalledTimes(30)
    expect(firing.mock.calls.at(-1)![0].to.x).toBeCloseTo(-10 + 999 / 50)
  })

  test.each([[[1e200, 1, 0]], [[1e30, 1e30, 1e30]], [[0, 0, 0]]])(
    'does not stop your page when the host makes it up: %s',
    async at => {
      const { ann, ben } = await two([door, wall()])
      ben.session.objects.hide('door', true)
      // They stand in what is hidden for you.
      figures(ben)[1].group.position.set(0, 2, -3)
      const strike = vi.spyOn(ben.session.client, 'strike')
      ben.session.link.onText(JSON.stringify({ t: 'shot', id: ann.session.id, at }))
      watch(ben, 60)
      expect(strike.mock.calls.length).toBeLessThan(3)
    },
  )

  test('ends where it did for them, also behind a door that is shut only for you', async () => {
    const { ann, fires } = await two([door, wall()])
    ann.session.objects.hide('door', true)
    ann.frame()
    const { to, lands, marks } = await fires([0, 1.5, -10])
    expect(to.distanceTo(new THREE.Vector3(0, 1.5, -10))).toBeLessThan(0.01)
    expect({ lands, marks }).toEqual({ lands: [['lands', 'stone', to]], marks: ['0 1.5 -10'] })
  })

  test('is not to be seen when they leave in the same picture, because nobody knows where their hands were', async () => {
    const { ann, ben } = await two([wall()])
    const firing = vi.spyOn(ben.session.shooting!.effects, 'fire')
    const { id } = ann.session
    for (const m of [
      { t: 'shot', id, at: [0, 1.5, -10] },
      { t: 'leave', id },
    ])
      ben.session.link.onText(JSON.stringify(m))
    ben.frame()
    watch(ben)
    expect(firing).not.toHaveBeenCalled()
  })

  test('is on the surface also when that is a little nearer or further for you', async () => {
    const { told } = await two([wall()])
    for (const [z, end] of [
      [-9.6, -10],
      [-10.4, -10],
      [-9.4, -9.4],
      [-10.6, -10.6],
    ]) {
      const { to, normal } = told([0, 1.5, z])
      expect(to.z).toBeCloseTo(end)
      expect(!!normal).toBe(end === -10)
    }
  })
})

describe('what is hit', () => {
  test.each([
    ['wood', { kind: 'box', material: 'wood' }],
    ['wood', { kind: 'crate' }],
    ['wood', { kind: 'tree' }],
    ['metal', { kind: 'box', material: 'metal' }],
    ['metal', { kind: 'lamp' }],
    ['metal', { kind: 'car', rot: [0, 90, 0] }],
    ['stone', { kind: 'box', material: 'stone' }],
    ['stone', { kind: 'box', material: 'brick' }],
    ['stone', { kind: 'box', material: 'concrete' }],
    ['stone', { kind: 'rock' }],
    ['stone', { kind: 'building' }],
    ['target', { kind: 'cylinder', id: 'target12a', rot: [90, 0, 0], material: 'wood' }],
  ])('sounds like %s: %o', async (sound, thing) => {
    const { shoot, ann } = await practice([{ id: 'a', pos: [0, 0, -9], size: [3, 6, 3], ...thing }])
    shoot([0, 0.9, -9])
    expect(heard(ann).slice(1)).toEqual([['lands', sound, expect.anything()]])
  })

  test.each([0, 90, 180])('is a car from every side, turned by %d degrees', async turn => {
    const { shoot, ann } = await practice([{ id: 'car', kind: 'car', pos: [0, 0, -8], rot: [0, turn, 0] }])
    expect(shoot([0, 0.7, -8]).thing?.id).toBe('car')
    expect(heard(ann).slice(1)).toEqual([['lands', 'metal', expect.anything()]])
    // A mark would hang in the air as soon as the car drives off.
    expect(marks(ann)).toEqual([])
  })

  test.each([
    ['an orb', { kind: 'orb', pos: [0, 2.1, -4] }],
    ['a PeerGate', { kind: 'peergate', pos: [0, 0, -4] }],
    ['the leaves of a tree', { kind: 'tree', pos: [1.1, 0, -4], size: [2.5, 5, 2.5] }],
  ])('is a target also through what nobody can bump into, such as %s', async (_, thing) => {
    const target = { id: 'target1', kind: 'box', pos: [0, 4, -9.1], size: [6, 8, 0.2] }
    const { shoot } = await practice([{ id: 'a', ...thing }, target])
    expect(shoot([0, 2.8, -9]).thing?.id).toBe('target1')
  })

  test('has marks as large as life on a tree, which is thinner than the simulation knows', async () => {
    const { shoot, ann } = await practice([{ id: 'tree', kind: 'tree', pos: [0, 0, -5], size: [2, 6, 2] }, wall()])
    const firing = vi.spyOn(ann.session.shooting!.effects, 'fire')
    const solid = (goal: Spot) => {
      const { at, normal, thing } = shoot(goal)
      const { solid } = firing.mock.calls.at(-1)![0]
      const from = at.clone().add(normal!)
      return [thing?.id, solid!(from, normal!.clone().negate(), 1.1), solid!(from, normal!, 1.1)]
    }
    expect(solid([4, 1.5, -10])).toEqual(['wall', true, false])
    expect(solid([0, 1.2, -5])).toEqual(['tree', false, false])
  })

  /** What people would call this colour. */
  function called(colour?: THREE.ColorRepresentation) {
    if (!colour) return 'none'
    const { h, s, l } = new THREE.Color(colour).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace)
    if (l > 0.9) return 'white'
    if (s < 0.1) return 'grey'
    if (h > 0.65 && h < 0.8) return 'violet'
    return h > 0.07 && h < 0.15 ? (l > 0.6 ? 'sand' : 'earth') : `${colour}`
  }

  test.each([
    ['meadow', 'earth'],
    ['desert', 'sand'],
    ['island', 'sand'],
    ['snow', 'white'],
    ['city', 'grey'],
    ['neon', 'violet'],
  ])('is the ground, which sounds like it, and has the dust of its landscape: %s, %s', async (biome, colour) => {
    const { shoot, ann } = await practice([], { terrain: { biome, height: 0 } })
    const firing = vi.spyOn(ann.session.shooting!.effects, 'fire')
    const { at, thing } = shoot([0, -9, -6])
    expect(thing).toBeUndefined()
    expect(heard(ann).slice(1)).toEqual([['lands', 'ground', expect.anything()]])
    expect(called(firing.mock.calls[0][0].dust)).toBe(colour)
    expect(marks(ann)).toEqual([round(at)])
  })

  test('makes dust in its own colour, if it has one', async () => {
    const { shoot, ann } = await practice([wall(10, { color: '#d9261c' }), wall(5, { id: 'grey', size: [1, 8, 1] })])
    const firing = vi.spyOn(ann.session.shooting!.effects, 'fire')
    for (const x of [4, 0]) shoot([x, 1.5, -5])
    expect(firing.mock.calls.map(([{ dust }]) => dust)).toEqual(['#d9261c', undefined])
  })

  test.each([
    ['crate', {}],
    ['ball', {}],
    ['car', { pos: [0, 0, -6], rot: [0, 90, 0] }],
  ])('has no mark when it can move, because that would stay behind (%s)', async (kind, more) => {
    const thing = { id: 'a', kind, pos: [0, 1.5, -6], size: [3, 3, 3], ...more }
    const { shoot, ann } = await practice([thing, wall()])
    expect(shoot([0, 0.9, -6]).thing?.id).toBe('a')
    expect(marks(ann)).toEqual([])
    expect(shoot([4, 0.9, -10]).thing?.id).toBe('wall')
    expect(marks(ann)).toEqual(['4 0.9 -10'])
  })

  test.each([
    ['opened', (v: Visit) => v.session.objects.hide('door', true)],
    ['taken away', (v: Visit) => v.session.link.onText('{"t":"del","id":"door"}')],
  ])('loses its marks when it is %s, and nothing else does', async (_, go) => {
    const { shoot, ann } = await practice([door, wall()])
    for (const x of [0.5, 4]) shoot([x, 1.5, -2.9])
    const [first, second, ...more] = marks(ann)
    expect([first, more]).toEqual(['0.5 1.5 -2.9', []])
    expect(drawn(ann.session.scene).map(round)).toContain(first)
    go(ann)
    expect(marks(ann)).toEqual([second])
  })
})

test('what the shots had on the graphics card goes when you leave', async () => {
  const visit = async () => {
    const { ann } = await practice()
    const parts = ann.session.shooting!.effects.group.children as THREE.InstancedMesh[]
    const held = new Set(parts.flatMap(({ geometry, material }) => [geometry, material as THREE.Material]))
    const kept = new Set(held)
    for (const one of held) one.addEventListener('dispose', () => kept.delete(one))
    ann.session.dispose()
    return { held, kept }
  }
  const [first, second] = [await visit(), await visit()]
  // An arrow is the same one in every realm.
  const own = [...second.held].filter(one => !first.held.has(one))
  expect(own.length).toBeGreaterThan(0)
  expect(own.filter(one => second.kept.has(one))).toEqual([])
})
