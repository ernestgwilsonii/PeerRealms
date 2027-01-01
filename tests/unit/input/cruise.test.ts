import { describe, expect, it } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import { Cruise } from '../../../web/src/input/cruise.ts'
import { Drive } from '../../../web/src/input/drive.ts'
import type { Device } from '../../../web/src/input/intents.ts'

const STEP = 1 / 60

/** A car on a level road, which does what crates/core/src/car.rs would do. */
function car({ speed = 0, keeps = true, calm = 9 } = {}) {
  const cruise = new Cruise()
  const drive = new Drive()
  let push = { x: 0, y: 0 }
  const aid = { steer: 0, most: Number.POSITIVE_INFINITY, room: Number.POSITIVE_INFINITY, stays: false, yields: false }
  const now = { speed, heading: 0, went: 0, steer: 0, brake: 0, handbrake: false, boost: false }
  const edge = (id: ActionId, down: boolean, device: Device = 'touch') =>
    cruise.edge({ id, down, device, source: 'finger 1' })
  /** What the engine and the brakes do to its speed, in metres per second and second. */
  const force = (v: number, gas: number, boost: boolean, handbrake: boolean) => {
    const slower = (by: number) => -Math.sign(v) * Math.min(Math.abs(v) / STEP, by)
    const grip = handbrake ? slower(7) : 0
    if (gas > 0.05) return grip + gas * 13 * (1 - v / (boost ? 34 : 24))
    if (gas < -0.05) return grip + (v > 0.5 ? Math.max(-v / STEP, gas * 22) : gas * 8 * (1 + v / 8))
    return grip || slower(Math.abs(v) * 0.5 + 2.5)
  }
  return {
    cruise,
    drive,
    now,
    aid,
    push: (x: number, y: number) => (push = { x, y }),
    lift: () => (push = { x: 0, y: 0 }),
    press: (id: ActionId, device?: Device) => edge(id, true, device),
    release: (id: ActionId, device?: Device) => edge(id, false, device),
    /** Drives on for so many seconds, and says how fast it is then. */
    wait(seconds: number) {
      for (let t = 0; t < seconds - 1e-9; t += STEP) {
        const { brake, handbrake, heading } = now
        const at = { x: 0, z: now.went, speed: now.speed, heading }
        const pedals = cruise.step({ ...at, push, brake, handbrake, keeps, calm, aid })
        const { x, z, handbrake: holds, boost } = drive.step(pedals)
        now.steer = x
        now.boost = boost
        now.speed += force(now.speed, -z, boost, holds) * STEP
        now.went += now.speed * STEP
        aid.room -= Math.abs(now.speed) * STEP
        const fast = Math.abs(now.speed)
        now.heading -= x * Math.sign(now.speed) * Math.min(fast / 5, 1) * (2.3 / (1 + fast / 16)) * STEP
      }
      return now.speed
    },
    tap(id: ActionId, device?: Device) {
      edge(id, true, device)
      this.wait(0.1)
      edge(id, false, device)
    },
  }
}
const about = (v: number) => expect.closeTo(v, 0)

describe('a car with one stick', () => {
  it('goes on as fast as it is when the thumb is lifted, so that the thumb only has to steer', () => {
    const c = car()
    c.push(0, 0.95)
    const speed = c.wait(1.5)
    expect(speed).toBeGreaterThan(10)
    c.lift()
    expect(c.wait(10)).toBeCloseTo(speed, 0)
    c.push(0.3, 0.05)
    expect(c.wait(3)).toBeCloseTo(speed, 0)
    expect(c.now.steer).toBeGreaterThan(0.3)
    expect(c.cruise.rolls && c.cruise.pulls).toBe(true)
  })

  it('gets no faster than a calm pace with a light push, and as fast as it can with a full one', () => {
    const top = (y: number) => {
      const c = car()
      c.push(0, y)
      return c.wait(20)
    }
    expect([top(0.4), top(0.7)]).toEqual([about(9), about(9)])
    expect(top(0.85)).toBeCloseTo(16.5, 0)
    expect(top(1)).toBeGreaterThan(22)
  })

  it('does not take speed away from whoever has more', () => {
    const c = car()
    c.push(0, 1)
    const speed = c.wait(3)
    c.push(0, 0.5)
    expect(c.wait(3)).toBeCloseTo(speed, 0)
  })

  it('steers, and no thumb that strays a little up or down on the way changes the speed', () => {
    for (const y of [-0.5, -0.2, 0, 0.2, 0.5]) {
      const c = car()
      c.cruise.flip()
      c.wait(6)
      c.push(0.8, y)
      c.wait(0.1)
      expect(c.now.steer).toBeGreaterThan(0.9)
      expect(c.now.brake).toBe(0)
      expect(c.wait(0.8)).toBeGreaterThan(5.5)
      c.lift()
      expect(c.wait(3)).toEqual(about(9))
    }
  })

  it('brakes only for a pull that somebody means, and not for a thumb that trembles', () => {
    const c = car()
    c.cruise.flip()
    const speed = c.wait(6)
    for (let i = 0; i < 40; i++) {
      c.push(i % 3 ? 0.1 : -0.1, i % 2 ? -0.38 : 0.1)
      c.wait(0.1)
    }
    c.lift()
    expect(c.wait(1)).toBeCloseTo(speed, 0)
    c.push(0, -1)
    expect(c.wait(1)).toBeCloseTo(0)
  })

  it('slows down for a bend, and gets as fast as before after it', () => {
    const c = car()
    c.push(0, 1)
    c.wait(2)
    c.lift()
    const speed = c.wait(1)
    expect(speed).toBeGreaterThan(14)
    c.push(1, 0)
    expect(c.wait(1)).toBeLessThan(8)
    // Nobody drives a whole circle any faster.
    c.wait(1.5)
    expect(c.now.speed).toEqual(about(5))
    c.push(0.35, 0)
    expect(c.wait(4)).toBeCloseTo(speed, 0)
  })

  it('brakes while it is pulled, and keeps what is left', () => {
    const c = car()
    c.push(0, 1)
    const fast = c.wait(3)
    c.push(0, -0.8)
    const slower = c.wait(0.5)
    expect(slower).toBeLessThan(fast - 4)
    c.lift()
    expect(c.wait(5)).toBeCloseTo(slower, 0)
    c.push(0, -0.9)
    expect(c.wait(3)).toBeCloseTo(0)
    c.lift()
    expect(c.wait(3)).toBeCloseTo(0)
    expect(c.cruise.rolls || c.cruise.pulls).toBe(false)
  })

  it('stands when somebody only touches the stick, or lets go of it while the car crawls', () => {
    const c = car()
    c.push(0, 0.3)
    c.wait(0.5)
    expect(c.now.speed).toBeGreaterThan(0)
    c.lift()
    expect(c.wait(2)).toBeCloseTo(0)
  })

  it('goes slowly backwards after a fresh pull at a standstill, and stops when the thumb is lifted', () => {
    const c = car({ speed: 6 })
    c.push(0, -0.9)
    expect(c.wait(3)).toBeCloseTo(0)
    c.lift()
    c.wait(0.1)
    c.push(0, -1)
    expect(c.wait(3)).toBeCloseTo(-4, 0)
    c.lift()
    expect(c.wait(0.5)).toBeCloseTo(0)
    expect(c.wait(1)).toBeCloseTo(0)
  })

  it('goes forwards again with a push, without having to wait until the car stands', () => {
    const c = car()
    c.push(0, -1)
    expect(c.wait(2)).toBeLessThan(-3)
    c.push(0, 0.9)
    expect(c.wait(2)).toBeGreaterThan(5)
  })

  it('rolls out without the thumb for whoever wants that, but Go goes on', () => {
    const c = car({ keeps: false })
    c.push(0, 1)
    expect(c.wait(2)).toBeGreaterThan(10)
    c.lift()
    expect(c.wait(4)).toBeCloseTo(0)
    c.cruise.flip()
    expect(c.wait(6)).toBeCloseTo(9, 0)
    c.push(0, 0.5)
    c.wait(1)
    c.lift()
    expect(c.wait(3)).toBeCloseTo(9, 0)
    // A pull makes that slower, and does not end it.
    c.push(0, -0.7)
    const slower = c.wait(0.3)
    expect(slower).toBeLessThan(7.5)
    c.lift()
    expect(c.wait(3)).toBeCloseTo(slower, 0)
  })
})

describe('Go, Stop and Back', () => {
  it('set off gently, and get to a calm pace', () => {
    const c = car()
    expect(c.cruise.rolls).toBe(false)
    c.cruise.flip()
    expect(c.cruise.rolls).toBe(true)
    expect(c.wait(1)).toBeGreaterThan(2.5)
    expect(c.now.speed).toBeLessThan(5.5)
    expect(c.wait(5)).toBeCloseTo(9, 0)
    expect(c.wait(10)).toBeCloseTo(9, 0)
  })

  it('stop at once, from any speed, and stay there', () => {
    const c = car()
    c.push(0, 1)
    c.wait(6)
    c.lift()
    c.cruise.flip()
    expect(c.wait(1.2)).toBeCloseTo(0)
    expect(c.wait(3)).toBeCloseTo(0)
    expect(c.cruise.rolls).toBe(false)
  })

  it('go back slowly until somebody stops it, or wants to go ahead', () => {
    const c = car()
    c.cruise.back()
    expect(c.wait(3)).toBeCloseTo(-2, 0)
    expect(c.wait(3)).toBeCloseTo(-2, 0)
    c.cruise.flip()
    expect(c.wait(0.5)).toBeCloseTo(0)
    c.cruise.back()
    c.wait(2)
    c.push(0, 0.8)
    c.wait(2)
    c.lift()
    expect(c.wait(1)).toBeGreaterThan(5)
  })

  it('leave the wheel to the thumb, also in a bend', () => {
    const c = car()
    c.cruise.flip()
    c.wait(6)
    c.push(1, 0)
    c.wait(1)
    expect(c.now.steer).toBe(1)
  })
})

describe('Boost', () => {
  it('is on until it is pressed again, and leaves the speed as it was before', () => {
    const c = car()
    c.cruise.flip()
    c.wait(6)
    c.tap('boost')
    expect(c.wait(8)).toBeGreaterThan(24)
    expect(c.now.boost).toBe(true)
    c.tap('boost')
    expect(c.wait(8)).toBeCloseTo(9, 0)
    expect(c.now.boost).toBe(false)
  })

  it('sets off from a standstill, and slows down for a bend like everything else', () => {
    const c = car()
    c.tap('boost', 'pad')
    expect(c.wait(4)).toBeGreaterThan(15)
    c.push(1, 0)
    expect(c.wait(5)).toBeLessThan(8)
  })

  it('ends when somebody brakes or stops', () => {
    const c = car()
    c.tap('boost')
    c.wait(3)
    c.push(0, -0.5)
    c.wait(0.1)
    expect(c.cruise.boosts).toBe(false)
    c.tap('boost')
    c.cruise.stop()
    expect(c.cruise.boosts).toBe(false)
  })

  it('is a key that is held on a keyboard, which does that itself', () => {
    const c = car()
    c.press('boost', 'keys')
    expect(c.cruise.boosts).toBe(false)
  })
})

describe('somebody who wants to get out', () => {
  it('has the car stop first', () => {
    const c = car()
    c.cruise.flip()
    c.wait(6)
    c.cruise.leave()
    expect(c.wait(1)).toBeCloseTo(0)
    expect(c.cruise.leaves).toBe(true)
  })

  it('can change their mind: by pressing it again, or by driving on', () => {
    const c = car()
    c.push(0, 1)
    c.wait(2)
    c.lift()
    for (const change of [
      () => c.cruise.leave(),
      () => c.cruise.flip(),
      () => c.tap('boost'),
      () => {
        c.push(0, 0.8)
        c.wait(0.1)
        c.lift()
      },
    ]) {
      c.cruise.leave()
      expect(c.cruise.leaves).toBe(true)
      change()
      expect(c.cruise.leaves).toBe(false)
      c.cruise.stop()
      c.wait(2)
    }
  })
})

describe('the handbrake', () => {
  it('goes on round the bend from which the thumb has just come, and afterwards the car takes up its speed again', () => {
    const c = car()
    c.push(0, 1)
    c.wait(3)
    c.push(-0.8, 0.1)
    c.wait(0.3)
    // The stick springs back on its way to the middle.
    for (const x of [-0.6, -0.3, -0.1, 0]) {
      c.push(x, 0)
      c.wait(STEP)
    }
    c.wait(0.2)
    c.now.handbrake = true
    const before = c.now.speed
    c.wait(0.5)
    expect(c.now.steer).toBeLessThan(-0.9)
    c.now.handbrake = false
    expect(c.wait(STEP)).toBeLessThan(before - 2)
    expect(c.now.steer).toBe(0)
    expect(c.wait(4)).toBeGreaterThan(before - 1)
  })

  it('goes straight on when nobody has steered for a while', () => {
    const c = car()
    c.push(0.8, 0)
    c.cruise.flip()
    c.wait(1)
    c.lift()
    c.wait(1)
    c.now.handbrake = true
    c.wait(0.2)
    expect(c.now.steer).toBe(0)
  })

  it('holds a car that it has stopped', () => {
    const c = car()
    c.cruise.flip()
    c.wait(4)
    c.now.handbrake = true
    expect(c.wait(3)).toBeCloseTo(0)
    c.now.handbrake = false
    expect(c.wait(3)).toBeCloseTo(0)
  })
})

describe('a brake on a gamepad', () => {
  it('stops the car and holds it, and drives it backwards when it is pressed once more, as for two hands', () => {
    const c = car()
    c.cruise.flip()
    c.wait(4)
    c.now.brake = 1
    expect(c.wait(4)).toBeCloseTo(0)
    c.now.brake = 0
    expect(c.wait(0.5)).toBeCloseTo(0)
    c.now.brake = 1
    expect(c.wait(2)).toBeLessThan(-2)
    c.now.brake = 0
    expect(c.wait(4)).toBeCloseTo(0)
  })

  it('stops a car that drives backwards by itself, too', () => {
    const c = car()
    c.cruise.back()
    expect(c.wait(2)).toBeLessThan(-1)
    c.now.brake = 1
    expect(c.wait(2)).toBeCloseTo(0)
    c.now.brake = 0
    expect(c.wait(2)).toBeCloseTo(0)
  })

  it('leaves the speed that is left', () => {
    const c = car()
    c.push(0, 1)
    c.wait(4)
    c.lift()
    c.now.brake = 0.5
    const slower = c.wait(0.5)
    c.now.brake = 0
    expect(slower).toBeGreaterThan(5)
    expect(c.wait(3)).toBeCloseTo(slower, 0)
  })
})

describe('arrows', () => {
  it('drive one pace faster with each press', () => {
    const c = car()
    const speeds = Array.from({ length: 5 }, () => {
      c.tap('gas')
      return c.wait(12)
    })
    expect(speeds.slice(0, 3)).toEqual([about(9), about(14), about(19)])
    expect(speeds[3]).toBeGreaterThan(22)
    expect(speeds[4]).toBeGreaterThan(22)
  })

  it('add up when they are pressed one after the other, before the car is that fast', () => {
    const c = car()
    c.tap('gas')
    c.tap('gas')
    expect(c.wait(12)).toBeCloseTo(14, 0)
  })

  it('stop the car with the lower one, and go back with a second press, until the next', () => {
    const c = car()
    c.tap('gas')
    c.wait(6)
    c.press('brake')
    expect(c.wait(3)).toBeCloseTo(0)
    c.release('brake')
    c.tap('brake')
    expect(c.wait(3)).toBeCloseTo(-2, 0)
    c.tap('brake')
    expect(c.wait(1)).toBeCloseTo(0)
    c.tap('brake')
    c.wait(1)
    c.tap('gas')
    expect(c.wait(6)).toBeCloseTo(9, 0)
  })

  it('steer for as long as they are held, and for a moment at least', () => {
    const c = car()
    c.tap('gas')
    c.wait(4)
    c.press('steerLeft')
    c.wait(0.5)
    expect(c.now.steer).toBe(-1)
    c.release('steerLeft')
    c.wait(0.2)
    expect(c.now.steer).toBe(0)
    // A click of a switch or a screen reader is over before the next step.
    c.press('steerRight')
    c.release('steerRight')
    const steps = Array.from({ length: 30 }, () => {
      c.wait(STEP)
      return c.now.steer
    })
    expect(steps.filter(v => v === 1).length).toBe(8)
    expect(steps.at(-1)).toBe(0)
  })

  it('go over from one side to the other at once, and the last one counts', () => {
    const c = car()
    c.press('steerLeft')
    c.wait(0.2)
    c.press('steerRight')
    c.wait(STEP)
    expect(c.now.steer).toBe(1)
    c.release('steerLeft')
    c.wait(0.3)
    expect(c.now.steer).toBe(1)
  })

  it('mean nothing on a keyboard, where keys are pedals', () => {
    const c = car()
    for (const id of ['gas', 'steerLeft'] as const) c.press(id, 'keys')
    expect(c.wait(1)).toBe(0)
    expect(c.now.steer).toBe(0)
  })
})

it('does nothing by itself any more after everything was let go of', () => {
  const c = car()
  c.tap('gas')
  c.tap('boost')
  c.wait(2)
  c.press('steerLeft')
  c.cruise.leave()
  c.cruise.flip()
  c.cruise.clear()
  const { keep, boosts, leaves } = c.cruise
  expect({ keep, boosts, leaves }).toEqual({ keep: 0, boosts: false, leaves: false })
  c.wait(STEP)
  expect(c.now.steer).toBe(0)
  expect(c.wait(5)).toBeCloseTo(0)
  c.now.handbrake = true
  c.wait(STEP)
  expect(c.now.steer).toBe(0)
})

describe('half a turn', () => {
  it('fits into a street, and the car drives on the other way', () => {
    const c = car()
    c.cruise.round()
    c.wait(1)
    expect(c.now.steer).toBe(-1)
    c.wait(2)
    expect(c.now.steer).toBe(0)
    expect(Math.abs(c.now.heading - Math.PI)).toBeLessThan(0.35)
    expect(c.wait(4)).toEqual(about(9))
  })

  it('goes on as fast as before, and is no faster than a circle allows', () => {
    const c = car()
    c.push(0, 1)
    c.wait(4)
    c.lift()
    const before = c.wait(1)
    c.cruise.round()
    c.wait(2)
    expect(c.now.steer).toBe(-1)
    expect(c.now.speed).toBeLessThan(5.6)
    expect(c.wait(8)).toBeGreaterThan(before - 1)
  })

  it('goes on backwards and ahead again where there is too little room, and its nose turns on the same way', () => {
    const c = car()
    c.cruise.round()
    c.wait(1)
    const { heading } = c.now
    c.cruise.shunt()
    c.wait(1.2)
    expect([c.now.speed < -0.5, c.now.steer]).toEqual([true, 1])
    expect(c.now.heading).toBeGreaterThan(heading + 0.2)
    c.cruise.shunt()
    c.wait(3)
    expect([c.cruise.turns, c.cruise.keep]).toEqual([false, 9])
    expect(Math.abs(c.now.heading - Math.PI)).toBeLessThan(0.35)
  })

  it('goes ahead when it is done, also when that is on its way back', () => {
    const c = car()
    c.cruise.round(-1, 1.6)
    c.wait(0.8)
    c.cruise.shunt()
    c.wait(0.5)
    expect([c.cruise.turns, c.now.speed < 0]).toEqual([true, true])
    c.wait(5)
    expect([c.cruise.turns, c.now.steer]).toEqual([false, 0])
    expect(c.now.speed).toEqual(about(9))
  })

  it.each(['gas', 'boost'] as const)('goes on also when somebody wants the car to be faster, by %s', id => {
    const c = car()
    c.cruise.round()
    c.wait(1.4)
    c.press(id)
    c.wait(3)
    expect(Math.abs(c.now.heading - Math.PI)).toBeLessThan(0.35)
    expect(c.wait(5)).toBeGreaterThan(10)
  })

  it.each([-1, 1] as const)('goes on when somebody steers to the side to which the car turns anyway: %d', way => {
    const c = car()
    c.cruise.round(way)
    c.wait(1)
    c.push(way * 0.8, 0)
    c.wait(0.3)
    expect([c.cruise.turns, c.now.steer]).toEqual([true, way])
    c.lift()
    c.wait(3)
    expect(Math.abs(Math.abs(c.now.heading) - Math.PI)).toBeLessThan(0.35)
  })

  it.each(['gas', 'boost', 'push'] as const)('goes on ahead when somebody wants that while it goes back: %s', how => {
    const c = car()
    c.cruise.round()
    c.wait(1)
    c.cruise.shunt()
    c.wait(1)
    expect([c.cruise.backs, c.cruise.turns]).toEqual([true, true])
    if (how === 'push') c.push(0, 0.7)
    else c.press(how)
    c.wait(0.2)
    c.lift()
    expect([c.cruise.keep > 0, c.cruise.turns]).toEqual([true, true])
    c.wait(4)
    expect([c.now.speed > 5, Math.abs(c.now.heading - Math.PI) < 0.35]).toEqual([true, true])
  })

  it.each([
    ['steers to the other side', 0.6, 0],
    ['brakes', 0, -0.6],
  ])('ends when somebody %s', (_, x, y) => {
    const c = car()
    c.cruise.round()
    c.wait(1)
    c.push(x, y)
    c.wait(0.1)
    c.lift()
    c.wait(0.1)
    expect([c.cruise.turns, c.now.steer]).toEqual([false, 0])
  })

  it.each<[string, (c: ReturnType<typeof car>) => void]>([
    ['Stop', c => c.cruise.stop()],
    ['a list', c => c.cruise.clear()],
    [
      'the handbrake',
      c => {
        c.now.handbrake = true
        c.wait(1)
        c.now.handbrake = false
      },
    ],
  ])('is only interrupted by %s, and then goes on with Go', (_, stops) => {
    const c = car()
    c.cruise.round()
    c.wait(1.2)
    stops(c)
    expect(c.wait(2.5)).toBeLessThan(0.1)
    const { heading } = c.now
    expect(c.wait(2)).toBeLessThan(0.1)
    expect([c.cruise.turns, c.now.heading]).toEqual([true, heading])
    c.cruise.flip()
    c.wait(5)
    expect(Math.abs(c.now.heading - Math.PI)).toBeLessThan(0.35)
    expect(c.now.speed).toBeGreaterThan(5)
  })

  it('ends as soon as somebody drives back themselves', () => {
    const c = car()
    c.cruise.round()
    c.wait(1.2)
    c.cruise.stop()
    c.wait(1)
    c.press('brake')
    c.wait(1)
    expect([c.cruise.turns, c.now.speed < 0]).toEqual([false, true])
  })
})

describe('Go after a list', () => {
  it('means to go on also where the car was driving when it opened', () => {
    const c = car()
    c.cruise.flip()
    c.wait(3)
    c.cruise.clear()
    expect([c.cruise.keep, c.cruise.rolls]).toEqual([0, false])
    c.cruise.flip()
    expect(c.cruise.keep).toBe(9)
  })
})

describe('somebody who helps', () => {
  it('turns the wheel, and does nothing any more when the driver leads', () => {
    const c = car()
    c.cruise.flip()
    c.wait(3)
    c.aid.steer = 0.5
    c.wait(STEP)
    expect(c.now.steer).toBe(0.5)
    c.push(-0.4, 0)
    c.wait(STEP)
    const led = c.now.steer
    c.aid.steer = 0
    c.wait(STEP)
    expect(c.now.steer).toBe(led)
  })

  it('adds to a little steering, and never takes any of that away', () => {
    const c = car()
    c.cruise.flip()
    c.push(0.12, 0)
    c.wait(1)
    const own = c.now.steer
    expect(own).toBeGreaterThan(0.1)
    c.aid.steer = 0.4
    c.wait(STEP)
    expect(c.now.steer).toBeGreaterThan(own + 0.1)
  })

  it('stops the car before something in the way, from any speed, and lets it go on by itself', () => {
    for (const fast of [9, 16, 24]) {
      const c = car({ speed: fast })
      c.cruise.keep = fast
      c.wait(0.1)
      c.aid.room = 45
      expect(c.wait(8)).toBeLessThan(0.5)
      expect(c.aid.room).toBeGreaterThan(0.6)
      expect(c.aid.room).toBeLessThan(2.5)
      expect(c.cruise.waits).toBeGreaterThan(60)
      expect(c.cruise.rolls).toBe(true)
      expect(c.cruise.pulls).toBe(false)
      c.aid.room = Number.POSITIVE_INFINITY
      expect(c.wait(12)).toBeGreaterThan(fast - 2)
      expect(c.cruise.waits).toBe(0)
    }
  })

  it('leaves as much room before that as the help wants, and whoever pushes creeps on', () => {
    const c = car({ speed: 9 })
    c.cruise.keep = 9
    Object.assign(c.aid, { room: 30, leaves: 3.5 })
    c.wait(8)
    expect(c.now.speed).toBeCloseTo(0, 1)
    expect(c.aid.room).toBeGreaterThan(3)
    expect(c.aid.room).toBeLessThan(4.8)
    c.push(0, 0.6)
    c.wait(6)
    expect(c.now.speed).toBeCloseTo(0, 1)
    expect(c.aid.room).toBeGreaterThan(0)
    expect(c.aid.room).toBeLessThan(0.5)
  })

  /** It has stopped by itself before something, and would like to go on. */
  function waiting() {
    const c = car()
    c.cruise.flip()
    c.wait(1)
    c.aid.room = 8
    c.wait(6)
    expect([c.cruise.waits > 60, c.cruise.rolls, Math.abs(c.now.speed) < 0.1]).toEqual([true, true, true])
    return c
  }
  /** What there is behind the car is another matter. */
  const behind = (c: ReturnType<typeof waiting>) => {
    c.wait(STEP)
    c.aid.room = Number.POSITIVE_INFINITY
    return c.wait(2)
  }

  it('drives back from it as soon as the stick is pulled', () => {
    const c = waiting()
    c.push(0, -1)
    expect(behind(c)).toBeLessThan(-2)
    c.lift()
    expect(c.wait(3)).toBeCloseTo(0)
  })

  it('stands still when the lower arrow is pressed, as it says, at a red light for example', () => {
    const c = waiting()
    expect(c.cruise.stuck).toBe(false)
    c.tap('brake')
    expect([behind(c), c.cruise.keep]).toEqual([expect.closeTo(0), 0])
    // From there the next press drives back, as always.
    c.tap('brake')
    expect(c.wait(2)).toBeLessThan(-1)
  })

  it('drives back with the lower arrow from what will not go away by itself', () => {
    const c = waiting()
    c.aid.stays = true
    c.wait(STEP)
    expect([c.cruise.halts, c.cruise.stuck]).toEqual([true, true])
    c.tap('brake')
    expect(behind(c)).toBeLessThan(-1)
    // And now it says Stop, because that is what it does.
    expect([c.cruise.stuck, c.cruise.halts, c.cruise.keep < 0]).toEqual([false, false, true])
  })

  it('takes what could go away for something that stays after longer than any red light', () => {
    const c = waiting()
    c.wait(13)
    expect(c.cruise.stuck).toBe(false)
    c.wait(7)
    expect([c.cruise.stuck, c.cruise.halts]).toEqual([true, false])
    c.aid.room = Number.POSITIVE_INFINITY
    c.wait(1)
    expect(c.cruise.stuck).toBe(false)
  })

  it('never takes those for that whom it only lets drive past, and the lower arrow still stops it there', () => {
    const c = waiting()
    Object.assign(c.aid, { stays: true, yields: true })
    c.wait(40)
    expect([c.cruise.stuck, c.cruise.halts]).toEqual([false, true])
    c.tap('brake')
    expect([behind(c), c.cruise.keep]).toEqual([expect.closeTo(0), 0])
  })

  it('begins anew for whoever goes on another way, and half a turn is over with that', () => {
    const c = waiting()
    c.aid.stays = true
    c.cruise.round()
    c.wait(2)
    expect([c.cruise.turns, c.cruise.stuck]).toEqual([true, true])
    c.cruise.goesOn()
    expect([c.cruise.turns, c.cruise.stuck, c.cruise.keep]).toEqual([false, false, 9])
  })

  it('is another matter as soon as somebody wants to go the other way', () => {
    const c = waiting()
    c.wait(3)
    expect(c.cruise.waits).toBeGreaterThan(200)
    c.cruise.back()
    expect([c.cruise.waits, c.cruise.halts]).toEqual([0, false])
    // Something is behind the car as well, so it waits there, and that begins anew: not in the first step, for which
    // somebody has still looked ahead.
    c.wait(1)
    expect([c.cruise.backs, c.cruise.waits]).toEqual([true, expect.closeTo(56, -1)])
  })

  it.each([
    ['pushes', 1, false],
    ['pulls', -1, true],
  ] as const)('makes the car wait also for whoever %s the stick, and only until they let go of it', (_, y, backs) => {
    const c = car({ keeps: false })
    c.aid.room = 0.2
    c.push(0, y)
    c.wait(2)
    expect([c.cruise.waits, c.cruise.backs]).toEqual([expect.closeTo(120, -1), backs])
    c.lift()
    c.wait(STEP)
    expect(c.cruise.waits).toBe(0)
  })

  it('stays there when somebody brakes, and drives back when they do so again', () => {
    const c = waiting()
    c.now.brake = 1
    expect([behind(c), c.cruise.rolls]).toEqual([expect.closeTo(0), false])
    c.now.brake = 0
    expect(c.wait(1)).toBeCloseTo(0)
    c.now.brake = 1
    expect(c.wait(2)).toBeLessThan(-2)
  })

  it('lets whoever pushes creep on, and stops them just before it', () => {
    const c = car()
    c.aid.room = 1
    c.push(0, 1)
    c.wait(0.3)
    expect(c.now.speed).toBeGreaterThan(0.3)
    expect(c.now.speed).toBeLessThan(1.4)
    c.wait(3)
    expect(c.aid.room).toBeLessThan(0.4)
    expect(c.aid.room).toBeGreaterThan(0)
  })

  it('says how fast to go, such as for a bend that is still to come', () => {
    const c = car()
    c.cruise.flip()
    c.wait(6)
    c.aid.most = 7
    expect(c.wait(2)).toEqual(about(7))
    expect(c.now.brake).toBe(0)
  })

  it('looks backwards as well', () => {
    const c = car()
    c.cruise.back()
    c.wait(1)
    expect(c.cruise.backs).toBe(true)
    c.aid.room = 1.2
    c.wait(1)
    expect(c.now.speed).toBeCloseTo(0, 0)
  })
})

it('sets off with a push that is hardly one, and does not take that for a wall', () => {
  const c = car()
  c.push(0, 0.14)
  expect(c.wait(1)).toBeGreaterThan(0.75)
  expect(c.wait(6)).toBeGreaterThan(3)
  expect(c.cruise.blocked).toBeUndefined()
})

describe('a wall that nobody has seen', () => {
  /** The simulation throws a car back from it again and again, so its speed says that it moves. */
  const jumps = [0, 0.43, 0.64, 0.86]
  /** For so many steps the car gets nowhere there. */
  const pushes = (c: ReturnType<typeof car>, steps: number, way = 1) => {
    const { went } = c.now
    for (let i = 0; i < steps; i++) {
      c.now.speed = way * jumps[i % jumps.length]
      c.wait(STEP)
      c.now.went = went
    }
  }

  it('makes the car give up, so that the buttons say how to get away from there', () => {
    const c = car()
    c.cruise.flip()
    pushes(c, 80)
    expect([c.cruise.keep > 0, c.cruise.blocked]).toEqual([true, undefined])
    pushes(c, 20)
    c.now.speed = 0
    c.wait(STEP)
    expect([c.cruise.keep, c.cruise.blocked, c.cruise.rolls]).toEqual([0, 'ahead', false])
  })

  it('is behind a car that backs up', () => {
    const c = car()
    c.cruise.back()
    pushes(c, 100, -1)
    expect([c.cruise.keep, c.cruise.blocked]).toEqual([0, 'behind'])
  })

  it.each<[string, (c: ReturnType<typeof car>) => void]>([
    ['drives on', c => c.cruise.go()],
    ['drives back', c => c.cruise.back()],
    ['wants to stand', c => c.cruise.stop()],
    ['has got away from there', c => (c.now.went += 0.4)],
    ['lets go of everything', c => c.cruise.clear()],
  ])('is forgotten when somebody %s', (_, does) => {
    const c = car()
    c.cruise.flip()
    pushes(c, 100)
    expect(c.cruise.blocked).toBe('ahead')
    does(c)
    c.wait(STEP)
    expect(c.cruise.blocked).toBeUndefined()
  })

  it('has to be there for a while without a break, for somebody who pushes again and again', () => {
    const c = car({ keeps: false })
    for (let i = 0; i < 4; i++) {
      c.push(0, 0.6)
      pushes(c, 60)
      c.lift()
      pushes(c, 5)
    }
    expect(c.cruise.blocked).toBeUndefined()
  })

  it('ends whatever goes on by itself: half a turn, and Boost', () => {
    const c = car()
    c.press('boost')
    c.cruise.round()
    pushes(c, 80)
    expect([c.cruise.turns, c.cruise.boosts]).toEqual([true, true])
    pushes(c, 20)
    expect([c.cruise.blocked, c.cruise.turns, c.cruise.boosts]).toEqual(['ahead', false, false])
  })

  it('is no reason to give up while the car creeps on', () => {
    const c = car()
    c.cruise.flip()
    for (let i = 0; i < 300; i++) {
      c.now.speed = 0.3
      c.wait(STEP)
    }
    expect([c.cruise.keep > 0, c.cruise.blocked]).toEqual([true, undefined])
  })

  it('is nothing that makes the car give up behind others who go on a little at a time', () => {
    const c = car()
    c.cruise.flip()
    c.aid.room = 6
    c.wait(4)
    for (let i = 0; i < 60; i++) {
      c.aid.room += 0.05 + (i % 5) / 10
      c.wait(0.5 + (i % 3) / 2)
    }
    expect([c.cruise.keep > 0, c.cruise.blocked, c.aid.room < 1.6]).toEqual([true, undefined, true])
  })

  it('makes it give up also where it seems to be there in every second step', () => {
    // On uneven ground the distance to what is ahead is not always the same.
    const c = car()
    c.cruise.flip()
    for (let i = 0; i < 300 && !c.cruise.blocked; i++) {
      c.aid.room = 1.1 + (i % 8 < 5 ? 0.25 : 0)
      pushes(c, 1)
    }
    expect([c.cruise.keep, c.cruise.blocked]).toEqual([0, 'ahead'])
  })
})

it('has no Boost any more after a stop with the handbrake', () => {
  const c = car()
  c.tap('boost')
  c.wait(4)
  expect(c.now.speed).toBeGreaterThan(20)
  c.now.handbrake = true
  c.wait(5)
  c.now.handbrake = false
  expect([c.cruise.keep, c.cruise.boosts]).toEqual([0, false])
  c.cruise.go()
  expect(c.wait(8)).toEqual(about(9))
})

it('has no Boost any more either when the stick is let go of while the car crawls', () => {
  const c = car()
  c.push(0, 0.3)
  c.wait(0.2)
  c.press('boost')
  c.lift()
  c.wait(1)
  expect([c.cruise.keep, c.cruise.boosts, c.now.speed]).toEqual([0, false, 0])
})

it('says that it turns round for as long as it does', () => {
  const c = car()
  expect(c.cruise.turns).toBe(false)
  c.cruise.round()
  c.wait(1)
  expect(c.cruise.turns).toBe(true)
  c.wait(8)
  expect(c.cruise.turns).toBe(false)
})

it('begins with the pace that somebody asks for', () => {
  const c = car({ calm: 7 })
  c.wait(STEP)
  c.tap('gas')
  expect(c.wait(8)).toEqual(about(7))
  c.tap('gas')
  expect(c.wait(8)).toEqual(about(14))
})
