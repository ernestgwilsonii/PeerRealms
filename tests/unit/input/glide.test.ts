/** Whether the view turns as evenly as the finger goes, when neither its steps nor their way to the page are even. */
import { describe, expect, it } from 'vitest'
import { Glide } from '../../../web/src/input/glide.ts'

/** Always the same numbers from 0 to 1. */
function dice(seed = 7) {
  let n = seed
  return () => {
    n = (n * 16807) % 2147483647
    return n / 2147483647
  }
}

interface Show {
  /** How often a second the glass is measured, and how often there is a picture. */
  steps?: number
  pictures?: number
  /** When the first step comes, in milliseconds after the first picture. */
  phase?: number
  /** So much later the page hears of a step, in milliseconds, and for some of them it takes up to so much longer. */
  late?: number
  rough?: number
  /** The browser makes one step of all that came since the last picture. */
  merges?: boolean
  /** Where the finger is at this time. */
  path?: (t: number) => number
  until?: number
  glide?: Glide
}

/** How far each picture turned the view, and how far it had turned it by then. */
function show({
  steps = 60,
  pictures = 60,
  phase = 0,
  late = 5,
  rough = 3,
  merges = false,
  path = t => t,
  until = 1000,
  glide = new Glide(),
}: Show) {
  const roll = dice()
  let told: { t: number; x: number; heard: number }[] = []
  let [at, heard] = [path(phase), 0]
  for (let t = phase + 1000 / steps; t < until; t += 1000 / steps) {
    const x = path(t) - at
    // A finger that rests says nothing.
    if (!x) continue
    at += x
    // They never overtake each other.
    heard = Math.max(heard, t + late + roll() * rough)
    told.push({ t, x, heard })
  }
  const seen: { t: number; by: number; at: number }[] = []
  let turned = 0
  for (let i = 1; (i * 1000) / pictures <= until; i++) {
    const t = (i * 1000) / pictures
    const heard = told.filter(step => step.heard <= t)
    told = told.slice(heard.length)
    const x = heard.reduce((sum, step) => sum + step.x, 0)
    for (const step of merges ? heard.slice(-1).map(({ t }) => ({ t, x })) : heard) glide.add(step.x, 0, step.t)
    const by = glide.take(t).x
    turned += by
    seen.push({ t, by, at: turned })
  }
  return seen
}

/** How far these pictures are from being even: 0 when each turns as far as the last one, 1 when every other turns nothing. */
function unevenness(seen: ReturnType<typeof show>, pictures = 60) {
  const parts = seen.map(({ by }) => by / (1000 / pictures))
  return Math.sqrt(parts.reduce((sum, by) => sum + (by - 1) ** 2, 0) / parts.length)
}

describe('a finger that goes evenly', () => {
  const phases = [0, 2, 4, 6, 8, 10, 12, 14, 16]
  /** The worst of all phases, from this moment on. */
  const worst = (how: Show, from: number) =>
    Math.max(
      ...phases.map(phase =>
        unevenness(
          show({ ...how, phase }).filter(({ t }) => t > from),
          how.pictures,
        ),
      ),
    )

  const rates = [
    { steps: 60, pictures: 60 },
    { steps: 60.4, pictures: 60 },
    { steps: 120, pictures: 60 },
    { steps: 120, pictures: 120 },
    { steps: 60, pictures: 120 },
    { steps: 120, pictures: 40 },
    { steps: 60, pictures: 30 },
  ]
  describe.each(rates)('measured $steps times a second, with $pictures pictures', rate => {
    it.each([1, 5, 12, 16, 20])('turns them evenly when the page hears of it %d ms later', late => {
      expect(worst({ ...rate, late, until: 2000 }, 1000)).toBeLessThan(0.08)
    })

    it('does so as well when the browser makes one of several steps', () => {
      expect(worst({ ...rate, late: 12, merges: true, until: 2000 }, 1000)).toBeLessThan(0.08)
    })

    it('does so nearly as well when some steps come much later than others', () => {
      for (const merges of [false, true])
        expect(worst({ ...rate, late: 12, rough: 10, merges, until: 2000 }, 1000)).toBeLessThan(0.2)
    })
  })

  it('does so nearly as well from the start, before it has learned anything', () => {
    for (const late of [5, 12, 16]) expect(worst({ late, until: 500 }, 50), `${late} ms`).toBeLessThan(0.2)
  })

  /** By how much the view is behind the finger at the end. */
  const behind = (how: Show) => {
    const { t, at } = show(how).at(-1)!
    return t - at
  }
  it('has the view a picture behind it where that is enough, but not at once', () => {
    const quick = { steps: 120, late: 2, rough: 1 }
    expect(behind({ ...quick, until: 300 })).toBeGreaterThan(20)
    expect(behind({ ...quick, until: 10_000 })).toBeCloseTo(16, 0)
  })

  it('never has it farther behind than 40 ms, however late everything is', () => {
    for (const late of [30, 60, 200]) {
      const glide = new Glide()
      show({ late, rough: 20, glide, until: 5000 })
      expect(glide.late, `${late} ms`).toBeLessThanOrEqual(40)
      expect(glide.late, `${late} ms`).toBeGreaterThan(39)
    }
  })

  it('learns nothing from a finger that rests now and then, and goes on from there at the next one', () => {
    const glide = new Glide()
    show({ steps: 120, late: 2, rough: 1, glide, until: 10_000 })
    expect(glide.late).toBeCloseTo(16, 0)
    for (let t = 20_000; t < 30_000; t += 200) {
      for (let i = 0; i < 12; i++) glide.take(t - 200 + i * 17)
      glide.add(5, 0, t)
    }
    expect(glide.late).toBeCloseTo(16, 0)
  })
})

describe('what it learns', () => {
  it('spreads the first step over the time since the last picture, and over 16 ms at least', () => {
    for (const [every, now, x] of [
      // From 75 - 40 to 75, and shown is 80 - 24.
      [40, 80, (10 * 21) / 40],
      // From 75 - 16 to 75, and shown is 91 - 24.
      [8, 91, 5],
    ]) {
      const glide = new Glide()
      for (const t of [0, every]) glide.take(t)
      glide.add(10, 0, 75)
      expect(glide.take(now).x, `${every} ms`).toBeCloseTo(x, 9)
    }
  })

  it('is that it has to be later when a picture lacked a step: once for each picture, and by 2 ms at most', () => {
    const glide = new Glide()
    glide.add(1, 0, 100)
    /** How late it is after each of these steps. */
    const steps = (...times: number[]) =>
      times.map(t => {
        glide.add(1, 0, t)
        return expect.closeTo(glide.late, 9)
      })
    // Its newest step was 40 ms old, and 24 would have been right.
    glide.take(140)
    expect([26, 25.99]).toEqual(steps(110, 118))
    // Half a millisecond too old.
    glide.take(118 + 26.49)
    expect([26.49]).toEqual(steps(126))
  })
})

describe('a finger that stops', () => {
  /** From 0 to 200 in this time, as hands do it: slowly at first and at the end. */
  const reach = (time: number) => (t: number) => {
    const k = Math.min(1, t / time)
    return 200 * k ** 3 * (10 - 15 * k + 6 * k ** 2)
  }

  it.each([80, 150, 400])('turns the view exactly as far as it went, and never too far: %d ms', time => {
    const seen = show({ path: reach(time) })
    expect(seen.at(-1)!.at).toBeCloseTo(200, 1)
    expect(Math.max(...seen.map(({ at }) => at))).toBeLessThan(200.001)
  })

  it('has turned it two pictures later, also when it stopped dead', () => {
    const seen = show({ path: t => Math.min(t, 500) })
    expect(Math.max(...seen.map(({ at }) => at))).toBeCloseTo(500, 6)
    expect(seen.filter(({ t, by }) => t > 550 && by !== 0)).toEqual([])
  })
})

it('turns the view a little after the finger was there, both ways', () => {
  const glide = new Glide()
  const way = [
    [100, 16, -8],
    [116, 16, -8],
    [132, 32, 8],
  ]
  // The first two pictures tell it how long one takes.
  for (const t of [68, 84]) glide.take(t)
  for (const [t, x, y] of way) glide.add(x, y, t)
  // Two steps that no picture waited for have made it a tiny bit quicker than the 24 ms of the beginning.
  expect(glide.late).toBeCloseTo(23.98, 9)
  const seen = [84, 92, 100, 108, 116, 124, 132, 140].map(t => glide.take(t + glide.late))
  const near = (list: number[]) => list.map(v => expect.closeTo(v, 9))
  expect(seen.map(({ x }) => x)).toEqual(near([0, 8, 8, 8, 8, 16, 16, 0]))
  expect(seen.map(({ y }) => y)).toEqual(near([0, -4, -4, -4, -4, 4, 4, 0]))
})

describe('a finger that has rested', () => {
  it('sets off without a jump', () => {
    const seen = show({ path: t => Math.max(0, t - 500) })
    const parts = seen.filter(({ t }) => t > 500).map(({ by }) => by)
    expect(Math.max(...parts)).toBeLessThan(1.35 * (1000 / 60))
  })

  it('sets off without a jump on a slow phone as well', () => {
    const seen = show({ path: t => Math.max(0, t - 500), pictures: 25, merges: true })
    const parts = seen.filter(({ t }) => t > 500).map(({ by }) => by)
    expect(Math.max(...parts)).toBeLessThan(1.35 * (1000 / 25))
  })
})

describe('what browsers say about the time', () => {
  it('can be the same for two steps, or earlier than before, and no part of the way is lost', () => {
    const glide = new Glide()
    glide.add(10, 1, 100)
    glide.add(10, 1, 100)
    glide.add(10, 1, 90)
    const way = glide.take(200)
    expect(way.x).toBeCloseTo(30, 9)
    expect(way.y).toBeCloseTo(3, 9)
  })
})

it('keeps nothing of what was forgotten, and starts afresh', () => {
  const glide = new Glide()
  glide.add(50, 50, 100)
  glide.take(105)
  glide.forget()
  expect(glide.take(200)).toEqual({ x: 0, y: 0 })
  glide.add(5, 6, 300)
  const { x, y } = glide.take(400)
  expect([x, y]).toEqual([5, 6])
})

it('knows the whole way of a finger that was dragged while no picture was shown', () => {
  const glide = new Glide()
  for (let t = 0; t < 2000; t += 8) glide.add(1, 0, t)
  expect(glide.take(3000).x).toBeCloseTo(250, 9)
})
