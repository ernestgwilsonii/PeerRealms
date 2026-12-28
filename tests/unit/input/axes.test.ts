import { describe, expect, it } from 'vitest'
import {
  clamp,
  EdgeSprint,
  type Point,
  pace,
  perPoint,
  push,
  rim,
  type Sides,
  WheelSteps,
  within,
} from '../../../web/src/input/axes.ts'

/** All the way round, every 15 degrees. */
const directions = Array.from({ length: 24 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 12),
  y: Math.sin((i * Math.PI) / 12),
}))
const lengthOf = ({ x, y }: Point) => Math.hypot(x, y)

describe('pushing a stick', () => {
  it('does nothing in the middle, up to a tenth of the way', () => {
    for (const [x, y] of [
      [0, 0],
      [0.1, 0],
      [0, -0.1],
      [-0.06, 0.08],
    ])
      expect(push(x, y)).toMatchObject({ x: 0, y: 0 })
  })

  it('begins from nothing just beyond that, without a jump', () => {
    for (const { x, y } of directions) {
      const speed = lengthOf(push(x * 0.101, y * 0.101))
      expect(speed).toBeGreaterThan(0)
      expect(speed).toBeLessThan(0.002)
    }
  })

  it('grows evenly from there to the rim', () => {
    const speeds = [0.1, 0.325, 0.55, 0.775, 1].map(r => push(r, 0).x)
    expect(speeds).toEqual([0, 0.25, 0.5, 0.75, 1].map(v => expect.closeTo(v, 10)))
  })

  it('goes exactly where the thumb points, at the same speed in every direction', () => {
    for (const { x, y } of directions)
      expect(push(x * 0.55, y * 0.55)).toEqual({
        x: expect.closeTo(x / 2, 10),
        y: expect.closeTo(y / 2, 10),
        r: expect.closeTo(0.55, 10),
      })
  })

  it('is at full speed beyond the rim and in the corners of a square gamepad stick, and never faster', () => {
    for (const { x, y } of directions) expect(lengthOf(push(x * 3, y * 3))).toBeCloseTo(1, 10)
    expect(push(-1, 1)).toEqual({ x: expect.closeTo(-Math.SQRT1_2), y: expect.closeTo(Math.SQRT1_2), r: 1 })
  })

  it('has as big a middle as the player wants, and still reaches full speed', () => {
    expect([0.3, 0.65, 1].map(r => push(0, r, 0.3).y)).toEqual([0, expect.closeTo(0.5), 1])
  })
})

describe('walking with keys', () => {
  it('is as fast at an angle as straight ahead', () => {
    expect(within(0, 1)).toEqual({ x: 0, y: 1 })
    for (const [x, y] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ])
      expect(within(x, y)).toEqual({ x: expect.closeTo(x * Math.SQRT1_2), y: expect.closeTo(y * Math.SQRT1_2) })
  })

  it('leaves a small push as small as it is', () => {
    expect(within(0.3, -0.4)).toEqual({ x: 0.3, y: -0.4 })
    expect(within(0, 0)).toEqual({ x: 0, y: 0 })
  })
})

describe('how far a thumb has to go', () => {
  /** What is left on each side for a thumb that came down near the lower left corner of the screen. */
  const corner: Sides = { left: 16, top: 56, right: 56, bottom: 40 }

  it('is the same in all directions when there is room', () => {
    for (const { x, y } of directions) expect(rim(x, y, { left: 56, top: 56, right: 56, bottom: 56 })).toBeCloseTo(56)
  })

  it('is less towards an edge of the screen that is near', () => {
    const [left, right, up, down] = [rim(-1, 0, corner), rim(1, 0, corner), rim(0, -1, corner), rim(0, 1, corner)]
    expect([left, right, up, down]).toEqual([16, 56, 56, 40].map(v => expect.closeTo(v)))
  })

  it('changes little by little from one direction to the next', () => {
    const ways = Array.from({ length: 361 }, (_, i) => (i * Math.PI) / 180).map(a =>
      rim(Math.cos(a), Math.sin(a), corner),
    )
    const jumps = ways.slice(1).map((way, i) => Math.abs(way - ways[i]))
    expect(Math.max(...jumps)).toBeLessThan(2)
  })

  it('is the same at the beginning of the way and at its end', () => {
    expect(rim(-30, 40, corner)).toBeCloseTo(rim(-3, 4, corner), 10)
  })

  it('allows a full push in every direction before the screen ends', () => {
    for (const { x, y } of directions) {
      const far = rim(x, y, corner)
      const at = { x: x * far, y: y * far }
      expect(clamp(at.x, -corner.left, corner.right)).toBeCloseTo(at.x, 10)
      expect(clamp(at.y, -corner.top, corner.bottom)).toBeCloseTo(at.y, 10)
      const there = rim(at.x, at.y, corner)
      expect(lengthOf(push(at.x / there, at.y / there))).toBeCloseTo(1, 10)
    }
  })

  it('pushes nothing while the thumb is still where it came down', () => {
    const far = rim(0, 0, corner)
    expect(far).toBe(16)
    expect(push(0 / far, 0 / far)).toEqual({ x: 0, y: 0, r: 0 })
  })
})

describe('sprinting at the rim', () => {
  /** Whether it is a sprint, at each of these parts of the way. */
  const along = (...way: number[]) => {
    const sprint = new EdgeSprint()
    return way.map(r => sprint.update(r))
  }

  it('starts at 95 percent of the way, and not before', () => {
    expect(along(0.5, 0.9499, 0.95)).toEqual([false, false, true])
  })

  it('lasts until the stick comes back below 88 percent', () => {
    expect(along(1, 0.9, 0.88, 0.8799)).toEqual([true, true, true, false])
  })

  it('does not flicker under a thumb that trembles', () => {
    expect(along(0.93, 0.89, 0.94, 0.9)).not.toContain(true)
    expect(along(0.95, 0.89, 0.96, 0.9, 0.94)).not.toContain(false)
  })

  it('needs the whole way again once it has ended', () => {
    expect(along(1, 0.87, 0.94, 0.95)).toEqual([true, false, false, true])
  })

  it('ends at once when the player switches it off, and does not come back by itself', () => {
    const sprint = new EdgeSprint()
    expect(sprint.update(1)).toBe(true)
    expect(sprint.update(1, false)).toBe(false)
    expect(sprint.update(0.94)).toBe(false)
  })
})

describe('the name for a push', () => {
  it.each([
    ['idle', 0, 0.1],
    ['slow walk', 0.11, 0.39],
    ['walk', 0.41, 0.74],
    ['run', 0.76, 1],
  ])('is "%s" from %d to %d of the way', (name, from, to) => {
    expect([pace(from), pace(to)]).toEqual([name, name])
  })

  it('follows the stick to the rim and back', () => {
    const sprint = new EdgeSprint()
    const names = (...way: number[]) => way.map(r => pace(r, sprint.update(r)))
    expect(names(0, 0.3, 0.6, 0.9, 0.96)).toEqual(['idle', 'slow walk', 'walk', 'run', 'sprint'])
    expect(names(0.9, 0.87, 0.6, 0.3, 0)).toEqual(['sprint', 'run', 'walk', 'slow walk', 'idle'])
  })

  it('is no sprint for somebody who stands, even with Sprint switched on', () => {
    expect(pace(0, true)).toBe('idle')
  })
})

describe('dragging a finger', () => {
  it('turns by a quarter for half of the shorter side, however the phone is held', () => {
    expect(perPoint(390, 844) * 195).toBeCloseTo(Math.PI / 2, 10)
    expect(perPoint(844, 390) * 195).toBeCloseTo(Math.PI / 2, 10)
  })

  it('never turns endlessly far, not even before the screen has a size', () => {
    expect(perPoint(0, 0)).toBeLessThan(Number.POSITIVE_INFINITY)
  })
})

describe('the wheel', () => {
  /** Turns it by these amounts, one after the other with a pause in milliseconds, and gives the steps. */
  const turn = (amounts: number[], pause = 100, mode = 0) => {
    const wheel = new WheelSteps()
    return amounts.map((amount, i) => wheel.add(amount, mode, 1000 + i * pause))
  }

  it('makes one step of one click, whether the browser counts in points, lines or pages', () => {
    for (const [amount, mode] of [
      [100, 0],
      [120, 0],
      [3, 1],
      [1, 2],
    ]) {
      expect(turn([amount], 0, mode)).toEqual([1])
      expect(turn([-amount], 0, mode)).toEqual([-1])
    }
  })

  it('makes one step of one slow click on a Mac, which counts it as only 4.000244140625 points', () => {
    expect(turn([4.000244140625])).toEqual([1])
    expect(turn([-4.000244140625])).toEqual([-1])
  })

  it.each([
    ['one line for each click', 100 / 3],
    ['one line, on a page that is zoomed out', 100 / 6],
    ['one line, as it comes from the browser', 33.33333206176758],
    ['ten lines', 1000 / 3],
  ])('makes one step of each click, whatever they have set for the scrolling of pages: %s', (_, amount) => {
    const wheel = new WheelSteps()
    const click = (way: number, i: number) => wheel.add(amount * way, 0, 1000 + i * 250, -120 * way)
    expect([1, 1, -1, -1, 1].map(click)).toEqual([1, 1, -1, -1, 1])
  })

  it('does not take the small bits of a trackpad for clicks: they are no whole ones', () => {
    const wheel = new WheelSteps()
    // Browsers count three times as much for these.
    expect([10, 10, 10, 10, 10].map((bit, i) => wheel.add(bit, 0, 1000 + i * 16, bit * -3))).toEqual([0, 0, 0, 0, 1])
  })

  it('does nothing when it only goes to the side', () => {
    expect(new WheelSteps().add(0, 0, 1000, -120)).toBe(0)
  })

  it('adds up the small bits of a trackpad until they are worth a step', () => {
    expect(turn([20, 20, 20, 20, 20, 20])).toEqual([0, 0, 1, 0, 0, 1])
  })

  it('makes only one step of one big push, and keeps nothing of it', () => {
    expect(turn([5000, 10, 10])).toEqual([1, 0, 0])
  })

  it('makes no more than a step in 60 milliseconds, however fast it spins', () => {
    const steps = turn(Array(100).fill(100), 10).filter(step => step !== 0)
    expect(steps).toEqual(Array(17).fill(1))
  })

  it('forgets after a rest what was not enough for a step', () => {
    expect(turn([30, 30], 150)).toEqual([0, 1])
    expect(turn([30, 30], 250)).toEqual([0, 0])
  })

  it('begins again when it turns the other way', () => {
    expect(turn([40, -40, -40])).toEqual([0, 0, -1])
  })

  it('keeps what it has when two fingers slide to the side for a moment', () => {
    expect(turn([30, 0, 30])).toEqual([0, 0, 1])
  })
})

describe('a number with limits', () => {
  it('stays between them', () => {
    expect([-2, -1, 0.5, 1, 2].map(v => clamp(v, -1, 1))).toEqual([-1, -1, 0.5, 1, 1])
  })
})
