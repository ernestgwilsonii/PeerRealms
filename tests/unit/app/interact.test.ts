// @vitest-environment happy-dom
/** What there is to do around you, and what becomes of it when you ask for it. */
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { aside, Interact } from '../../../web/src/app/interact.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import { Car } from '../../../web/src/game/cars.ts'
import type { PeerGate } from '../../../web/src/game/peergate.ts'
import type { Session } from '../../../web/src/game/session.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import { PATIENCE, type Why } from '../../../web/src/input/requests.ts'
import { HostRunner } from '../../../web/src/net/host-runner.ts'
import { pair } from '../../../web/src/net/link.ts'
import { Armoury, type Player } from '../../../web/src/practice/armoury.ts'
import { core } from '../../helpers/core.ts'

const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

let interact: Interact
let controls: { yaw: number; pitch: number; mechanics?: Player; knock: () => void }
let travel: { session?: Session; leads: (gate: PeerGate) => boolean; through: (gate: PeerGate) => void }
/** What we have asked the host for, and what we have told the player. */
let sent: Record<string, unknown>[]
let said: string[]
/** Every car by its slot, those within reach with the nearest first, and the seats that others have. */
let cars: Car[]
let near: number[]
let others: Map<Car, number[]>
let gates: Map<string, PeerGate>
/** You stand here and look north, which is -z. */
let me: Pick<Session, 'driving' | 'can'>
/** What is solid around you, with the real physics. */
let solid: InstanceType<typeof core.Client>
const build = (...objects: object[]) => {
  const realm = { name: 'Flat', terrain: { biome: 'neon', height: 0 }, objects }
  solid = new core.Client(core.clean_realm(JSON.stringify(realm)))
}

beforeEach(() => {
  vi.useFakeTimers()
  ;[sent, said, cars, near] = [[], [], [], []]
  ;[others, gates] = [new Map(), new Map()]
  build()
  const s = {
    can: new Set(['seats']),
    position: at(0, core.stand_height(), 0),
    objects: { gates, carIn: (slot: number) => cars[slot] },
    client: {
      cars_near: () => Uint16Array.from(near),
      stance: () => 1,
      ray: (...way: Parameters<typeof solid.ray>) => solid.ray(...way),
    },
    taken: (car: Car) => new Set(others.get(car)),
    send: (message: Record<string, unknown>) => sent.push(message),
  } as unknown as Session
  me = s
  controls = { yaw: 0, pitch: 0, knock: vi.fn() }
  travel = { session: s, leads: () => true, through: vi.fn() }
  interact = new Interact(travel as Travel, controls as unknown as Controls)
  interact.tell = text => said.push(text)
})
afterEach(() => vi.useRealTimers())

/** A car within reach. The first one is the nearest. */
function park(text: string, x: number, z: number, ...taken: number[]) {
  const car = new Car({ id: text, kind: 'car', text, pos: [x, 0, z] })
  others.set(car, taken)
  near.push(cars.push(car) - 1)
}
/** It stands on the ground. Its middle is two metres up, as usual. */
function gate(title: string, x: number, z: number, state = 'open', middle = 2) {
  const group = new THREE.Group()
  group.position.set(x, middle, z)
  gates.set(title, { title, state, thing: { pos: [x, 0, z] }, group } as unknown as PeerGate)
}
/** A moment later there is another picture. */
function look(ms = 100) {
  vi.advanceTimersByTime(ms)
  interact.update(travel.session!)
}
const all = () => interact.choice.all.map(({ does, name, not }) => `${does} (${name})${not ? `: ${not}` : ''}`)
const answer = (why?: Why, request = sent.length) => interact.requests.answer(request, why)

describe('the angle between where you look and a thing', () => {
  const here = at(1, 1, 1)
  it.each([
    ['ahead', [0, 0], [0, 0, -3], 0],
    ['at your right, after you turned right', [-Math.PI / 2, 0], [3, 0, 0], 0],
    ['behind you', [0, 0], [0, 0, 3], Math.PI],
    ['above you', [0, 0], [0, 3, 0], Math.PI / 2],
    ['above you, when you look up there', [0, Math.PI / 4], [0, 3, -3], 0],
    ['where you are', [2, 1], [0, 0, 0], 0],
  ] as const)('%s', (_, [yaw, pitch], [x, y, z], angle) => {
    expect(aside(here, yaw, pitch, at(1 + x, 1 + y, 1 + z), 0)).toBeCloseTo(angle, 5)
  })

  it('is the one that a protractor would show, wherever you look and wherever it is', () => {
    for (let i = 0; i < 300; i++) {
      // Angles and places that never come again.
      const [yaw, pitch] = [i * 2.399963, 1.4 * Math.sin(i * 1.7)]
      const thing = at(6 * Math.sin(i * 0.7), 3 * Math.sin(i * 1.3), 6 * Math.cos(i * 1.1))
      const ahead = at(0, 0, -1).applyEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'))
      expect(aside(at(0, 0, 0), yaw, pitch, thing, 0), String(i)).toBeCloseTo(ahead.angleTo(thing), 5)
    }
  })

  it('goes to its nearest edge, and is nothing when you look at any part of it', () => {
    expect(aside(here, 0, 0, at(4, 1, 1), 2)).toBeCloseTo(Math.PI / 2 - Math.atan(1 / 3), 5)
    expect(aside(here, 0.2, 0, at(1, 1, -2), 2)).toBe(0)
  })
})

describe('what there is to do', () => {
  it('is every free seat of the cars that are near', () => {
    park('taxi', 2, -2, 1)
    park('sport', -2, -2, 0)
    near.push(7) // This one is gone already.
    look()
    const seats = ['back seat (Taxi)', 'driver seat (Taxi)', 'left seat (Sports car)', 'right seat (Sports car)']
    expect(all().sort()).toEqual(seats.map(seat => `Enter ${seat}`))
  })

  it('says that a car is full, and does not ask for a seat in it', () => {
    park('van', 0, -2, 0, 1, 2)
    look()
    expect(all()).toEqual(['Enter car (Van): Car is full'])
    interact.act()
    expect([sent, said]).toEqual([[], ['Car is full']])
  })

  it('is a PeerGate within reach, which takes you through', () => {
    gate('Meadow', 0, -3)
    gate('Far away', 0, -9)
    look()
    expect(all()).toEqual(['Travel through PeerGate (Meadow)'])
    interact.act()
    expect(travel.through).toHaveBeenCalledExactlyOnceWith(gates.get('Meadow'))
  })

  it('is a very high PeerGate too: what counts is how far you have to walk', () => {
    gate('Giant', 0, -2, 'open', 6)
    look()
    expect(all()).toEqual(['Travel through PeerGate (Giant)'])
  })

  it.each([
    ['leads nowhere', 'idle', false, 'Leads nowhere'],
    ['does not answer', 'closed', true, 'Nobody answers there'],
  ])('says so when a PeerGate %s', (_, state, leads, why) => {
    gate('Old realm', 0, -3, state)
    travel.leads = () => leads
    look()
    interact.act()
    expect([all(), said]).toEqual([[`Travel through PeerGate (Old realm): ${why}`], [why]])
    expect(travel.through).not.toHaveBeenCalled()
  })

  it('is as far away as it is from where you stand, anywhere in the realm', () => {
    const find = (x: number, y: number, z: number) => {
      Object.assign(travel.session!.position, { x, y: y + core.stand_height(), z })
      ;[cars, near] = [[], []]
      gates.clear()
      park('taxi', x + 1, z - 2, 1, 2)
      cars[0].group.position.y = y
      gate('Meadow', x - 2, z + 1.5, 'open', y + 2)
      gates.get('Meadow')!.thing.pos[1] = y
      look()
      return interact.choice.all.map(({ does, distance, off }) => [does, distance.toFixed(3), off.toFixed(3)])
    }
    // Nothing solid is up there, so both can be seen.
    const usual = find(0, 40, 0)
    expect(usual.map(([does, distance]) => [does, Number(distance)])).toEqual([
      ['Enter driver seat', expect.closeTo(Math.hypot(1, 2), 2)],
      ['Travel through PeerGate', expect.closeTo(Math.hypot(2, core.stand_height(), 1.5), 2)],
    ])
    expect(find(70, 40, -55)).toEqual(usual)
    expect(find(-31, 60, 12)).toEqual(usual)
  })

  it('is looked for ten times a second, not for every picture, and at once in another realm', () => {
    park('taxi', 0, -2)
    const asked = vi.spyOn(travel.session!.client, 'cars_near')
    for (let i = 0; i < 125; i++) look(8)
    expect(asked.mock.calls.length).toBeGreaterThanOrEqual(8)
    expect(asked.mock.calls.length).toBeLessThanOrEqual(11)
    look(100)
    interact.clear()
    expect(all()).toEqual([])
    look(1)
    expect(all().length).toBeGreaterThan(0)
  })

  it('is nothing at all while you sit in a car', () => {
    park('taxi', 0, -2)
    gate('Meadow', 0, -3)
    look()
    me.driving = { car: 0, seat: 0, heading: 0, speed: 0 }
    look()
    interact.act()
    expect([all(), sent]).toEqual([[], []])
  })

  it('begins with what you look at, and stays with it while your hand shakes', () => {
    park('taxi', -2.5, -2.5, 1, 2)
    park('van', 2.5, -2.5, 1, 2)
    const seen = [0.5, 0.05, -0.05, -0.5, 0.05].map(yaw => {
      controls.yaw = yaw
      look()
      return interact.choice.current?.id
    })
    expect(seen).toEqual(['sit:0:0', 'sit:0:0', 'sit:0:0', 'sit:1:0', 'sit:1:0'])
  })
})

/** Cars are a matter for the simulation, which lists none that is behind a wall. */
describe('a PeerGate behind something', () => {
  /** From here to there, 3 metres high. */
  const wall = (from: number, to: number, z: number, high = 3, thick = 0.4) => ({
    kind: 'box',
    pos: [(from + to) / 2, high / 2, z],
    size: [to - from, high, thick],
  })
  const shut = wall(-9, 9, -1.5)

  it('is not there through a closed wall', () => {
    build(shut)
    gate('Meadow', 0, -3)
    // The middle of a high one is above the wall. What you could walk into is not.
    gate('Giant', 2, -3, 'open', 6)
    look()
    interact.act()
    expect([all(), said]).toEqual([[], []])
    expect(travel.through).not.toHaveBeenCalled()
  })

  it.each([
    ['through an open door', [wall(-9, -0.6, -1.5), wall(0.6, 9, -1.5)]],
    ['beside a post', [wall(-0.2, 0.2, -1.5)]],
  ])('is there all the same %s', (_, walls) => {
    build(...walls)
    gate('Meadow', 0, -3)
    look()
    expect(all()).toEqual(['Travel through PeerGate (Meadow)'])
  })

  it('is there over a low wall', () => {
    build(wall(-9, 9, -1.5, 0.9))
    gate('Meadow', 0, -3)
    look()
    expect(all()).toEqual(['Travel through PeerGate (Meadow)'])
  })

  it('may stand right in a wall', () => {
    build(wall(-9, 9, -3))
    gate('Meadow', 0, -3)
    look()
    expect(all()).toEqual(['Travel through PeerGate (Meadow)'])
  })
})

describe('asking for a seat', () => {
  beforeEach(() => {
    park('taxi', 0, -2)
    look()
  })
  const sit = { t: 'sit', car: 0, seat: 0 }

  it('sends one request, however often you press, and waits for its answer', () => {
    interact.onChange = vi.fn()
    interact.act()
    interact.act()
    expect([sent, interact.busy]).toEqual([[{ ...sit, request: 1 }], true])
    expect(interact.onChange).toHaveBeenCalledTimes(1)
    answer()
    // The button has shown that it was waiting.
    expect([said, interact.busy]).toEqual([[], false])
  })

  it('says that something else has to wait, because its button does not show that', () => {
    interact.act()
    interact.pick('sit:0:2')
    expect(sent).toEqual([{ ...sit, request: 1 }])
    expect(said).toEqual(['One moment'])
  })

  it('takes the one you choose from the list, and no other when it has just gone', () => {
    interact.pick('sit:0:2')
    answer()
    interact.pick('sit:9:0')
    expect(sent).toEqual([{ ...sit, seat: 2, request: 1 }])
  })

  it.each<[Why, RegExp]>([
    ['taken', /sitting there/],
    ['far', /too far/],
    ['gone', /not here any more/],
    ['blocked', /no room/],
    ['moving', /^(?!.*(get out|brake))/i], // They stand beside the car, and somebody else drives.
  ])('says it in words when the host refuses: %s', (why, words) => {
    interact.act()
    answer(why)
    expect(said).toEqual([expect.stringMatching(words)])
    expect(controls.knock).toHaveBeenCalledExactlyOnceWith(true)
    expect(interact.busy).toBe(false)
  })

  it.each<[string, number, () => void, Why, RegExp]>([
    ['the driver, who can brake', 0, () => interact.exit(), 'moving', /^Too fast to get out\. Brake first$/],
    ['a passenger, who cannot', 1, () => interact.exit(), 'moving', /^The car has to stop first$/],
    ['the driver, who wants another seat', 0, () => interact.change(1), 'moving', /^The car has to stop first$/],
    ['the driver, who has a wall beside the car', 0, () => interact.exit(), 'blocked', /^There is no room to get/],
  ])('says what can be done about it to %s', (_, seat, asks, why, words) => {
    me.driving = { car: 0, seat, heading: 0, speed: 9 }
    look()
    asks()
    answer(why)
    expect(said).toEqual([expect.stringMatching(words)])
  })

  it('gives up on a host that does not answer, and does not mind an answer that comes too late, or twice', () => {
    interact.act()
    look(PATIENCE)
    expect(interact.busy).toBe(true)
    look(1)
    expect([said, interact.busy]).toEqual([[expect.stringMatching(/no answer/i)], false])
    answer('taken', 1)
    interact.act()
    answer('taken', 1)
    expect([said.length, interact.busy]).toEqual([1, true])
    answer('taken', 2)
    answer('taken', 2)
    expect(said).toHaveLength(2)
  })

  it('is over as soon as you sit there, even if the answer never comes', () => {
    interact.act()
    const busy = [1, 0].map(seat => {
      me.driving = { car: 0, seat, heading: 0, speed: 0 }
      look(16)
      return interact.busy
    })
    look(PATIENCE + 1)
    // They have asked for seat 0, so seat 1 does not count.
    expect([busy, said]).toEqual([[true, false], []])
  })

  it('in the car works the same way for another seat and for getting out', () => {
    interact.exit()
    interact.change(1) // They are not in a car yet.
    me.driving = { car: 0, seat: 0, heading: 0, speed: 0 }
    interact.change(1)
    interact.exit()
    me.driving.seat = 1
    look()
    interact.exit()
    interact.exit()
    interact.change(1) // They sit there already.
    expect(sent).toMatchObject([{ t: 'sit', car: 0, seat: 1 }, { t: 'out' }])
    answer('moving')
    // The first one was for getting out before they had changed seats. Only the driver can brake.
    expect(said).toEqual(['One moment', 'The car has to stop first'])
    interact.exit()
    me.driving = undefined
    look()
    expect(interact.busy).toBe(false)
  })

  it('is forgotten in another realm', () => {
    interact.act()
    interact.clear()
    expect([interact.busy, all()]).toEqual([false, []])
    answer('taken')
    interact.act()
    expect([sent.length, said]).toEqual([1, []])
  })
})

describe('an older host, which knows no seats', () => {
  beforeEach(() => {
    me.can = new Set()
    park('taxi', -2, -2, 0)
    park('van', 0, -3)
    look()
  })

  it('puts you into the nearest car, on the first seat that is free, so nothing else is offered', () => {
    expect(all()).toEqual(['Enter passenger seat (Taxi)'])
  })

  it('hears "use" for getting in and for getting out', () => {
    interact.act()
    me.driving = { car: 0, seat: 1, heading: 0, speed: 0 }
    look(2000)
    interact.exit()
    expect(sent).toEqual([{ t: 'use' }, { t: 'use' }])
  })

  it('does not hear it twice when you press twice, or you would be out again', () => {
    interact.act()
    look(200)
    interact.act()
    expect(sent).toEqual([{ t: 'use' }])
  })
})

it('is understood by the real host: in, to another seat, out, and why not', async () => {
  const file = { terrain: { height: 0 }, spawn: [2, 0, 0], objects: [{ kind: 'car', text: 'taxi', pos: [0, 0, 0] }] }
  const runner = new HostRunner(new core.Host(JSON.stringify(file)))
  const [mine, theirs] = pair()
  let client!: InstanceType<typeof core.Client>
  mine.onText = text => {
    const m = JSON.parse(text)
    if (m.t === 'answer') interact.requests.answer(m.request, m.why)
    if (m.t === 'welcome') [client, me.can] = [new core.Client(JSON.stringify(m.realm)), new Set(m.can)]
  }
  mine.onFast = packet => client.on_snapshot(packet, performance.now())
  runner.attach(theirs, { name: 'Ann', color: '', key: 'ann' }, 'ann')
  Object.assign(me, { send: (m: object) => mine.sendText(JSON.stringify(m)) })
  park('taxi', 0, 0)
  /** So many steps of the simulation on both sides. */
  const pass = async (steps = 20, z = 0) => {
    for (let i = 0; i < steps; i++) {
      vi.advanceTimersByTime(1000 / 60)
      const packet = client?.step(0, z, 0, 0)
      if (packet?.length) mine.sendFast(packet)
      await null
      runner.tick()
      for (let n = 0; n < 4; n++) await null
    }
    const [car, seat, heading, speed] = client.car()
    me.driving = car === undefined ? undefined : { car, seat, heading, speed }
    near = [...client.cars_near()]
    look()
  }

  await pass()
  expect(all()).toHaveLength(3)
  interact.pick('sit:0:0')
  await pass()
  expect([me.driving, interact.busy]).toMatchObject([{ car: 0, seat: 0 }, false])
  await pass(60, -1)
  interact.exit()
  await pass(1)
  expect([said, me.driving?.seat, interact.busy]).toEqual([[expect.stringMatching(/brake|stop/i)], 0, false])
  await pass(300)
  interact.change(1)
  await pass()
  expect(me.driving?.seat).toBe(1)
  interact.exit()
  await pass()
  expect([me.driving, said.length]).toEqual([undefined, 1])
})

describe('what a realm has besides', () => {
  let ann: Player
  beforeEach(() => {
    ann = new Armoury().player()
    controls.mechanics = ann
    look()
  })
  /** Lets the answers arrive that are on their way. */
  const arrive = () => vi.advanceTimersByTimeAsync(0)

  it('comes with everything else, and is asked for by its id and by what you saw', async () => {
    park('taxi', 0, -2)
    ann.looks = 'open:chest'
    look()
    expect(all()).toEqual(expect.arrayContaining(['Open door (Cellar door): Locked', 'Enter driver seat (Taxi)']))
    interact.pick('open:chest')
    await arrive()
    expect(ann.asked).toEqual([{ request: 1, revision: 1, action: 'reach', id: 'open:chest' }])
    expect(said).toEqual(['What is inside is with your things now'])
  })

  it('is asked for once, waits for the answer, and says what the host says', async () => {
    ann.slow = true
    ann.far.add('take:key')
    interact.onChange = vi.fn()
    interact.act()
    interact.act()
    expect(said).toEqual([])
    void interact.ask('reload')
    expect([ann.asked.length, interact.busy]).toEqual([1, true])
    ann.answer()
    await arrive()
    expect([said, interact.busy]).toEqual([['One moment', 'Too far away'], false])
    expect(controls.knock).toHaveBeenCalledExactlyOnceWith(true)
    expect(interact.onChange).toHaveBeenCalledTimes(2)
  })

  it.each<[string, () => Promise<never>]>([
    ['never answers', () => new Promise(() => {})],
    ['breaks', () => Promise.reject(new Error('gone'))],
    ['breaks at once', () => JSON.parse('')],
  ])('can be asked again when it %s', async (_, broken) => {
    const works = ann.ask.bind(ann)
    ann.ask = broken
    interact.ask('reload').catch(() => {})
    await vi.advanceTimersByTimeAsync(PATIENCE)
    expect([said, interact.busy]).toEqual([[expect.stringMatching(/no answer/i)], false])
    expect(controls.knock).toHaveBeenCalledExactlyOnceWith(true)
    ann.ask = works
    await interact.ask('weapon', { count: 1 })
    expect(said.at(-1)).toBe('Rifle')
  })

  it('says nothing about the realm before when its answer comes in the next one', async () => {
    ann.slow = true
    interact.act()
    interact.clear()
    const ben = Object.assign(new Armoury().player(), { slow: true })
    controls.mechanics = ben
    void interact.ask('secondary')
    ann.far.add('take:key')
    ann.answer()
    await vi.advanceTimersByTimeAsync(PATIENCE - 1)
    expect([said, interact.busy]).toEqual([[], true])
    ben.answer()
    await arrive()
    expect([said, interact.busy]).toEqual([['Your lamp is on'], false])
  })

  it('is not asked for anything where there is nothing of the kind', async () => {
    controls.mechanics = undefined
    const answer = interact.ask('reload')
    look(PATIENCE)
    await answer
    look()
    expect([interact.busy, all(), said]).toEqual([false, [], []])
  })
})
