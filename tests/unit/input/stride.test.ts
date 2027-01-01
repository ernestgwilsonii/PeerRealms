import { describe, expect, it } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import type { Device } from '../../../web/src/input/intents.ts'
import { TILT, TURN } from '../../../web/src/input/look.ts'
import type { Body } from '../../../web/src/input/stance.ts'
import { type Pushed, Stride } from '../../../web/src/input/stride.ts'

const floor: Body = { ground: true, ducked: false, keptDown: false, swims: false, stale: false }
const air: Body = { ...floor, ground: false }
const water: Body = { ...air, swims: true }
const STEP = 1 / 60

/** Somebody with one hand. The stick stays as it was pushed last, until they let go of it. */
function person({ calm = false, rate = 60 } = {}) {
  const stride = new Stride()
  let push: Pushed = { x: 0, y: 0, rim: false }
  /** How far they have turned to the right and looked up, in degrees, and how far they have gone, in metres. */
  const me = { right: 0, up: 0, gone: 0, tilts: false, runs: false, walk: 0 }
  const edge = (id: ActionId, down: boolean, device: Device = 'touch') =>
    stride.edge({ id, down, device, source: 'finger 1' })
  return {
    stride,
    me,
    /** Pushes the stick. All the way it is at its rim, where that means something. */
    push: (x: number, y: number, rim = Math.hypot(x, y) > 0.99) => (push = { x, y, rim }),
    lift: () => (push = { x: 0, y: 0, rim: false }),
    press: (id: ActionId, device?: Device) => edge(id, true, device),
    release: (id: ActionId, device?: Device) => edge(id, false, device),
    /** So many seconds go by, with pictures and steps as on a screen of this rate. */
    wait(seconds: number, body = floor) {
      const tilts = me.tilts || stride.looks
      for (let t = 0; t < seconds - 1e-9; t += 1 / rate) {
        const { stick, by } = stride.view(1 / rate, push, tilts, calm)
        me.right += ((stick.x * TURN) / rate + by.x) * (180 / Math.PI)
        me.up += ((stick.y * TILT) / rate + by.y) * (180 / Math.PI)
      }
      for (let t = 0; t < seconds - 1e-9; t += STEP) {
        const { walk, runs } = stride.step(push, body, tilts)
        Object.assign(me, { walk, runs, gone: me.gone + walk * (runs ? 9 : 5) * STEP })
      }
      return me
    },
    tap(id: ActionId, seconds = 0.1, device?: Device) {
      edge(id, true, device)
      if (seconds) this.wait(seconds)
      edge(id, false, device)
    },
  }
}

describe('one stick', () => {
  it('walks straight ahead, although no thumb goes straight up', () => {
    for (const x of [-0.15, 0, 0.15]) {
      const p = person()
      p.push(x, 0.85)
      expect(p.wait(1)).toMatchObject({ right: 0, walk: 1, runs: false })
      expect(p.me.gone).toBeCloseTo(5)
    }
  })

  it('turns on the spot to the side, although no thumb goes straight there either', () => {
    for (const y of [-0.3, 0, 0.3]) {
      const p = person()
      p.push(0.95, y)
      p.wait(1)
      // As fast as somebody can still hit a door with a slow thumb: 126 degrees in a second.
      expect(p.me.right).toBeGreaterThan(110)
      expect(p.me.right).toBeLessThan(127)
      expect(p.me.gone).toBe(0)
    }
  })

  it('does both in between, and slower the more it turns', () => {
    const walks = [0, 0.3, 0.5, 0.7].map(x => {
      const p = person()
      p.push(x, Math.sqrt(1 - x * x), false)
      return p.wait(0.1).walk
    })
    expect(walks[0]).toBe(1)
    expect(walks).toEqual(walks.toSorted((a, b) => b - a))
    expect(walks[3]).toBeGreaterThan(0.4)
  })

  it('needs no long way: two thirds are the full pace, and less is slower', () => {
    const pace = (y: number) => {
      const p = person()
      p.push(0, y)
      return p.wait(0.1).walk
    }
    expect([pace(0.1), pace(0.67), pace(1)]).toEqual([0, 1, 1])
    expect(pace(0.4)).toBeGreaterThan(0.3)
    expect(pace(0.4)).toBeLessThan(0.7)
    expect(pace(-0.67)).toBe(-1)
  })

  it('runs at its rim, but not round a corner, and does not change its mind all the time', () => {
    const p = person()
    p.push(0, 1)
    expect(p.wait(0.1).runs).toBe(true)
    p.push(0.75, 0.66)
    expect(p.wait(0.1).runs).toBe(false)
    // A thumb that trembles round one value gets one answer.
    const answers = new Set<boolean>()
    for (let i = 0; i < 30; i++) {
      const x = i % 2 ? 0.34 : 0.38
      p.push(x, Math.sqrt(1 - x * x))
      answers.add(p.wait(STEP).runs)
    }
    expect([...answers]).toEqual([false])
  })

  it('tilts the view and does not walk while Look or Aim is on', () => {
    const p = person()
    p.me.tilts = true
    p.push(0, 0.9)
    p.wait(0.5)
    expect(p.me.up).toBeGreaterThan(20)
    expect([p.me.gone, p.me.right]).toEqual([0, 0])
    p.push(0, -0.9)
    p.wait(0.5)
    expect(p.me.up).toBeCloseTo(0)
  })
})

describe('Go', () => {
  it('walks on without the thumb, and stops with a second press', () => {
    const p = person()
    p.stride.flip()
    expect(p.wait(1).gone).toBeCloseTo(5)
    p.stride.flip()
    p.wait(1)
    expect(p.me.gone).toBeCloseTo(5)
  })

  it('leaves the stick for turning, and for looking up and down', () => {
    const p = person()
    p.stride.flip()
    p.push(0.6, 0)
    expect(p.wait(0.5).right).toBeGreaterThan(20)
    expect(p.me.gone).toBeGreaterThan(1.5)
    p.stride.looks = true
    p.push(0, 0.8)
    expect(p.wait(0.5).up).toBeGreaterThan(20)
    expect(p.me.walk).toBe(1)
  })

  it('goes on at the pace that you have just had', () => {
    const p = person()
    p.push(0, 1)
    p.wait(1)
    p.lift()
    p.wait(1)
    p.stride.flip()
    expect(p.wait(0.1).runs).toBe(true)
    p.stride.flip()
    p.stride.flip()
    // You have stopped since, so this is a new beginning.
    expect(p.wait(0.1)).toMatchObject({ runs: false, walk: 1 })
  })

  it('runs from the rim on, also after the thumb is lifted', () => {
    const p = person()
    p.stride.flip()
    expect(p.wait(0.1).runs).toBe(false)
    p.push(0, 1)
    p.wait(0.1)
    p.lift()
    expect(p.wait(1).runs).toBe(true)
  })

  it('does not run or stop because a thumb goes all the way to the side, and a little up or down with it', () => {
    const p = person()
    p.stride.flip()
    for (const [x, y] of [
      [-0.9, -0.4],
      [0.85, 0.5],
      [-1, 0],
    ]) {
      p.push(x!, y!, true)
      p.wait(0.3)
      expect(p.stride.going).toBe(2)
    }
    p.lift()
    expect(p.wait(0.1)).toMatchObject({ walk: 1, runs: false })
  })

  it('ends when the stick is pulled back, and that pull walks nobody backwards', () => {
    const p = person()
    p.stride.flip()
    p.push(0, -0.4)
    expect(p.wait(0.2).walk).toBe(1)
    p.push(0, -0.9)
    expect(p.wait(1).walk).toBe(0)
    expect(p.stride.going).toBe(0)
    p.lift()
    expect(p.wait(1).walk).toBe(0)
    p.push(0, -0.9)
    expect(p.wait(0.1).walk).toBe(-1)
  })
})

describe('a jump', () => {
  /** Lets go of the stick, presses Jump some time later, and is in the air for a while. */
  const jump = (after: number, push: [number, number] = [0, 1], device: Device = 'touch') => {
    const p = person()
    p.push(...push)
    p.wait(1)
    p.lift()
    p.wait(after)
    p.press('jump', device)
    p.release('jump', device)
    p.wait(0.05)
    p.me.gone = 0
    p.wait(0.7, air)
    const { gone, runs } = p.me
    p.wait(1)
    return { gone, runs, after: p.me.walk }
  }

  it('goes the way that you went until a moment ago, because the thumb cannot be on both', () => {
    for (const after of [0.1, 1, 1.8]) {
      const { gone, runs, after: then } = jump(after)
      expect(gone).toBeGreaterThan(6)
      expect(runs).toBe(true)
      expect(then).toBe(0)
    }
    expect(jump(0.5, [0, 0.8]).gone).toBeCloseTo(3.5)
  })

  it('goes straight up when you have stood for longer, or have only turned', () => {
    expect(jump(2.5).gone).toBe(0)
    expect(jump(0.5, [0.95, 0]).gone).toBe(0)
  })

  it('is as far with a gamepad, whose stick springs back through every pace', () => {
    const p = person()
    p.push(0, 1)
    p.wait(0.5)
    for (const y of [0.9, 0.7, 0.5, 0.3, 0.15, 0.13, 0]) {
      p.push(0, y)
      p.wait(STEP)
    }
    p.press('jump', 'pad')
    expect(p.wait(0.3, air)).toMatchObject({ walk: 1, runs: true })
  })

  it('takes nobody along who does not leave the ground, or who swims', () => {
    const p = person()
    p.push(0, 0.8)
    p.wait(0.5)
    p.lift()
    p.wait(0.2)
    p.press('jump')
    p.wait(0.4)
    expect(p.wait(0.3).walk).toBe(0)
    p.push(0, 0.8)
    p.wait(0.5)
    p.lift()
    p.wait(0.2)
    p.press('jump')
    expect(p.wait(0.3, water).walk).toBe(0)
  })

  it('is what you do with keys as well, but those can be held together', () => {
    expect(jump(0.5, [0, 1], 'keys').gone).toBe(0)
  })
})

describe('arrows', () => {
  it('go one pace faster with each press, and stop at once', () => {
    const p = person()
    p.tap('forward')
    expect(p.wait(0.5)).toMatchObject({ walk: 0.6, runs: false })
    p.tap('forward')
    expect(p.wait(0.5)).toMatchObject({ walk: 1, runs: false })
    p.tap('forward')
    expect(p.wait(0.5)).toMatchObject({ walk: 1, runs: true })
    p.tap('forward')
    expect(p.wait(0.5)).toMatchObject({ walk: 1, runs: true })
    p.tap('forward')
    expect(p.wait(0.5)).toMatchObject({ walk: 1, runs: true })
    p.press('back')
    expect(p.wait(1).walk).toBe(0)
    p.release('back')
    expect(p.wait(1).walk).toBe(0)
  })

  it('go a step back from a standstill, and on for as long as it is held', () => {
    const p = person()
    p.tap('back', 0)
    p.wait(1)
    const least = p.me.gone
    expect(least).toBeCloseTo(-1.25)
    p.press('back')
    p.wait(1)
    p.release('back')
    p.wait(1)
    expect(p.me.gone - least).toBeCloseTo(-5)
    p.tap('back', 0)
    p.tap('forward', 0)
    expect(p.wait(0.1).walk).toBeGreaterThan(0)
  })

  it.each([30, 60, 120])('turn by 15 degrees with each press, however short it is, at %d pictures a second', rate => {
    for (const seconds of [0, 0.05, 0.2]) {
      const p = person({ rate })
      p.tap('turnRight', seconds)
      expect(p.wait(0.5).right).toBeCloseTo(15)
      p.tap('turnLeft', seconds)
      p.tap('turnLeft', seconds)
      p.tap('turnLeft', seconds)
      expect(p.wait(1).right).toBeCloseTo(-30)
    }
  })

  it('turn on when they are held, slowly at first and then at the pace of the stick, and stop at once', () => {
    const p = person()
    p.press('turnRight')
    // Whoever needs half a second to let go has hardly turned any farther.
    expect(p.wait(0.5).right).toBeLessThan(15 + 10)
    p.wait(0.5)
    const { right } = p.me
    expect(right).toBeGreaterThan(15 + 40)
    expect(right).toBeLessThan(15 + 60)
    p.wait(1)
    p.release('turnRight')
    const turned = p.me.right
    expect(turned - right).toBeCloseTo(126, -0.5)
    expect(p.wait(1).right).toBeCloseTo(turned)
  })

  it('turn by much less with each press while somebody aims, or they would hit nothing', () => {
    const p = person()
    p.stride.aims = true
    p.tap('turnRight', 0.1)
    p.tap('lookUp', 0.1)
    expect(p.wait(0.5)).toMatchObject({ right: expect.closeTo(2.5), up: expect.closeTo(1.67) })
    // Half a turn from the list is still half a turn.
    p.stride.owes(Math.PI)
    expect(p.wait(1).right).toBeCloseTo(182.5)
  })

  it('look up and down by 10 degrees with each press', () => {
    const p = person()
    p.tap('lookUp', 0.1)
    p.tap('lookUp', 0.1)
    p.tap('lookDown', 0)
    expect(p.wait(1).up).toBeCloseTo(10)
    p.press('lookDown')
    expect(p.wait(1).up).toBeLessThan(-30)
  })

  it('turn at once for people who get sick when the view glides', () => {
    const p = person({ calm: true })
    p.tap('turnRight', STEP)
    expect(p.me.right).toBeCloseTo(15)
  })

  it('mean nothing on a keyboard, where the keys do it themselves', () => {
    const p = person()
    for (const id of ['forward', 'turnRight', 'lookUp'] as const) p.press(id, 'keys')
    expect(p.wait(1)).toMatchObject({ walk: 0, right: 0, up: 0 })
  })
})

it('turns round in less than a second', () => {
  const p = person()
  p.stride.owes(Math.PI)
  p.wait(0.3)
  expect(p.me.right).toBeGreaterThan(90)
  expect(p.wait(0.7).right).toBeCloseTo(180)
})

it('does nothing by itself any more after everything was let go of', () => {
  const p = person()
  p.push(0, 1)
  p.wait(0.5)
  p.lift()
  p.stride.flip()
  p.stride.looks = true
  p.press('turnRight')
  p.press('jump')
  p.stride.clear()
  p.press('jump')
  p.me.gone = 0
  expect(p.wait(1)).toMatchObject({ walk: 0, right: 0, gone: 0 })
  expect(p.stride.looks).toBe(false)
  p.press('back')
  p.stride.clear()
  expect(p.wait(0.1).walk).toBe(0)
})
