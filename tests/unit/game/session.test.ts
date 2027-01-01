// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Avatar } from '../../../web/src/game/avatars.ts'
import { palette } from '../../../web/src/game/build.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { Session } from '../../../web/src/game/session.ts'
import type { HostRunner } from '../../../web/src/net/host-runner.ts'
import { pair } from '../../../web/src/net/link.ts'
import { arrive, cameraAt, drawn, openRealm, painted, people, standIns, type Visit } from './setup.ts'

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
  // A car that stops by itself needs to know that, too.
  expect(ben.session.afoot).toHaveLength(1)
  expect(ben.session.afoot[0].distanceTo(ann.session.position)).toBeLessThan(0.2)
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

test('a car stays known as one that somebody has left, until it drives with nobody in it', async () => {
  const realm = openRealm({ spawn: [0, 1, 0], objects: [{ id: 'car', kind: 'car', pos: [2, 0.1, 0] }] })
  const all = [(await realm.join('Ann')).enter(), (await realm.join('Ben')).enter()]
  const [ann, ben] = all
  const left = () => all.map(v => v.session.left.has(v.session.objects.cars.get('car')!))
  await realm.pass(0.5)
  expect(left()).toEqual([false, false])
  // In, and out again.
  for (const seat of [0, undefined]) {
    ann.session.send({ t: 'use' })
    await realm.pass(0.5)
    expect([ann.session.driving?.seat, ...left()]).toEqual([seat, true, true])
  }
  // That is what it looks like when the host gives one back to the traffic.
  ben.session.objects.cars.get('car')!.speed = 9
  ben.frame()
  expect(left()).toEqual([true, false])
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

test.each([
  [{ ok: true }, undefined],
  [{ ok: true, why: 'far' }, undefined],
  [{ ok: false, why: 'taken' }, 'taken'],
  // From a newer host.
  [{ ok: false, why: 'tired' }, 'gone'],
  [{ why: 'far' }, 'far'],
  [{ ok: 'yes' }, 'gone'],
])('a host has said yes only if it says so, and every no has a reason that the page knows: %j', async (said, why) => {
  const ann = (await openRealm().join('Ann')).enter()
  ann.session.link.onText(JSON.stringify({ t: 'answer', request: 7, ...said }))
  expect(ann.told).toEqual([['answer', 7, why]])
})

describe('where people have weapons', () => {
  const range = { spawn: [20, 1, 30], rules: { weapons: 'practice' } }

  /** Two people, and what the first of them says about weapons from here on. */
  async function two(file: object = range) {
    const realm = openRealm(file)
    const [ann, ben] = [(await realm.join('Ann')).enter(), (await realm.join('Ben')).enter()]
    await realm.pass(0.2)
    const saying = vi.spyOn(ann.session.link, 'sendText')
    const said = () =>
      saying.mock.calls.map(([text]) => JSON.parse(text)).filter(({ t }) => t === 'hold' || t === 'shot')
    return { realm, ann, ben, said, hear: (m: object) => ben.session.link.onText(JSON.stringify(m)) }
  }
  /** What people do with what they hold, as this visitor sees it in the next picture, their own character first. */
  function doing(v: Visit) {
    const drawn = vi.spyOn(Avatar.prototype, 'update')
    v.frame()
    const all = (drawn.mock.contexts as Avatar[]).map(one => one.doing)
    drawn.mockRestore()
    return all
  }

  test('you tell what you hold once, and again only when it is something else', async () => {
    const { ann, said } = await two()
    const pistol = { what: 'pistol', pitch: 0 } as const
    for (const next of [undefined, pistol, { ...pistol, up: true }, { ...pistol, what: 'bow' } as const, undefined])
      for (let i = 0; i < 3; i++) ann.session.hands(next)
    expect(said()).toEqual(['pistol', 'bow', 'nothing'].map(what => ({ t: 'hold', what })))
  })

  test('nothing is told before you have a figure, or when the host says that you have left', async () => {
    const ann = await openRealm(range).join('Ann')
    const said = vi.spyOn(ann.session.link, 'sendText')
    ann.session.hands({ what: 'pistol', pitch: 0 })
    ann.enter()
    ann.session.link.onText(JSON.stringify({ t: 'leave', id: ann.session.id }))
    ann.session.hands({ what: 'pistol', pitch: 0 })
    expect(said).not.toHaveBeenCalled()
  })

  test('you see all you do at once, and the others see what you hold, also whoever comes later', async () => {
    const { realm, ann, ben } = await two()
    const aims = { what: 'rifle', pitch: 0.3, up: true } as const
    ann.session.hands(aims)
    expect(doing(ann)).toEqual([aims, { what: 'nothing', pitch: 0 }])
    await realm.pass(0.2)
    expect(doing(ben)).toEqual([undefined, { what: 'rifle', pitch: 0 }])
    ben.session.leave()
    const cleo = (await realm.join('Cleo')).enter()
    await realm.pass(0.2)
    expect(doing(cleo)).toEqual([undefined, { what: 'rifle', pitch: 0 }])
    ann.session.hands()
    await realm.pass(0.2)
    expect(doing(cleo)).toEqual([undefined, { what: 'nothing', pitch: 0 }])
  })

  test('others see what you hold also when your first step gets lost on its way', async () => {
    const realm = openRealm(range)
    const [ben, ann] = [(await realm.join('Ben')).enter(), (await realm.join('Ann')).enter()]
    const { link } = ann.session
    const pistol = { what: 'pistol', pitch: 0 } as const
    // Steps go where something may get lost, and what you hold goes where nothing does.
    const lost = vi.spyOn(link, 'sendFast').mockImplementation(() => {})
    await realm.pass(0.1)
    expect(lost).toHaveBeenCalled()
    ann.session.hands(pistol)
    await arrive()
    lost.mockRestore()
    await realm.pass(1)
    expect(doing(ben)).toEqual([undefined, pistol])
  })

  // From the middle of their body to where the shot has ended. Their chin is 60 cm higher.
  test.each([
    ['up', [6, 10.6, -8], 45],
    ['straight ahead', [-1.2, 0.6, 1.6], 0],
    ['down', [0.6, -0.4, 0.8], -45],
  ])('others aim where their shot has gone, %s, and lower the weapon after a moment', async (_, way, degrees) => {
    const { realm, ann, ben } = await two()
    ann.session.hands({ what: 'pistol', pitch: 0 })
    await realm.pass(0.2)
    const at = ann.session.position.toArray().map((v, i) => v + way[i])
    ann.session.send({ t: 'shot', at })
    await realm.pass(0.3)
    const pitch = expect.closeTo((degrees * Math.PI) / 180, 1)
    expect(doing(ben)[1]).toMatchObject({ what: 'pistol', up: true, pitch })
    await realm.pass(0.8)
    expect(doing(ben)[1]).toMatchObject({ up: true, pitch })
    await realm.pass(1)
    expect(doing(ben)[1]).toMatchObject({ what: 'pistol', up: false, pitch: expect.closeTo(0), load: 0 })
  })

  test('nobody turns their head in one picture, however steeply they fire', async () => {
    const { realm, ann, ben } = await two()
    ann.session.hands({ what: 'pistol', pitch: 0 })
    await realm.pass(0.2)
    const steps = [0]
    const watch = async (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        await realm.pass(1 / 60)
        steps.push(doing(ben)[1]!.pitch)
      }
    }
    // Up, down, and level again.
    for (const y of [20, -1]) {
      ann.session.send({ t: 'shot', at: [ann.session.position.x + 6, y, ann.session.position.z] })
      await watch(0.4)
    }
    await watch(2)
    const [up, down] = [Math.max(...steps), Math.min(...steps)]
    expect(up).toBeGreaterThan(1.1)
    expect(down).toBeLessThan(-0.2)
    expect(steps.at(-1)).toBeCloseTo(0)
    const jump = Math.max(...steps.slice(1).map((pitch, i) => Math.abs(pitch - steps[i])))
    expect(jump).toBeLessThan((up - down) / 2)
  })

  test('others have no arrow right after a shot with the bow, and then load the next one', async () => {
    const { realm, ann, ben } = await two()
    ann.session.hands({ what: 'bow', pitch: 0 })
    await realm.pass(0.2)
    ann.session.send({ t: 'shot', at: [20, 2, 20] })
    await realm.pass(0.1)
    expect(doing(ben)[1]).toMatchObject({ what: 'bow', up: true, bare: true, load: 0 })
    await realm.pass(0.75)
    expect(doing(ben)[1]).toMatchObject({ up: false, bare: false, load: expect.closeTo(0.5, 1) })
    await realm.pass(1)
    expect(doing(ben)[1]).toMatchObject({ up: false, bare: false, load: 0 })
  })

  test('nobody fires who holds no weapon, or who is not here', async () => {
    const { ann, ben, hear } = await two()
    for (const what of ['lamp', 'light', 'barrel', 'nothing']) {
      hear({ t: 'hold', id: ann.session.id, what })
      for (const id of [ann.session.id, ben.session.id, 99]) hear({ t: 'shot', id, at: [20, 2, 20] })
      expect(doing(ben)).toEqual([undefined, { what, pitch: 0 }])
    }
    ben.session.shooting!.update(1 / 60, cameraAt(20, 2, 30), 716)
    expect(ben.told).toEqual([['came', 'Ann']])
  })

  test('hands look empty when they hold something that only a newer page knows', async () => {
    const { ann, ben, hear } = await two()
    for (const what of ['rifle', 'cannon']) hear({ t: 'hold', id: ann.session.id, what })
    expect(doing(ben)).toEqual([undefined, { what: 'nothing', pitch: 0 }])
  })

  test('you see your own hands through your eyes only when there is something in them, and not in a car', async () => {
    const { realm, ann } = await two({ ...range, objects: [{ kind: 'car', pos: [22, 0.1, 30] }] })
    const holds = vi.spyOn(Avatar.prototype, 'armed', 'get')
    const seen = (armed: boolean, firstPerson: boolean) => {
      holds.mockReturnValue(armed)
      ann.session.update(1 / 60, 1, 1, cameraAt(20, 2, 30), 0, firstPerson, levels.low)
      return ann.session.self!.group.visible
    }
    expect([seen(false, false), seen(false, true), seen(true, true)]).toEqual([true, false, true])
    ann.session.send({ t: 'use' })
    await realm.pass(0.5)
    expect(ann.session.driving).toBeDefined()
    expect([seen(true, false), seen(true, true)]).toEqual([true, false])
  })

  test('elsewhere nobody holds or fires anything, whatever the host says', async () => {
    const { realm, ann, ben, said, hear } = await two({})
    ann.session.hands({ what: 'pistol', pitch: 0 })
    await realm.pass(0.2)
    hear({ t: 'hold', id: ann.session.id, what: 'pistol' })
    hear({ t: 'shot', id: ann.session.id, at: [0, 2, -9] })
    expect([ann, ben].map(doing)).toEqual([
      [undefined, undefined],
      [undefined, undefined],
    ])
    expect([ann, ben].map(v => v.session.shooting)).toEqual([undefined, undefined])
    expect(said()).toEqual([])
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

describe('what people may build', () => {
  const things = ({ session }: Visit) => [...session.objects.things.keys()]
  /** What is drawn together with others of its kind. */
  const batches = ({ session }: Visit) => {
    const all = new Set<THREE.Object3D>()
    session.objects.group.traverse(o => {
      if (o instanceof THREE.InstancedMesh) all.add(o)
    })
    return all
  }

  /** Everything there of which something can be seen. */
  const seen = ({ session }: Visit) => {
    const all: THREE.Object3D[] = []
    session.objects.group.traverseVisible(o => all.push(o))
    return all
  }

  test('is there once while the shaders are made, and after that the first of its kind needs nothing new', async () => {
    const realm = openRealm({ spawn: [0, 1, 0], terrain: { height: 0 }, rules: { build: 'own' } })
    const ann = (await realm.join('Ann')).enter()
    await realm.pass(0.2)
    const before = things(ann)
    const empty = seen(ann)
    const tidy = ann.session.samples()
    ann.frame()
    const kinds = [...ann.session.objects.things.values()].slice(before.length).map(({ kind }) => kind)
    expect(kinds).toEqual(palette.map(({ kind }) => kind).filter(kind => kind !== 'tree'))
    expect(seen(ann).length).toBeGreaterThan(empty.length)
    tidy()
    ann.frame()
    expect(things(ann)).toEqual(before)
    expect(seen(ann)).toEqual(empty)
    expect([ann.session.objects.gates.size, ann.session.objects.cars.size]).toEqual([0, 0])
    const ready = batches(ann)
    for (const mesh of ready) expect(mesh.visible).toBe(false)
    for (const { kind, size, material } of palette.filter(({ kind }) => kind !== 'tree'))
      ann.session.send({
        t: 'place',
        obj: { kind, size, material, pos: [6, 3, -6], text: 'Hello', to: 'realm:meadow' },
      })
    await realm.pass(0.3)
    expect(things(ann).length).toBe(before.length + palette.length - 1)
    expect([...batches(ann)].filter(mesh => !ready.has(mesh))).toEqual([])
  })

  test('goes for good only with the realm, or its shaders would go at once', async () => {
    const realm = openRealm({ rules: { build: 'own' } })
    const ann = (await realm.join('Ann')).enter()
    await realm.pass(0.2)
    const { gates, group } = ann.session.objects
    const before = new Set(seen(ann))
    const tidy = ann.session.samples()
    const [gate] = [...gates.values()]
    const gone: string[] = []
    // A PeerGate and a sign are not drawn together with others.
    group.traverse(o => {
      const { material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>
      if (!material || before.has(o) || o instanceof THREE.InstancedMesh) return
      const what = gate.group.getObjectById(o.id) ? 'gate' : 'sign'
      material.addEventListener('dispose', () => gone.push(what))
    })
    tidy()
    expect(gone).toEqual([])
    ann.session.dispose()
    expect(new Set(gone)).toEqual(new Set(['gate', 'sign']))
  })

  test('is not needed where nobody may build', async () => {
    const realm = openRealm({ rules: { build: 'none' } })
    const ann = (await realm.join('Ann')).enter()
    await realm.pass(0.2)
    const before = things(ann)
    ann.session.samples()
    expect(things(ann)).toEqual(before)
  })
})
