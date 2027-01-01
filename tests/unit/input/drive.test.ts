import { describe, expect, it } from 'vitest'
import { Drive, type Pedals } from '../../../web/src/input/drive.ts'

/** Nobody touches anything, and the car stands. */
const nothing: Pedals = { gas: 0, brake: 0, steer: 0, handbrake: false, boost: false, speed: 0 }

/** A car on level ground: it goes where it is pushed, and its handbrake stops it. */
function car(speed = 0) {
  const drive = new Drive()
  /** Holds the pedals like this for some seconds. Gives the speed after each step of the simulation. */
  const hold = (pedals: Partial<Pedals>, seconds = 3) =>
    Array.from({ length: seconds * 60 }, () => {
      const { z, handbrake } = drive.step({ ...nothing, ...pedals, speed })
      // In one step a real one changes its speed by about as much, see crates/core/src/car.rs.
      speed += handbrake ? -Math.sign(speed) * Math.min(Math.abs(speed), 0.1) : z * -0.35
      return speed
    })
  return { drive, hold }
}
const last = (speeds: number[]) => speeds[speeds.length - 1]

/** What comes of one step in this gear. Whatever is pressed was pressed before, so that the gear stays. */
function inGear(gear: Drive['gear'], pedals: Partial<Pedals>) {
  const drive = new Drive()
  drive.gear = gear
  drive.step({ ...nothing, ...pedals, speed: 9 })
  return drive.step({ ...nothing, ...pedals })
}

describe('the brake', () => {
  it('stops the car and holds it, and never drives it backwards, however long it is pressed', () => {
    const { drive, hold } = car(15)
    const speeds = hold({ brake: 1 }, 5)
    expect(Math.min(...speeds)).toBe(0)
    expect(last(speeds)).toBe(0)
    expect(drive.gear).toBe('D')
  })

  it('drives backwards after you let go of it at a standstill and press it again', () => {
    const { drive, hold } = car(15)
    hold({ brake: 1 })
    expect(last(hold({}, 1))).toBe(0)
    expect(drive.gear).toBe('D')
    expect(last(hold({ brake: 1 }, 1))).toBeLessThan(-1)
    expect(drive.gear).toBe('R')
  })

  it('only brakes when you let go of it and press it again before the car stands', () => {
    const { drive, hold } = car(15)
    hold({ brake: 1 }, 0.2)
    hold({}, 0.1)
    expect(last(hold({ brake: 1 }))).toBe(0)
    expect(drive.gear).toBe('D')
  })

  it.each([15, 0.51, -0.51, -15])('stops a car at %d metres per second without sending it off the other way', speed => {
    for (const brake of [0.1, 0.5, 1]) {
      const speeds = car(speed).hold({ brake }, 10)
      expect(Math.min(...speeds.map(v => v * Math.sign(speed)))).toBeGreaterThanOrEqual(0)
      expect(last(speeds)).toBeCloseTo(0)
    }
  })

  it('works as hard as you press it, against the way the car rolls', () => {
    // Backwards is above 0.
    expect(inGear('D', { brake: 0.3, speed: 10 }).z).toBe(0.3)
    expect(inGear('D', { brake: 1, speed: 10 }).z).toBe(1)
    expect(inGear('D', { brake: 0.3, speed: -10 }).z).toBe(-0.3)
  })
})

describe('the accelerator', () => {
  it('drives forwards as hard as you press it', () => {
    expect(inGear('D', { gas: 0.4 })).toMatchObject({ z: -0.4, handbrake: false })
    expect(inGear('D', { gas: 1, speed: 20 })).toMatchObject({ z: -1, handbrake: false })
  })

  it('only stops a car that drives backwards, and goes forwards after you press it again', () => {
    const { drive, hold } = car()
    expect(last(hold({ brake: 1 }, 1))).toBeLessThan(-1)
    const speeds = hold({ gas: 1 }, 5)
    expect(Math.max(...speeds)).toBeLessThanOrEqual(0)
    expect(last(speeds)).toBeCloseTo(0)
    expect(drive.gear).toBe('R')
    hold({}, 0.1)
    expect(last(hold({ gas: 1 }, 1))).toBeGreaterThan(1)
    expect(drive.gear).toBe('D')
  })
})

describe('a car with both pedals pressed', () => {
  it.each([
    ['D', 10, 1],
    ['R', -10, -1],
  ] as const)('brakes in %s at %d metres per second, as hard as the stronger one says', (gear, speed, against) => {
    expect(inGear(gear, { gas: 1, brake: 0.2, speed }).z).toBe(against)
    expect(inGear(gear, { gas: 0.2, brake: 0.7, speed }).z).toBeCloseTo(0.7 * against)
  })

  it.each(['D', 'R'] as const)('stays where it stands in %s, whichever came first', gear => {
    for (const first of [{ gas: 1 }, { brake: 1 }, { gas: 1, brake: 1 }]) {
      const drive = new Drive()
      drive.gear = gear
      drive.step({ ...nothing, ...first, speed: 9 })
      expect(drive.step({ ...nothing, gas: 1, brake: 1 })).toMatchObject({ z: 0, handbrake: true })
      expect(drive.gear).toBe(gear)
    }
  })

  it('keeps its gear when you take one foot away, until the other one presses again', () => {
    const { drive, hold } = car(10)
    hold({ gas: 1, brake: 1 })
    // The brake is still down from before.
    expect(last(hold({ brake: 1 }, 1))).toBe(0)
    expect(drive.gear).toBe('D')
    hold({}, 0.1)
    hold({ brake: 1 }, 1)
    expect(drive.gear).toBe('R')
    hold({ gas: 1, brake: 1 })
    // And now the accelerator.
    expect(last(hold({ gas: 1 }, 1))).toBeCloseTo(0)
    expect(drive.gear).toBe('R')
  })
})

describe('the gear', () => {
  it('is forwards in a car that you have just got into', () => {
    expect(new Drive().gear).toBe('D')
  })

  it('changes only by a fresh press at a standstill, with nothing else pressed', () => {
    const feet = { nothing: {}, gas: { gas: 1 }, brake: { brake: 1 }, both: { gas: 1, brake: 1 } }
    const changes: string[] = []
    for (const gear of ['D', 'R'] as const)
      for (const speed of [0, 0.6, -0.6, 20, -20])
        for (const [before, was] of Object.entries(feet))
          for (const [after, is] of Object.entries(feet)) {
            const drive = new Drive()
            drive.gear = gear
            // On the move, so that this one does not count.
            drive.step({ ...nothing, ...was, speed: 9 })
            drive.step({ ...nothing, ...is, speed })
            if (drive.gear !== gear) changes.push(`${gear} at ${speed}: ${before}, then ${after}`)
          }
    expect(changes).toEqual([
      'D at 0: nothing, then brake',
      'D at 0: gas, then brake',
      'R at 0: nothing, then gas',
      'R at 0: brake, then gas',
    ])
  })

  it.each([
    ['R', 0.5],
    ['R', -0.5],
    ['D', 0.51],
    ['D', -0.51],
  ])('is %s after a press of the brake at %d metres per second', (gear, speed) => {
    const drive = new Drive()
    drive.step({ ...nothing, brake: 1, speed })
    expect(drive.gear).toBe(gear)
  })

  it('does not change under a foot that only rests on the brake, and a real press after that is a fresh one', () => {
    const drive = new Drive()
    drive.step({ ...nothing, brake: 0.04 })
    expect(drive.gear).toBe('D')
    drive.step({ ...nothing, brake: 0.06 })
    expect(drive.gear).toBe('R')
  })

  it('is forwards again for the next driver, whose first press is a fresh one', () => {
    const drive = new Drive()
    drive.step({ ...nothing, brake: 1 })
    drive.clear()
    expect(drive.gear).toBe('D')
    drive.step({ ...nothing, brake: 1 })
    expect(drive.gear).toBe('R')
  })
})

describe('a gear that is chosen', () => {
  it('makes the accelerator go that way, without a fresh press', () => {
    const { drive, hold } = car()
    expect(last(hold({ gas: 0.5, gear: 'R' }, 1))).toBeLessThan(-1)
    expect(drive.gear).toBe('R')
    // First it stands, and then it goes on forwards.
    const speeds = hold({ gas: 0.5, gear: 'D' }, 2)
    expect(speeds[5]).toBeGreaterThan(-9)
    expect(last(speeds)).toBeGreaterThan(1)
    expect(drive.gear).toBe('D')
  })

  it.each(['D', 'R'] as const)('leaves the brake a brake, and nothing else, in %s', gear => {
    for (const speed of [12, -12]) {
      const speeds = car(speed).hold({ brake: 1, gear }, 3)
      expect(Math.min(...speeds.map(v => v * Math.sign(speed)))).toBeGreaterThanOrEqual(0)
      expect(last(speeds)).toBe(0)
    }
  })

  it('has extra speed forwards only', () => {
    const boosts = (gear: Drive['gear']) => inGear(gear, { gas: 1, boost: true, gear }).boost
    expect([boosts('D'), boosts('R')]).toEqual([true, false])
  })
})

describe('the rest of the car', () => {
  it('rolls on by itself with no foot on a pedal, or one that only rests there', () => {
    for (const pedals of [{}, { gas: 0.04 }, { brake: 0.04 }])
      for (const gear of ['D', 'R'] as const)
        expect(inGear(gear, { ...pedals, speed: 10 })).toEqual({ x: 0, z: 0, handbrake: false, boost: false })
  })

  it('pulls the handbrake whenever you do, whatever else you press', () => {
    for (const pedals of [{}, { gas: 1 }, { brake: 1 }, { gas: 1, brake: 1 }])
      for (const speed of [0, 10, -10]) expect(inGear('D', { ...pedals, speed, handbrake: true }).handbrake).toBe(true)
  })

  it('has extra speed only while it accelerates forwards', () => {
    const boosts = (gear: Drive['gear'], pedals: Partial<Pedals>) => inGear(gear, { ...pedals, boost: true }).boost
    expect(boosts('D', { gas: 1 })).toBe(true)
    expect(boosts('D', {})).toBe(false)
    expect(boosts('D', { brake: 1 })).toBe(false)
    expect(boosts('R', { brake: 1 })).toBe(false)
    expect(inGear('D', { gas: 1 }).boost).toBe(false)
  })

  it('steers as you do in both gears, but no further than all the way', () => {
    for (const gear of ['D', 'R'] as const)
      expect([-3, -1, -0.2, 0, 0.2, 1, 3].map(steer => inGear(gear, { steer }).x)).toEqual([-1, -1, -0.2, 0, 0.2, 1, 1])
  })
})
