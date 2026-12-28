// @vitest-environment happy-dom
/** Your own hands where people practise: what they can reach, what they hit, and where things are once they had them. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { eye_height } from '../../../web/core/peerrealms_core.js'
import { person } from '../../../web/src/game/avatars.ts'
import { gltf } from '../../../web/src/game/gltf.ts'
import type { Session } from '../../../web/src/game/session.ts'
import type { Ask } from '../../../web/src/input/mechanics.ts'
import { Trigger } from '../../../web/src/input/trigger.ts'
import { type Eyes, Visitor } from '../../../web/src/practice/visitor.ts'
import { root } from '../../helpers/core.ts'
import { cameraAt, drawn, openRealm, standIns } from '../game/setup.ts'

beforeAll(async () => {
  await standIns()
  // Pictures need a browser, and change nothing about the bodies. This takes the place of what loads them.
  gltf.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }) as never)
  vi.mocked(gltf.loadAsync).mockImplementation(url => {
    const { buffer, byteOffset, byteLength } = readFileSync(join(root, 'web/public', url))
    return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
  })
  // Only a real body has hands, and feels a shot. It is loaded once for all tests.
  await person('Female_Adult_01')
})
beforeEach(async () => {
  await standIns()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const STEP = 1 / 60
/** The host puts people a little beside the place where they arrive. With this one, the first of them is at 0, 0. */
const spawn = [0.197, 1, -0.18]

/** You are in a realm with these things. You stand at 0, 0 and look north, where z is negative. */
async function come(objects: object[] = [], more: object = {}) {
  const realm = openRealm({ spawn, rules: { weapons: 'practice' }, objects, ...more })
  const visit = (await realm.join()).enter()
  const { session, told: events } = visit
  await realm.pass(0.5)
  await session.dressed
  const { position, scene } = session
  const before = new Set(scene.children)
  const camera = cameraAt(position.x, position.y + eye_height(false), position.z)
  const trigger = new Trigger()
  let requests = 0
  const you = {
    realm,
    visit,
    session,
    camera,
    yaw: 0,
    low: false,
    /** What the page has said, how often it has shown a hit, and what you have heard. */
    told: [] as string[],
    hits: 0,
    heard: [] as string[],
    /** You hear the string of the bow. */
    creaks: false,
    sound: undefined as ReturnType<Eyes['sound']>,

    /** Time goes by, with a picture for each step. */
    async pass(seconds: number) {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        visitor.step(trigger.step())
        session.hands({ ...visitor.doing, pitch: 0 })
        await realm.pass(STEP)
        session.shooting!.update(STEP, camera, 716)
      }
    },
    finger: (id: 'fire' | 'aim', down: boolean) => trigger.edge({ id, down, device: 'keys', source: id }, 'hold'),
    /** Holds the trigger for so long, and lets go. */
    async shoot(seconds = STEP) {
      you.finger('fire', true)
      await you.pass(seconds)
      you.finger('fire', false)
      await you.pass(STEP)
    },
    /** Asks as the page does. It must not be refused. */
    async ask(action: Ask['action'], what: Partial<Ask> = {}) {
      const answer = await visitor.ask({ request: ++requests, revision: visitor.revision, action, ...what })
      expect(answer).toMatchObject({ ok: true })
      await you.pass(STEP)
    },
    /** What the buttons offer: how many metres away it is, and how many degrees beside where you look. */
    offers: () =>
      Object.fromEntries(
        visitor
          .targets()
          .map(({ does, distance, off }) => [
            does,
            [Math.round(distance * 10) / 10, Math.round((off * 180) / Math.PI)],
          ]),
      ),
    /** Where the shots have ended that hit something. */
    ends: () => events.filter(([what]) => what === 'lands').map(([, , at]) => at as THREE.Vector3),
    /** What lies there that the realm did not have: its place, and how high its lowest point is. */
    lying: () =>
      scene.children
        .filter(thing => !before.has(thing))
        .map(thing => ({ at: thing.position.clone(), low: new THREE.Box3().setFromObject(thing).min.y })),
  }
  you.sound = {
    click: () => you.heard.push('click'),
    load: what => you.heard.push(`load ${what}`),
    take: what => you.heard.push(`take ${what}`),
    draw: () => {
      you.heard.push('draw')
      you.creaks = true
      return { stop: () => Object.assign(you, { creaks: false }) }
    },
  }
  const visitor = new Visitor(session, {
    camera,
    look: you,
    low: () => you.low,
    tell: text => you.told.push(text),
    hit: () => you.hits++,
    sound: () => you.sound,
  })
  // Every shot goes to the middle of the crosshair, unless a test says otherwise.
  vi.spyOn(Math, 'random').mockReturnValue(0)
  return Object.assign(you, { visitor })
}

/** Something small at the height of your hips. */
const thing = (id: string, x: number, z: number) => ({ id, kind: 'box', pos: [x, 0.87, z], size: [0.2, 0.2, 0.2] })
/** All there is in the bag, and how many of it. */
const all = [{ id: 'apples', count: 6 }, { id: 'rounds', count: 60 }, { id: 'pistol' }, { id: 'rifle' }, { id: 'bow' }]

/** The things of the realm that somebody sees where they belong. */
function seen({ objects }: Session) {
  const at = drawn(objects.group)
  const there = ({ pos }: { pos: THREE.Vector3Tuple }) => at.some(p => p.distanceTo(new THREE.Vector3(...pos)) < 0.01)
  return [...objects.things.values()].filter(there).map(({ id }) => id)
}

test('you are offered what is within three metres, and how far beside your view it is', async () => {
  const you = await come([thing('key', 0, -2), thing('lamp', 2.9, 0), thing('chest', 0, 1.5), thing('door', -3.1, 0)])
  expect(you.offers()).toEqual({
    'Pick up cellar key': [2, 0],
    'Pick up oil lamp': [2.9, 90],
    'Open chest': [1.5, 180],
  })
  // To the west, after you have turned round and round.
  you.yaw = Math.PI * 6.5
  expect(you.offers()).toEqual({
    'Pick up cellar key': [2, 90],
    'Pick up oil lamp': [2.9, 180],
    'Open chest': [1.5, 90],
  })
})

test('you are not offered what is high above you', async () => {
  const you = await come([{ id: 'key', kind: 'box', pos: [0, 10, -1], size: [0.2, 0.2, 0.2] }])
  expect(you.offers()).toEqual({})
})

describe('what you take or open', () => {
  test('is gone with all its parts, for you alone', async () => {
    const parts = ['key', 'key1', 'key23', 'keyhole', 'monkey', 'lamp']
    const you = await come(parts.map((id, i) => thing(id, i - 2, -2)))
    const ben = (await you.realm.join('Ben')).enter()
    await you.pass(0.1)
    expect(seen(you.session)).toEqual(parts)
    await you.ask('reach', { id: 'take:key' })
    expect(seen(you.session)).toEqual(['keyhole', 'monkey', 'lamp'])
    expect(you.offers()).not.toHaveProperty('Pick up cellar key')
    expect(seen(ben.session)).toEqual(parts)
  })

  test('is there again when you close it, if it is a door', async () => {
    const you = await come([thing('key', 0, -2), thing('door', 1, -2)])
    await you.ask('reach', { id: 'take:key' })
    await you.ask('reach', { id: 'open:door' })
    expect(seen(you.session)).toEqual([])
    await you.ask('reach', { id: 'close:door' })
    expect(seen(you.session)).toEqual(['door'])
  })

  test('has as many gems in it as you leave there, if it is a chest', async () => {
    const gems = [1, 2, 3, 4, 5].map(n => `gem${n}`)
    const you = await come(['chest', 'lid', ...gems].map((id, i) => thing(id, i - 3, -2)))
    await you.ask('reach', { id: 'open:chest' })
    expect(seen(you.session)).toEqual(['chest', ...gems])
    await you.ask('take out', { id: 'chest:gems', count: 3 })
    expect(seen(you.session)).toHaveLength(1 + 2)
    await you.ask('put in', { id: 'gems', count: 1 })
    expect(seen(you.session)).toHaveLength(1 + 3)
    await you.ask('take out', { id: 'chest:gems', count: 3 })
    expect(seen(you.session)).toEqual(['chest'])
    await you.ask('reach', { id: 'close:chest' })
    expect(seen(you.session)).toEqual(['chest', 'lid'])
  })
})

describe('what you put down', () => {
  test('lies on the ground before you until you pick it up', async () => {
    const you = await come()
    for (const yaw of [0, 2]) {
      you.yaw = yaw
      await you.ask('drop', { id: 'pistol' })
      expect(you.visitor.doing.what).toBe('nothing')
      const [{ at, low }, ...more] = you.lying()
      expect(more).toEqual([])
      expect(Math.hypot(at.x, at.z)).toBeCloseTo(0.8, 2)
      expect(low).toBeCloseTo(0)
      expect(you.offers()['Pick up Pistol'][1]).toBeLessThan(60)
      await you.ask('reach', { id: 'take:pistol' })
      expect(you.lying()).toEqual([])
    }
  })

  test('lies beside what you have put down there before', async () => {
    const you = await come()
    for (const what of all) await you.ask('drop', what)
    const places = you.lying().map(({ at }) => at)
    expect(places).toHaveLength(all.length)
    for (const [i, a] of places.entries())
      for (const b of places.slice(i + 1)) expect(a.distanceTo(b)).toBeGreaterThan(0.35)
    for (const [, beside] of Object.values(you.offers())) expect(beside).toBeLessThan(60)
  })

  test.each([
    ['you have turned a little in between', { yaw: -0.5 }],
    ['you have picked something up in between', { take: 'apples' }],
    ['you go on with it for long', { more: true }],
  ])(
    'lies beside it also when %s',
    async (_, { yaw = 0, take, more }: { yaw?: number; take?: string; more?: boolean }) => {
      const you = await come([thing('key', 0, -2), thing('lamp', 1, -2)])
      for (const id of ['key', 'lamp']) await you.ask('reach', { id: `take:${id}` })
      const [first, second, ...others] = [...all, { id: 'key' }, { id: 'lamp' }]
      await you.ask('drop', first)
      you.yaw = yaw
      await you.ask('drop', second)
      if (take) {
        await you.ask('reach', { id: `take:${take}` })
        await you.ask('drop', first)
      }
      if (more) for (const what of others) await you.ask('drop', what)
      const places = you.lying().map(({ at }) => at)
      expect(places).toHaveLength(more ? 7 : 2)
      for (const [i, a] of places.entries())
        for (const b of places.slice(i + 1)) expect(a.distanceTo(b)).toBeGreaterThan(0.35)
    },
  )

  test('is all of it before you, also when some of it lay somewhere else', async () => {
    const you = await come()
    await you.ask('drop', { id: 'apples', count: 1 })
    you.visit.keys.z = -1
    await you.pass(2)
    you.visit.keys.z = 0
    await you.ask('drop', { id: 'apples', count: 2 })
    expect(you.lying()).toHaveLength(1)
    expect(you.offers()).toHaveProperty('Pick up apples')
    await you.ask('reach', { id: 'take:apples' })
    expect(you.visitor.items.find(({ id }) => id === 'apples')?.count).toBe(6)
  })

  test('points away from you, if it is a weapon', async () => {
    const you = await come()
    await you.ask('drop', { id: 'rifle' })
    const rifle = you.session.scene.children.at(-1)!
    // Its place is that of the grip, and the end with the muzzle is the longer one.
    const middle = new THREE.Box3().setFromObject(rifle).getCenter(new THREE.Vector3())
    expect(Math.hypot(middle.x, middle.z)).toBeGreaterThan(Math.hypot(rifle.position.x, rifle.position.z) + 0.05)
  })

  test('can be put back where it was, although the simulation still has it there', async () => {
    const stump = { kind: 'box', pos: [0, 0.2, -0.8], size: [1, 0.4, 1] }
    const you = await come([stump, { id: 'barrel', kind: 'box', pos: [0, 0.65, -0.8], size: [0.4, 0.5, 0.4] }])
    await you.ask('reach', { id: 'carry:barrel' })
    // What you put down first lies one radian to the right of where you look.
    you.yaw = 1
    await you.ask('drop carried')
    const [{ at, low }] = you.lying()
    expect(at.z).toBeLessThan(-0.6)
    expect(low).toBeCloseTo(0.4, 1)
  })

  test('lies on the ground, also when you stand high above it', async () => {
    const post = { kind: 'box', pos: [0, 3.5, 0], size: [0.6, 7, 0.6] }
    const you = await come([post], { spawn: [0.197, 8, -0.18] })
    expect(you.session.position.y).toBeGreaterThan(7.5)
    await you.ask('drop', all[0])
    expect(you.lying()[0].low).toBeCloseTo(0)
  })

  test('falls when the crate that it lies on is shot away, and lies on that when it stands up again', async () => {
    const place = [0.67, 0.14, -0.43]
    const you = await come([{ id: 'crate', kind: 'crate', pos: place, size: [0.28, 0.28, 0.28] }])
    await you.ask('drop', all[0])
    const low = () => you.lying()[0].low
    expect(low()).toBeCloseTo(0.28, 1)
    // From some metres away, a shot throws the crate far enough.
    you.visit.keys.z = 1
    await you.pass(1.5)
    you.visit.keys.z = 0
    await you.pass(0.3)
    expect(low()).toBeCloseTo(0.28, 1)
    you.camera.position.copy(you.session.position).y += eye_height(false)
    you.camera.lookAt(0.67, 0.14, -0.43)
    await you.shoot()
    await you.pass(2)
    expect(low()).toBeCloseTo(0, 1)
    // The host puts it back when nobody is near.
    you.visit.keys.z = 1
    await you.pass(4)
    you.visit.keys.z = 0
    await you.pass(20)
    expect(low()).toBeCloseTo(0.28, 1)
  })

  test('lies on the table that you stand at', async () => {
    const you = await come([{ kind: 'box', pos: [0, 0.3, -0.9], size: [3, 0.6, 1] }])
    for (const what of all) await you.ask('drop', what)
    expect(you.lying().map(({ low }) => low.toFixed(2))).toEqual(all.map(() => '0.60'))
  })

  test('is never behind a wall, also where you can hardly turn round', async () => {
    const wall = (x: number, z: number) => ({ kind: 'box', pos: [x, 1.5, z], size: [x ? 0.1 : 1.2, 3, z ? 0.1 : 1.2] })
    const you = await come([wall(0, -0.55), wall(0, 0.55), wall(-0.55, 0), wall(0.55, 0)])
    for (const what of all) await you.ask('drop', what)
    const lying = you.lying()
    expect(lying).toHaveLength(all.length)
    for (const { at, low } of lying) {
      expect(Math.max(Math.abs(at.x), Math.abs(at.z))).toBeLessThan(0.45)
      expect(low).toBeCloseTo(0)
    }
  })

  test('stays there while you turn round and take something else', async () => {
    const you = await come([thing('key', 0, 2)])
    await you.ask('drop', all[0])
    const there = you.lying()
    you.yaw = Math.PI
    await you.ask('reach', { id: 'take:key' })
    expect(you.lying()).toEqual(there)
  })

  test('can be the barrel that you have carried away', async () => {
    const you = await come([thing('barrel', 0, -2)])
    await you.ask('reach', { id: 'carry:barrel' })
    expect(you.visitor.doing.what).toBe('barrel')
    expect([seen(you.session), you.offers()]).toEqual([[], {}])
    you.yaw = Math.PI
    await you.ask('drop carried')
    expect(you.visitor.doing.what).toBe('pistol')
    expect(seen(you.session)).toEqual([])
    expect(you.lying()).toHaveLength(1)
    expect(you.lying()[0].at.z).toBeGreaterThan(0)
    expect(you.offers()).toHaveProperty('Carry barrel')
  })
})

describe('a shot', () => {
  const board = (id: string, x: number, z: number) => ({ id, kind: 'box', pos: [x, 1.5, z], size: [2, 2, 0.2] })

  test('is a hit when it arrives, and only at what is called a target', async () => {
    const you = await come([board('target9', 0, -25), board('my-target', 5, -25)])
    await you.ask('equip', { id: 'bow' })
    await you.shoot(0.7)
    await you.pass(0.4)
    expect(you.hits).toBe(0)
    await you.pass(0.3)
    expect(you.hits).toBe(1)
    await you.ask('equip', { id: 'pistol' })
    // The other board, and the sky.
    for (const [x, y] of [
      [5, 1.5],
      [0, 20],
    ]) {
      you.camera.lookAt(x, y, -25)
      await you.shoot()
      await you.pass(1)
    }
    expect(you.ends()).toHaveLength(2)
    expect(you.hits).toBe(1)
  })

  test('starts at your eyes: a low wall is in its way when you crouch', async () => {
    const you = await come([board('target', 0, -20), { kind: 'box', pos: [0, 0.6, -2], size: [4, 1.2, 0.2] }])
    for (const low of [false, true]) {
      you.low = low
      await you.shoot()
      await you.pass(0.5)
      expect(you.ends().at(-1)!.z).toBeCloseTo(low ? -1.9 : -19.9)
    }
    expect(you.hits).toBe(1)
  })

  describe('goes a little beside the crosshair', () => {
    /** Thirty metres before a wall, with a weapon that shoots as far beside as it ever does. */
    async function before(id: string) {
      const you = await come([{ kind: 'box', pos: [0, 5, -30.5], size: [20, 10, 1] }])
      await you.ask('equip', { id })
      await you.pass(0.5)
      vi.mocked(Math.random).mockReturnValue(1)
      const { x, y } = you.camera.position
      /** How far beside, in metres, for each shot. */
      return Object.assign(you, { beside: () => you.ends().map(at => Math.hypot(at.x - x, at.y - y)) })
    }

    test.each(['pistol', 'rifle', 'bow'])('and three times as far when you do not aim: the %s', async id => {
      const you = await before(id)
      await you.shoot(id === 'bow' ? 0.7 : STEP)
      await you.pass(1.1)
      you.finger('aim', true)
      await you.shoot(id === 'bow' ? 0.7 : STEP)
      await you.pass(1.1)
      const [free, aimed] = you.beside()
      expect(aimed).toBeGreaterThan(0.03)
      expect(aimed).toBeLessThan(0.1)
      expect(free).toBeGreaterThan(3 * aimed)
      expect(free).toBeLessThan(0.35)
    })

    test('and farther when it comes right after another one', async () => {
      const you = await before('rifle')
      await you.shoot(0.5)
      await you.pass(0.5)
      await you.shoot()
      await you.pass(0.5)
      const [first, ...others] = you.beside()
      const calm = others.pop()
      expect(others.length).toBeGreaterThan(2)
      expect(Math.min(...others)).toBeGreaterThan(1.1 * first)
      expect(Math.max(...others)).toBeLessThan(2.05 * first)
      expect(calm).toBeCloseTo(first)
    })

    test('and up to twice as far from a bow that you have hardly drawn', async () => {
      const you = await before('bow')
      for (const drawn of [0.01, 0.5, 1]) {
        you.finger('fire', true)
        while (you.visitor.doing.draw! < drawn) await you.pass(STEP)
        you.finger('fire', false)
        await you.pass(1.1)
      }
      const [slack, half, full] = you.beside()
      expect(slack / full).toBeCloseTo(2, 1)
      expect(half / full).toBeCloseTo(1.5, 1)
    })
  })
})

describe('loading', () => {
  test('begins when you pull the trigger of an empty pistol, and you have 60 rounds left again', async () => {
    const you = await come()
    const full = you.visitor.weapon!.ammo
    for (let i = 0; i < full; i++) {
      await you.shoot()
      await you.pass(0.2)
    }
    expect(you.visitor.weapon).toMatchObject({ state: 'empty', ammo: 0 })
    expect(you.heard.splice(0)).toEqual(['take pistol'])
    await you.shoot()
    expect(you.heard).toEqual(['click', 'load pistol'])
    expect(you.visitor.doing.load).toBeGreaterThan(0)
    await you.pass(1)
    expect(you.visitor.weapon).toMatchObject({ state: 'ready', ammo: full, reserve: 60 })
  })

  test('leaves you 60 rounds, also when it takes the last ones', async () => {
    const you = await come()
    await you.ask('drop', { id: 'rounds', count: 30 })
    await you.ask('equip', { id: 'rifle' })
    // Until it is empty, and once more, so that it loads itself.
    await you.shoot(3.2)
    await you.shoot()
    await you.pass(1.1)
    expect(you.visitor.weapon).toMatchObject({ ammo: 30, reserve: 60 })
    // It takes from one lot only, so nobody is offered to make two of them.
    const commands = (what: string) => you.visitor.items.find(({ id }) => id === what)?.commands
    expect([commands('rounds'), commands('apples')]).toEqual([
      expect.not.arrayContaining(['split']),
      expect.arrayContaining(['split']),
    ])
  })

  test('of a bow does not tell you about an arrow that is still in the air', async () => {
    const you = await come([{ id: 'target', kind: 'box', pos: [0, 1.5, -80], size: [3, 3, 0.2] }])
    await you.ask('equip', { id: 'bow' })
    await you.shoot(0.7)
    await you.pass(1.2)
    expect([you.visitor.weapon?.state, you.told]).toEqual(['ready', []])
    await you.pass(1.5)
    expect([you.hits, you.told]).toEqual([1, ['Hits: 1 of 1']])
  })

  test('ends with how many of your shots have hit', async () => {
    const you = await come([{ id: 'target', kind: 'box', pos: [0, 1.5, -10], size: [2, 2, 0.2] }])
    for (const high of [1.5, 1.5, 20]) {
      you.camera.lookAt(0, high, -10)
      await you.shoot()
      await you.pass(0.2)
    }
    await you.ask('reload')
    await you.pass(0.9)
    expect(you.told).toEqual([])
    await you.pass(1)
    expect(you.told).toEqual(['Hits: 2 of 3'])
  })

  test('puts the next arrow on the bow after each shot, until there is none', async () => {
    const you = await come()
    await you.ask('equip', { id: 'bow' })
    expect(you.visitor.doing.bare).toBe(false)
    await you.shoot(0.3)
    await you.pass(0.5)
    expect(you.visitor.doing.load).toBeCloseTo(0.5, 1)
    await you.pass(0.6)
    expect(you.visitor.weapon).toMatchObject({ state: 'ready', ammo: 1 })
    await you.ask('drop', { id: 'rounds', count: 60 })
    await you.shoot(0.3)
    await you.pass(1.1)
    expect(you.visitor.doing).toMatchObject({ bare: true, load: 0 })
    expect(you.heard.filter(what => what === 'load bow')).toHaveLength(1)
  })
})

test('a weapon is at your eye while you aim and for a second after a shot, but not while you load', async () => {
  const you = await come()
  const up = () => you.visitor.doing.up
  await you.pass(STEP)
  expect(up()).toBe(false)
  await you.shoot()
  await you.pass(0.9)
  expect(up()).toBe(true)
  await you.pass(0.5)
  expect(up()).toBe(false)
  you.finger('aim', true)
  await you.pass(STEP)
  expect(up()).toBe(true)
  await you.ask('reload')
  await you.pass(0.1)
  expect(up()).toBe(false)
  await you.pass(1)
  expect(up()).toBe(true)
  you.finger('aim', false)
  await you.pass(STEP)
  expect(up()).toBe(false)
})

test('the trigger turns the lamp on and off, and you read which it is', async () => {
  const you = await come([thing('lamp', 0, -2)])
  await you.ask('reach', { id: 'take:lamp' })
  await you.ask('equip', { id: 'lamp' })
  expect(you.visitor.doing.what).toBe('lamp')
  await you.shoot()
  expect(you.visitor.doing.what).toBe('light')
  await you.shoot()
  expect(you.visitor.doing.what).toBe('lamp')
  expect(you.told).toEqual(['The lamp is on', 'The lamp is off'])
  expect(you.visitor.shots).toEqual([])
  // So nobody needs a button for a second ability.
  expect(you.visitor.can).not.toContain('secondary')
})

test('you hear what your hands do, and the string of a bow for as long as you draw it', async () => {
  const you = await come([thing('barrel', 0, -2)])
  await you.pass(0.1)
  await you.ask('equip', { id: 'bow' })
  expect(you.heard.splice(0)).toEqual(['take pistol', 'take bow'])
  you.finger('fire', true)
  await you.pass(0.8)
  expect([you.heard.splice(0), you.creaks]).toEqual([['draw'], true])
  you.finger('fire', false)
  await you.pass(STEP)
  expect([you.heard.splice(0), you.creaks]).toEqual([['load bow'], false])
  await you.ask('reach', { id: 'carry:barrel' })
  await you.ask('drop carried')
  expect(you.heard).toEqual(['take barrel', 'take bow', 'load bow'])
})

test('all of it works in silence too, as before the first touch of a page', async () => {
  const you = await come()
  you.sound = undefined
  await you.shoot()
  await you.ask('reload')
  await you.ask('equip', { id: 'bow' })
  await you.ask('drop', { id: 'rounds', count: 60 })
  await you.shoot(0.3)
  // There is no other arrow, so this is only a click.
  await you.shoot()
  expect(you.visitor).toMatchObject({ clicks: 1, shots: [{ weapon: 'pistol' }, { weapon: 'bow' }] })
})

test('the Practice Range has all of these things, and nothing is in the way', async () => {
  const range = JSON.parse(readFileSync(join(root, 'realms/range.json'), 'utf8'))
  const you = await come([], range)
  const { visit, session, visitor } = you
  const { things } = session.objects
  const gems = [1, 2, 3, 4, 5].map(n => `gem${n}`)
  expect([...things.keys()]).toEqual(expect.arrayContaining(['lid', ...gems]))

  // From the eyes of whoever arrives to each target.
  const targets = [...things.values()].filter(({ id }) => id.startsWith('target'))
  expect(targets.length).toBeGreaterThan(0)
  const eyes = you.camera.position
  for (const { id, pos } of targets) {
    const way = new THREE.Vector3(...pos).sub(eyes)
    const [far = 0] = session.client.ray(...eyes.toArray(), ...way.toArray(), 100)
    expect(Math.abs(way.length() - far), id).toBeLessThan(0.3)
  }

  const start = session.position.clone()
  /** Straight on until it is so near, or two seconds are over. */
  const walk = async (x: number, z: number, near: number) => {
    const away = () => Math.hypot(x - session.position.x, z - session.position.z)
    for (let i = 0; i < 120 && away() > near; i++) {
      visit.yaw = Math.atan2(session.position.x - x, session.position.z - z)
      visit.keys.z = -1
      await you.pass(STEP)
    }
    visit.keys.z = 0
    return away()
  }
  for (const does of ['take:key', 'take:lamp', 'take:crown', 'carry:barrel', 'open:chest', 'open:door']) {
    const [x, , z] = things.get(does.split(':')[1])!.pos
    expect(await walk(x, z, 1.5), does).toBeLessThan(1.5)
    expect(visitor.targets().map(({ id }) => id)).toContain(does)
    await walk(start.x, start.z, 0.5)
  }
})
