// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Avatar } from '../../../web/src/game/avatars.ts'
import { Session } from '../../../web/src/game/session.ts'
import type { HostRunner } from '../../../web/src/net/host-runner.ts'
import { pair } from '../../../web/src/net/link.ts'
import { drawn, openRealm, painted, people, standIns, type Visit } from './setup.ts'

beforeEach(async () => {
  await standIns()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const things = (v: Visit) => drawn(v.session.objects.group)

test('two people in a realm see each other come, talk and go', async () => {
  const realm = openRealm()
  const ann = (await realm.join('Ann')).enter()
  await realm.pass(0.5)
  const ben = (await realm.join('Ben')).enter()
  await realm.pass(0.5)
  expect(ann.told).toEqual([['came', 'Ben']])
  expect([...ann.session.players.values()].map(p => p.name)).toEqual(['Ann', 'Ben'])
  expect(people(ann)).toHaveLength(2)
  ben.session.send({ t: 'chat', text: 'Hello' })
  await realm.pass(0.1)
  expect(ann.told.at(-1)).toEqual(['chat', 'Ben', '#ff8800', 'Hello'])
  ben.session.leave()
  await realm.pass(0.5)
  expect(ann.told.at(-1)).toEqual(['left', 'Ben'])
  expect(ann.session.players.size).toBe(1)
  expect(people(ann)).toHaveLength(1)
})

test('others see you walk where you walk', async () => {
  const realm = openRealm()
  const ann = (await realm.join('Ann')).enter()
  const ben = (await realm.join('Ben')).enter()
  await realm.pass(0.5)
  const start = ann.session.position.clone()
  ann.keys.z = -1
  await realm.pass(2)
  ann.keys.z = 0
  await realm.pass(0.5)
  expect(start.z - ann.session.position.z).toBeGreaterThan(5)
  expect(people(ben)[1].position.distanceTo(ann.session.position)).toBeLessThan(0.2)
})

test('you see your own gesture at once, and walking ends it for everybody', async () => {
  const realm = openRealm()
  const ann = (await realm.join('Ann')).enter()
  const ben = (await realm.join('Ben')).enter()
  await realm.pass(0.5)
  const drawn = vi.spyOn(Avatar.prototype, 'update')
  /** What people do as this visitor sees them, their own character first. */
  const doing = (v: Visit) => {
    drawn.mockClear()
    v.frame()
    return drawn.mock.calls.map(([, , , , , animation]) => animation)
  }
  ann.session.playEmote(1)
  expect(doing(ann)).toEqual([11, 0])
  await realm.pass(0.5)
  expect(doing(ben)).toEqual([0, 11])
  ann.keys.z = -1
  await realm.pass(0.5)
  expect([doing(ann), doing(ben)]).toEqual([
    [1, 0],
    [0, 1],
  ])
  ann.keys.z = 0
  await realm.pass(0.5)
  expect([doing(ann), doing(ben)]).toEqual([
    [0, 0],
    [0, 0],
  ])
})

test('an orb belongs to whoever walks into it, and comes back later', async () => {
  const realm = openRealm({ spawn: [0, 1, 0], objects: [{ kind: 'orb', pos: [0, 1, -5] }] })
  const ann = (await realm.join('Ann')).enter()
  const ben = (await realm.join('Ben')).enter()
  await realm.pass(0.5)
  expect(things(ben)).toHaveLength(1)
  ann.keys.z = -1
  await realm.pass(1.5)
  ann.keys.z = 0
  expect(ann.told).toContainEqual(['orb', true, 1])
  expect(ben.told).toContainEqual(['orb', false, 1])
  expect(ben.session.players.get(ann.session.id)?.score).toBe(1)
  expect(things(ann)).toHaveLength(0)
  expect(things(ben)).toHaveLength(0)
  const late = (await realm.join('Cleo')).enter()
  await realm.pass(0.1)
  expect(things(late)).toHaveLength(0)
  ann.keys.x = 1
  await realm.pass(9)
  expect(things(late)).toHaveLength(1)
})

test('what happens before you are drawn is not lost', async () => {
  const realm = openRealm({ objects: [{ id: 'old', kind: 'sphere', pos: [9, 1, 0] }], rules: { build: 'everyone' } })
  const ann = (await realm.join('Ann')).enter()
  await realm.pass(0.5)
  const ben = await realm.join('Ben')
  ann.session.send({ t: 'place', obj: { id: 'new', kind: 'box', pos: [5, 1, 0], size: [1, 1, 1] } })
  ann.session.send({ t: 'remove', id: 'old' })
  await realm.pass(0.1)
  ben.enter()
  expect([...ben.session.objects.things.keys()]).toEqual(['new'])
  // Solid as well as visible.
  expect(ben.session.client.ray(5, 9, 0, 0, -1, 0, 20)[0]).toBeCloseTo(7.5, 1)
})

test('grass makes room for a floor that somebody builds, and grows again when it is gone', async () => {
  const realm = openRealm({ rules: { build: 'everyone' } })
  const ann = (await realm.join('Ann')).enter()
  await realm.pass(0.5)
  const given = vi.spyOn(THREE.Texture.prototype, 'needsUpdate', 'set')
  /** Where no grass grows after this: what is painted over a picture of the land, before the graphics card gets it. */
  const bare = async (word: object) => {
    painted.length = 0
    given.mockClear()
    ann.session.send(word)
    await realm.pass(0.2)
    expect(given).toHaveBeenCalledOnce()
    const [land, ...places] = painted.filter(([what]) => what === 'fillRect')
    expect(land).toEqual(['fillRect', 0, 0, 512, 512])
    return places
  }
  const floor = { id: 'floor', kind: 'box', pos: [9, 0.1, 0], size: [4, 0.2, 6] }
  expect(await bare({ t: 'place', obj: floor })).toEqual([['fillRect', -2, -3, 4, 6]])
  expect(await bare({ t: 'remove', id: 'floor' })).toEqual([])
})

test('getting into a car puts you behind its wheel, and it goes where you steer', async () => {
  const realm = openRealm({ spawn: [0, 1, 0], objects: [{ id: 'car', kind: 'car', pos: [2, 0.1, 0] }] })
  const ann = (await realm.join('Ann')).enter()
  const ben = (await realm.join('Ben')).enter()
  await realm.pass(0.5)
  expect(ann.session.driving).toBeUndefined()
  ann.session.send({ t: 'use' })
  await realm.pass(0.5)
  expect(ann.session.driving?.seat).toBe(0)
  expect(ann.session.objects.mine).toBe(ann.session.objects.cars.get('car'))
  ann.keys.z = -1
  await realm.pass(2)
  const [there, here] = [ben, ann].map(v => v.session.objects.cars.get('car')!.group.position)
  expect(here.z).toBeLessThan(-6)
  expect(there.z).toBeLessThan(-6)
  // Nobody jumps out of a car that drives.
  ann.session.send({ t: 'use' })
  await realm.pass(0.5)
  expect(ann.session.driving?.seat).toBe(0)
  expect(ann.told).toContainEqual(['note', 'Slow down to get out'])
  // Off the gas, and the handbrake.
  Object.assign(ann.keys, { z: 0, buttons: 1 })
  await realm.pass(3)
  ann.session.send({ t: 'use' })
  await realm.pass(0.5)
  expect(ann.session.driving).toBeUndefined()
  expect(ann.session.objects.mine).toBeUndefined()
})

test('the ping is the time a message takes there and back', async () => {
  const realm = openRealm()
  const [mine, theirs] = pair()
  const say = theirs.sendText
  theirs.sendText = text => void setTimeout(() => say(text), 40)
  const session = new Session('realm:test', mine)
  realm.runner.attach(theirs, { name: 'Ann', color: '', look: '', key: 'Ann' }, 'Ann')
  await vi.advanceTimersByTimeAsync(3000)
  expect(session.ping).toBe(40)
  session.leave()
})

test('a tab in the background keeps saying that it is there, or a server would take it for gone', async () => {
  const [mine, theirs] = pair()
  const said: string[] = []
  theirs.onText = text => said.push(text)
  const session = new Session('realm:test', mine)
  // Nothing is drawn there, and browsers may run its timers only once a minute.
  await vi.advanceTimersByTimeAsync(60_000)
  expect(said.length).toBeGreaterThan(0)
  session.leave()
})

describe('the way back', () => {
  const block = (deg: number) => {
    const [x, z] = [Math.sin((deg * Math.PI) / 180) * 5, Math.cos((deg * Math.PI) / 180) * 5]
    return { kind: 'box', pos: [x, 1, z], rot: [0, deg, 0], size: [2, 4, 0.5] }
  }
  const gateIn = async (objects: object[]) => {
    const { session } = (await openRealm({ spawn: [0, 1, 0], objects }).join()).enter()
    session.addReturnGate('realm:meadow', 'Meadow')
    return session.objects.gates.get('back')!
  }
  /** Degrees between straight behind you and the PeerGate. */
  const angle = ({ x, z }: THREE.Vector3) => Math.round((Math.atan2(x, z) * 180) / Math.PI)

  test('is right behind you, on the ground, and says where it leads', async () => {
    const gate = await gateIn([])
    expect(gate.group.position.toArray()).toEqual([0, 2, 7])
    expect(gate.title).toBe('Back to Meadow')
    expect(gate.thing.to).toBe('realm:meadow')
  })

  test('is put where nothing stands in between', async () => {
    expect(angle((await gateIn([block(0)])).group.position)).toBe(50)
    expect(angle((await gateIn([block(0), block(50)])).group.position)).toBe(-50)
  })

  test('exists even when there is no room for it', async () => {
    const wall = Array.from({ length: 24 }, (_, i) => block(i * 15))
    expect(angle((await gateIn(wall)).group.position)).toBe(0)
  })
})

describe('the end of a visit', () => {
  test('leaves nothing running', async () => {
    const before = vi.getTimerCount()
    const realm = openRealm()
    const ann = (await realm.join()).enter()
    await realm.pass(0.5)
    ann.session.dispose()
    await realm.pass(0.5)
    expect(vi.getTimerCount()).toBe(before)
    expect(realm.runner.links.size).toBe(0)
    expect(ann.told).toEqual([])
  })

  test('is the end of it: what was still on its way does nothing any more', async () => {
    const realm = openRealm()
    const ann = (await realm.join()).enter()
    await realm.pass(0.5)
    const { id, link } = ann.session
    const late = realm.runner.host.snapshot(id)
    ann.session.dispose()
    link.onFast(late)
    link.onText('{"t":"del","id":"a"}')
    link.onText('{"t":"bye","text":"The host closed this realm"}')
    link.onClose('closed')
    expect(ann.told).toEqual([])
  })

  test.each([
    ['the connection broke', (host: HostRunner) => host.links.forEach(link => void link.close())],
    ['the host closed it', (host: HostRunner) => void host.close()],
  ])('after %s, nothing is said to the realm any more', async (_, end) => {
    const realm = openRealm()
    const ann = (await realm.join()).enter()
    const said = vi.spyOn(ann.session.link, 'sendText')
    await realm.pass(3)
    expect(said).toHaveBeenCalled()
    end(realm.runner)
    await realm.pass(0.5)
    said.mockClear()
    await realm.pass(3)
    expect(said).not.toHaveBeenCalled()
  })

  test('comes at once when the realm is full', async () => {
    const realm = openRealm({ rules: { max_players: 1 } })
    await realm.join('Ann')
    await expect(realm.join('Ben')).rejects.toThrow('This realm is full')
  })

  test('is announced once when the host closes or loads a new version', async () => {
    const before = vi.getTimerCount()
    for (const reason of ['bye', 'reload'] as const) {
      const realm = openRealm()
      const ann = (await realm.join()).enter()
      const closing = realm.runner.close(reason)
      await vi.advanceTimersByTimeAsync(1000)
      await closing
      expect(ann.told).toEqual([['closed', 'The host closed this realm', reason === 'reload']])
      expect(ann.session.closed).not.toBe('')
      expect(vi.getTimerCount()).toBe(before) // nobody is asked for an answer any more
    }
  })

  test('is noticed when the connection breaks', async () => {
    const before = vi.getTimerCount()
    const realm = openRealm()
    const ann = (await realm.join()).enter()
    for (const link of realm.runner.links.values()) link.close()
    await realm.pass(0.1)
    expect(ann.told).toEqual([['closed', 'closed', false]])
    expect(vi.getTimerCount()).toBe(before)
  })
})
