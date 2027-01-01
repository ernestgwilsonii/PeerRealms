import { describe, expect, it, vi } from 'vitest'
import { type Ability, type ActionId, actionIds, actions, type Context, works } from '../../../web/src/input/actions.ts'
import { type Device, Intents, Shared } from '../../../web/src/input/intents.ts'

const nowhere = { x: 0, y: 0 }
/** All there are: the type check complains when one is missing here. */
const contexts = Object.keys({
  foot: true,
  build: true,
  driver: true,
  passenger: true,
  inventory: true,
  chat: true,
  menu: true,
  transfer: true,
  inactive: true,
} satisfies Record<Context, true>) as Context[]
/** Every action that can be held somewhere. */
const holdable = actionIds.filter(id => actions[id].kind === 'hold')

/** Somebody on foot, in a realm that can do everything except what is named here. */
function walker(...cannot: Ability[]) {
  const intents = new Intents()
  intents.can = ability => !cannot.includes(ability)
  intents.enter('foot')
  return intents
}
/** What is held at the moment, by whatever device. */
const held = (intents: Intents) => holdable.filter(id => intents.holds(id))

describe('one thing that several devices can move', () => {
  it('follows the device that began last, and the other goes on when that one ends', () => {
    const move = new Shared()
    move.set('keys', 0, 1)
    move.set('touch', 0.5, 0)
    expect([move.device, move.value]).toEqual(['touch', { x: 0.5, y: 0 }])
    move.set('touch', 0, 0)
    expect([move.device, move.value]).toEqual(['keys', { x: 0, y: 1 }])
    move.set('keys', 0, 0)
    expect([move.device, move.value]).toEqual([undefined, nowhere])
  })

  it('does not mind in which order the devices end', () => {
    const began: Device[] = ['pad', 'keys', 'touch']
    const orders = began.flatMap(a => began.flatMap(b => began.map(c => [a, b, c]))).filter(o => new Set(o).size === 3)
    expect(orders).toHaveLength(6)
    for (const order of orders) {
      const move = new Shared()
      for (const device of began) move.set(device, 0, 1)
      const left = new Set(began)
      for (const device of order) {
        move.set(device, 0, 0)
        left.delete(device)
        expect(move.device, `they end in this order: ${order}`).toBe([...left].at(-1))
      }
    }
  })

  it('stays with the last device while an earlier one changes its way', () => {
    const move = new Shared()
    move.set('keys', 0, 1)
    move.set('touch', 1, 0)
    move.set('keys', -1, 0)
    expect(move.value).toEqual({ x: 1, y: 0 })
    move.set('touch', 0, 0)
    expect(move.value).toEqual({ x: -1, y: 0 })
  })

  it('follows a device that has let go and pushes again, because now it is the last one', () => {
    const move = new Shared()
    move.set('keys', 0, 1)
    move.set('touch', 1, 0)
    move.set('keys', 0, 0)
    move.set('keys', 0, 1)
    expect(move.device).toBe('keys')
  })

  it('never adds two devices up, is never faster than 1, and keeps small pushes as small as they are', () => {
    const move = new Shared()
    move.set('keys', 1, 1)
    expect(Math.hypot(move.value.x, move.value.y)).toBeCloseTo(1)
    for (const push of [
      { x: 0.6, y: -0.8 }, // exactly 1
      { x: -1, y: 0 },
    ]) {
      move.set('pad', push.x, push.y)
      expect(move.value).toEqual(push)
    }
    move.set('keys', 0, 0)
    move.set('pad', 0.001, 0.002)
    expect(move.value).toEqual({ x: 0.001, y: 0.002 })
  })

  it('does not follow a worn stick, which never comes quite to rest, while anything else is pushed', () => {
    const move = new Shared()
    move.set('keys', 0, 1)
    for (const x of [0.02, 0.17, 0, 0.29, 0.1]) {
      move.set('pad', x, 0)
      expect([move.device, move.value], `at ${x}`).toEqual(['keys', { x: 0, y: 1 }])
    }
    // Now somebody means it.
    move.set('pad', 0.9, 0)
    expect(move.device).toBe('pad')
    // Pushed less far for a moment it is still the last one, until it is as good as let go.
    move.set('pad', 0.4, 0)
    expect(move.device).toBe('pad')
    move.set('pad', 0.1, 0)
    expect(move.device).toBe('keys')
    // Alone it counts, however little it is.
    move.set('keys', 0, 0)
    expect(move.value).toEqual({ x: 0.1, y: 0 })
  })

  it('follows a stick that was worn all the time once somebody pushes it, because that is what began last', () => {
    const move = new Shared()
    move.set('pad', 0.17, 0)
    move.set('keys', 0, 1)
    expect(move.device).toBe('keys')
    move.set('pad', 0.9, 0)
    expect(move.device).toBe('pad')
  })

  it.each([
    [0.1, 0.2],
    [0.2, 0.1],
  ])('follows the one that is pushed farther when neither is pushed far: %d and %d', (pad, touch) => {
    const move = new Shared()
    move.set('pad', pad, 0)
    move.set('touch', touch, 0)
    expect(move.value.x).toBe(0.2)
  })
})

describe('the keyboard', () => {
  const half = Math.SQRT1_2

  it.each<[way: string, keys: ActionId[], x: number, y: number]>([
    ['forwards', ['forward'], 0, 1],
    ['backwards', ['back'], 0, -1],
    ['to the left', ['left'], -1, 0],
    ['to the right', ['right'], 1, 0],
    ['at an angle, but no faster', ['forward', 'right'], half, half],
    ['backwards at an angle, but no faster', ['left', 'back'], -half, -half],
    ['nowhere with two opposite keys', ['left', 'right'], 0, 0],
    ['aside with three keys', ['forward', 'left', 'back'], -1, 0],
    ['nowhere with all four', ['forward', 'left', 'back', 'right'], 0, 0],
  ])('walks %s, and never turns the view', (_, keys, x, y) => {
    const intents = walker()
    for (const id of keys) intents.press(id, 'keys', id)
    expect(intents.move.value).toEqual({ x: expect.closeTo(x), y: expect.closeTo(y) })
    expect(intents.turn.value).toEqual(nowhere)
  })

  it.each<[way: string, keys: ActionId[], x: number, y: number]>([
    ['left', ['turnLeft'], -1, 0],
    ['right', ['turnRight'], 1, 0],
    ['up', ['lookUp'], 0, 1],
    ['down', ['lookDown'], 0, -1],
    ['nowhere with two opposite keys', ['lookUp', 'lookDown'], 0, 0],
  ])('looks %s, and never takes a step', (_, keys, x, y) => {
    const intents = walker()
    for (const id of keys) intents.press(id, 'keys', id)
    expect(intents.turn.value).toEqual({ x, y })
    expect(intents.move.value).toEqual(nowhere)
  })

  it('steers a car, and leaves the pedals out of it', () => {
    const intents = new Intents()
    intents.enter('driver')
    intents.press('steerRight', 'keys', 'KeyD')
    intents.press('gas', 'keys', 'KeyW')
    expect(intents.move.value).toEqual({ x: 1, y: 0 })
    intents.lift('steerRight', 'KeyD')
    intents.press('steerLeft', 'keys', 'KeyA')
    expect(intents.move.value).toEqual({ x: -1, y: 0 })
  })

  it('goes on with the keys that are still down, whichever goes up first', () => {
    const intents = walker()
    intents.press('forward', 'keys', 'KeyW')
    intents.press('right', 'keys', 'KeyD')
    intents.lift('right', 'KeyD')
    expect(intents.move.value).toEqual({ x: 0, y: 1 })
    intents.press('right', 'keys', 'KeyD')
    intents.lift('forward', 'KeyW')
    expect(intents.move.value).toEqual({ x: 1, y: 0 })
    // From one side to the other, with both down for a moment.
    intents.press('left', 'keys', 'KeyA')
    expect(intents.move.value).toEqual(nowhere)
    intents.lift('right', 'KeyD')
    expect(intents.move.value).toEqual({ x: -1, y: 0 })
    intents.lift('left', 'KeyA')
    expect(intents.move.value).toEqual(nowhere)
  })

  it('walks until the last of two keys for the same way is up, and is no faster with both', () => {
    const intents = walker()
    intents.press('forward', 'keys', 'KeyW')
    intents.press('forward', 'keys', 'Numpad8')
    expect(intents.move.value).toEqual({ x: 0, y: 1 })
    intents.lift('forward', 'KeyW')
    expect(intents.move.value).toEqual({ x: 0, y: 1 })
    intents.lift('forward', 'Numpad8')
    expect(intents.move.value).toEqual(nowhere)
  })

  it('walks while the stick of a gamepad looks around, and neither ends the other', () => {
    const intents = walker()
    intents.press('forward', 'keys', 'KeyW')
    intents.turn.set('pad', 0.4, 0)
    expect([intents.move.value, intents.turn.value]).toEqual([
      { x: 0, y: 1 },
      { x: 0.4, y: 0 },
    ])
    intents.turn.set('pad', 0, 0)
    expect([intents.move.device, intents.turn.device]).toEqual(['keys', undefined])
  })
})

describe('a press', () => {
  it('means nothing where there is no such action, or where the realm cannot do it', () => {
    const intents = walker('weapons')
    const acted = vi.fn()
    intents.onAction = acted
    expect(intents.press('gas', 'keys', 'KeyW')).toBe(false)
    expect(intents.press('fire', 'mouse', 'mouse 0')).toBe(false)
    expect(intents.press('reload', 'keys', 'KeyR')).toBe(false)
    intents.enter('chat')
    expect(intents.press('jump', 'keys', 'Space')).toBe(false)
    expect([held(intents), intents.take()]).toEqual([[], []])
    expect(acted).not.toHaveBeenCalled()
  })

  it('does not need a realm, or anybody who listens', () => {
    const intents = new Intents()
    expect(intents.press('dismiss', 'keys', 'Escape')).toBe(true)
    intents.enter('foot')
    expect([intents.press('duck', 'keys', 'KeyC'), intents.press('jump', 'keys', 'Space')]).toEqual([false, true])
  })

  it('does an action that happens once at that moment, and leaves nothing held', () => {
    const intents = walker()
    const acted = vi.fn()
    intents.onAction = acted
    expect(intents.press('interact', 'pad', 'pad 2')).toBe(true)
    expect(acted.mock.calls).toEqual([['interact', 'pad']])
    intents.lift('interact', 'pad 2')
    expect(acted).toHaveBeenCalledTimes(1)
    expect([intents.holds('interact'), intents.take()]).toEqual([false, []])
    intents.press('interact', 'touch', 'finger 4')
    expect(acted).toHaveBeenLastCalledWith('interact', 'touch')
  })

  it('is told with its release in the right order, also when both come between two steps, and only once', () => {
    const intents = walker()
    intents.press('duck', 'touch', 'finger 2')
    intents.press('jump', 'keys', 'Space')
    intents.lift('jump', 'Space')
    intents.press('jump', 'keys', 'Space')
    intents.lift('duck', 'finger 2')
    intents.lift('jump', 'Space')
    const [duck, jump] = [
      { id: 'duck', device: 'touch', source: 'finger 2' },
      { id: 'jump', device: 'keys', source: 'Space' },
    ]
    expect(intents.take()).toMatchObject([
      { ...duck, down: true },
      { ...jump, down: true },
      { ...jump, down: false },
      { ...jump, down: true },
      { ...duck, down: false },
      { ...jump, down: false },
    ])
    expect(intents.take()).toEqual([])
  })

  it('is one press while a trigger goes further down and comes back a little', () => {
    const intents = new Intents()
    intents.enter('driver')
    intents.press('gas', 'pad', 'pad 7', 0.36)
    for (const level of [0.8, 1, 0.21]) {
      expect(intents.adjust('gas', 'pad 7', level)).toBe(true)
      expect([intents.level('gas'), intents.holds('gas')]).toEqual([level, true])
    }
    intents.lift('gas', 'pad 7')
    expect(intents.level('gas')).toBe(0)
    expect(intents.take().map(edge => edge.down)).toEqual([true, false])
    // Without a fresh press there is nothing to push further.
    expect([intents.adjust('gas', 'pad 7', 1), intents.level('gas')]).toEqual([false, 0])
  })

  it('begins anew when it comes again and nobody told that it had ended, and the one before was no letting go', () => {
    const intents = walker()
    intents.press('fire', 'mouse', 'mouse 0')
    intents.press('fire', 'mouse', 'mouse 0')
    expect(intents.take().map(({ down, cancelled }) => [down, !!cancelled])).toEqual([
      [true, false],
      [false, true],
      [true, false],
    ])
  })

  it('lasts until the last of two devices lets go, and the one that presses harder counts', () => {
    const key = ['keys', 'KeyW', 1] as const
    const trigger = ['pad', 'pad 7', 0.4] as const
    const orders = [
      [key, trigger],
      [trigger, key],
    ] as const
    for (const pressed of orders)
      for (const [first, last] of orders) {
        const intents = new Intents()
        intents.enter('driver')
        for (const [device, source, level] of pressed) intents.press('gas', device, source, level)
        const levels = [intents.level('gas')]
        for (const [, source] of [first, last]) {
          intents.lift('gas', source)
          levels.push(intents.level('gas'))
        }
        expect(levels, `${pressed[0][1]} came first, ${first[1]} goes first`).toEqual([1, last[2], 0])
        expect(intents.take().map(edge => edge.source)).toEqual([pressed[0][1], pressed[1][1], first[1], last[1]])
      }
  })

  it('is not ended by a release of something else, and is ended only once', () => {
    const intents = walker()
    intents.press('fire', 'touch', 'finger 1')
    intents.lift('fire', 'finger 2')
    intents.lift('jump', 'finger 1')
    intents.lift('aim', 'mouse 2')
    expect(intents.holds('fire')).toBe(true)
    intents.lift('fire', 'finger 1')
    intents.lift('fire', 'finger 1')
    expect(intents.take().map(edge => edge.down)).toEqual([true, false])
  })

  it('that was taken away is told apart from one that was let go of', () => {
    const intents = walker()
    for (const source of ['finger 1', 'finger 2']) intents.press('fire', 'touch', source)
    intents.lift('fire', 'finger 1')
    intents.lift('fire', 'finger 2', true)
    const ends = intents.take().filter(edge => !edge.down)
    expect(ends.map(edge => !!edge.cancelled)).toEqual([false, true])
  })

  it('with a third finger leaves the thumb on the stick alone', () => {
    const intents = walker()
    intents.move.set('touch', 0.3, 0.9)
    intents.rim = true
    for (const id of ['jump', 'duck', 'fire'] as const) {
      intents.press(id, 'touch', 'finger 3')
      intents.lift(id, 'finger 3')
      expect([intents.move.device, intents.move.value, intents.rim]).toEqual(['touch', { x: 0.3, y: 0.9 }, true])
    }
  })
})

describe('a device that is gone', () => {
  it('lets go of all it held, as something that was taken away, and of nothing that others hold', () => {
    const intents = walker()
    intents.press('forward', 'keys', 'KeyW')
    intents.press('fire', 'mouse', 'mouse 0')
    intents.press('fire', 'pad', 'pad 7')
    intents.press('jump', 'pad', 'pad 0')
    intents.move.set('pad', 1, 0)
    intents.turn.set('pad', 1, 0)
    intents.take()
    intents.quit('pad')
    expect(intents.take()).toEqual([
      { id: 'fire', down: false, device: 'pad', source: 'pad 7', cancelled: true },
      { id: 'jump', down: false, device: 'pad', source: 'pad 0', cancelled: true },
    ])
    expect(held(intents)).toEqual(['forward', 'fire'])
    expect([intents.move.value, intents.turn.value]).toEqual([{ x: 0, y: 1 }, nowhere])
    // It can go only once, and its buttons say nothing any more.
    intents.quit('pad')
    intents.lift('fire', 'pad 7')
    expect(intents.take()).toEqual([])
  })

  it('stops walking with the cross of a gamepad, too, if the player has chosen that', () => {
    const intents = walker()
    intents.press('forward', 'pad', 'pad 12')
    expect(intents.move.value).toEqual({ x: 0, y: 1 })
    intents.quit('pad')
    expect(intents.move.value).toEqual(nowhere)
  })
})

describe('another context', () => {
  const walking = (context: Context) => context === 'foot' || context === 'build'

  it('lets go of everything, unless you are on foot before and after', () => {
    for (const from of contexts)
      for (const to of contexts) {
        if (from === to || (walking(from) && walking(to))) continue
        const way = `from ${from} to ${to}`
        const intents = new Intents()
        intents.can = () => true
        intents.enter(from)
        for (const id of holdable) intents.press(id, 'pad', id)
        intents.move.set('touch', 0, 1)
        intents.turn.set('pad', 1, 0)
        intents.rim = true
        const { round } = intents
        expect(intents.enter(to), way).toBe(true)
        expect([intents.context, intents.round], way).toEqual([to, round + 1])
        expect([held(intents), intents.move.value, intents.turn.value, intents.rim], way).toEqual([
          [],
          nowhere,
          nowhere,
          false,
        ])
        // What is still down goes up one day, and that belongs to the past.
        for (const id of holdable) intents.lift(id, id)
        intents.quit('pad')
        expect(intents.take(), way).toEqual([])
      }
  })

  it('lets you walk on when you begin to build and when you stop', () => {
    const intents = walker()
    const both: ActionId[] = ['forward', 'slow', 'sprint', 'jump', 'duck', 'duckWhile', 'turnLeft', 'lookUp']
    for (const id of both) intents.press(id, 'keys', id)
    intents.move.set('touch', 0.5, 0)
    intents.rim = true
    const { round } = intents
    intents.take()
    for (const next of ['build', 'foot'] as const) {
      expect(intents.enter(next)).toBe(false)
      expect([intents.context, intents.round, intents.rim]).toEqual([next, round, true])
      expect(held(intents)).toEqual(both)
      expect([intents.move.device, intents.move.value]).toEqual(['touch', { x: 0.5, y: 0 }])
      expect(intents.take()).toEqual([])
    }
  })

  it('takes the weapon out of your hands when you build, and gives it back only for a fresh press', () => {
    const intents = walker()
    intents.press('fire', 'touch', 'finger 1')
    intents.press('aim', 'mouse', 'mouse 2')
    intents.press('fire', 'pad', 'pad 7')
    intents.take()
    intents.enter('build')
    const ends = intents.take().map(({ id, source, down, cancelled }) => [id, source, down, cancelled])
    expect(ends).toHaveLength(3)
    expect(ends).toEqual(
      expect.arrayContaining([
        ['fire', 'finger 1', false, true],
        ['fire', 'pad 7', false, true],
        ['aim', 'mouse 2', false, true],
      ]),
    )
    intents.enter('foot')
    expect(held(intents)).toEqual([])
    intents.lift('fire', 'finger 1')
    expect(intents.take()).toEqual([])
    intents.press('fire', 'touch', 'finger 1')
    expect(intents.take()).toMatchObject([{ id: 'fire', down: true }])
  })

  it('is none when you are there already, however often the page looks', () => {
    for (const context of contexts) {
      const intents = new Intents()
      intents.can = () => true
      intents.enter(context)
      for (const id of holdable) intents.press(id, 'pad', id)
      intents.move.set('touch', 1, 0)
      const [before, { round }] = [held(intents), intents]
      for (let picture = 0; picture < 3; picture++) expect(intents.enter(context), context).toBe(false)
      expect([held(intents), intents.round], context).toEqual([before, round])
      expect(intents.move.value, context).toEqual({ x: 1, y: 0 })
      // On a fast screen there are more pictures than steps, and a tap has to last until the next step.
      expect(new Set(intents.take().map(edge => edge.id)), context).toEqual(new Set(before))
    }
  })

  it('never makes an accelerator of a trigger, or a trigger of an accelerator', () => {
    const intents = walker()
    intents.press('fire', 'pad', 'pad 7')
    intents.enter('driver')
    expect(intents.level('gas')).toBe(0)
    intents.lift('fire', 'pad 7')
    intents.press('gas', 'pad', 'pad 7', 0.7)
    expect(intents.level('gas')).toBe(0.7)
    intents.enter('foot')
    expect([held(intents), intents.take()]).toEqual([[], []])
  })

  it('can come from the press itself, and then nothing that was held goes on behind the window', () => {
    const intents = walker()
    intents.onAction = () => intents.enter('menu')
    intents.press('forward', 'keys', 'KeyW')
    intents.press('fire', 'mouse', 'mouse 0')
    expect(intents.press('menu', 'keys', 'Escape')).toBe(true)
    expect([held(intents), intents.move.value, intents.take()]).toEqual([[], nowhere, []])
  })
})

describe('letting go of everything', () => {
  it('forgets a tap that the simulation has not seen yet', () => {
    const intents = walker()
    intents.press('fire', 'touch', 'finger 1')
    intents.lift('fire', 'finger 1')
    intents.clear()
    expect(intents.take()).toEqual([])
  })

  it('can happen twice, and a press after that is a fresh one, also with a key that never went up', () => {
    const intents = walker()
    intents.press('forward', 'keys', 'KeyW')
    intents.clear()
    intents.clear()
    expect([held(intents), intents.move.value]).toEqual([[], nowhere])
    intents.press('forward', 'keys', 'KeyW')
    expect(intents.move.value).toEqual({ x: 0, y: 1 })
    expect(intents.take()).toMatchObject([{ id: 'forward', down: true }])
  })
})

/** Numbers from 0 up to 1 that look like chance, and are the same in every run. */
function chance(seed: number) {
  let n = seed
  return () => {
    n = (n * 48_271) % 2_147_483_647
    return n / 2_147_483_647
  }
}

describe('thousands of events in any order', () => {
  it('never leave anything held by a finger, key or button that has let go of it', () => {
    const random = chance(27)
    const one = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
    const contacts: readonly (readonly [Device, string])[] = [
      ['touch', 'finger 1'],
      ['touch', 'finger 2'],
      ['touch', 'finger 3'],
      ['keys', 'KeyW'],
      ['keys', 'Space'],
      ['mouse', 'mouse 0'],
      ['pad', 'pad 0'],
      ['pad', 'pad 7'],
    ]
    const intents = walker()
    /** What is down, and what it was pressed for. */
    const down = new Map<string, ActionId>()
    /** What each of them has a right to hold. */
    const right = new Map<string, ActionId>()
    /** The same, as somebody knows it who only hears of presses and releases. */
    const heard = new Map<string, ActionId>()
    const forget = () => {
      right.clear()
      heard.clear()
    }
    for (let i = 0; i < 3000; i++) {
      const [device, source] = one(contacts)
      const pressed = down.get(source)
      const kind = random()
      if (kind < 0.85 && pressed) {
        intents.lift(pressed, source, random() < 0.3)
        down.delete(source)
        right.delete(source)
      } else if (kind < 0.85) {
        const id = one(holdable)
        down.set(source, id)
        if (intents.press(id, device, source)) right.set(source, id)
      } else if (kind < 0.9) {
        intents.quit(device)
        for (const [other, its] of contacts) if (other === device) right.delete(its)
      } else if (kind < 0.98) {
        const next = one(['foot', 'build', 'foot', 'build', 'driver', 'menu'] as const)
        if (intents.enter(next)) forget()
        else for (const [its, id] of right) if (!works(id, next, intents.can)) right.delete(its)
      } else {
        intents.clear()
        forget()
      }
      if (random() < 0.5) continue // this time both come between two steps
      for (const edge of intents.take())
        if (edge.down) heard.set(edge.source, edge.id)
        else heard.delete(edge.source)
      expect(new Set(held(intents)), `after event ${i}`).toEqual(new Set(right.values()))
      expect(Object.fromEntries(heard), `after event ${i}`).toEqual(Object.fromEntries(right))
    }
  })
})

describe('arrows on the screen', () => {
  it('are no stick: one press of them lasts, which somebody else looks after', () => {
    const intents = walker()
    intents.press('forward', 'touch', 'finger 1')
    intents.press('turnLeft', 'touch', 'finger 2')
    expect([intents.move.value, intents.turn.value]).toEqual([nowhere, nowhere])
    expect(intents.take().map(({ id, down }) => [id, down])).toEqual([
      ['forward', true],
      ['turnLeft', true],
    ])
    intents.press('forward', 'keys', 'KeyW')
    intents.press('turnLeft', 'keys', 'ArrowLeft')
    expect([intents.move.value, intents.turn.value]).toEqual([
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ])
    // The finger still lies there, and does not hold what the key has let go of.
    intents.lift('forward', 'KeyW')
    expect(intents.move.value).toEqual(nowhere)
  })
})

describe('a keyboard', () => {
  it.each<[ActionId, Context]>([
    ['forward', 'foot'],
    ['left', 'build'],
    ['gas', 'driver'],
    ['steerRight', 'driver'],
    ['brake', 'driver'],
  ])('is known by the one who walks or drives with it: %s', (id, context) => {
    const intents = walker()
    intents.enter(context)
    for (const device of ['touch', 'pad', 'mouse'] as const) intents.press(id, device, device)
    expect(intents.keyed).toBe(false)
    intents.press(id, 'keys', 'a key')
    expect(intents.keyed).toBe(true)
    intents.lift(id, 'a key')
    expect(intents.keyed).toBe(false)
  })

  it('is not known by a key that does something else, such as a jump', () => {
    const intents = walker()
    intents.press('jump', 'keys', 'Space')
    intents.press('turnLeft', 'keys', 'ArrowLeft')
    expect(intents.keyed).toBe(false)
  })
})
