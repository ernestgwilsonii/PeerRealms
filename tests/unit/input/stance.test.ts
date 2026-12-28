import { describe, expect, it } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import type { Device } from '../../../web/src/input/intents.ts'
import { type Body, bodyFrom, PATIENCE, Stance, type Ways } from '../../../web/src/input/stance.ts'

const floor: Body = { ground: true, ducked: false, keptDown: false, swims: false, stale: false }
const air: Body = { ...floor, ground: false }
const water: Body = { ...air, swims: true }
/** Under something so low that the simulation lets nobody jump. */
const cramped: Body = { ...floor, ducked: true, keptDown: true }

/** Somebody with a keyboard, fingers and a gamepad. A key without a name of its own is called like what it does. */
function person(ways: Partial<Ways> = {}) {
  const stance = new Stance()
  const wishes: Ways = { duck: 'toggle', sprint: 'hold', ...ways }
  const press = (id: ActionId, source: string = id, device: Device = 'keys') =>
    stance.edge({ id, down: true, device, source }, wishes)
  const lift = (id: ActionId, source: string = id, device: Device = 'keys') =>
    stance.edge({ id, down: false, device, source }, wishes)
  return {
    stance,
    wishes,
    press,
    lift,
    tap(id: ActionId, source?: string, device?: Device) {
      press(id, source, device)
      lift(id, source, device)
    },
    /** What the simulation is told in each of so many steps. */
    steps: (body: Body, count: number, moves = true) => Array.from({ length: count }, () => stance.step(body, moves)),
    /** Lives on a floor where every jump lasts so many steps, and counts the jumps. */
    jumps(flight: number, count = 200) {
      let [found, left] = [0, 0]
      for (let i = 0; i < count; i++) {
        const { jump } = stance.step(left ? air : floor, false)
        if (left) left--
        else if (jump) {
          found++
          left = flight
        }
      }
      return found
    },
  }
}

it.each<[bits: number, body: Partial<Body>]>([
  [0, {}],
  [1, { ground: true }],
  [2, { ducked: true }],
  [4, { keptDown: true }],
  [8, { swims: true }],
  [6, { ducked: true, keptDown: true }],
  [16, { stale: true }],
  [31, { ground: true, ducked: true, keptDown: true, swims: true, stale: true }],
  // From a core that knows more than this page.
  [32 + 64 + 1, { ground: true }],
])('reads what the simulation says about a body: %i', (bits, body) => {
  const none = { ground: false, ducked: false, keptDown: false, swims: false, stale: false }
  expect(bodyFrom(bits)).toEqual({ ...none, ...body })
})

describe('a jump', () => {
  // Under a low roof it is over at once, and in the open it takes most of a second.
  it.each([1, 2, 3, 5, 8, 9, 10, 11, 40])(
    'comes once for each press, however long that is, when it lasts %i steps',
    n => {
      const { press, lift, jumps } = person()
      for (let i = 0; i < 3; i++) {
        press('jump')
        expect(jumps(n)).toBe(1)
        lift('jump')
        expect(jumps(n)).toBe(0)
      }
    },
  )

  it('comes from a tap that begins and ends between two steps', () => {
    const { tap, jumps } = person()
    tap('jump')
    expect(jumps(40)).toBe(1)
  })

  it('counts when you press a little before you land, tapped or held, and not when you press too early', () => {
    // A little is somewhere between a tenth and a third of a second, at 60 steps in each.
    expect(PATIENCE).toBeGreaterThanOrEqual(6)
    expect(PATIENCE).toBeLessThanOrEqual(20)
    for (const held of [false, true])
      for (let early = 0; early < PATIENCE * 2; early++) {
        const { press, lift, steps, jumps } = person()
        press('jump')
        if (!held) lift('jump')
        steps(air, early)
        expect(jumps(40), `${early} steps in the air, held: ${held}`).toBe(early < PATIENCE ? 1 : 0)
      }
  })

  it('counts from the last press when you press again and again', () => {
    for (const early of [PATIENCE - 1, PATIENCE]) {
      const { tap, steps, jumps } = person()
      for (let i = 0; i < 4; i++) {
        steps(air, 2)
        tap('jump')
      }
      steps(air, early)
      expect(jumps(40), `${early} steps in the air`).toBe(early < PATIENCE ? 1 : 0)
    }
  })

  it('counts when you press just as you walk off an edge, and land soon', () => {
    const { tap, steps, jumps } = person()
    steps(floor, 5)
    tap('jump')
    steps(air, 3)
    expect(jumps(40)).toBe(1)
  })

  it('comes when you get out from under a roof a moment later, and otherwise not at all', () => {
    const { press, lift, steps, jumps } = person()
    press('jump')
    steps(cramped, 4)
    expect(jumps(40)).toBe(1)
    lift('jump')
    press('jump')
    expect(steps(cramped, 100).filter(({ jump }) => jump).length).toBeLessThanOrEqual(PATIENCE)
    expect(jumps(40)).toBe(0)
  })

  it('comes from a second key, too, while the first one is still down', () => {
    const { press, lift, jumps } = person()
    press('jump', 'Space')
    expect(jumps(40)).toBe(1)
    press('jump', 'pad 0', 'pad')
    expect(jumps(40)).toBe(1)
    lift('jump', 'Space')
    lift('jump', 'pad 0', 'pad')
    expect(jumps(40)).toBe(0)
  })

  it('gets you up when you had switched to crouching, but not while you hold Crouch', () => {
    const { stance, tap, press, lift } = person()
    tap('duck')
    press('duckWhile')
    tap('jump')
    expect(stance.ducks).toBe(true)
    lift('duckWhile')
    expect(stance.ducks).toBe(false)
  })

  it('that you wished for in the air is forgotten when everything is let go of', () => {
    const { stance, press, steps, jumps } = person()
    press('jump')
    steps(air, 2)
    stance.clear()
    expect(jumps(40)).toBe(0)
    expect(steps(water, 5).some(({ jump }) => jump)).toBe(false)
  })

  it('counts like the very first one after everything was let go of', () => {
    const { stance, press, steps, jumps } = person()
    press('jump')
    steps(floor, 1)
    stance.clear()
    press('jump')
    steps(air, 3)
    expect(jumps(40)).toBe(1)
  })
})

describe('in water, Jump', () => {
  const up = (steps: { jump: boolean }[]) => steps.map(({ jump }) => jump)

  it('takes you up for as long as you hold it', () => {
    const { press, lift, steps } = person()
    press('jump')
    expect(up(steps(water, 100))).not.toContain(false)
    lift('jump')
    expect(up(steps(water, 100))).not.toContain(true)
  })

  it('takes you up until the last of two has let go', () => {
    const { press, lift, steps } = person()
    press('jump', 'Space')
    press('jump', 'finger 2', 'touch')
    steps(water, 50)
    lift('jump', 'Space')
    expect(up(steps(water, 50))).not.toContain(false)
    lift('jump', 'finger 2', 'touch')
    expect(up(steps(water, 1))).toEqual([false])
  })

  it('takes you up a little when you only tap it, and then no more', () => {
    const { tap, steps } = person()
    tap('jump')
    const [first, ...others] = up(steps(water, 100))
    expect(first).toBe(true)
    expect(others.at(-1)).toBe(false)
  })

  it('takes you up from the bottom, where you stand, like anywhere else', () => {
    const { press, steps } = person()
    press('jump')
    expect(up([...steps({ ...water, ground: true }, 3), ...steps(water, 50)])).not.toContain(false)
  })

  it('takes you up when you fall in with the key held, and does not make you jump when you come out', () => {
    const { press, steps, jumps } = person()
    press('jump')
    expect(jumps(40, 60)).toBe(1)
    expect(up(steps(water, 30))).not.toContain(false)
    expect(jumps(40)).toBe(0)
  })
})

describe('ducking', () => {
  it('is switched on with one press and off with the next, whatever you press it with', () => {
    const { stance, press, lift } = person()
    const ducks = [
      ['KeyC', 'keys'],
      ['pad 1', 'pad'],
      ['finger 5', 'touch'],
      ['KeyC', 'keys'],
    ].map(([source, device]) => {
      press('duck', source, device as Device)
      const down = stance.ducks
      lift('duck', source, device as Device)
      return [down, stance.ducks]
    })
    expect(ducks).toEqual([
      [true, true],
      [false, false],
      [true, true],
      [false, false],
    ])
  })

  // C is a tap on the switch, [ the moment in which Ctrl goes down, and ] the one in which it goes up.
  it.each([
    ['[ ]', false],
    ['C [ ]', true],
    ['[ C ]', true],
    ['[ ] C', true],
    ['C [ C ]', false],
    ['[ C C ]', false],
    ['C C [ ]', false],
    ['C [ ] [ ]', true],
  ])('lasts while you hold it, and then does what the switch says: %s', (keys, low) => {
    const { stance, tap, press, lift, steps } = person()
    let holds = false
    for (const key of keys.split(' ')) {
      if (key === 'C') tap('duck')
      else if (key === '[') press('duckWhile')
      else lift('duckWhile')
      if (key !== 'C') holds = key === '['
      if (holds) expect(steps(floor, 1)[0].duck).toBe(true)
    }
    expect(stance.ducks).toBe(low)
    expect(steps(floor, 3).map(({ duck }) => duck)).toEqual([low, low, low])
  })

  it.each<Device>(['keys', 'touch', 'pad'])('lasts only while held by %s, if the player wants that', device => {
    const { stance, press, lift } = person({ duck: 'hold' })
    press('duck', 'one', device)
    expect(stance.ducks).toBe(true)
    press('duckWhile')
    lift('duck', 'one', device)
    expect(stance.ducks).toBe(true)
    lift('duckWhile')
    expect(stance.ducks).toBe(false)
  })

  it('lasts only while held once the player wants that, also when they had switched to it before', () => {
    const { stance, wishes, tap } = person({ duck: 'toggle' })
    tap('duck')
    // They open the settings, which lets go of everything, and choose the other way.
    stance.clear()
    wishes.duck = 'hold'
    tap('duck')
    expect(stance.ducks).toBe(false)
  })

  it('stays when everything is let go of, if you had switched to it, but not for somebody new', () => {
    const { stance, tap } = person()
    tap('duck')
    // It happens twice when a window opens.
    stance.clear()
    stance.clear()
    expect(stance.ducks).toBe(true)
    stance.clear(true)
    expect(stance.ducks).toBe(false)
  })

  it('ends when everything is let go of, if you only held it, and needs a fresh press', () => {
    const { stance, press, lift } = person()
    press('duckWhile')
    stance.clear()
    expect(stance.ducks).toBe(false)
    lift('duckWhile')
    expect(stance.ducks).toBe(false)
    press('duckWhile')
    expect(stance.ducks).toBe(true)
  })
})

describe('sprinting', () => {
  const sprints = (steps: { sprint: boolean }[]) => steps.at(-1)!.sprint

  it('lasts while Shift is held, also after a stop, and until both Shift keys are up', () => {
    const { press, lift, steps } = person()
    press('sprint', 'ShiftLeft')
    expect(sprints(steps(floor, 100))).toBe(true)
    steps(floor, 10, false)
    expect(sprints(steps(floor, 1))).toBe(true)
    press('sprint', 'ShiftRight')
    lift('sprint', 'ShiftLeft')
    expect(sprints(steps(floor, 1))).toBe(true)
    lift('sprint', 'ShiftRight')
    expect(sprints(steps(floor, 1))).toBe(false)
  })

  it('is a switch on the screen and on a gamepad, whatever the player wants of the keyboard', () => {
    for (const device of ['touch', 'pad'] as const)
      for (const sprint of ['hold', 'toggle'] as const) {
        const { tap, steps } = person({ sprint })
        const seen = [1, 2, 3].map(() => {
          tap('sprint', 'one', device)
          return sprints(steps(floor, 50))
        })
        expect(seen, `${device}, keyboard: ${sprint}`).toEqual([true, false, true])
      }
  })

  it('is a switch on the keyboard, too, if the player wants that', () => {
    const { tap, steps } = person({ sprint: 'toggle' })
    tap('sprint')
    expect(sprints(steps(floor, 50))).toBe(true)
    tap('sprint')
    expect(sprints(steps(floor, 1))).toBe(false)
  })

  it('that was switched on ends when you stop, and does not come back by itself', () => {
    const { tap, steps } = person()
    tap('sprint', 'pad 10', 'pad')
    expect(sprints(steps(floor, 1))).toBe(true)
    expect(sprints(steps(floor, 1, false))).toBe(false)
    expect(sprints(steps(floor, 50))).toBe(false)
  })

  it('that is switched on before you set off waits for you, also right after you have run into a window', () => {
    const { stance, tap, steps } = person()
    tap('sprint', 'pad 10', 'pad')
    expect(sprints(steps(floor, 1, false))).toBe(true)
    steps(floor, 5)
    stance.clear()
    tap('sprint', 'pad 10', 'pad')
    expect(sprints(steps(floor, 1, false))).toBe(true)
    expect(sprints(steps(floor, 1))).toBe(true)
  })

  it('goes on with the key that is held when the switch goes off, and with the switch when the key goes up', () => {
    const { tap, press, lift, steps } = person()
    press('sprint')
    tap('sprint', 'finger 3', 'touch')
    lift('sprint')
    expect(sprints(steps(floor, 1))).toBe(true)
    press('sprint')
    tap('sprint', 'finger 3', 'touch')
    expect(sprints(steps(floor, 1))).toBe(true)
    lift('sprint')
    expect(sprints(steps(floor, 1))).toBe(false)
  })

  it('ends when everything is let go of, and the key needs a fresh press', () => {
    const { stance, press, lift, tap, steps } = person()
    press('sprint')
    tap('sprint', 'pad 10', 'pad')
    stance.clear()
    expect(sprints(steps(floor, 1))).toBe(false)
    lift('sprint')
    expect(sprints(steps(floor, 1))).toBe(false)
    press('sprint')
    expect(sprints(steps(floor, 1))).toBe(true)
  })
})

describe('crouching and sprinting', () => {
  it.each<Device>(['keys', 'touch', 'pad'])('do not go together: the last press counts (%s)', device => {
    const { stance, press, tap, steps } = person()
    tap('duck', 'c', device)
    expect(steps(floor, 1)).toEqual([{ jump: false, duck: true, sprint: false }])
    press('sprint', 'shift', device)
    expect(steps(floor, 1)).toEqual([{ jump: false, duck: false, sprint: true }])
    tap('duck', 'c', device)
    expect(stance.ducks).toBe(true)
    expect(stance.fast).toBe(false)
  })

  it('whoever holds the key for crouching stays low, and runs when they let go', () => {
    const { press, lift, steps } = person({ duck: 'hold' })
    press('duck')
    press('sprint')
    expect(steps(floor, 1)[0].duck).toBe(true)
    lift('duck')
    expect(steps(floor, 1)).toEqual([{ jump: false, duck: false, sprint: true }])
  })

  it('switching sprint off does not make anybody go down again', () => {
    const { stance, tap } = person()
    for (const id of ['duck', 'sprint', 'sprint'] as const) tap(id, 'finger', 'touch')
    expect(stance.ducks).toBe(false)
  })
})

it('takes no notice of the trigger, the sights and the pedals', () => {
  const { press, lift, steps } = person()
  for (const id of ['fire', 'aim', 'gas', 'boost', 'slow'] as const) {
    press(id)
    expect(steps(floor, 1)).toEqual([{ jump: false, duck: false, sprint: false }])
    lift(id)
    expect(steps(floor, 1)).toEqual([{ jump: false, duck: false, sprint: false }])
  }
})
