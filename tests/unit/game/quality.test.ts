// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
})

interface Device {
  touch?: boolean
  /** In GB. Only some browsers tell. */
  memory?: number
  cores?: number
}
/** The module looks at the device when it loads, so each device loads it afresh. */
async function on({ touch = false, memory, cores = 8 }: Device) {
  vi.resetModules()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: touch && query === '(pointer: coarse)' }))
  vi.stubGlobal('navigator', { deviceMemory: memory, hardwareConcurrency: cores })
  return import('../../../web/src/game/quality.ts')
}
const level = async (device: Device, ...wanted: string[]) => (await on(device)).pickQuality(...wanted).name

describe('the quality a device starts with', () => {
  test('is high on a PC', async () => {
    expect(await level({})).toBe('high')
    expect(await level({ cores: 2, memory: 4 })).toBe('high')
  })

  test('is medium on a phone, and low on a weak one', async () => {
    expect(await level({ touch: true, memory: 8 })).toBe('medium')
    expect(await level({ touch: true, cores: 6 })).toBe('medium') // iPhones keep their memory to themselves
    expect(await level({ touch: true, memory: 3 })).toBe('low')
    expect(await level({ touch: true, memory: 4, cores: 4 })).toBe('low')
  })

  test('is the first level that was asked for, whatever the device', async () => {
    expect(await level({}, 'low', 'medium')).toBe('low')
    expect(await level({}, '', 'medium')).toBe('medium')
    expect(await level({ touch: true }, 'high')).toBe('high')
  })

  test('is not upset by a name that does not exist', async () => {
    for (const name of ['ultra', '', 'constructor', '__proto__']) {
      expect(await level({}, name)).toBe('high')
      expect(await level({ touch: true }, name, '')).toBe('medium')
      expect(await level({}, name, 'low')).toBe('low')
    }
  })

  test('can be changed without changing the next pick', async () => {
    for (const device of [{}, { touch: true }, { touch: true, memory: 2 }]) {
      const { pickQuality } = await on(device)
      for (const wanted of [[], ['medium']]) {
        pickQuality(...wanted).grass = 0
        expect(pickQuality(...wanted).grass).toBeGreaterThan(0)
      }
    }
  })
})

describe('the resolution', () => {
  /** Draws at up to twice the size of the page. `set` holds every change. */
  async function screen(ratio = 2) {
    const { Resolution } = await on({})
    vi.stubGlobal('devicePixelRatio', ratio)
    const set: number[] = []
    const resolution = new Resolution(2, n => set.push(n))
    let help = 0
    resolution.onTooSlow = () => help++
    return {
      resolution,
      set,
      get help() {
        return help
      },
      /** This many frames that take this many milliseconds. */
      frames(ms: number, count: number) {
        for (let i = 0; i < count; i++) resolution.frame(ms)
      },
    }
  }

  test('starts at that of the screen, up to a limit', async () => {
    expect((await screen(1)).set).toEqual([1])
    expect((await screen(3)).set).toEqual([2])
  })

  test('drops when frames are slow, and recovers when they are fast again', async () => {
    const { set, frames, resolution } = await screen()
    frames(30, 200)
    expect(set.at(-1)).toBeLessThan(1.4)
    expect(resolution.fps).toBe(33)
    frames(16, 5000)
    expect(set.at(-1)).toBe(2)
    expect(resolution.fps).toBe(63)
  })

  test('stays as it is when frames are slow for less than a second or two, and drops when they stay slow', async () => {
    const { set, frames } = await screen()
    for (let i = 0; i < 10; i++) {
      frames(30, 45)
      frames(16, 45)
    }
    expect(set).toEqual([2])
    // At first after two groups of frames, and then after each.
    for (const many of [1, 2, 3, 4]) {
      frames(30, 45)
      expect(set).toHaveLength(many)
    }
  })

  test('is not raised again too soon, or it would go up and down for ever', async () => {
    const { set, frames } = await screen()
    frames(30, 90)
    expect(set).toHaveLength(2)
    frames(16, 6 * 60)
    expect(set).toHaveLength(2)
    frames(16, 60)
    expect(set).toHaveLength(3)
  })

  test('settles down on a device that can hold one step but not the next, and yet tries again now and then', async () => {
    const page = await screen()
    /** Changes in so many seconds on a device that is fast enough up to this resolution. */
    const changes = (seconds: number, limit: number) => {
      const before = page.set.length
      for (let i = 0; i < seconds * 60; i++) page.resolution.frame(page.set.at(-1)! > limit ? 21 : 16)
      return page.set.length - before
    }
    changes(60, 1.7)
    // Up and down again, once.
    expect(changes(45, 1.7)).toBeLessThanOrEqual(2)
    expect(changes(120, 1.7)).toBeGreaterThan(0)
    // As soon as it is fast enough for all of it, it gets all of it.
    changes(120, 2)
    expect(page.set.at(-1)).toBe(2)
  })

  test('does not react to a few slow frames', async () => {
    const { set, frames } = await screen()
    for (let i = 0; i < 40; i++) {
      frames(16, 30)
      frames(100, 15)
    }
    expect(set).toEqual([2])
  })

  test('takes no notice of the time you spent in another tab', async () => {
    const { resolution, frames } = await screen()
    frames(16, 20)
    frames(60_000, 1)
    frames(16, 25)
    expect(resolution.fps).toBe(63)
  })

  test('stays above half, and asks for help when that is not enough', async () => {
    const page = await screen()
    page.frames(40, 45 * 5)
    expect(page.help).toBe(0)
    page.frames(40, 45 * 30)
    expect(Math.min(...page.set)).toBe(1)
    expect(page.help).toBeGreaterThan(0)
  })

  test('does not ask for help when half the resolution is enough', async () => {
    const page = await screen()
    page.frames(40, 45 * 4)
    page.frames(18, 45 * 30)
    expect(page.help).toBe(0)
  })

  test('follows a new limit at once', async () => {
    const { set, frames, resolution } = await screen()
    frames(40, 45 * 30)
    resolution.limit(1)
    expect(set.at(-1)).toBe(0.75)
  })
})
