import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { healthy, play } from '../../../host/lib/bot.mjs'
import { HostRunner } from '../../../web/src/net/host-runner.ts'
import { pair } from '../../../web/src/net/link.ts'
import { core } from '../../helpers/core.ts'

const land = { name: 'Test', terrain: { height: 0 }, spawn: [0, 1, 6] }

/** Lets bots play in a realm for five seconds, and gives their reports. `meanwhile` gets the realm after so many ms. */
async function send(count: number, file: object, meanwhile: (runner: HostRunner) => void = () => {}, ms = 2000) {
  const runner = new HostRunner(new core.Host(JSON.stringify(file)))
  const clock = setInterval(() => runner.tick(), 4)
  const playing = Array.from({ length: count }, (_, i) => {
    const [mine, theirs] = pair()
    const report = play(mine, i + 1, 5)
    runner.attach(theirs, { name: `Bot ${i + 1}`, color: '', key: '' }, `bot-${i}`)
    return report
  })
  await vi.advanceTimersByTimeAsync(ms)
  meanwhile(runner)
  await vi.advanceTimersByTimeAsync(5500 - ms)
  clearInterval(clock)
  return Promise.all(playing)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('bots in a realm that works are healthy, and say what they saw', async () => {
  const reports = await send(2, land)
  for (const report of reports) {
    expect(healthy(report, 5)).toBe(true)
    expect(report).toMatchObject({ realm: 'Test', others: 1, closed: '' })
  }
})

test('a bot that cannot get away from where it started is not healthy', async () => {
  // Four walls around the place where everyone arrives, too high to jump over.
  const wall = (x: number, z: number, size: number[]) => ({ kind: 'box', pos: [x, 3, 6 + z], size })
  const objects = [wall(0, -1, [3, 6, 0.5]), wall(0, 1, [3, 6, 0.5]), wall(-1, 0, [0.5, 6, 3]), wall(1, 0, [0.5, 6, 3])]
  const [report] = await send(1, { ...land, objects })
  expect(report.snapshots).toBeGreaterThan(80)
  expect(healthy(report, 5)).toBe(false)
})

test('a bot in a realm that stops is not healthy', async () => {
  const [report] = await send(1, land, runner => {
    runner.tick = () => {}
  })
  expect(report.moved).toBeGreaterThan(1)
  expect(healthy(report, 5)).toBe(false)
})

test('a bot on a computer that stood still goes on from there, without making up for it', async () => {
  const steps = vi.spyOn(core.Client.prototype, 'step')
  const now = performance.now.bind(performance)
  const [report] = await send(1, land, () => {
    steps.mockClear()
    vi.spyOn(performance, 'now').mockImplementation(() => now() + 10_000)
  })
  expect(steps.mock.calls.length).toBeLessThan(3 * 60 + 5)
  expect(healthy(report, 5)).toBe(true)
})

test('a bot that is thrown out is not healthy, however well it went until then', async () => {
  const [report] = await send(1, land, runner => void runner.close(), 4500)
  expect(report.snapshots).toBeGreaterThan(80)
  expect(report.closed).not.toBe('')
  expect(healthy(report, 5)).toBe(false)
})
