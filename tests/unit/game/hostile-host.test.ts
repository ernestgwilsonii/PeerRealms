// @vitest-environment happy-dom
/** Visiting a stranger whose host does not play by the rules. Nothing it sends may hurt the visitor. */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { gltf } from '../../../web/src/game/gltf.ts'
import { read } from '../../../web/src/game/messages.ts'
import { levels } from '../../../web/src/game/quality.ts'
import { Session } from '../../../web/src/game/session.ts'
import { pair } from '../../../web/src/net/link.ts'
import { core } from '../../helpers/core.ts'
import { drawn, realmOf, standIns, used, Visit } from './setup.ts'

beforeEach(async () => {
  await standIns()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ann = { id: 1, name: 'Ann', color: '#ff8800', look: '', score: 0, holds: 'nothing' }
const welcome = (realm: unknown = {}, more: object = {}) => ({
  t: 'welcome',
  id: 1,
  tick: 0,
  realm,
  players: [ann],
  orbsDown: [],
  canBuild: true,
  ...more,
})

/** Where Ann, Ben and all moving things are, from an honest host. Nothing is drawn before such a packet arrives. */
function snapshot(realm: object = {}) {
  const host = new core.Host(JSON.stringify(realm))
  const [me, ben] = ['Ann', 'Ben'].map(name => host.join(name, name, '', '', false))
  host.step()
  const his = new core.Client('{}')
  his.on_snapshot(host.snapshot(ben), 0)
  host.on_input(ben, his.step(0, -1, 0, 0)) // nobody is seen before their first step
  return host.snapshot(me)
}

/** The visitor is real. The test is the host. */
function meet() {
  const [mine, theirs] = pair()
  const session = new Session('p2p:evil~key', mine)
  const visit = new Visit(session, levels.low)
  return {
    session,
    visit,
    link: theirs,
    /** Goes straight to the handler, so that an error in there fails the test. */
    say: (m: unknown) => mine.onText(typeof m === 'string' ? m : JSON.stringify(m)),
    fast: (b: Uint8Array) => mine.onFast(b),
  }
}
async function enter(realm: unknown = {}, more: object = {}) {
  const host = meet()
  host.say(welcome(realm, more))
  await host.session.ready
  host.fast(snapshot())
  host.visit.enter()
  return host
}

const rubbish = [
  '',
  'hello',
  '{',
  'null',
  '[]',
  '42',
  '"welcome"',
  '{}',
  '{"t":7}',
  '{"t":["bye"]}',
  '{"t":"toString"}',
]
const odd: unknown[] = [
  undefined,
  null,
  0,
  -1,
  1.5,
  1e300,
  true,
  '',
  'x',
  '__proto__',
  'x'.repeat(100_000),
  [],
  [null, 7, 'x', {}, []],
  {},
  { id: 'constructor', kind: 'box', pos: 'here' },
]
const kinds = [
  ...['welcome', 'join', 'leave', 'chat', 'note', 'answer', 'horn', 'hold', 'shot', 'add', 'del', 'orb', 'pong'],
  ...['emote', 'constructor'],
]
/** Every message there is, with every field wrong in every way. */
const nonsense = kinds.flatMap(t =>
  odd.map(v => ({
    ...{ t, id: v, p: v, obj: v, text: v, by: v, score: v, up: v, at: v, realm: v, players: v, orbsDown: v },
    ...{ what: v, car: v, request: v, why: v },
  })),
)

describe('joining', () => {
  test('goes on as usual after rubbish', async () => {
    const { session, say } = meet()
    for (const m of [...rubbish, ...nonsense.filter(m => m.t !== 'welcome')]) say(m)
    say(welcome({ name: 'Garden' }))
    await session.ready
    expect(session.realm.name).toBe('Garden')
  })

  test('works without a list of players, and skips those that make no sense', async () => {
    const { session, say } = meet()
    say({ t: 'welcome', id: 1, realm: {} })
    await session.ready
    expect(session.players.size).toBe(0)
    const { session: other } = await enter({}, { players: [null, 7, { id: 'x' }, { name: 'Nobody' }, ann] })
    expect([...other.players.values()]).toEqual([ann])
  })

  test.each([
    ['no realm', undefined],
    ['nothing', null],
    ['a number', 7],
    ['text', 'realm'],
    ['a realm with impossible values', { terrain: { size: 'big' } }],
    ['a realm of more than 8 MB', { objects: [{ kind: 'sign', text: 'x'.repeat(8_000_000) }] }],
  ])('fails at once, with a reason, when it gets %s', async (_, realm) => {
    const { session, say } = meet()
    say({ ...welcome(), realm })
    await expect(session.ready).rejects.toThrow('That realm file is broken')
  })

  test('fails when the host hangs up or refuses, and gives up on one that says nothing', async () => {
    const gone = meet()
    gone.link.close()
    await expect(gone.session.ready).rejects.toThrow('closed')
    const strict = meet()
    strict.say({ t: 'bye', text: 'Go away' })
    await expect(strict.session.ready).rejects.toThrow('Go away')
    const silent = meet()
    vi.advanceTimersByTime(12_000)
    await expect(silent.session.ready).rejects.toThrow('did not answer')
  })
})

describe('in the realm', () => {
  test.each(['none', 'practice'])(
    'nonsense changes nothing, before and after it is drawn (weapons: %s)',
    async weapons => {
      const early = meet()
      early.say(welcome({ name: 'Garden', objects: [{ id: 'a', kind: 'box' }], rules: { weapons } }))
      await early.session.ready
      early.fast(snapshot())
      for (const m of [...rubbish, ...nonsense]) early.say(m)
      early.visit.enter()
      for (const m of [...rubbish, ...nonsense]) early.say(m)
      expect(early.visit.frame()).toBe(true)
      const { session, visit } = early
      expect(session.closed).toBe('')
      expect(session.realm.name).toBe('Garden')
      expect([...session.objects.things.keys()]).toEqual(['a'])
      expect([...session.players.values()]).toEqual([ann])
      early.say({ t: 'chat', id: 1, text: 'Hello' })
      expect(visit.told.at(-1)).toEqual(['chat', 'Ann', '#ff8800', 'Hello'])
    },
  )

  test('something nested without end is dropped', async () => {
    const deep = (n: number) => '{"0":'.repeat(n) + '1' + '}'.repeat(n)
    const { session, say } = await enter()
    say(`{"t":"add","obj":{"kind":"box","x":${deep(200_000)}}}`)
    expect(session.objects.things.size).toBe(0)
    const other = meet()
    other.say(`{"t":"welcome","realm":${deep(200_000)}}`)
    await expect(other.session.ready).rejects.toThrow('broken')
  })

  test('packets full of noise are survived', async () => {
    const realm = { objects: ['crate', 'car', 'ball'].map((kind, i) => ({ kind, net: i, pos: [i * 5, 3, 9] })) }
    const { visit, fast, session } = await enter(realm, { players: [ann, { ...ann, id: 2 }] })
    let seed = 1
    const byte = () => {
      seed = Math.imul(seed, 1103515245) + 12345
      return (seed >>> 16) & 255
    }
    const good = snapshot(realm)
    // A packet starts with its kind and the time. Every byte after that may be anything.
    const others = 5
    for (let i = 0; i < 400; i++) {
      const packet = good.slice()
      // Noise only, or a real packet with a few bytes changed.
      if (i % 2) for (let n = others; n < packet.length; n++) packet[n] = byte()
      else for (let n = 0; n < 4; n++) packet[others + (byte() % (packet.length - others))] = byte()
      new DataView(packet.buffer).setUint32(1, 100 + i, true) // the latest one so far
      fast(packet)
      expect(visit.frame()).toBe(true)
    }
    expect(session.snapshots).toBeGreaterThan(100)
    expect(session.closed).toBe('')
  })

  test('a goodbye without a word still ends the visit', async () => {
    for (const t of ['bye', 'reload']) {
      const { session, visit, say } = await enter()
      say({ t, text: '' })
      expect(session.closed).not.toBe('')
      expect(visit.told).toEqual([['closed', session.closed, t === 'reload']])
    }
  })
})

describe('what is drawn', () => {
  test('is the realm after cleaning, the same one that you bump into', async () => {
    const realm = {
      name: 'N'.repeat(500),
      description: 'D'.repeat(5000),
      sky: { time: 1e9, tint: 'url(https://evil.example)', weather: 'toString' },
      terrain: { height: 0, biome: 'constructor' },
      objects: [
        { id: '../a', kind: 'box', pos: [0, 0, 0], size: [5000, 5000, 5000], material: '__proto__', color: 'red' },
        { id: 'b', kind: 'script' },
        { id: 'c', kind: 'model', url: 'javascript:alert(1).glb' },
        { id: 'd', kind: 'lamp', url: 'models/../../secret.glb' },
        { id: 'e', kind: 'car', text: 'constructor', size: [90, 90, 90] },
        { id: 'f', kind: 'orb', size: [-1, 1e300, 0] },
      ],
    }
    const { session, visit } = await enter(realm)
    expect(visit.frame()).toBe(true)
    expect(session.realm).toEqual(realmOf(realm))
    expect([...session.objects.things.keys()]).toEqual(['a', 'd', 'e', 'f'])
    const top = 200 / 2
    expect(session.realm.objects[0].size).toEqual([200, 200, 200])
    expect(session.client.ray(50, 150, 50, 0, -1, 0, 100)[0]).toBeCloseTo(150 - top, 3)
  })

  test('comes from this site only, whatever a player claims to look like', async () => {
    // This site turns these two into two different characters.
    const [mine, theirs] = ['../../api/realms?x=', 'https://evil.example/x']
    const { say, visit } = await enter({}, { players: [{ ...ann, look: mine }] })
    say({ t: 'join', p: { ...ann, id: 2, look: theirs } })
    expect(visit.frame()).toBe(true)
    const files = vi.mocked(gltf.loadAsync).mock.calls.map(([file]) => file)
    expect(files.filter(file => /^people\/\w+_\w+\.glb$/.test(file))).toHaveLength(2)
    for (const file of files) expect(file).toMatch(/^(people|models)\/\w+\.glb$/)
  })

  test('shows a player as an honest host would have described them', async () => {
    const claims = [
      { name: 'Ann', color: '#ff8800', look: 'Female_Adult_01' },
      { name: '  Ann\u0000\u001b[31m\n ', color: '#FF880', look: '' },
      { name: '\u0007\u0008', color: 'url(https://evil.example/x)', look: '' },
      { name: '\u202Egpj.exe', color: '', look: '' },
      { name: '\u200B\u200B', color: '', look: '' },
      { name: 'W'.repeat(9999), color: '#12345g', look: '' },
      { name: '🦊'.repeat(30), color: '#ABCDEF', look: '' },
      { name: '', color: 'red;background:url(x)', look: '' },
    ]
    for (const claim of claims) {
      const host = new core.Host('{}')
      const id = host.join('key', claim.name, claim.color, claim.look, false)
      const honest = JSON.parse(host.drain()[1]).players[0]
      expect(read(JSON.stringify({ t: 'join', p: { ...claim, id, score: 0 } }))).toEqual({ t: 'join', p: honest })
    }
  })

  test('never holds a colour or a length that could do harm', async () => {
    const text = 'W'.repeat(100_000)
    const evil = { id: 2, name: text, color: 'url(https://evil.example/x)', look: {}, score: 'NaN' }
    const { visit, session, say } = await enter({}, { players: [ann, evil] })
    say({ t: 'join', p: { ...evil, id: 3 } })
    say({ t: 'chat', id: 2, text })
    say({ t: 'note', text })
    expect(visit.frame()).toBe(true)
    for (const p of session.players.values()) {
      expect(p.color).toMatch(/^#[\da-f]{6}$/)
      expect(p.name.length).toBeLessThanOrEqual(20)
      expect(p.score).toBe(0)
    }
    for (const line of visit.told.flat()) expect(String(line).length).toBeLessThanOrEqual(200)
    for (const word of used('fillText')) expect(String(word).length).toBeLessThanOrEqual(80)
    for (const color of used('fillStyle')) expect(color).toMatch(/^#[\da-f]{3,6}$/)
  })
})

describe('objects added later', () => {
  test('are cleaned like the rest', async () => {
    const { session, visit, say } = await enter()
    say({ t: 'add', obj: { id: 'a b<c>', kind: 'box', pos: [9999, 1, 0], color: 'red', material: 'constructor' } })
    say({ t: 'add', obj: { id: 'model', kind: 'model', url: 'http://evil.example/x.glb' } })
    expect([...session.objects.things.values()]).toEqual([
      { id: 'abc', kind: 'box', pos: [1000, 1, 0], size: [2, 2, 2], material: 'constructor' },
    ])
    visit.frame()
    expect(drawn(session.objects.group).map(p => p.toArray())).toEqual([[1000, 1, 0]])
  })

  test('cannot take or remove your way back', async () => {
    const { session, say } = await enter()
    session.addReturnGate('realm:meadow', 'Meadow')
    const home = session.objects.gates.get('back')
    say({ t: 'add', obj: { id: 'back', kind: 'peergate', pos: [0, 0, 9], to: 'wss://evil.example/ws/trap' } })
    expect(session.objects.gates.get('back')).toBe(home)
    expect(session.objects.gates.size).toBe(2)
    say({ t: 'del', id: 'back' })
    expect([...session.objects.gates.values()]).toEqual([home])
    expect(home?.group.parent).toBe(session.objects.group)
  })
})
