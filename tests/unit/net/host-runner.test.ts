import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { HostRunner } from '../../../web/src/net/host-runner.ts'
import { type Hello, pair } from '../../../web/src/net/link.ts'
import { core } from '../../helpers/core.ts'
import { Visitor } from '../../helpers/visitor.ts'

const ann: Hello = { name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', key: '' }
const ben: Hello = { name: 'Ben', color: '#2244ff', look: 'Male_Adult_04', key: '' }

/** Lets everything already sent arrive. */
const settle = () => new Promise(done => setImmediate(done))

/** A realm with a clock that the test moves by hand, far away from the real one. */
function open(file: object = {}) {
  const runner = new HostRunner(new core.Host(JSON.stringify({ name: 'Test', terrain: { height: 0 }, ...file })))
  let now = 1e6
  runner.tick(now)
  const realm = {
    runner,
    /** The connection only: the visitor is welcomed, but has not taken a step. */
    async join(hello: Hello, key = hello.name) {
      const [mine, theirs] = pair()
      // On the network, whoever hangs up is told that it is over as well.
      const { close } = theirs
      theirs.close = () => {
        close()
        theirs.onClose('closed')
      }
      const visitor = new Visitor(mine)
      runner.attach(theirs, hello, key)
      await settle()
      return visitor
    },
    /** Joins and steps inside. */
    async enter(hello: Hello) {
      const visitor = await realm.join(hello)
      await realm.pass(100)
      visitor.walk()
      await realm.pass(20)
      return visitor
    },
    /** Time goes by as in the game: a tick every few milliseconds. */
    async pass(ms: number) {
      const end = now + ms
      while (now < end) {
        now += 4
        runner.tick(now)
        await null
      }
      await settle()
    },
    /** Time goes by without a single tick, then there is one. */
    async stall(ms: number) {
      now += ms
      runner.tick(now)
      await settle()
    },
  }
  return realm
}

/** How many steps the realm had taken when it sent its latest snapshot. */
function steps(visitor: Visitor) {
  const latest = visitor.snapshots.at(-1)!
  return new DataView(latest.buffer, latest.byteOffset).getUint32(1, true)
}

/** Collects what the realm saves, as the texts on its signs. */
function saves(runner: HostRunner) {
  const list: string[][] = []
  runner.onSave = json => list.push(JSON.parse(json).objects.map((o: { text: string }) => o.text))
  return list
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
})

test('someone who joins is told about the realm and who they are', async () => {
  const visitor = await open({ name: 'Ann Land' }).join(ann)
  const { id, realm, players } = visitor.told('welcome')
  expect(realm.name).toBe('Ann Land')
  expect(players).toEqual([{ id, name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', score: 0, holds: 'nothing' }])
})

test('a full realm says so, then hangs up', async () => {
  const realm = open({ rules: { max_players: 1 } })
  await realm.join(ann)
  const late = await realm.join(ben)
  expect(late.heard).toEqual([{ t: 'bye', text: 'This realm is full' }])
  expect(late.closed).toBe('')
  await vi.advanceTimersByTimeAsync(500)
  expect(late.closed).not.toBe('')
  expect(realm.runner.links.size).toBe(1)
})

test('when someone leaves, the others hear it and the seat is free', async () => {
  const realm = open({ rules: { max_players: 2 } })
  const first = await realm.enter(ann)
  const second = await realm.enter(ben)
  const counts: number[] = []
  realm.runner.onCount = n => counts.push(n)
  second.link.close()
  await realm.pass(20)
  expect(first.told('leave')).toEqual({ t: 'leave', id: second.told('welcome').id })
  expect(counts).toEqual([1])
  expect((await realm.join(ben)).told('welcome')).toBeDefined()
})

test('chat goes to everyone, a refusal only to the one who asked', async () => {
  const realm = open()
  const first = await realm.enter(ann)
  const second = await realm.enter(ben)
  first.say({ t: 'chat', text: 'hello' })
  first.say({ t: 'place', obj: { kind: 'box', pos: [500, 0, 0] } })
  await realm.pass(20)
  const id = first.told('welcome').id
  expect(first.told('chat')).toEqual({ t: 'chat', id, text: 'hello' })
  expect(second.told('chat')).toEqual({ t: 'chat', id, text: 'hello' })
  expect(first.told('note')).toEqual({ t: 'note', text: 'Too far away' })
  expect(second.told('note')).toBeUndefined()
})

test('a ping is answered at once, not at the next step', async () => {
  const visitor = await open().join(ann)
  visitor.say({ t: 'ping', at: 123.5 })
  await settle()
  expect(visitor.told('pong')).toEqual({ t: 'pong', at: 123.5 })
})

test('a huge ping gets a small answer', async () => {
  const visitor = await open().join(ann)
  const answers: string[] = []
  visitor.link.onText = text => answers.push(text)
  visitor.say({ t: 'ping', at: 'x'.repeat(100_000) })
  await settle()
  expect(answers).toHaveLength(1)
  expect(answers[0].length).toBeLessThanOrEqual(200)
})

test('a second is 60 steps, and every visitor is sent each third one', async () => {
  const realm = open()
  const visitor = await realm.join(ann)
  await realm.pass(110)
  const [sent, step] = [visitor.snapshots.length, steps(visitor)]
  await realm.pass(1000)
  expect(steps(visitor) - step).toBe(60)
  expect(visitor.snapshots.length - sent).toBe(20)
})

test('a short stall is caught up, so the realm keeps time', async () => {
  const realm = open()
  const visitor = await realm.join(ann)
  await realm.pass(110)
  const step = steps(visitor)
  await realm.stall(400)
  expect(steps(visitor) - step).toBe(24)
})

test('a computer that slept for an hour carries on from now', async () => {
  const realm = open()
  const visitor = await realm.join(ann)
  await realm.pass(110)
  const step = steps(visitor)
  await realm.stall(3_600_000)
  await realm.pass(100)
  // About 8 steps. The hour itself would have been 216,000.
  expect(steps(visitor) - step).toBeLessThan(15)
})

test('what people build is saved a second and a half later, also while they go on building', async () => {
  const realm = open()
  const visitor = await realm.enter(ann)
  const saved = saves(realm.runner)
  visitor.build('one')
  await realm.pass(1000)
  visitor.build('two')
  await realm.pass(450)
  expect(saved).toEqual([])
  await realm.pass(100)
  expect(saved).toEqual([['one', 'two']])
  visitor.build('three')
  await realm.pass(1600)
  expect(saved.at(-1)).toEqual(['one', 'two', 'three'])
  await realm.pass(3000)
  expect(saved).toHaveLength(2)
})

test('something built just before the last visitor leaves is saved too', async () => {
  const realm = open()
  const visitor = await realm.enter(ann)
  const saved = saves(realm.runner)
  visitor.build('goodbye')
  visitor.link.close()
  await settle()
  expect(saved).toEqual([['goodbye']])
})

test('something built just before the realm closes is saved too', async () => {
  const realm = open()
  const visitor = await realm.enter(ann)
  const saved = saves(realm.runner)
  visitor.build('almost lost')
  await realm.pass(20)
  realm.runner.close()
  expect(saved).toEqual([['almost lost']])
})

test('nothing is saved when nothing was built', async () => {
  const realm = open()
  const visitor = await realm.enter(ann)
  const saved = saves(realm.runner)
  await realm.pass(3000)
  visitor.link.close()
  await settle()
  realm.runner.close()
  expect(saved).toEqual([])
})

test('closing says goodbye, then hangs up', async () => {
  const realm = open()
  const visitor = await realm.join(ann)
  realm.runner.close()
  await settle()
  expect(visitor.told('bye')).toEqual({ t: 'bye', text: 'The host closed this realm' })
  expect(visitor.closed).toBe('')
  await vi.advanceTimersByTimeAsync(200)
  expect(visitor.closed).not.toBe('')
})

test('for a new version everyone is asked to come back, and the edited file is left alone', async () => {
  const realm = open()
  const visitor = await realm.enter(ann)
  const saved = saves(realm.runner)
  visitor.build('from the old version')
  await realm.pass(20)
  realm.runner.close('reload')
  await vi.advanceTimersByTimeAsync(200)
  await settle()
  expect(visitor.told('reload')).toBeDefined()
  expect(visitor.told('bye')).toBeUndefined()
  expect(visitor.closed).not.toBe('')
  expect(saved).toEqual([])
})

test.each([
  ['nothing', {}],
  ['numbers', { name: 7, color: 7, look: 7 }],
  ['objects', { name: {}, color: [], look: { id: 'x' } }],
  ['objects that cannot become text', { name: { toString: 1 }, color: { toString: 1 }, look: { toString: 1 } }],
])('a stranger whose hello holds %s is an ordinary guest', async (_, hello) => {
  const visitor = await open().join(hello as Hello, 'stranger')
  const { id, players } = visitor.told('welcome')
  expect(players).toEqual([{ id, name: `Guest ${id}`, color: '#4f8cff', look: '', score: 0, holds: 'nothing' }])
})

test('a hello with huge fields is cut short before it reaches the core', async () => {
  const huge = 'x'.repeat(5_000_000)
  // The core is loaded already, so this only hands us its memory, which can grow but never shrinks.
  const { memory } = core.initSync({ module: new ArrayBuffer(0) })
  const before = memory.buffer.byteLength
  const visitor = await open().join({ name: huge, color: huge, look: huge, key: huge }, 'stranger')
  const { id, players } = visitor.told('welcome')
  expect(players).toEqual([
    { id, name: 'x'.repeat(20), color: '#4f8cff', look: 'x'.repeat(32), score: 0, holds: 'nothing' },
  ])
  expect(memory.buffer.byteLength - before).toBeLessThan(1_000_000)
})
