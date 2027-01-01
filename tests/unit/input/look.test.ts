import { describe, expect, it } from 'vitest'
import type { Point } from '../../../web/src/input/axes.ts'
import { type Feel, LEAVE_ALONE, Look, TILT, TURN } from '../../../web/src/input/look.ts'

/** A phone held upright. Half of its shorter side is 195 points. */
const [WIDTH, HEIGHT] = [390, 844]
const degrees = (n: number) => (n * Math.PI) / 180
const usual: Feel = { horizontal: 1, vertical: 1, touch: 1, mouse: 1, stick: 1, aimed: 0.6, invertY: false }
const nowhere: Point = { x: 0, y: 0 }

const looking = (feel: Partial<Feel> = {}) => new Look(() => ({ ...usual, ...feel }))
/** A finger goes so far at once, a tenth of a second before the picture at this time. */
function drag(look: Look, dx: number, dy: number, now: number) {
  look.drag(dx, dy, WIDTH, HEIGHT, now - 100)
}

interface Show {
  /** Pictures per second. */
  rate?: number
  /** What a finger does in this second: these movements, evenly spread, the first one at once. */
  drags?: Point[]
  /** How a stick is held all the time. */
  turn?: Point
}

/** Somebody with a screen. Their clock goes on from one second to the next. */
function player() {
  const look = looking()
  let now = 5000
  /** Shows a second of pictures. */
  const watch = ({ rate = 60, drags = [], turn = nowhere }: Show = {}) => {
    let done = 0
    const start = now
    for (let i = 1; i <= rate; i++) {
      for (; done < drags.length && done / drags.length < i / rate - 1e-9; done++)
        look.drag(drags[done].x, drags[done].y, WIDTH, HEIGHT, start + (done / drags.length) * 1000)
      now = start + (i * 1000) / rate
      look.update(1 / rate, turn, false, now)
    }
  }
  return { look, watch }
}

type Way = (look: Look, right: number, up: number, aims?: boolean) => void
/** Each way to look around, for a tenth of a second. */
const ways: Record<'finger' | 'mouse' | 'stick', Way> = {
  finger: (look, right, up, aims = false) => {
    drag(look, right * 20, up * -20, 1000)
    look.update(0.1, nowhere, aims, 1000)
  },
  mouse: (look, right, up, aims = false) => {
    look.mouse(right * 20, up * -20)
    look.update(0.1, nowhere, aims, 1000)
  },
  stick: (look, right, up, aims = false) => look.update(0.1, { x: right, y: up }, aims, 1000),
}
const all = Object.keys(ways) as (keyof typeof ways)[]

describe('dragging a finger', () => {
  it('turns right when it goes right, and left when it goes left', () => {
    // More is further to the left.
    for (const [dx, yaw] of [
      [195, -90],
      [-195, 90],
    ]) {
      const look = looking()
      drag(look, dx, 0, 0)
      look.update(1 / 60, nowhere, false, 0)
      expect(look.yaw).toBeCloseTo(degrees(yaw), 10)
    }
  })

  it('looks up when it goes up, and down when it goes down', () => {
    for (const [dy, up] of [
      [-39, 18],
      [39, -18],
    ]) {
      const look = looking()
      const before = look.pitch
      drag(look, 0, dy, 0)
      look.update(1 / 60, nowhere, false, 0)
      expect(look.pitch - before).toBeCloseTo(degrees(up), 10)
    }
  })

  it('turns as far on a phone that is held sideways', () => {
    const look = looking()
    look.drag(195, 0, HEIGHT, WIDTH, -100)
    look.update(1 / 60, nowhere, false, 0)
    expect(look.yaw).toBeCloseTo(degrees(-90), 10)
  })

  it.each([30, 60, 120])('turns alike in one piece and in ten, at %d pictures per second', rate => {
    const [one, ten] = [player(), player()]
    const before = one.look.pitch
    one.watch({ rate, drags: [{ x: 100, y: -40 }] })
    ten.watch({ rate, drags: Array(10).fill({ x: 10, y: -4 }) })
    for (const { look } of [one, ten]) {
      expect(look.yaw).toBeCloseTo((-100 / 390) * Math.PI, 10)
      expect(look.pitch - before).toBeCloseTo((40 / 390) * Math.PI, 10)
    }
  })

  it('leaves the view where it is when the finger rests or has gone', () => {
    const { look, watch } = player()
    watch({ drags: [{ x: 100, y: -40 }] })
    const { yaw, pitch } = look
    watch()
    expect([look.yaw, look.pitch]).toEqual([yaw, pitch])
  })

  it('goes round and round for somebody who puts their finger down again and again', () => {
    const { look, watch } = player()
    for (let i = 0; i < 12; i++) watch({ drags: [{ x: 390, y: 0 }] })
    expect(look.yaw).toBeCloseTo(-12 * Math.PI, 8)
  })
})

describe('the mouse', () => {
  it('turns by the way it goes, no matter how long the pictures take', () => {
    const [quick, slow] = [looking(), looking()]
    for (let i = 0; i < 10; i++) {
      quick.mouse(10, -5)
      quick.update(1 / 240, nowhere, false, 0)
      slow.mouse(10, -5)
    }
    slow.update(1 / 24, nowhere, false, 0)
    expect(slow.yaw).toBeCloseTo(quick.yaw, 10)
    expect(slow.pitch).toBeCloseTo(quick.pitch, 10)
  })

  it('turns right, and looks up when it is pushed away from you', () => {
    const look = looking()
    const before = look.pitch
    look.mouse(10, -5)
    look.update(1 / 60, nowhere, false, 0)
    expect(look.yaw).toBeLessThan(0)
    expect(look.pitch).toBeGreaterThan(before)
  })
})

describe('the mouse, when it has to be held down', () => {
  it('turns as far as a finger does, at a speed of its own, and at once', () => {
    const look = looking({ touch: 3, mouse: 2 })
    look.pull(195 / 2, -39 / 2, WIDTH, HEIGHT)
    const { pitch } = look
    look.update(1 / 60, nowhere, false, 0)
    expect(look.yaw).toBeCloseTo(degrees(-90), 10)
    expect(look.pitch - pitch).toBeCloseTo(degrees(18), 10)
  })
})

describe('a stick or a key', () => {
  it.each([30, 60, 120])('turns alike at %d pictures per second', rate => {
    const { look, watch } = player()
    const before = look.pitch
    watch({ rate, turn: { x: 1, y: 0.5 } })
    expect(look.yaw).toBeCloseTo(-TURN, 10)
    expect(look.pitch - before).toBeCloseTo(TILT / 2, 10)
  })

  it('turns as slowly as it is pushed, and stops with it', () => {
    const { look, watch } = player()
    watch({ turn: { x: -0.25, y: 0 } })
    watch()
    expect(look.yaw).toBeCloseTo(TURN / 4, 10)
  })

  it('waits while you drag, so that nothing turns you twice', () => {
    for (const [dx, dy, yaw, up] of [
      [39, 0, -18, 0],
      [0, -39, 0, 18],
    ]) {
      const look = looking()
      const before = look.pitch
      drag(look, dx, dy, 0)
      look.update(1 / 60, { x: 1, y: 1 }, false, 0)
      expect(look.yaw).toBeCloseTo(degrees(yaw), 10)
      expect(look.pitch - before).toBeCloseTo(degrees(up), 10)
    }
  })

  it('waits while you drag, also in a picture between two movements of the finger', () => {
    // The finger says 60 times a second where it is. A good screen shows 120 pictures in that time.
    const drags = Array(60).fill({ x: -100 / 60, y: 0 })
    const turned = [30, 60, 120].map(rate => {
      const { look, watch } = player()
      watch({ rate, drags, turn: { x: 1, y: 0 } })
      // The last of its way is shown in the pictures after that.
      watch({ rate })
      return look.yaw
    })
    expect(turned).toEqual(Array(3).fill(expect.closeTo((100 / 390) * Math.PI, 10)))
  })

  it('turns you again after the drag', () => {
    const { look, watch } = player()
    watch({ drags: [{ x: 100, y: 0 }] })
    const before = look.yaw
    watch({ turn: { x: 1, y: 0 } })
    expect(look.yaw - before).toBeCloseTo(-TURN, 10)
  })
})

describe('the steepest view', () => {
  it.each(all)('is 85 degrees up and down, however long you go on with a %s', name => {
    const look = looking()
    for (let i = 0; i < 100; i++) ways[name](look, 0, 1)
    expect(look.pitch).toBeCloseTo(degrees(85), 10)
    for (let i = 0; i < 100; i++) ways[name](look, 0, -1)
    expect(look.pitch).toBeCloseTo(degrees(-85), 10)
  })

  it('ends as soon as you look the other way, no matter how far you went beyond it', () => {
    const { look, watch } = player()
    watch({ drags: [{ x: 0, y: -9000 }] })
    watch({ drags: [{ x: 0, y: 39 }] })
    expect(look.pitch).toBeCloseTo(degrees(85 - 18), 10)
  })

  it('lets you turn as far as any other', () => {
    const { look, watch } = player()
    watch({ drags: [{ x: 0, y: -9000 }] })
    watch({ drags: [{ x: 195, y: 0 }] })
    expect(look.yaw).toBeCloseTo(degrees(-90), 10)
  })
})

describe('what the player has set', () => {
  /** How many times as far as usual this turns them: to the right, and up. */
  function times(name: keyof typeof ways, feel: Partial<Feel>, aims = false) {
    const turned = (look: Look, aiming: boolean) => {
      const { yaw, pitch } = look
      ways[name](look, 1, 1, aiming)
      return [look.yaw - yaw, look.pitch - pitch]
    }
    const usually = turned(looking(), false)
    return turned(looking(feel), aims).map((far, i) => Number((far / usually[i]).toFixed(9)))
  }

  it.each([
    ['horizontal', { finger: [2, 1], mouse: [2, 1], stick: [2, 1] }],
    ['vertical', { finger: [1, 2], mouse: [1, 2], stick: [1, 2] }],
    ['touch', { finger: [2, 2], mouse: [1, 1], stick: [1, 1] }],
    ['mouse', { finger: [1, 1], mouse: [2, 2], stick: [1, 1] }],
    ['stick', { finger: [1, 1], mouse: [1, 1], stick: [2, 2] }],
    ['aimed', { finger: [1, 1], mouse: [1, 1], stick: [1, 1] }],
  ] as const)('doubles only what it is for: %s', (setting, expected) => {
    const found = Object.fromEntries(all.map(name => [name, times(name, { [setting]: 2 })]))
    expect(found).toEqual(expected)
  })

  it('slows down everything while they aim', () => {
    for (const name of all) expect(times(name, { aimed: 0.3 }, true)).toEqual([0.3, 0.3])
  })

  it('swaps up and down for everything, and never left and right', () => {
    for (const name of all) expect(times(name, { invertY: true })).toEqual([1, -1])
  })
})

describe('looking straight ahead', () => {
  it('keeps the direction and looks nearly level', () => {
    const { look, watch } = player()
    watch({ drags: [{ x: 100, y: -300 }] })
    const { yaw } = look
    look.recenter()
    expect(look.yaw).toBe(yaw)
    expect(Math.abs(look.pitch)).toBeLessThan(degrees(10))
  })

  it('looks where a car is heading', () => {
    const look = looking()
    look.recenter(2.5)
    expect(look.yaw).toBe(2.5)
  })

  it('leaves out what was dragged just before', () => {
    const look = looking()
    drag(look, 50, 0, 0)
    look.recenter(2.5)
    look.update(1 / 60, nowhere, false, 0)
    expect(look.yaw).toBe(2.5)
  })
})

describe('the time when you last looked around', () => {
  it('is that of the picture in which a finger, the mouse or a stick turned you', () => {
    for (const name of all) {
      const look = looking()
      ways[name](look, 1, 0)
      expect(look.looked).toBe(1000)
    }
  })

  it('stays the same while nothing turns you', () => {
    const { look, watch } = player()
    watch({ drags: [{ x: 10, y: 0 }] })
    const { looked } = look
    expect(looked).toBeGreaterThan(5000)
    watch()
    expect(look.looked).toBe(looked)
  })

  it('is not that of a thumb which only trembles, or a camera would never come round behind a car', () => {
    const { look, watch } = player()
    const [before, tremble] = [look.yaw, { x: 2, y: 1 }]
    for (let second = 0; second < 10; second++)
      watch({ drags: Array.from({ length: 20 }, (_, i) => (i % 2 ? { x: -2, y: -1 } : tremble)) })
    expect(look.looked).toBe(Number.NEGATIVE_INFINITY)
    expect(look.yaw, 'and it turns you nowhere').toBeCloseTo(before)
  })

  it('does not go on after a real look, while the thumb still rests on the glass and trembles', () => {
    const { look, watch } = player()
    watch({ drags: [{ x: 60, y: 0 }] })
    const { looked } = look
    expect(looked).toBeGreaterThan(5000)
    for (let second = 0; second < 5; second++)
      watch({ drags: Array.from({ length: 20 }, (_, i) => (i % 2 ? { x: -2, y: -1 } : { x: 2, y: 1 })) })
    expect(look.looked).toBe(looked)
  })

  it.each([
    ['to the side', { x: 1, y: 0 }],
    ['up', { x: 0, y: -1 }],
  ])('is that of the slowest turn, too, or the camera would pull at it: %s', (_, drag) => {
    const { look, watch } = player()
    for (let second = 1; second <= 5; second++) {
      // Four points of a phone in a second.
      watch({ drags: [drag, drag, drag, drag] })
      expect(5000 + second * 1000 - look.looked).toBeLessThan(LEAVE_ALONE)
    }
  })

  it('is long ago when you arrive and when you look straight ahead, so that the camera may follow a car', () => {
    const look = looking()
    expect(0 - look.looked).toBeGreaterThan(LEAVE_ALONE)
    ways.finger(look, 1, 0)
    look.recenter()
    expect(1000 - look.looked).toBeGreaterThan(LEAVE_ALONE)
  })
})

describe('a drag that is forgotten', () => {
  it('turns nobody later', () => {
    const look = looking()
    const { yaw, pitch, looked } = look
    drag(look, 100, 100, 1000)
    look.mouse(100, 100)
    look.pull(100, 100, WIDTH, HEIGHT)
    look.forget()
    look.update(1 / 60, nowhere, false, 1000)
    expect(look).toMatchObject({ yaw, pitch, looked })
  })
})

describe('a turn by an exact angle', () => {
  it('is that far, whatever the speeds are and also while somebody aims', () => {
    const look = looking({ horizontal: 3, vertical: 0.4, stick: 2, aimed: 0.2 })
    const { yaw, pitch } = look
    look.by({ x: degrees(15), y: degrees(10) })
    look.update(1 / 60, nowhere, true, 1000)
    expect([yaw - look.yaw, look.pitch - pitch]).toEqual([
      expect.closeTo(degrees(15), 9),
      expect.closeTo(degrees(10), 9),
    ])
    look.update(1 / 60, nowhere, true, 1016)
    expect(yaw - look.yaw).toBeCloseTo(degrees(15), 9)
  })

  it('goes the other way up and down for whoever has that turned over', () => {
    const look = looking({ invertY: true })
    const { pitch } = look
    look.by({ x: 0, y: 0.1 })
    look.update(1 / 60, nowhere, false, 1000)
    expect(look.pitch - pitch).toBeCloseTo(-0.1, 9)
  })

  it('is forgotten with everything else that has not been used yet', () => {
    const look = looking()
    const { yaw } = look
    look.by({ x: 1, y: 0 })
    look.forget()
    look.update(1 / 60, nowhere, false, 1000)
    expect(look.yaw).toBe(yaw)
  })

  it('knows when somebody last looked up or down, which is not the same as to the side', () => {
    const look = looking()
    look.by({ x: 0.2, y: 0 })
    look.update(1 / 60, nowhere, false, 1000)
    expect([look.looked, look.tilted]).toEqual([1000, Number.NEGATIVE_INFINITY])
    look.by({ x: 0, y: 0.2 })
    look.update(1 / 60, nowhere, false, 2000)
    expect([look.looked, look.tilted]).toEqual([2000, 2000])
    look.recenter()
    expect(look.tilted).toBe(Number.NEGATIVE_INFINITY)
  })
})
