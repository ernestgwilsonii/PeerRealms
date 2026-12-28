// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { $ } from '../../../web/src/app/dom.ts'
import { Sound } from '../../../web/src/app/sound.ts'
import { keyFor, savedRealm, saveRealm, visited } from '../../../web/src/app/store.ts'
import { Travel } from '../../../web/src/app/travel.ts'
import { View } from '../../../web/src/app/view.ts'
import { loadPeople } from '../../../web/src/game/avatars.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { Session } from '../../../web/src/game/session.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import { pair } from '../../../web/src/net/link.ts'
import { TabHost } from '../../../web/src/net/tab-host.ts'
import { Visitor } from '../../helpers/visitor.ts'
import { controlsOfPage, finish, locks, moveTo, Net, openPage, siteFiles, standIns } from './setup.ts'

const net = vi.hoisted(() => ({ now: undefined as unknown }))
const ours = vi.hoisted(() => vi.fn(async () => false))
vi.mock(import('../../../web/src/net/tab-host.ts'), async original => ({ ...(await original()), isOurs: ours }))
// Models never come here. How long somebody waits for them is a matter for the tests of the view.
vi.mock(import('../../../web/src/game/loading.ts'), () => ({ loaded: async () => {} }))
vi.mock(import('../../../web/src/net/p2p.ts'), async original => ({
  ...(await original()),
  connectP2p: (address, hello) => (net.now as Net).dial(address, hello),
}))

const flat = { terrain: { biome: 'neon', size: 80, height: 0 }, spawn: [0, 1, 6] }
/** A realm with PeerGates to these addresses, in a row 20 metres in front of you. */
const hub = (...to: string[]) => ({
  name: 'Hub',
  ...flat,
  objects: to.map((to, i) => ({ id: `gate${i}`, kind: 'peergate', pos: [i * 8, 0, -14], to })),
})
const HUB = 'wss://far.example/ws/hub'
const GARDEN = 'wss://far.example/ws/garden'
const PLAZA = 'p2p:plaza~AbCdEfGhIjKlMnOpQrStUv'
/** A realm of your own, as friends know it. */
const DIARY = 'p2p:diary-1a2b~AbCdEfGhIjKlMnOpQrStUv'

let friends: Net
let travel: Travel
let controls: Controls
let entered: string[]
let failed: string[]

beforeEach(async () => {
  vi.useFakeTimers()
  await moveTo('http://localhost:3000/')
  openPage()
  friends = new Net()
  net.now = friends
  standIns(friends, siteFiles({ 'realms/meadow.json': { name: 'Meadow', ...flat } }))
  vi.spyOn(TabHost.prototype, 'open').mockResolvedValue('')
  await loadPeople('low')
  const view = new View($<HTMLCanvasElement>('view'), { ...levels.low }, true)
  const you = { name: 'Ann', color: '#ff0000', look: '', admin: 'my-admin-key' }
  controls = controlsOfPage()
  travel = new Travel(view, controls, new Sound(), () => you)
  entered = []
  failed = []
  travel.onEntered = s => {
    entered.push(s.realm.name)
    $('home').hidden = true
  }
  travel.onFailed = why => failed.push(why)
  friends.open(HUB, hub('realm:garden'))
  friends.open(GARDEN, { name: 'Garden', ...flat })
  friends.open(PLAZA, { name: 'Plaza', ...flat })
})
afterEach(async () => {
  travel.session?.leave()
  travel.hosted?.close()
  await vi.advanceTimersByTimeAsync(1000)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  Reflect.deleteProperty(navigator, 'locks')
})

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const covered = () => $('fade').classList.contains('on')
const gate = (id: string) => [...travel.session!.objects.gates.values()].find(g => g.thing.id === id)!

/** Puts you this far in front of a PeerGate, and lets frames go by. */
async function stand(id: string, metres: number, ms = 100) {
  travel.session!.position.copy(gate(id).group.position).z += metres
  for (let t = 0; t < ms && !travel.busy; t += 50) {
    travel.gates(travel.session!)
    await pass(50)
  }
}
/** Walks up to a PeerGate, and through it as soon as it is open. */
async function goThrough(id: string) {
  await stand(id, 2)
  await stand(id, -1)
  await pass(1000)
}

describe('entering a realm', () => {
  test('lets go of the one before, also of what three.js still knows about it', async () => {
    const forget = vi.spyOn(View.prototype, 'forget')
    await finish(travel.enter(GARDEN))
    const dispose = vi.spyOn(travel.session!, 'dispose')
    forget.mockClear()
    await finish(travel.enter(PLAZA))
    expect(forget).toHaveBeenCalledOnce()
    expect(dispose).toHaveBeenCalledBefore(forget)
  })

  test('puts you in it, in the address bar and in the list of realms you know', async () => {
    await finish(travel.enter(GARDEN))
    expect(entered).toEqual(['Garden'])
    expect(location.hash).toBe(`#${GARDEN}`)
    expect(visited()).toEqual([{ address: GARDEN, name: 'Garden', relays: [] }])
    expect(covered()).toBe(false)
    // This one has nothing to say about itself.
    expect($('hint').classList.contains('on')).toBe(false)
  })

  test('says where you are going until everything is ready to be seen', async () => {
    const ready = Promise.withResolvers<void>()
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockReturnValue(ready.promise as never)
    controls.yaw = 2
    controls.pitch = 1
    const visit = travel.enter(GARDEN)
    await pass(1000)
    expect(covered()).toBe(true)
    expect($('fade-text').textContent).toBe('Entering Garden…')
    ready.resolve()
    await finish(visit)
    expect(covered()).toBe(false)
    // Straight ahead, with the way back behind you.
    expect(controls.yaw).toBe(0)
    expect(Math.abs(controls.pitch)).toBeLessThan(0.3)
  })

  test('leaves the realm you were in', async () => {
    await finish(travel.enter(HUB))
    await finish(travel.enter(GARDEN))
    await pass(100)
    expect(friends.crowd(HUB)).toBe(0)
    expect(friends.crowd(GARDEN)).toBe(1)
  })

  test('stops the realm that ran in this tab', async () => {
    await finish(travel.enter('realm:meadow'))
    const stop = vi.spyOn(travel.hosted!, 'close')
    await finish(travel.enter(GARDEN))
    expect(stop).toHaveBeenCalled()
    expect(travel.hosted).toBeUndefined()
  })

  test.each([
    ['wss://far.example/ws/nowhere', 'There is no such realm, or its server cannot be reached'],
    ['p2p:nowhere~AbCdEfGhIjKlMnOpQrStUv', 'That realm is not online'],
    ['realm:nowhere', 'No such realm'],
    ['mine:../secrets', 'That is not a realm address'],
  ])('stays where you are when it cannot be reached: %s', async (address, why) => {
    await finish(travel.enter(HUB))
    await finish(travel.enter(address))
    expect(failed).toEqual([why])
    expect(travel.session?.realm.name).toBe('Hub')
    expect(friends.crowd(HUB)).toBe(1)
    expect(location.hash).toBe(`#${HUB}`)
    expect(covered()).toBe(false)
  })

  test('is refused when it is full', async () => {
    friends.open(GARDEN, { name: 'Garden', ...flat, rules: { max_players: 1 } })
    await finish(friends.dial(GARDEN, { name: 'Bob', color: '', key: 'b' }))
    await pass(100)
    await finish(travel.enter(GARDEN))
    expect(entered).toEqual([])
    expect(failed).toEqual(['This realm is full'])
  })

  test.each([
    ['its file is broken', { realm: 'none' }, 'That realm file is broken'],
    ['there is no welcome', { t: 'nothing' }, 'The realm did not answer'],
  ])('hangs up when %s, so that you are not left standing there', async (_, wrong, why) => {
    friends.open(GARDEN, { name: 'Garden', ...flat }, w => Object.assign(w, wrong))
    const visit = travel.enter(GARDEN)
    await pass(1000)
    await finish(visit)
    await pass(100)
    expect(failed).toEqual([expect.stringContaining(why)])
    expect(friends.crowd(GARDEN)).toBe(0)
  })

  test('hangs up when it cannot be drawn', async () => {
    await finish(travel.enter(HUB))
    vi.spyOn(Session.prototype, 'build').mockImplementation(() => {
      throw new Error('Out of memory')
    })
    await finish(travel.enter(GARDEN))
    await pass(100)
    expect(failed).toEqual(['Out of memory'])
    expect(travel.session?.realm.name).toBe('Hub')
    expect(friends.crowd(GARDEN)).toBe(0)
  })

  test('does not end because the address bar could not be changed', async () => {
    // Safari refuses when that happens too often.
    vi.spyOn(history, 'replaceState').mockImplementation(() => {
      throw new DOMException('Too many calls', 'SecurityError')
    })
    await finish(travel.enter(GARDEN))
    await pass(100)
    expect(entered).toEqual(['Garden'])
    expect(travel.session?.closed).toBe('')
    expect(friends.crowd(GARDEN)).toBe(1)
  })

  test('you are in already takes you back to it, over the same connection', async () => {
    await finish(travel.enter(GARDEN))
    const { session } = travel
    await finish(travel.enter(GARDEN))
    expect(entered).toEqual(['Garden', 'Garden'])
    expect(travel.session).toBe(session)
    expect(friends.calls).toHaveLength(1)
  })

  test('can be given up while nobody answers, and whoever answers after that is let go', async () => {
    await finish(travel.enter(HUB))
    friends.delay = 20_000
    const visit = travel.enter(PLAZA)
    await pass(1000)
    expect(covered()).toBe(true)
    expect($('stop').hidden).toBe(false)
    $('stop').click()
    await finish(visit)
    expect(covered()).toBe(false)
    expect(failed).toEqual([''])
    await pass(20_000)
    expect(entered).toEqual(['Hub'])
    expect(friends.crowd(PLAZA)).toBe(0)
    // Once somebody has answered, there is nothing left to give up.
    friends.delay = 0
    await finish(travel.enter(GARDEN))
    expect($('stop').hidden).toBe(true)
  })

  test('happens once, however often you ask', async () => {
    const first = travel.enter(GARDEN)
    await finish(travel.enter(PLAZA))
    await finish(first)
    expect(entered).toEqual(['Garden'])
  })

  test('that you made keeps what you build, and has no address to share', async () => {
    saveRealm('diary-1a2b', JSON.stringify({ name: 'Diary', ...flat }))
    await finish(travel.enter('mine:diary-1a2b'))
    expect(entered).toEqual(['Diary'])
    expect(location.hash).toBe('')
    expect(visited()).toEqual([])
    // Nobody can build before they have taken a step, or step before they know where they are.
    await pass(200)
    for (let i = 0; i < 10; i++) travel.session!.step(0, 0, 0, 0)
    await pass(200)
    travel.session!.send({ t: 'place', obj: { kind: 'sign', pos: [0, 2, 0], text: 'Day one' } })
    await pass(3000)
    expect(savedRealm('diary-1a2b')).toContain('Day one')
  })

  test('that you made puts the address for friends in the address bar, once they can come', async () => {
    saveRealm('diary-1a2b', JSON.stringify({ name: 'Diary', ...flat }))
    const relay = Promise.withResolvers<string>()
    vi.spyOn(TabHost.prototype, 'open').mockReturnValue(relay.promise)
    await finish(travel.enter(GARDEN))
    await finish(travel.enter('mine:diary-1a2b'))
    // Not the realm before, or you would be there when you load the page again.
    expect(location.hash).toBe('')
    relay.resolve(DIARY)
    await pass(1)
    expect(location.hash).toBe(`#${DIARY}`)
  })

  test('that you made is not put into the address bar when you have gone on before friends could come', async () => {
    saveRealm('diary-1a2b', JSON.stringify({ name: 'Diary', ...flat }))
    const relay = Promise.withResolvers<string>()
    vi.spyOn(TabHost.prototype, 'open').mockReturnValue(relay.promise)
    await finish(travel.enter('mine:diary-1a2b'))
    await finish(travel.enter(GARDEN))
    relay.resolve(DIARY)
    await pass(1)
    expect(location.hash).toBe(`#${GARDEN}`)
  })

  test('that you made tells you when your browser has no room to keep it', async () => {
    saveRealm('diary-1a2b', JSON.stringify({ name: 'Diary', ...flat }))
    await finish(travel.enter('mine:diary-1a2b'))
    const save = (json: string) => {
      $('hint').textContent = ''
      travel.hosted!.runner.onSave(json)
      return $('hint').textContent
    }
    expect(save('{"name":"Day one"}')).toBe('')
    const disk = localStorage
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => disk.getItem(k),
      setItem: () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      },
    })
    expect(save('{"name":"Day two"}')).toContain('Save file')
    expect(savedRealm('diary-1a2b')).toContain('Day two')
    // There is room again.
    vi.stubGlobal('localStorage', disk)
    expect(save('{"name":"Day three"}')).toBe('')
  })

  test('lets you hear its thunder', async () => {
    const thunder = vi.spyOn(Sound.prototype, 'thunder')
    await finish(travel.enter(GARDEN))
    travel.session!.scenery.weather.onThunder(2, 0.5)
    expect(thunder).toHaveBeenCalledWith(2, 0.5)
  })
})

describe('shots', () => {
  test('are heard from where they are fired and where they land, and your own right beside you', async () => {
    const [fire, land] = [vi.fn(), vi.fn()]
    vi.spyOn(Sound.prototype, 'weapons', 'get').mockReturnValue({ fire, land } as never)
    await finish(travel.enter(GARDEN))
    const s = travel.session!
    s.position.set(12, 3, -40)
    /** How far away you hear something that is so far from you, and on which side. */
    const heard = (x: number, y: number, z: number) => {
      const at = s.position.clone().add({ x, y, z } as THREE.Vector3)
      s.events!.fires('rifle', at, false)
      s.events!.lands('target', at)
      const [[what, ...from]] = fire.mock.calls.splice(0)
      const [[on, ...there]] = land.mock.calls.splice(0)
      expect([what, on]).toEqual(['rifle', 'target'])
      expect(there).toEqual(from)
      return from.map((n: number) => Math.round(n * 100) / 100 + 0)
    }
    // You look north, which is -z, and x is on your right.
    controls.yaw = 0
    expect(heard(30, 0, 0)).toEqual([30, 1])
    expect(heard(-30, 0, 0)).toEqual([30, -1])
    expect(heard(0, 0, -30)).toEqual([30, 0])
    expect(heard(3, 0, 4)).toEqual([5, 0.6])
    // Whatever is right beside you is on both sides, and so is what is above you.
    expect(heard(0.2, 0, 0)).toEqual([0.2, 0.2])
    expect(heard(0, 8, 0)).toEqual([8, 0])
    // Turned to the left, what was ahead is on your right.
    controls.yaw = Math.PI / 2
    expect(heard(0, 0, -30)).toEqual([30, 1])
    expect(heard(30, 0, 0)).toEqual([30, 0])
    s.events!.fires('pistol', s.position, true)
    expect(fire.mock.calls).toEqual([['pistol']])
  })

  test('make no sound before your first touch, or with the sound off', async () => {
    await finish(travel.enter(GARDEN))
    const { events, position } = travel.session!
    expect(() => {
      events!.fires('pistol', position, true)
      events!.lands('stone', position)
    }).not.toThrow()
  })
})

describe('a realm you made, by the address for friends', () => {
  const diary = JSON.stringify({ name: 'Diary', ...flat })
  beforeEach(() => {
    saveRealm('diary-1a2b', diary)
    ours.mockResolvedValue(true)
  })

  test('runs in this tab again, as after loading the page anew', async () => {
    const held = locks()
    await finish(travel.enter(DIARY))
    expect(entered).toEqual(['Diary'])
    expect(travel.session?.address).toBe('mine:diary-1a2b')
    expect(travel.hosted).toBeDefined()
    expect(friends.calls).toEqual([])
    expect([...held]).toEqual(['realm-file:diary-1a2b'])
    // Another tab may have it as soon as you leave.
    await finish(travel.enter(GARDEN))
    expect([...held]).toEqual([])
  })

  test('takes you back to it while you are in it, as when you try your own invitation', async () => {
    vi.spyOn(TabHost.prototype, 'open').mockImplementation(async function (this: TabHost) {
      this.address = DIARY
      return DIARY
    })
    await finish(travel.enter('mine:diary-1a2b'))
    const { session } = travel
    await finish(travel.enter(DIARY))
    expect(failed).toEqual([])
    expect(entered).toEqual(['Diary', 'Diary'])
    expect(travel.session).toBe(session)
  })

  test('is a visit when another tab has it open, because two hosts would undo what the other one saves', async () => {
    locks('realm-file:diary-1a2b')
    friends.open(DIARY, { name: 'Diary in the other tab', ...flat })
    await finish(travel.enter(DIARY))
    expect(entered).toEqual(['Diary in the other tab'])
    expect(travel.hosted).toBeUndefined()
    await finish(travel.enter('mine:diary-1a2b'))
    expect(failed).toEqual(['This realm is open in another tab'])
  })

  test("is somebody else's when the key is not yours", async () => {
    ours.mockResolvedValue(false)
    friends.open(DIARY, { name: 'Diary of Bob', ...flat })
    await finish(travel.enter(DIARY))
    expect(entered).toEqual(['Diary of Bob'])
    expect(travel.hosted).toBeUndefined()
  })

  test('says so when its file is broken, and lets go of it', async () => {
    const held = locks()
    saveRealm('diary-1a2b', '{"name":')
    await finish(travel.enter(DIARY))
    expect(failed).toEqual([expect.stringMatching(/^That realm file is broken: /)])
    expect([...held]).toEqual([])
  })
})

describe('friends in a realm that runs in this tab', () => {
  const MEADOW = 'p2p:meadow~AbCdEfGhIjKlMnOpQrStUv'
  let bob: Visitor
  const here = () => [...travel.session!.players.values()].map(p => p.name)
  beforeEach(async () => {
    vi.spyOn(TabHost.prototype, 'open').mockImplementation(async function (this: TabHost) {
      this.address = MEADOW
      return MEADOW
    })
    await finish(travel.enter('realm:meadow'))
    const [mine, theirs] = pair()
    travel.hosted!.runner.attach(theirs, { name: 'Bob', color: '', key: '' }, 'bob')
    bob = new Visitor(mine)
    await pass(100)
    bob.walk()
    await pass(100)
  })

  test('can stay when you go on, and find you there when you come back', async () => {
    const { hosted } = travel
    await finish(travel.enter(GARDEN))
    await pass(60_000)
    expect(travel.hosted).toBeUndefined()
    expect(bob.closed).toBe('')
    expect(bob.told('bye')).toBeUndefined()
    await finish(travel.enter('realm:meadow'))
    expect(travel.hosted).toBe(hosted)
    expect(here().sort()).toEqual(['Ann', 'Bob'])
  })

  test('are guests for as long as they stay, wherever you are, and you are none yourself', async () => {
    expect(travel.hasGuests).toBe(true)
    await finish(travel.enter(GARDEN))
    expect(travel.hasGuests).toBe(true)
    bob.link.close()
    await pass(1)
    expect(travel.hasGuests).toBe(false)
    await finish(travel.enter('realm:meadow'))
    expect(travel.hasGuests).toBe(false)
  })

  test('do not stop it by leaving before you do, but by leaving last', async () => {
    const stop = vi.spyOn(TabHost.prototype, 'close')
    await finish(travel.enter(GARDEN))
    expect(stop).not.toHaveBeenCalled()
    bob.link.close()
    await pass(1)
    expect(stop).toHaveBeenCalledTimes(1)
    await finish(travel.enter('realm:meadow'))
    expect(here()).toEqual(['Ann'])
  })

  test('are there as well when you come by the address that they know', async () => {
    ours.mockResolvedValue(true)
    const { hosted } = travel
    await finish(travel.enter(GARDEN))
    await finish(travel.enter(MEADOW))
    expect(travel.hosted).toBe(hosted)
    // This one can be found again after loading the page anew, and "mine:meadow" could not.
    expect(travel.session?.address).toBe('realm:meadow')
    expect(friends.calls.map(c => c.address)).toEqual([GARDEN])
  })
})

describe('"realm:meadow" typed or listed on this site', () => {
  test('opens in this tab when there is no server', async () => {
    await finish(travel.enter('realm:meadow'))
    expect(entered).toEqual(['Meadow'])
    expect(travel.hosted).toBeDefined()
    expect(friends.calls).toEqual([])
  })

  test('says so when the connection is gone, and not in the words of the browser', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    await finish(travel.enter('realm:meadow'))
    expect(failed).toEqual(['The realm could not be loaded. Are you online?'])
  })

  test('does not become a realm of your own when you build in it, and tells you once', async () => {
    await finish(travel.enter('realm:meadow'))
    const build = () => {
      $('hint').textContent = ''
      travel.hosted!.runner.onSave('{"name":"Meadow"}')
      return $('hint').textContent
    }
    expect(build()).toMatch(/^Meadow is not saved\. .*make your own/)
    expect(build()).toBe('')
    expect(savedRealm('meadow')).toBe('')
  })

  test('is on the server when there is one', async () => {
    travel.hasServer = true
    friends.open('ws://localhost:3000/ws/meadow', { name: 'Meadow with others', ...flat })
    await finish(travel.enter('realm:meadow'))
    expect(entered).toEqual(['Meadow with others'])
    expect(travel.hosted).toBeUndefined()
  })

  test('is reached over an encrypted connection when the page was', async () => {
    await moveTo('https://realms.example/')
    travel.hasServer = true
    friends.open('wss://realms.example/ws/meadow', { name: 'Meadow with others', ...flat })
    await finish(travel.enter('realm:meadow'))
    expect(entered).toEqual(['Meadow with others'])
  })

  test('is not mixed up with one you made, which stays in this browser', async () => {
    travel.hasServer = true
    saveRealm('meadow', JSON.stringify({ name: 'My meadow', ...flat }))
    await finish(travel.enter('mine:meadow'))
    expect(entered).toEqual(['My meadow'])
    expect(friends.calls).toEqual([])
  })

  test('cannot be used to ask the server for something else', async () => {
    travel.hasServer = true
    await finish(travel.enter('realm:../api/realms'))
    expect(failed).toEqual(['That is not a realm address'])
    expect(friends.calls).toEqual([])
  })
})

describe('your private keys', () => {
  const ours = 'ws://localhost:3000/ws/meadow'
  const FORMAL = 'wss://FAR.example:443/ws/garden'
  const both = () => ({ key: keyFor('localhost:3000'), admin: 'my-admin-key' })

  test.each([
    ["this site's own server hears the admin key", 'realm:meadow', ours, both],
    ['also by its full address', ours, ours, both],
    ['another server gets a key of its own', GARDEN, GARDEN, () => ({ key: keyFor('far.example') })],
    ['the same one, however it is written', FORMAL, GARDEN, () => ({ key: keyFor('far.example') })],
    ["somebody's computer, which knows you by your connection, gets none", PLAZA, PLAZA, () => ({ key: '' })],
  ])('%s', async (_, typed, address, keys) => {
    travel.hasServer = true
    friends.open(ours, { name: 'Meadow', ...flat })
    await finish(travel.enter(typed))
    expect(failed).toEqual([])
    const { hello } = friends.calls[0]
    expect(friends.calls[0].address).toBe(address)
    expect({ key: hello.key, admin: hello.admin }).toEqual(keys())
    expect(hello.name).toBe('Ann')
  })
})

describe('a PeerGate', () => {
  test('connects as you come near, so that walking through takes no wait', async () => {
    await finish(travel.enter(HUB))
    await stand('gate0', 14)
    expect(friends.crowd(GARDEN)).toBe(0)
    await stand('gate0', 5)
    expect(gate('gate0').state).toBe('open')
    expect(friends.crowd(GARDEN)).toBe(1)
    await goThrough('gate0')
    expect(entered).toEqual(['Hub', 'Garden'])
    expect(friends.calls.map(c => c.address)).toEqual([HUB, GARDEN])
    expect(friends.crowd(HUB)).toBe(0)
  })

  test('waits with that while you look around, because the view would stop for a moment, but not right before it', async () => {
    await finish(travel.enter(HUB))
    /** You turn the view for so long, this far from it. */
    const turning = async (metres: number, ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        controls.look.looked = performance.now()
        await stand('gate0', metres, 50)
      }
      return gate('gate0').state
    }
    expect(await turning(10, 3000)).toBe('idle')
    await stand('gate0', 10, 200)
    expect(gate('gate0').state).toBe('idle')
    await stand('gate0', 10, 200)
    expect(gate('gate0').state).toBe('open')
    await stand('gate0', 30, 7000)
    expect(await turning(7, 1000)).toBe('idle')
    expect(await turning(5, 200)).toBe('open')
  })

  test('is matched by one that leads back', async () => {
    await finish(travel.enter(HUB))
    await goThrough('gate0')
    expect(gate('back').title).toBe('Back to Hub')
    await stand('back', 2)
    expect(friends.crowd(HUB)).toBe(1)
    expect(friends.crowd(GARDEN)).toBe(1)
    await goThrough('back')
    expect(entered).toEqual(['Hub', 'Garden', 'Hub'])
    // You are back where you came from, so there is nothing further back.
    expect(gate('back')).toBeUndefined()
  })

  test.each(['realm:start', 'mine:start'])('leads back to this site, also from somebody else: %s', async start => {
    saveRealm('start', JSON.stringify({ ...hub(PLAZA), name: 'Start' }))
    await finish(travel.enter(start))
    await goThrough('gate0')
    expect(entered).toEqual(['Start', 'Plaza'])
    await goThrough('back')
    expect(entered).toEqual(['Start', 'Plaza', 'Start'])
    expect(failed).toEqual([])
  })

  test('to the realm it stands in takes you back to its start', async () => {
    friends.open(HUB, hub('realm:hub'))
    await finish(travel.enter(HUB))
    const start = travel.session!.position.clone()
    await goThrough('gate0')
    expect(entered).toEqual(['Hub', 'Hub'])
    expect(travel.session!.position.distanceTo(start)).toBeLessThan(3)
    expect(friends.crowd(HUB)).toBe(1)
  })

  test('to a realm that is not online says so, and is left alone for a while', async () => {
    friends.open(HUB, hub('realm:later'))
    await finish(travel.enter(HUB))
    await stand('gate0', 2)
    expect(gate('gate0').state).toBe('closed')
    expect(friends.calls).toHaveLength(2)
    await stand('gate0', -1, 14_000)
    expect(friends.calls).toHaveLength(2)
    friends.open('wss://far.example/ws/later', { name: 'Later', ...flat })
    await stand('gate0', 2, 2000)
    expect(gate('gate0').state).toBe('open')
    await stand('gate0', -1)
    await pass(1000)
    expect(entered).toEqual(['Hub', 'Later'])
  })

  test('stays closed for a while after a long wait too, as with peer-to-peer realms', async () => {
    friends.open(HUB, hub('p2p:nowhere~AbCdEfGhIjKlMnOpQrStUv'))
    await finish(travel.enter(HUB))
    friends.delay = 25_000
    await stand('gate0', 2, 24_000)
    expect(gate('gate0').state).toBe('checking')
    await stand('gate0', 2, 5000)
    expect(gate('gate0').state).toBe('closed')
    expect(friends.calls).toHaveLength(2)
  })

  test('is let go when you go somewhere else by yourself', async () => {
    await finish(travel.enter(HUB))
    await stand('gate0', 5)
    expect(friends.crowd(GARDEN)).toBe(1)
    await finish(travel.enter(PLAZA))
    await pass(100)
    expect(friends.crowd(GARDEN)).toBe(0)
  })

  test.each([
    ['the connection breaks', () => friends.cut(GARDEN)],
    [
      'the host says goodbye without hanging up',
      () => {
        for (const link of friends.hosts.get(GARDEN)!.links.values()) link.sendText('{"t":"bye","text":"Back soon"}')
      },
    ],
  ])('connects anew when %s as you step through', async (_, end) => {
    await finish(travel.enter(HUB))
    await stand('gate0', 5)
    await stand('gate0', 2)
    await stand('gate0', -1)
    end()
    await pass(1000)
    expect(entered).toEqual(['Hub', 'Garden'])
    expect(travel.session?.closed).toBe('')
    expect(friends.crowd(GARDEN)).toBe(1)
  })

  test('stops a realm that ran in this tab when you walk away from it', async () => {
    saveRealm('start', JSON.stringify({ ...hub('realm:meadow'), name: 'Start' }))
    await finish(travel.enter('mine:start'))
    await stand('gate0', 5)
    expect(gate('gate0').state).toBe('open')
    const stop = vi.spyOn(TabHost.prototype, 'close')
    await stand('gate0', 30, 7000)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  test('is let go when you walk away', async () => {
    await pass(60_000)
    await finish(travel.enter(HUB))
    await stand('gate0', 5)
    await stand('gate0', 30, 5000)
    expect(friends.crowd(GARDEN)).toBe(1)
    await stand('gate0', 30, 2000)
    expect(friends.crowd(GARDEN)).toBe(0)
    expect(gate('gate0').state).toBe('idle')
  })

  test('is let go when you turn to the next one, even before it has answered', async () => {
    friends.open(HUB, hub(PLAZA, 'realm:garden'))
    await finish(travel.enter(HUB))
    friends.delay = 3000
    await stand('gate0', 2)
    expect(gate('gate0').state).toBe('checking')
    await stand('gate1', 2)
    expect(gate('gate0').state).toBe('idle')
    await stand('gate1', 2, 5000)
    expect(gate('gate1').state).toBe('open')
    expect(friends.crowd(PLAZA)).toBe(0)
  })

  test('is not closed by an earlier attempt that fails late', async () => {
    friends.open(HUB, hub(PLAZA, 'realm:garden'))
    await finish(travel.enter(HUB))
    friends.hosts.delete(PLAZA)
    friends.delay = 3000
    await stand('gate0', 2, 1000)
    await stand('gate1', 2, 1000)
    friends.delay = 4000
    await stand('gate0', 2, 2000)
    expect(gate('gate0').state).toBe('checking')
  })

  test('is closed when its attempt fails after you have turned to the next one', async () => {
    friends.open(HUB, hub(PLAZA, 'realm:garden'))
    await finish(travel.enter(HUB))
    friends.hosts.delete(PLAZA)
    friends.delay = 3000
    await stand('gate0', 2, 1000)
    await stand('gate1', 2, 5000)
    expect(gate('gate0').state).toBe('closed')
    expect(gate('gate1').state).toBe('open')
  })

  test('closes when the realm behind it goes away', async () => {
    await finish(travel.enter(HUB))
    await stand('gate0', 5)
    friends.cut(GARDEN, true)
    await stand('gate0', 2)
    expect(gate('gate0').state).toBe('closed')
    await stand('gate0', -1)
    expect(entered).toEqual(['Hub'])
  })
})

describe('"realm:neon" of this site, for a PeerGate you build', () => {
  test('is written in full in a realm somewhere else, where it would mean another one', async () => {
    travel.hasServer = true
    await finish(travel.enter(PLAZA))
    expect(travel.spellOut('realm:neon')).toBe('ws://localhost:3000/ws/neon')
    expect(travel.spellOut(GARDEN)).toBe(GARDEN)
  })

  test('stays short between realms of this site', async () => {
    travel.hasServer = true
    friends.open('ws://localhost:3000/ws/meadow', { name: 'Meadow', ...flat })
    await finish(travel.enter('realm:meadow'))
    expect(travel.spellOut('realm:neon')).toBe('realm:neon')
  })

  test('stays as it is when there is no server that others could reach', async () => {
    await finish(travel.enter(PLAZA))
    expect(travel.spellOut('realm:neon')).toBe('realm:neon')
  })
})

describe('somebody who is put somewhere else', () => {
  /** Frames go by at this place, in metres in front of the PeerGate or behind it. */
  const at = async (metres: number, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      travel.session!.position.copy(gate('gate0').group.position).z += metres
      travel.gates(travel.session!)
      await pass(16)
    }
  }

  test('has not walked through the PeerGate in between', async () => {
    await finish(travel.enter(HUB))
    await at(-6, 20)
    expect(gate('gate0').state).toBe('open')
    // Out of the world, and back to the start. The host decides that, and nobody asks us.
    await at(6, 5)
    await pass(1000)
    expect(entered).toEqual(['Hub'])
    // On their own feet it is as always.
    for (let metres = 1; metres > -1; metres -= 0.1) await at(metres)
    await pass(1000)
    expect(entered).toEqual(['Hub', 'Garden'])
  })

  test('nor when they asked for it, and glide through it the short way to the start', async () => {
    await finish(travel.enter(HUB))
    await at(-1.5, 20)
    const send = vi.spyOn(travel.session!, 'send')
    travel.respawn()
    expect(send.mock.calls).toEqual([[{ t: 'respawn' }]])
    for (let metres = -1.5; metres < 1.5; metres += 0.3) await at(metres)
    await at(1.5, 30)
    await pass(1000)
    expect(entered).toEqual(['Hub'])
    for (let metres = 1; metres > -1; metres -= 0.1) await at(metres)
    await pass(1000)
    expect(entered, 'a moment later they can go').toEqual(['Hub', 'Garden'])
  })
})

describe('a PeerGate that a stranger made', () => {
  test.each([
    'mine:diary',
    'javascript:alert(1)',
    'https://evil.example/ws/x',
    'wss://evil.example/ws/<b>',
    ' realm:garden',
    '',
    undefined,
  ])('leads nowhere when its address is not clean: %j', async to => {
    saveRealm('diary', JSON.stringify({ name: 'Diary', ...flat }))
    await finish(travel.enter(HUB))
    // The session cleans what a host sends. This must hold without its help.
    gate('gate0').thing.to = to
    const paint = vi.spyOn(gate('gate0'), 'set')
    await stand('gate0', 2)
    expect(gate('gate0').state).toBe('closed')
    // Its sign is a picture, which must not be made again for every frame.
    expect(paint).toHaveBeenCalledTimes(1)
    await stand('gate0', -1)
    await pass(1000)
    expect(entered).toEqual(['Hub'])
    expect(friends.calls).toHaveLength(1)
  })

  test('cannot pass for our own way back', async () => {
    saveRealm('diary', JSON.stringify({ name: 'Diary', ...flat }))
    const [first] = hub('realm:hub').objects
    friends.open(GARDEN, { name: 'Garden', ...flat, objects: [{ ...first, id: 'back', text: 'Shortcut' }] })
    await finish(travel.enter(HUB))
    await goThrough('gate0')
    const { gates } = travel.session!.objects
    const [theirs] = [...gates.values()].filter(g => g.title === 'Shortcut')
    const [ours] = [...gates.values()].filter(g => g.title === 'Back to Hub')
    expect(theirs.thing.id).toBe('back')
    theirs.thing.to = 'mine:diary'
    for (const { group } of [theirs, ours]) {
      travel.session!.position.copy(group.position).z += 1
      travel.gates(travel.session!)
      await pass(100)
    }
    expect(theirs.state).toBe('closed')
    expect(ours.state).toBe('open')
  })

  test('does not keep you from a good one next to it', async () => {
    friends.open(HUB, hub('mine:diary', 'realm:garden'))
    await finish(travel.enter(HUB))
    // Between the two, and nearer to the bad one.
    travel.session!.position.copy(gate('gate0').group.position).x += 3
    travel.gates(travel.session!)
    await pass(100)
    expect(gate('gate0').state).toBe('closed')
    expect(gate('gate1').state).toBe('open')
  })
})

describe('a connection that breaks', () => {
  test('is made again, and the way back is still there', async () => {
    await finish(travel.enter(HUB))
    await goThrough('gate0')
    friends.cut(GARDEN)
    await pass(100)
    expect(covered()).toBe(true)
    expect($('fade-text').textContent).toBe('The server closed the connection\nReconnecting…')
    await pass(3000)
    expect(entered).toEqual(['Hub', 'Garden', 'Garden'])
    expect(covered()).toBe(false)
    expect(gate('back').title).toBe('Back to Hub')
    expect(failed).toEqual([])
  })

  test('is given up after six tries, and tells you why', async () => {
    await finish(travel.enter(GARDEN))
    friends.cut(GARDEN, true)
    await pass(25_000)
    expect(failed).toEqual([])
    await pass(5000)
    expect(failed).toEqual(['The server closed the connection'])
    expect(friends.calls).toHaveLength(1 + 6)
  })

  test("to somebody's computer is given up after three tries, which take longer", async () => {
    await finish(travel.enter(PLAZA))
    friends.cut(PLAZA, true)
    friends.delay = 25_000
    await pass(90_000)
    expect(failed).toHaveLength(1)
    expect(friends.calls).toHaveLength(1 + 3)
  })

  test('is given up at once when you have had enough', async () => {
    await finish(travel.enter(PLAZA))
    friends.cut(PLAZA)
    friends.delay = 10_000
    await pass(2000)
    $('stop').click()
    expect(covered()).toBe(false)
    expect(failed).toHaveLength(1)
    await pass(30_000)
    expect(entered).toEqual(['Plaza'])
    expect(failed).toHaveLength(1)
    expect(friends.crowd(PLAZA)).toBe(0)
  })

  test('leaves you alone in the menu, and is made again when you go back', async () => {
    await finish(travel.enter(HUB))
    await goThrough('gate0')
    $('home').hidden = false
    friends.cut(GARDEN)
    await pass(10_000)
    expect(covered()).toBe(false)
    expect(entered).toEqual(['Hub', 'Garden'])
    await finish(travel.enter(GARDEN))
    expect(entered).toEqual(['Hub', 'Garden', 'Garden'])
    expect(gate('back').title).toBe('Back to Hub')
  })

  test('waits for you while the tab is hidden', async () => {
    await finish(travel.enter(GARDEN))
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    friends.cut(GARDEN)
    await pass(60_000)
    expect(friends.calls).toHaveLength(1)
    hidden.mockReturnValue(false)
    await pass(3000)
    expect(entered).toEqual(['Garden', 'Garden'])
  })

  test.each([
    ['nobody answers', true],
    ['the old realm comes back', false],
  ])('leaves you alone once you have gone elsewhere, when %s', async (_, gone) => {
    await finish(travel.enter(PLAZA))
    friends.delay = 5000
    friends.cut(PLAZA, gone)
    await pass(2000)
    friends.delay = 0
    await finish(travel.enter(GARDEN))
    await pass(20_000)
    expect(entered).toEqual(['Plaza', 'Garden'])
    expect(covered()).toBe(false)
    expect(friends.crowd(PLAZA)).toBe(0)
    expect(friends.crowd(GARDEN)).toBe(1)
  })

  test('is not made again when you have left before the next try', async () => {
    await finish(travel.enter(PLAZA))
    friends.cut(PLAZA)
    await pass(100)
    await finish(travel.enter(GARDEN))
    await pass(20_000)
    expect(friends.calls.map(c => c.address)).toEqual([PLAZA, GARDEN])
  })

  test('does not matter while you are already on your way out', async () => {
    await finish(travel.enter(PLAZA))
    const ready = Promise.withResolvers<void>()
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockReturnValue(ready.promise as never)
    const visit = travel.enter(GARDEN)
    await pass(1000)
    friends.cut(PLAZA)
    await pass(100)
    expect($('fade-text').textContent).toBe('Entering Garden…')
    ready.resolve()
    await finish(visit)
    expect(entered).toEqual(['Plaza', 'Garden'])
  })

  test('while you are still arriving is made again once you are there', async () => {
    const ready = Promise.withResolvers<void>()
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockReturnValueOnce(ready.promise as never)
    const visit = travel.enter(GARDEN)
    await pass(1000)
    friends.cut(GARDEN)
    // An old phone needs long to get everything ready, longer than six tries.
    await pass(40_000)
    ready.resolve()
    await finish(visit)
    await pass(3000)
    expect(entered).toEqual(['Garden', 'Garden'])
    expect(travel.session?.closed).toBe('')
    expect(covered()).toBe(false)
  })

  test('is made again too when you tried to go elsewhere meanwhile and could not', async () => {
    await finish(travel.enter(PLAZA))
    friends.delay = 3000
    friends.cut(PLAZA)
    await pass(2000)
    // While this one is being asked, the old realm lets us in again.
    await finish(travel.enter('p2p:nowhere~AbCdEfGhIjKlMnOpQrStUv'))
    expect(failed).toEqual(['That realm is not online'])
    await pass(10_000)
    expect(entered).toEqual(['Plaza', 'Plaza'])
    expect(friends.crowd(PLAZA)).toBe(1)
  })

  test('because the realm was changed is made again at once', async () => {
    await finish(travel.enter(GARDEN))
    void friends.hosts.get(GARDEN)!.close('reload')
    friends.open(GARDEN, { name: 'Garden with a pond', ...flat })
    await pass(100)
    expect($('fade-text').textContent).toBe('Loading the new version…')
    await pass(900)
    expect(entered).toEqual(['Garden', 'Garden with a pond'])
  })
})
