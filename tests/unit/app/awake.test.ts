// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Awake } from '../../../web/src/app/awake.ts'

/** The browser gives locks, until `refuses` is true. */
let refuses = false
const locks: { released: boolean; release: () => Promise<void> }[] = []
function give() {
  const lock = {
    released: false,
    release: async () => {
      lock.released = true
    },
  }
  locks.push(lock)
  return lock
}
const request = vi.fn(async (_: string) => {
  if (refuses) throw new DOMException('Permission was denied', 'NotAllowedError')
  return give()
})
const on = () => locks.filter(lock => !lock.released).length
/** Lets the browser answer. */
const answer = () => new Promise(resolve => setTimeout(resolve))

beforeEach(() => {
  refuses = false
  locks.length = 0
  request.mockClear()
  vi.stubGlobal('navigator', { wakeLock: { request } })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('the screen stays on for as long as it is wanted, and is asked for only once', async () => {
  const awake = new Awake()
  for (let now = 0; now < 10_000; now += 100) {
    awake.keep(true, now)
    await answer()
  }
  expect(request.mock.calls).toEqual([['screen']])
  expect(on()).toBe(1)
  awake.keep(false, 10_000)
  expect(on()).toBe(0)
  awake.keep(true, 10_100)
  await answer()
  expect(on()).toBe(1)
})

test('after a no it asks again, as on an iPhone that waits for a touch, but not for each picture', async () => {
  refuses = true
  const awake = new Awake()
  for (let now = 0; now < 5000; now += 50) {
    awake.keep(true, now)
    await answer()
  }
  expect(request).toHaveBeenCalledTimes(3)
  refuses = false
  awake.keep(true, 7000)
  await answer()
  expect(on()).toBe(1)
})

test('a browser takes it back when the page is hidden. Afterwards the screen stays on again', async () => {
  const awake = new Awake()
  awake.keep(true, 0)
  await answer()
  locks[0].released = true
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  awake.keep(true, 5000)
  expect(request).toHaveBeenCalledTimes(1)
  hidden.mockReturnValue(false)
  awake.keep(true, 5100)
  await answer()
  expect(on()).toBe(1)
})

test('nothing stays on when the answer comes after it was wanted', async () => {
  const awake = new Awake()
  awake.keep(true, 0)
  awake.keep(false, 10)
  await answer()
  expect(on()).toBe(0)
})

test('a slow answer is waited for, or a lock would be left that nobody gives back', async () => {
  const awake = new Awake()
  awake.keep(true, 0)
  awake.keep(false, 10)
  awake.keep(true, 20)
  awake.keep(true, 9000)
  await answer()
  expect([request.mock.calls.length, on()]).toEqual([1, 1])
  awake.keep(false, 9100)
  await answer()
  expect(on()).toBe(0)
})

describe('an iPhone', () => {
  /** It says yes for five seconds after a tap, and once it has said so, whenever it is asked. */
  let tapped = Number.NEGATIVE_INFINITY
  let may = false
  const tap = () => {
    // It knows of the tap only a moment later.
    dispatchEvent(new Event('pointerup'))
    tapped = performance.now()
  }
  beforeEach(() => {
    vi.useFakeTimers()
    ;[tapped, may] = [Number.NEGATIVE_INFINITY, false]
    request.mockImplementation(async () => {
      may ||= performance.now() - tapped < 5000
      if (!may) throw new DOMException('Permission was denied', 'NotAllowedError')
      return give()
    })
  })
  afterEach(() => void vi.useRealTimers())
  /** So many seconds of play, picture by picture. */
  const play = async (awake: Awake, wanted: boolean, seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) {
      awake.keep(wanted)
      await vi.advanceTimersByTimeAsync(50)
    }
  }

  test('says yes to whoever takes a controller long after the tap that has opened the realm', async () => {
    const awake = new Awake()
    await play(awake, false, 3)
    tap()
    await play(awake, false, 60)
    expect([locks.length, on()]).toEqual([1, 0])
    await play(awake, true, 1)
    expect(on()).toBe(1)
    // Nobody asks again and again after that.
    tap()
    await play(awake, true, 20)
    expect(request).toHaveBeenCalledTimes(2)
    await play(awake, false, 1)
    expect(on()).toBe(0)
  })

  test('says no until the first tap, and that may come in the middle of play', async () => {
    const awake = new Awake()
    expect(awake.needsTap).toBe(false)
    await play(awake, true, 30)
    expect([on(), awake.needsTap]).toEqual([0, true])
    // Nobody has to hear that as long as nothing should keep the screen on.
    await play(awake, false, 1)
    expect(awake.needsTap).toBe(false)
    await play(awake, true, 3)
    tap()
    await play(awake, true, 1)
    expect([on(), awake.needsTap]).toEqual([1, false])
  })

  test('that says no also after a tap, because its battery is almost empty, is not asked for another one', async () => {
    const awake = new Awake()
    request.mockRejectedValue(new DOMException('Permission was denied', 'NotAllowedError'))
    await play(awake, true, 3)
    tap()
    await play(awake, true, 30)
    expect([on(), awake.needsTap]).toEqual([0, false])
  })
})

test('a page without https has nothing to ask, and goes on', () => {
  vi.stubGlobal('navigator', {})
  expect(() => new Awake().keep(true, 0)).not.toThrow()
})
