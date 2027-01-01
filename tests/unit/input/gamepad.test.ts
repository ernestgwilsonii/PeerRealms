/**
 * Gamepads. No browser is needed: every test shows the module what `navigator.getGamepads()` would give, one picture
 * after the other, and looks what comes of it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionId, Context } from '../../../web/src/input/actions.ts'
import type { Point } from '../../../web/src/input/axes.ts'
import { Bindings } from '../../../web/src/input/bindings.ts'
import { Introduction, type PadState, Pads } from '../../../web/src/input/gamepad.ts'
import { type InHands, onHalf, reach } from '../../../web/src/input/halves.ts'
import { Intents } from '../../../web/src/input/intents.ts'
import { type Hand, type Settings, settingsFrom } from '../../../web/src/input/settings.ts'

/** The order in which browsers count the buttons of a gamepad that they know. Up, Down, Left and Right are the cross. */
const names = [
  'South',
  'East',
  'West',
  'North',
  'LB',
  'RB',
  'LT',
  'RT',
  'View',
  'Menu',
  'L3',
  'R3',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
] as const
type Button = (typeof names)[number]
const numberOf = (button: Button) => names.indexOf(button)

/** A gamepad as the browser shows it, and what the hands do with it. */
class Fake implements PadState {
  index = 0
  id = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)'
  mapping = 'standard'
  axes = [0, 0, 0, 0]
  buttons = names.map(() => ({ pressed: false, value: 0 }))

  constructor(more: Partial<PadState> = {}) {
    Object.assign(this, more)
  }

  /** Browsers count to the right and down. So `left(0, -1)` pushes the left stick forwards. */
  left(x: number, y: number) {
    this.axes.splice(0, 2, x, y)
  }

  right(x: number, y: number) {
    this.axes.splice(2, 2, x, y)
  }

  /** Chrome, Firefox and Safari all call a trigger pressed when it is only a tenth of the way down. */
  pull(button: Button, value: number) {
    this.buttons[numberOf(button)] = { pressed: value > 0.1, value }
  }

  press(...buttons: Button[]) {
    for (const button of buttons) this.pull(button, 1)
  }

  release(...buttons: Button[]) {
    for (const button of buttons) this.pull(button, 0)
  }
}

let settings: Settings
let intents: Intents
let pads: Pads
/** What the browser shows. */
let there: (PadState | null)[]
let now: number
let did: ActionId[]

beforeEach(() => {
  settings = settingsFrom({})
  intents = new Intents()
  intents.context = 'foot'
  // A realm where everything is possible.
  intents.can = () => true
  leads({})
  const bindings = new Bindings(
    () => settings,
    () => false,
  )
  pads = new Pads(intents, bindings, () => settings)
  there = [null, null, null, null]
  now = 1000
  did = []
})

/** What the page does: some actions open or close something, and with that the context changes at once. */
function leads(to: Partial<Record<ActionId, Context>>) {
  intents.onAction = id => {
    did.push(id)
    if (to[id]) intents.enter(to[id])
  }
}

/** So many pictures later. True when a gamepad was used in the last one. */
function frames(count = 1, ms = 16) {
  let used = false
  for (let i = 0; i < count; i++) {
    now += ms
    used = pads.poll(there, now)
  }
  return used
}

/** Plugs one in. Nothing is pressed on it unless you say so. */
function plug(more: Partial<PadState> = {}, ...held: Button[]) {
  const pad = new Fake(more)
  pad.press(...held)
  there[pad.index] = pad
  frames()
  return pad
}

function unplug(pad: PadState) {
  there[pad.index] = null
  frames()
}

function tap(pad: Fake, ...buttons: Button[]) {
  pad.press(...buttons)
  frames()
  pad.release(...buttons)
  frames()
}

/** One that somebody is playing with already. The Home button does nothing in the game. */
function inHand(more: Partial<PadState> = {}) {
  const pad = plug(more)
  tap(pad, 'Home')
  later()
  return pad
}

/** Nobody changes from one gamepad to another in less than a tenth of a second. */
const later = () => void frames(10)

/** What has begun since the last time we asked: what happens once, and what is held. */
const began = () => [
  ...did.splice(0),
  ...intents
    .take()
    .filter(edge => edge.down)
    .map(edge => edge.id),
]

const rounded = ({ x, y }: Point) => [x, y].map(v => Math.round(v * 1000) / 1000 || 0)
/** To the right and forwards. 1 is as fast as you can. */
const walk = () => rounded(intents.move.value)
/** To the right and up. */
const look = () => rounded(intents.turn.value)

const nothing = [0, 0]

describe('a stick', () => {
  it.each<Context>(['foot', 'build', 'driver'])('moves you on the left and turns the view on the right (%s)', where => {
    intents.context = where
    const pad = inHand()
    pad.left(0, -1)
    pad.right(1, 0)
    frames()
    expect({ walk: walk(), look: look() }).toEqual({ walk: [0, 1], look: [1, 0] })
    pad.left(-1, 0)
    pad.right(0, -1)
    frames()
    expect({ walk: walk(), look: look() }).toEqual({ walk: [-1, 0], look: [0, 1] })
    pad.left(0, 0)
    frames()
    expect({ walk: walk(), look: look() }).toEqual({ walk: nothing, look: [0, 1] })
  })

  it('does nothing when it is worn and does not quite come back, whatever the other one does', () => {
    const pad = inHand()
    pad.left(0.1, -0.1)
    pad.right(-0.15, 0)
    expect(frames()).toBe(false)
    expect({ walk: walk(), look: look() }).toEqual({ walk: nothing, look: nothing })
    pad.right(-0.16, 0)
    frames()
    expect(walk()).toEqual(nothing)
    expect(look()[0]).toBeLessThan(0)
  })

  it('counts from where the player wants it to', () => {
    settings = settingsFrom({ dead: 0.4 })
    const pad = inHand()
    pad.left(0.4, 0)
    frames()
    expect(walk()).toEqual(nothing)
    pad.left(0.42, 0)
    frames()
    expect(walk()[0]).toBeGreaterThan(0)
  })

  it('makes you walk slowly with a small push, and no faster at an angle than straight on', () => {
    const pad = inHand()
    const speed = (x: number, y: number) => {
      pad.left(x, y)
      frames()
      return Math.hypot(...walk())
    }
    expect(speed(0, -0.2)).toBeLessThan(0.1)
    // Half of the way that is left after the dead zone.
    expect(speed(0, -0.575)).toBeCloseTo(0.5)
    expect(speed(0, -1)).toBe(1)
    // Many gamepads let the stick go into the corners of a square.
    expect(speed(1, -1)).toBeCloseTo(1, 2)
  })

  it('counts at the first push after the gamepad was plugged in', () => {
    const pad = plug()
    frames(10)
    pad.left(0, -1)
    expect(frames()).toBe(true)
    expect(walk()).toEqual([0, 1])
  })

  it('has to come back to the middle first when it was held as the gamepad appeared', () => {
    const pad = plug({ axes: [0, -1, 1, 0] })
    expect(frames(10)).toBe(false)
    expect({ walk: walk(), look: look() }).toEqual({ walk: nothing, look: nothing })
    pad.left(0, 0)
    frames()
    pad.left(0, -1)
    frames()
    // The other one is still held.
    expect({ walk: walk(), look: look() }).toEqual({ walk: [0, 1], look: nothing })
  })

  it.each([
    [0.16, 0],
    [0.2, 0],
    [0.11, 0.11],
    [0, -0.29],
  ])('counts with its first real push when it is so worn that it rests at %d, %d', (x, y) => {
    const pad = plug({ axes: [x, y, x, y] })
    for (const context of ['foot', 'driver', 'foot'] as const) {
      intents.enter(context)
      pad.left(x, y)
      pad.right(x, y)
      frames(20)
      expect({ context, walk: walk(), look: look() }).toEqual({ context, walk: nothing, look: nothing })
      pad.left(0, -1)
      pad.right(1, 0)
      frames()
      expect({ context, walk: walk(), look: look() }).toEqual({ context, walk: [0, 1], look: [1, 0] })
    }
  })

  it('does not go on doing in a car what a light push did on foot, until it is pushed again', () => {
    const pad = inHand()
    pad.left(0.25, 0)
    frames()
    expect(walk()[0]).toBeGreaterThan(0)
    intents.enter('driver')
    frames(60)
    expect(walk()).toEqual(nothing)
    pad.left(0.5, 0)
    frames()
    expect(walk()[0]).toBeGreaterThan(0)
  })
})

describe('a button', () => {
  // The gamepad column of the tables in section 3 of the brief.
  it.each<[ActionId, Button, Context]>([
    ['sprint', 'L3', 'foot'],
    ['jump', 'South', 'foot'],
    ['duck', 'East', 'foot'],
    ['interact', 'West', 'foot'],
    ['choose', 'Up', 'foot'],
    ['drop', 'Down', 'foot'],
    ['inventory', 'View', 'foot'],
    ['menu', 'Menu', 'foot'],
    ['recenter', 'R3', 'foot'],
    ['fire', 'RT', 'foot'],
    ['aim', 'LT', 'foot'],
    ['reload', 'North', 'foot'],
    ['previousWeapon', 'LB', 'foot'],
    ['nextWeapon', 'RB', 'foot'],
    ['slots', 'Right', 'foot'],
    ['secondary', 'Left', 'foot'],
    ['gas', 'RT', 'driver'],
    ['brake', 'LT', 'driver'],
    ['handbrake', 'South', 'driver'],
    ['horn', 'North', 'driver'],
    ['exit', 'West', 'driver'],
    ['seat', 'Up', 'driver'],
    ['exit', 'West', 'passenger'],
    ['seat', 'Up', 'passenger'],
    ['previousTab', 'LB', 'inventory'],
    ['nextTab', 'RB', 'inventory'],
    ['confirm', 'South', 'inventory'],
    ['dismiss', 'East', 'inventory'],
    ['confirm', 'South', 'menu'],
    ['dismiss', 'East', 'menu'],
    // Without a keyboard there is no other way out of the chat.
    ['dismiss', 'East', 'chat'],
  ])('does "%s" with %s, and nothing else (%s)', (action, button, where) => {
    intents.context = where
    const pad = inHand()
    pad.press(button)
    expect(frames()).toBe(true)
    expect(began()).toEqual([action])
  })

  it('does not drive for a passenger', () => {
    intents.context = 'passenger'
    const pad = inHand()
    tap(pad, 'RT', 'LT', 'South', 'L3')
    expect(began()).toEqual([])
  })

  it.each<[ActionId, Button, Context]>([
    ['interact', 'West', 'foot'],
    ['place', 'RT', 'build'],
    ['horn', 'North', 'driver'],
    ['confirm', 'South', 'inventory'],
  ])('does "%s" once for each press, however long %s is held (%s)', (action, button, where) => {
    intents.context = where
    const pad = inHand()
    pad.press(button)
    frames(60)
    expect(began()).toEqual([action])
    pad.release(button)
    frames()
    tap(pad, button)
    expect(began()).toEqual([action])
  })

  it('holds something until it is let go of, which counts as meant', () => {
    const pad = inHand()
    pad.press('RT')
    frames(60)
    expect(intents.holds('fire')).toBe(true)
    pad.release('RT')
    frames()
    expect(intents.holds('fire')).toBe(false)
    expect(intents.take()).toMatchObject([
      { id: 'fire', down: true, device: 'pad' },
      { id: 'fire', down: false, device: 'pad', cancelled: false },
    ])
  })

  it('does what the player has chosen for it instead', () => {
    settings = settingsFrom({ pad: { jump: [numberOf('North'), numberOf('RB')], reload: [], nextWeapon: [] } })
    const pad = inHand()
    tap(pad, 'South')
    expect(began()).toEqual([])
    pad.press('North')
    frames()
    pad.press('RB')
    frames()
    expect(began()).toEqual(['jump', 'jump'])
    // The first one pressed is the first one let go of. The other still holds it, and that is no new jump.
    pad.release('North')
    frames()
    expect(intents.holds('jump')).toBe(true)
    expect(began()).toEqual([])
    pad.release('RB')
    frames()
    expect(intents.holds('jump')).toBe(false)
  })
})

describe('a trigger', () => {
  it('is as strong as it is pulled', () => {
    intents.context = 'driver'
    const pad = inHand()
    for (const value of [0.5, 1, 0.75]) {
      pad.pull('RT', value)
      frames()
      expect(intents.level('gas')).toBe(value)
    }
    expect(intents.level('brake')).toBe(0)
  })

  it('does nothing while a finger only rests on it', () => {
    const pad = inHand()
    for (const value of [0.05, 0.12, 0.09, 0.2, 0.09, 0.34]) {
      pad.pull('RT', value)
      frames()
    }
    expect(began()).toEqual([])
    pad.pull('RT', 0.36)
    frames()
    expect(began()).toEqual(['fire'])
  })

  it('is one press while the finger trembles, until it comes back almost all the way', () => {
    const pad = inHand()
    for (const value of [0.4, 0.3, 0.36, 0.21, 0.5, 0.21]) {
      pad.pull('RT', value)
      frames()
    }
    expect(began()).toEqual(['fire'])
    expect(intents.holds('fire')).toBe(true)
    pad.pull('RT', 0.19)
    frames()
    expect(intents.holds('fire')).toBe(false)
  })

  it('is pulled all the way when the browser only says that it is pressed', () => {
    intents.context = 'driver'
    const pad = inHand()
    pad.buttons[numberOf('RT')] = { pressed: true, value: 0 }
    frames()
    expect(intents.level('gas')).toBe(1)
  })
})

describe('what is held while the context changes', () => {
  it.each<[ActionId, Context, ActionId, Context]>([
    ['fire', 'foot', 'gas', 'driver'],
    ['gas', 'driver', 'fire', 'foot'],
  ])('ends, and "%s" (%s) never becomes "%s" (%s) before a fresh press', (first, from, second, to) => {
    intents.context = from
    const pad = inHand()
    pad.press('RT')
    frames()
    expect(began()).toEqual([first])
    intents.enter(to)
    frames(60)
    // The finger grows tired and pulls again, but it never lets go.
    for (const value of [0.25, 1]) {
      pad.pull('RT', value)
      frames()
    }
    expect(began()).toEqual([])
    pad.release('RT')
    frames()
    pad.press('RT')
    frames()
    expect(began()).toEqual([second])
  })

  it('does not steer before the stick was in the middle again', () => {
    const pad = inHand()
    pad.left(0.6, -0.8)
    frames()
    expect(walk()).toEqual([0.6, 0.8])
    intents.enter('driver')
    expect(frames(10)).toBe(false)
    expect(walk()).toEqual(nothing)
    pad.left(0.05, 0.05)
    frames()
    pad.left(1, 0)
    frames()
    expect(walk()).toEqual([1, 0])
  })

  it.each<[string, Context[]]>([
    ['at the moment you got into a car', ['driver']],
    ['while the page was hidden and drew no pictures', ['inactive', 'foot']],
  ])('has to be pressed again when it went down %s', (_, way) => {
    const pad = inHand()
    pad.press('RT')
    for (const next of way) intents.enter(next)
    frames(10)
    expect(began()).toEqual([])
    pad.release('RT')
    frames()
    pad.press('RT')
    frames()
    expect(began()).toHaveLength(1)
  })

  it('goes on from walking to building, where it means the same', () => {
    const pad = inHand()
    pad.left(0, -1)
    pad.press('L3')
    frames()
    intents.enter('build')
    frames(10)
    expect(walk()).toEqual([0, 1])
    expect(intents.holds('sprint')).toBe(true)
    expect(began()).toEqual(['sprint'])
  })

  it('does not fire again by itself when you stop building', () => {
    const pad = inHand()
    pad.press('RT')
    frames()
    intents.enter('build')
    frames(10)
    intents.enter('foot')
    frames(10)
    expect(intents.holds('fire')).toBe(false)
    // One shot, and nothing was placed.
    expect(began()).toEqual(['fire'])
  })

  it('can be pressed again after the weapon was taken away from a finger on the trigger', () => {
    const pad = inHand()
    pad.press('RT')
    frames()
    intents.can = () => false
    frames(10)
    pad.release('RT')
    frames()
    intents.can = () => true
    began()
    tap(pad, 'RT')
    expect(began()).toEqual(['fire'])
    expect(intents.holds('fire')).toBe(false)
  })

  it('does not act in the window that another button opens in the same moment', () => {
    leads({ menu: 'menu' })
    const pad = inHand()
    pad.press('Menu', 'Up')
    frames(3)
    expect(began()).toEqual(['menu'])
    pad.release('Up')
    frames()
    pad.press('Up')
    frames()
    expect(began()).toEqual(['up'])
  })

  it('does not go on for ever when another button lets go of everything', () => {
    // The page does this when you go back to where people arrive.
    intents.onAction = id => {
      if (id === 'respawn') intents.clear()
    }
    settings = settingsFrom({ pad: { respawn: [numberOf('LB')], previousWeapon: [] } })
    const pad = inHand()
    pad.press('RT')
    frames()
    expect(intents.holds('fire')).toBe(true)
    pad.press('LB')
    frames()
    pad.release('LB', 'RT')
    frames(10)
    expect(intents.holds('fire')).toBe(false)
  })
})

describe('a list', () => {
  it.each<[Button, ActionId, ActionId]>([
    ['Up', 'choose', 'up'],
    ['South', 'interact', 'confirm'],
  ])('does nothing for the press of %s that has opened it', (button, opens, chooses) => {
    settings = settingsFrom({ pad: { interact: [numberOf('South')], jump: [numberOf('West')] } })
    leads({ [opens]: 'inventory' })
    const pad = inHand()
    pad.press(button)
    frames(60)
    expect(began()).toEqual([opens])
    pad.release(button)
    frames()
    tap(pad, button)
    expect(began()).toEqual([chooses])
  })

  it('does not follow a stick that was walking when it opened', () => {
    leads({ menu: 'menu' })
    const pad = inHand()
    pad.left(0, -1)
    frames()
    pad.press('Menu')
    frames(60)
    expect(began()).toEqual(['menu'])
  })

  it('leaves nothing behind when it closes: neither its button nor the stick acts in the game', () => {
    leads({ dismiss: 'foot' })
    intents.context = 'inventory'
    const pad = inHand()
    pad.left(0, -1)
    frames()
    expect(began()).toEqual(['up'])
    pad.press('East')
    frames()
    expect(walk()).toEqual(nothing)
    frames(60)
    expect(walk()).toEqual(nothing)
    expect(began()).toEqual(['dismiss'])
  })

  it.each<[ActionId, Button, number, number]>([
    ['up', 'Up', 0.3, -0.9],
    ['down', 'Down', -0.3, 0.9],
    ['toLeft', 'Left', -0.9, 0.3],
    ['toRight', 'Right', 0.9, -0.3],
  ])('goes "%s" with the cross, and with the left stick even when it is pushed askew', (way, button, x, y) => {
    intents.context = 'inventory'
    const pad = inHand()
    tap(pad, button)
    expect(began()).toEqual([way])
    pad.left(x, y)
    expect(frames()).toBe(true)
    expect(began()).toEqual([way])
  })

  it('is gone through with either stick, so that nobody has to say first which half they hold', () => {
    intents.context = 'inventory'
    const pad = inHand()
    for (const pushed of ['right', 'left'] as const)
      for (const [y, way] of [
        [1, 'down'],
        [-1, 'up'],
      ] as const) {
        pad[pushed](0, y)
        frames()
        expect(began()).toEqual([way])
        pad[pushed](0, 0)
        frames()
      }
    // Both at once are one step, and the one that is pushed farther has it.
    pad.left(0, 0.7)
    pad.right(0, -1)
    frames()
    expect(began()).toEqual(['up'])
  })

  it('has a button for its choice on each half of the start page and the settings, and only there', () => {
    const pad = inHand()
    for (const [where, does] of [
      ['menu', ['confirm']],
      ['inventory', []],
      ['foot', ['fire']],
    ] as const) {
      intents.context = where
      tap(pad, 'RT')
      expect(began()).toEqual(does)
    }
    intents.context = 'menu'
    tap(pad, 'LT')
    expect(began()).toEqual(['confirm'])
  })

  it.each(['stick', 'cross'])('goes on while the %s is held, first after a moment and then evenly', how => {
    intents.context = 'inventory'
    const pad = inHand()
    if (how === 'stick') pad.left(0, 1)
    else pad.press('Down')
    const steps: number[] = []
    for (let ms = 0; ms < 1000; ms++) {
      frames(1, 1)
      steps.push(...began().map(() => ms))
    }
    expect(steps).toEqual([0, 420, 550, 680, 810, 940])
  })

  it('goes on equally fast at 30, 60 and 120 pictures a second', () => {
    intents.context = 'inventory'
    const pad = inHand()
    const steps = [30, 60, 120].map(rate => {
      pad.left(0, 1)
      frames(2 * rate, 1000 / rate)
      pad.left(0, 0)
      frames()
      return began().length
    })
    expect(steps[0]).toBeGreaterThan(8)
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(1)
  })

  it('does not go faster when the stick is held between two ways and trembles', () => {
    intents.context = 'inventory'
    const pad = inHand()
    for (let i = 0; i < 60; i++) {
      pad.left(0.72 + (i % 2 ? 0.01 : -0.01), 0.72)
      frames()
    }
    expect(began().length).toBeLessThan(8)
  })

  it.each([
    ['down', [0, 1]],
    ['toRight', [1, 0]],
    ['toLeft', [-1, 0]],
  ])('stays with "%s" while the stick is held between two ways and trembles', (way, [x, y]) => {
    intents.context = 'inventory'
    const pad = inHand()
    pad.left(x, y)
    frames()
    for (let i = 0; i < 60; i++) {
      pad.left((x || 1) * (0.7 + (i % 2) * 0.04), y || 0.72)
      frames()
    }
    expect(new Set(began())).toEqual(new Set([way]))
  })

  it.each<[string, Context]>([
    ['shown the gamepad', 'inventory'],
    ['opened the list', 'foot'],
  ])('goes on with the cross, too, when a press before that has only %s', (_, where) => {
    leads({ choose: 'inventory' })
    intents.context = where
    const pad = where === 'foot' ? inHand() : plug({}, 'Up')
    pad.press('Up')
    frames(3)
    pad.release('Up')
    frames()
    began()
    pad.press('Up')
    frames(40)
    expect(began().length).toBeGreaterThan(1)
  })

  it('takes a step at once when the stick goes another way, or comes back and is pushed again', () => {
    intents.context = 'inventory'
    const pad = inHand()
    for (const [x, y] of [
      [0, 1],
      [1, 0],
      [0, 0],
      [1, 0],
    ]) {
      pad.left(x, y)
      frames()
    }
    expect(began()).toEqual(['down', 'toRight', 'toRight'])
  })

  it('takes one step for a push that trembles, and none for a stick that is hardly pushed', () => {
    intents.context = 'inventory'
    const pad = inHand()
    const push = (...way: number[]) => {
      for (const y of way) {
        pad.left(0, y)
        frames()
      }
      return began()
    }
    expect(push(0.3, 0.5, 0.3)).toEqual([])
    expect(push(0.9, 0.6, 0.7, 0.6, 0.7)).toEqual(['down'])
    // It need not come back all the way before the next one.
    expect(push(0.3, 0.9)).toEqual(['down'])
  })

  it('takes one step when the cross and the stick are pushed together', () => {
    intents.context = 'inventory'
    const pad = inHand()
    pad.press('Down')
    pad.left(0, 1)
    frames()
    expect(began()).toEqual(['down'])
  })

  it('takes one step for the first press after the gamepad was unplugged in the middle of it', () => {
    intents.context = 'inventory'
    const pad = inHand()
    pad.left(0, 1)
    frames()
    unplug(pad)
    frames(60)
    began()
    pad.left(0, 0)
    there[0] = pad
    frames()
    pad.press('Down')
    frames()
    expect(began()).toEqual(['down'])
  })
})

describe('plugging in and out', () => {
  it('needs no gamepad at all', () => {
    expect(frames(3)).toBe(false)
    there = []
    expect(frames(3)).toBe(false)
    expect(pads.active).toBeUndefined()
  })

  it('does nothing with the press that made the browser show the gamepad, until the next one', () => {
    const pad = plug({}, 'South')
    expect(frames(30)).toBe(false)
    expect(began()).toEqual([])
    pad.release('South')
    frames()
    pad.press('South')
    expect(frames()).toBe(true)
    expect(began()).toEqual(['jump'])
  })

  it('does nothing with a trigger that was on its way when the gamepad appeared', () => {
    const pad = new Fake()
    there[0] = pad
    for (const value of [0.15, 0.3, 0.6, 1]) {
      pad.pull('RT', value)
      frames()
    }
    expect(began()).toEqual([])
  })

  it('does nothing either with a trigger that was half pulled, also when the browser does not call that pressed', () => {
    const pad = new Fake()
    pad.buttons[numberOf('RT')] = { pressed: false, value: 0.5 }
    there[0] = pad
    frames(30)
    expect(began()).toEqual([])
    pad.release('RT')
    frames()
    pad.pull('RT', 0.5)
    frames()
    expect(began()).toEqual(['fire'])
  })

  it('takes away what an unplugged gamepad held, and only that', () => {
    intents.context = 'driver'
    const pad = inHand()
    intents.press('gas', 'keys', 'KeyW')
    intents.press('steerLeft', 'keys', 'KeyA')
    pad.press('RT', 'South')
    pad.left(1, 0)
    pad.right(1, 0)
    frames()
    expect(walk()).toEqual([1, 0])
    intents.take()
    unplug(pad)
    expect(pads.active).toBeUndefined()
    // The keyboard steers and drives on.
    expect(walk()).toEqual([-1, 0])
    expect(look()).toEqual(nothing)
    expect(intents.holds('gas')).toBe(true)
    expect(intents.holds('handbrake')).toBe(false)
    // Taken away is not let go of: a weapon that is being charged must not fire now.
    const ended = intents.take()
    expect(ended.map(edge => edge.id).sort()).toEqual(['gas', 'handbrake'])
    expect(ended.every(edge => !edge.down && edge.cancelled)).toBe(true)
  })

  it('needs a fresh press when the gamepad comes back with the trigger still held', () => {
    const pad = inHand()
    pad.press('RT')
    frames()
    unplug(pad)
    began()
    there[0] = pad
    frames(10)
    expect(began()).toEqual([])
    pad.release('RT')
    frames()
    pad.press('RT')
    frames()
    expect(began()).toEqual(['fire'])
  })

  it('does not hand over what is held when another model takes the same place between two pictures', () => {
    const pad = inHand()
    pad.press('RT')
    pad.left(0, -1)
    frames()
    const other = new Fake({ id: 'DualSense Wireless Controller', axes: [0, -1, 0, 0] })
    other.press('RT')
    there[0] = other
    frames(10)
    expect(intents.holds('fire')).toBe(false)
    expect(walk()).toEqual(nothing)
  })

  it('leaves the mouse alone while a gamepad comes and goes', () => {
    intents.press('fire', 'mouse', 'mouse 0')
    const pad = inHand()
    tap(pad, 'RT')
    unplug(pad)
    expect(intents.holds('fire')).toBe(true)
  })
})

/** A gamepad that the browser shows without knowing what is where on it. */
const unknown = { id: 'USB Gamepad (Vendor: 0079 Product: 0006)', mapping: '' }

describe('one of two gamepads', () => {
  it.each([
    [0, 1],
    [1, 0],
  ])('moves you when it was pushed last, whichever the browser names first (%i, then %i)', (a, b) => {
    const first = inHand({ index: a })
    const second = inHand({ index: b })
    first.left(1, 0)
    later()
    expect(walk()).toEqual([1, 0])
    second.left(-1, 0)
    frames(10)
    expect(walk()).toEqual([-1, 0])
    expect(pads.active?.index).toBe(b)
  })

  it('stays in charge while the other one lies on its stick', () => {
    intents.context = 'driver'
    const mine = inHand({ index: 0 })
    const other = inHand({ index: 1 })
    other.left(0, 1)
    later()
    pads.onChange = vi.fn()
    mine.press('RT')
    frames(10)
    expect(intents.level('gas')).toBe(1)
    expect(pads.onChange).toHaveBeenCalledTimes(1)
  })

  it.each<[string, Partial<PadState>, (other: Fake) => void]>([
    ['is plugged in with its stick held', { axes: [0, -1, 0, 0] }, () => {}],
    ['has a stick that is worn more than usual', {}, other => other.left(0.3, 0.2)],
    ['is unknown, and has triggers that count as axes and rest at -1', { ...unknown, axes: [0, 0, -1, -1] }, () => {}],
    ['is unknown, and one of its axes moves', { ...unknown, axes: [0, 0, 0, 0] }, other => other.right(-1, 0)],
  ])('stays in charge when the other one %s', (_, more, then) => {
    intents.context = 'driver'
    const mine = inHand()
    mine.press('RT')
    frames()
    const other = plug({ index: 1, ...more })
    frames()
    then(other)
    frames(10)
    expect(intents.level('gas')).toBe(1)
    expect(pads.active?.index).toBe(0)
  })

  it('needs a fresh press for what the other one has taken away', () => {
    const mine = inHand({ index: 0 })
    const other = inHand({ index: 1 })
    mine.press('RT')
    later()
    tap(other, 'South')
    later()
    expect(began()).toEqual(['fire', 'jump'])
    // Back to the first one, whose trigger was held all the time.
    tap(mine, 'South')
    expect(began()).toEqual(['jump'])
    expect(intents.holds('fire')).toBe(false)
  })

  it('is all there is when a program shows it to the browser twice', () => {
    intents.can = () => false
    intents.context = 'driver'
    const both = [inHand({ index: 0 }), inHand({ index: 1 })]
    for (let time = 0; time < 3; time++) {
      for (const pad of both) pad.press('West')
      frames()
      for (const pad of both) pad.release('West')
      later()
    }
    expect(began()).toEqual(['exit', 'exit', 'exit'])
    pads.onChange = vi.fn()
    for (const pad of both) pad.press('RT')
    later()
    expect([intents.level('gas'), began()]).toEqual([1, ['gas']])
    expect(pads.onChange).not.toHaveBeenCalled()
  })

  it('goes on when the other one is unplugged', () => {
    const idle = inHand({ index: 0 })
    const mine = inHand({ index: 1 })
    mine.press('RT')
    frames()
    unplug(idle)
    expect(intents.holds('fire')).toBe(true)
    there[0] = idle
    unplug(mine)
    expect(intents.holds('fire')).toBe(false)
    began()
    tap(idle, 'South')
    expect(began()).toEqual(['jump'])
  })
})

describe('the rest of the page', () => {
  it('hears once when another gamepad is used, or when the one in use is gone', () => {
    const told = vi.fn()
    pads.onChange = told
    const xbox = plug({ index: 0 })
    const sony = plug({ index: 1, id: 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)' })
    expect(told).not.toHaveBeenCalled()
    xbox.press('South')
    // The other one lies still, and that does not hide that this one is used.
    expect(frames()).toBe(true)
    expect(pads.active).toMatchObject({ index: 0, brand: 'xbox', known: true })
    later()
    tap(sony, 'South')
    expect(pads.active).toMatchObject({ index: 1, brand: 'dualshock', known: true })
    frames(10)
    expect(told).toHaveBeenCalledTimes(2)
    unplug(xbox)
    expect(told).toHaveBeenCalledTimes(2)
    unplug(sony)
    frames(10)
    expect(told).toHaveBeenCalledTimes(3)
  })

  it('sees where the sticks are, also while they do nothing yet, so that a worn one can be found', () => {
    const pad = inHand()
    pad.left(0.1, -0.05)
    pad.right(0, 1)
    frames()
    expect(pads.sticks).toEqual([
      { x: 0.1, y: -0.05 },
      { x: 0, y: 1 },
    ])
  })
})

describe('an unknown gamepad', () => {
  it.each<Context>(['foot', 'driver', 'inventory', 'menu'])('is there, but does nothing (%s)', where => {
    intents.context = where
    const pad = inHand(unknown)
    expect(pads.active).toMatchObject({ id: unknown.id, known: false })
    pad.press(...names)
    pad.left(1, -1)
    pad.right(1, -1)
    expect(frames(60)).toBe(false)
    expect(began()).toEqual([])
    expect({ walk: walk(), look: look() }).toEqual({ walk: nothing, look: nothing })
  })

  it('works like any other once the player has shown it to us', () => {
    const pad = inHand(unknown)
    settings = settingsFrom({
      pads: {
        [unknown.id]: {
          axes: [
            [2, -1],
            [3, 1],
            [1, 1],
            [0, -1],
          ],
          // Its third button is where the lowest one is elsewhere, and the first one is on the left of them.
          buttons: [2, 1, 0],
        },
      },
    })
    frames()
    pad.axes = [0, 1, -1, 0]
    frames()
    expect(pads.active?.known).toBe(true)
    expect({ walk: walk(), look: look() }).toEqual({ walk: [1, 0], look: [1, 0] })
    pad.axes = [1, 0, 0, -1]
    frames()
    expect({ walk: walk(), look: look() }).toEqual({ walk: [0, 1], look: [0, 1] })
    tap(pad, 'West')
    expect(began()).toEqual(['jump'])
    tap(pad, 'South')
    expect(began()).toEqual(['interact'])
    // What it was not asked for does nothing, whatever that is on other gamepads.
    tap(pad, 'North', 'RT')
    expect(began()).toEqual([])
  })

  it('has no button where the player has shown us none', () => {
    const buttons = [0, -1, 40]
    settings = settingsFrom({ pads: { [unknown.id]: { axes: [0, 1, 2, 3].map(axis => [axis, 1]), buttons } } })
    const pad = inHand(unknown)
    tap(pad, 'East', 'West')
    expect(began()).toEqual([])
    tap(pad, 'South')
    expect(began()).toEqual(['jump'])
  })

  it.each(['constructor', '__proto__'])('may be called anything, even "%s"', id => {
    inHand({ id, mapping: '' })
    expect(pads.active).toMatchObject({ id, known: false })
  })
})

describe('a gamepad with less on it', () => {
  it('works as far as it goes with one stick and four buttons', () => {
    const pad = plug({ axes: [0, 0], buttons: names.slice(0, 4).map(() => ({ pressed: false, value: 0 })) })
    tap(pad, 'South')
    expect(began()).toEqual(['jump'])
    pad.left(0, -1)
    frames()
    expect({ walk: walk(), look: look() }).toEqual({ walk: [0, 1], look: nothing })
    intents.enter('inventory')
    pad.left(0, 0)
    frames()
    pad.left(0, 1)
    frames()
    expect(began()).toEqual(['down'])
  })

  it('does without an axis that another browser had and this one has not', () => {
    const axes = [
      [0, 1],
      [1, 1],
      [2, 1],
      [9, -1],
    ]
    settings = settingsFrom({ pads: { [unknown.id]: { axes, buttons: [] } } })
    const pad = inHand(unknown)
    pad.right(1, 0)
    frames()
    expect(look()).toEqual([1, 0])
  })
})

describe.each<[Hand, Hand]>([
  ['right', 'left'],
  ['left', 'right'],
])('a gamepad in the %s hand alone', (hand, other) => {
  let half: 'both' | Hand
  let hands: InHands
  beforeEach(() => {
    half = hand
    hands = 'empty'
    const bindings = new Bindings(
      () => settings,
      () => false,
      () => half,
      () => hands,
    )
    pads = new Pads(
      intents,
      bindings,
      () => settings,
      () => half,
    )
  })
  const [trigger, bumper, south, west, east, north, small, stick] = reach[hand].map(i => names[i])

  it.each<Context>(['foot', 'build', 'driver', 'passenger'])(
    'moves with either stick, and never the view (%s)',
    where => {
      intents.context = where
      const pad = inHand()
      const turns = vi.spyOn(intents.turn, 'set')
      for (const pushed of [hand, other]) {
        pad[pushed](0.6, -0.8)
        expect(frames()).toBe(true)
        expect(walk()).toEqual([0.6, 0.8])
        pad[pushed](0, 0)
        frames()
        expect(walk()).toEqual(nothing)
      }
      // What the only stick is for, walking, steering or looking around, is not decided here.
      expect(turns).not.toHaveBeenCalled()
    },
  )

  it('goes by the stick that is pushed farther, and by the one of its half when both are', () => {
    const pad = inHand()
    pad[hand](0, -0.5)
    pad[other](1, 0)
    frames()
    expect(walk()).toEqual([1, 0])
    pad[hand](0, -1)
    frames()
    expect(walk()).toEqual([0, 1])
    pad[hand](0, -0.5)
    pad[other](0.2, 0)
    frames()
    expect(walk()[0]).toBe(0)
    expect(walk()[1]).toBeGreaterThan(0.3)
  })

  it('says once for each picture where its stick is', () => {
    const pad = inHand()
    const moves = vi.spyOn(intents.move, 'set')
    pad[hand](1, 0)
    pad[other](0, 0.3)
    frames(5)
    expect(moves.mock.calls).toEqual(Array(5).fill(['pad', 1, -0]))
  })

  it('takes no notice of a stick on the other half that is worn and does not rest in the middle', () => {
    const pad = inHand({ axes: other === 'left' ? [0.25, 0.1, 0, 0] : [0, 0, 0.25, 0.1] })
    expect(walk()).toEqual(nothing)
    pad[hand](0, -0.2)
    frames()
    expect(walk()[0]).toBe(0)
    expect(walk()[1]).toBeGreaterThan(0)
  })

  it('walks with the only stick of a gamepad that has one', () => {
    const pad = plug({ axes: [0, 0] })
    frames(10)
    pad.left(0, -1)
    frames()
    expect(walk()).toEqual([0, 1])
  })

  it('runs at the rim, and until the stick has come back a little', () => {
    const pad = inHand()
    const runs = [0.9, 0.96, 0.9, 0.87, 0.9, 1, 0].map(far => {
      pad[hand](0, -far)
      frames()
      return intents.rim
    })
    expect(runs).toEqual([false, true, true, false, false, true, false])
  })

  it.each([
    ['one that the browser knows', 'standard'],
    ['one that it does not know', ''],
  ])('does not go on running when it is unplugged, or when another gamepad is used: %s', (_, mapping) => {
    const [first, second] = [inHand({ index: 0 }), inHand({ index: 1, mapping })]
    const run = (pad: Fake) => {
      pad[hand](0, 0)
      later()
      pad[hand](0, -1)
      later()
      return intents.rim
    }
    expect(run(first)).toBe(true)
    tap(second, 'Home')
    expect([intents.rim, walk()]).toEqual([false, nothing])
    expect(run(first)).toBe(true)
    unplug(first)
    expect([intents.rim, walk()]).toEqual([false, nothing])
  })

  it('leaves the rim of the stick on the screen alone while a finger moves you with that', () => {
    const pad = inHand()
    /** As in touch.ts. A finger that lies still does not say it again. */
    const finger = (x: number, y: number, rim: boolean) => {
      intents.move.set('touch', x, y)
      intents.rim = rim
    }
    finger(0, 1, true)
    frames(3)
    expect([walk(), intents.rim]).toEqual([[0, 1], true])
    pad[hand](0.6, 0)
    frames()
    expect(intents.rim).toBe(false)
    // The one of the gamepad is held at its rim now, and the finger comes back all the same.
    pad[hand](1, 0)
    for (const rim of [false, true]) {
      finger(0, 0, false)
      frames()
      expect([walk(), intents.rim]).toEqual([[1, 0], true])
      finger(-1, 0, rim)
      frames(3)
      expect([walk(), intents.rim]).toEqual([[-1, 0], rim])
    }
    pad[hand](0, 0)
    frames(3)
    expect([walk(), intents.rim]).toEqual([[-1, 0], true])
  })

  it('takes its own rim along when it stops, whoever moves you then', () => {
    const pad = inHand()
    intents.move.set('touch', 0, 0.5)
    pad[hand](1, 0)
    frames()
    expect([walk(), intents.rim]).toEqual([[1, 0], true])
    pad[hand](0, 0)
    frames()
    expect([walk(), intents.rim]).toEqual([[0, 0.5], false])
    intents.move.clear()
    pad[hand](1, 0)
    frames()
    intents.press('back', 'keys', 'KeyS')
    frames()
    expect([walk(), intents.rim]).toEqual([[0, -1], false])
    intents.lift('back', 'KeyS')
    frames()
    expect([walk(), intents.rim]).toEqual([[1, 0], true])
  })

  it.each<[Context, InHands]>([
    ['foot', 'empty'],
    ['foot', 'weapon'],
    ['foot', 'tool'],
    ['foot', 'full'],
    ['build', 'empty'],
    ['driver', 'empty'],
    ['passenger', 'empty'],
  ])('needs no more than the stick and one button at the same time (%s, %s)', (where, these) => {
    intents.context = where
    hands = these
    const pad = inHand()
    pad[hand](0, -1)
    frames()
    for (const i of reach[hand]) {
      const [id] = onHalf(hand, i, where, these)
      pad.press(names[i])
      frames(30)
      expect(began(), names[i]).toEqual(id ? [id] : [])
      expect(walk(), names[i]).toEqual([0, 1])
      pad.release(names[i])
      frames()
      expect(id && intents.holds(id), names[i]).toBeFalsy()
    }
  })

  it.each<Hand>(['right', 'left'])('goes through a list with the %s stick', pushed => {
    intents.context = 'inventory'
    const pad = inHand()
    for (const [x, y, way] of [
      [0, 1, 'down'],
      [0, -1, 'up'],
      [1, 0, 'toRight'],
      [-1, 0, 'toLeft'],
    ] as const) {
      pad[pushed](x, y)
      frames()
      expect(began()).toEqual([way])
      pad[pushed](0, 0)
      frames()
    }
    pad[pushed](0, 1)
    frames(60)
    expect(began().length).toBeGreaterThan(3)
  })

  it('takes one step when both sticks are pushed together, and with the stick and the cross', () => {
    intents.context = 'inventory'
    const pad = inHand()
    pad.left(0, 1)
    pad.right(0, 1)
    frames()
    expect(began()).toEqual(['down'])
    pad.left(0, 0)
    pad.right(0, 0)
    frames()
    pad.press('Down')
    pad[hand](0, 1)
    frames()
    expect(began()).toEqual(['down'])
  })

  it('goes on and on through a list with the cross, on whichever half that is', () => {
    intents.context = 'menu'
    const pad = inHand()
    pad.press('Down')
    frames(60)
    const steps = began()
    expect(steps.length).toBeGreaterThan(3)
    expect(new Set(steps)).toEqual(new Set(['down']))
  })

  it('chooses, goes back and turns to the next group with its own buttons', () => {
    intents.context = 'inventory'
    const pad = inHand()
    const all = [trigger, bumper, south, west, east, north, small, stick]
    const does = all.map(button => {
      tap(pad, button)
      return began().join() || 'nothing'
    })
    expect(does).toEqual(
      hand === 'right'
        ? ['confirm', 'dismiss', 'confirm', 'previousTab', 'dismiss', 'nextTab', 'dismiss', 'nothing']
        : ['confirm', 'dismiss', 'down', 'toLeft', 'toRight', 'up', 'dismiss', 'confirm'],
    )
  })

  it('chooses nothing in a list with a stick that clicks because it is pushed so hard', () => {
    intents.context = 'menu'
    const pad = inHand()
    pad[hand](0, 1)
    frames()
    expect(began()).toEqual(['down'])
    tap(pad, stick)
    expect(began()).toEqual([])
    // At rest it means that, on the half that has no other button for the thumb.
    for (const rest of [0.3, 0]) {
      pad[hand](0, rest)
      frames()
      tap(pad, stick)
      expect(began()).toEqual(hand === 'left' ? ['confirm'] : [])
    }
    // While you walk it is what it always is.
    intents.context = 'foot'
    pad[hand](0, -1)
    frames()
    began()
    tap(pad, stick)
    expect(began()).toEqual(onHalf(hand, reach[hand].at(-1)!, 'foot', 'empty').slice(0, 1))
  })

  it.each<['both' | Hand, 'both' | Hand]>([
    [hand, 'both'],
    [hand, other],
    ['both', hand],
  ])('holds nothing any more when somebody changes from %s to %s, before a fresh press', (before, after) => {
    half = before
    hands = 'weapon'
    const pad = inHand()
    pad.left(0, -1)
    pad.right(1, 0)
    pad.press('RT', 'LT')
    frames()
    expect(intents.holds('fire')).toBe(true)
    began()
    half = after
    // The page lets go of everything then: see how controls.ts watches the preferences.
    intents.clear()
    frames(60)
    expect(began()).toEqual([])
    expect(['fire', 'aim'].filter(id => intents.holds(id as ActionId))).toEqual([])
    expect({ walk: walk(), look: look(), rim: intents.rim }).toEqual({ walk: nothing, look: nothing, rim: false })
    pad.left(0, 0)
    pad.right(0, 0)
    pad.release('RT', 'LT')
    frames()
    pad.left(0, -1)
    pad.press(after === 'left' ? 'LT' : 'RT')
    frames()
    expect([walk(), began()]).toEqual([[0, 1], ['fire']])
  })

  it.each<['both' | Hand, 'both' | Hand]>([
    ['both', hand],
    [hand, other],
    [hand, 'both'],
  ])('does nothing more with the press that has just chosen this in a list: from %s to %s', (before, after) => {
    // Behind a window nothing is held, so nobody lets go of anything there.
    intents.context = 'menu'
    const pad = inHand()
    intents.onAction = id => {
      did.push(id)
      half = after
    }
    for (const button of names) {
      half = before
      pad.press(button)
      frames(20)
      pad.release(button)
      frames()
      expect(began().length, button).toBeLessThan(2)
    }
  })

  it('does not walk on by itself because the weapon is gone while a finger is on the trigger', () => {
    hands = 'weapon'
    const pad = inHand()
    pad.press(trigger)
    frames()
    hands = 'empty'
    frames(30)
    expect(began()).toEqual(['fire'])
    pad.release(trigger)
    frames()
    tap(pad, trigger)
    expect(began()).toEqual(['auto'])
    expect(intents.holds('fire')).toBe(false)
  })

  it('gives a button to the settings while they wait for one, and does nothing else', () => {
    intents.context = 'menu'
    const pad = inHand()
    const chosen: number[] = []
    pads.capture = button => chosen.push(button)
    tap(pad, trigger)
    expect([chosen, began()]).toEqual([[numberOf(trigger)], []])
  })
})

it('leaves the rim of the stick on the screen to a finger as long as both hands hold the gamepad', () => {
  const pad = inHand()
  pad.left(0, -1)
  frames()
  expect(intents.rim).toBe(false)
  intents.rim = true
  for (const y of [-1, 0, -1]) {
    pad.left(0, y)
    frames()
  }
  unplug(pad)
  expect(intents.rim).toBe(true)
})

describe('choosing a button in the settings', () => {
  let chosen: number[]
  beforeEach(() => {
    intents.context = 'menu'
    chosen = []
  })
  const wait = () => {
    pads.capture = button => chosen.push(button)
  }
  /** The window that asks for the button takes a moment to close. */
  const closed = () => {
    frames(3)
    pads.capture = undefined
  }

  it('gets the button, and nothing else happens before the next press', () => {
    const pad = inHand()
    wait()
    pad.press('Down')
    closed()
    frames(60)
    expect(chosen).toEqual([numberOf('Down')])
    expect(began()).toEqual([])
    pad.release('Down')
    frames()
    tap(pad, 'Down')
    expect(chosen).toHaveLength(1)
    expect(began()).toEqual(['down'])
  })

  it('leaves nothing to do for the other button when two are pressed at once', () => {
    const pad = inHand()
    wait()
    pad.press('South', 'East')
    closed()
    frames(60)
    pad.release('South', 'East')
    frames()
    expect(chosen).toContain(numberOf('South'))
    expect(began()).toEqual([])
  })

  it('gets the usual number of a button, also when this gamepad counts them in another way', () => {
    // Its first button is where others have the ninth one.
    const buttons = [1, 2, 3, 4, 5, 6, 7, 8, 0]
    settings = settingsFrom({ pads: { [unknown.id]: { axes: [0, 1, 2, 3].map(axis => [axis, 1]), buttons } } })
    const pad = inHand(unknown)
    wait()
    tap(pad, 'South')
    closed()
    expect(chosen).toEqual([numberOf('View')])
    settings = { ...settings, pad: { jump: chosen } }
    intents.enter('foot')
    frames()
    tap(pad, 'South')
    expect(began()).toEqual(['jump'])
  })

  it('gets nothing from a gamepad that nobody has shown to us yet, because its buttons may be anywhere', () => {
    const pad = inHand(unknown)
    wait()
    tap(pad, 'South')
    expect(chosen).toEqual([])
  })
})

describe('getting to know an unknown gamepad', () => {
  // Everything that can go wrong at once: worn sticks, triggers that rest at -1, and the sticks in another order.
  const rest = [0.12, -1, -0.08, 0.05, -1, 0.1]
  const pushed = (axis: number, to: number) => rest.map((v, i) => (i === axis ? to : v))
  /** Where the pushes go on this gamepad when somebody does what they are asked: right and down, right and down. */
  const pushes: [axis: number, to: number][] = [
    [2, 1],
    [5, -1],
    [3, -1],
    [0, 1],
  ]
  /** Its number for each button in the usual order. It has nothing to press on its sticks. */
  const order = [2, 1, 3, 0, 4, 5, 6, 7, 8, 9, -1, -1, 13, 12, 11, 10]
  let meeting: Introduction
  let clock: number
  let rate: number
  beforeEach(() => {
    meeting = new Introduction()
    clock = 5000
    rate = 60
  })

  /** What it shows for so many sixtieths of a second: where its axes are, and which button is down. */
  const see = (axes: readonly number[], button = -1, time = 1) => {
    const down = Array.from({ length: 14 }, (_, i) => i === button)
    for (let i = 0; i < Math.max(1, (time * rate) / 60); i++) {
      clock += 1000 / rate
      meeting.see(axes, down, clock)
    }
  }
  /** Nobody touches it for a quarter of a second. */
  const rests = (axes: readonly number[] = rest) => see(axes, -1, 15)
  const sticks = () => {
    for (const push of pushes) {
      rests()
      see(pushed(...push), -1, 30)
    }
    rests()
  }

  it('asks for four pushes and sixteen buttons, and then everything does what it should', () => {
    sticks()
    for (const button of order) {
      if (button < 0) see(pushed(2, 1), -1, 5)
      else see(rest, button, 5)
      rests()
    }
    expect(meeting.asks).toBeUndefined()
    expect(meeting.buttons).toEqual(order)

    const { axes, buttons } = meeting
    settings = settingsFrom({ pads: { [unknown.id]: { axes, buttons } } })
    const pad = inHand({ ...unknown, axes: [...rest] })
    const after = (push: [number, number]) => {
      pad.axes = pushed(...push)
      frames()
      return [...walk(), ...look()].map(v => Math.round(v) || 0)
    }
    expect(pushes.map(after)).toEqual([
      [1, 0, 0, 0],
      [0, -1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, -1],
    ])
    began()
    // The third button of this one is where all others have their first.
    tap(pad, names[2])
    expect(began()).toEqual(['jump'])
  })

  it.each([10, 30, 120])('waits just as long for a stick to rest at %i pictures a second', pictures => {
    rate = pictures
    sticks()
    expect(meeting.axes).toEqual(pushes.map(([axis, to]) => [axis, to]))
    // Too soon after the last one: that may be the same push, on its way back.
    meeting = new Introduction()
    rests()
    see(pushed(2, 1), -1, 12)
    see(rest, -1, 6)
    see(pushed(5, -1), -1, 12)
    expect(meeting.axes).toHaveLength(1)
  })

  it('says what it wants, one thing after the other', () => {
    expect(meeting.asks).toBe('Push the left stick to the right, then let go.')
    sticks()
    expect(meeting.asks).toMatch(/^Press the lowest of the four buttons on the right\. If there is none, or/)
  })

  it('takes one long push for one answer, and waits until the stick is back', () => {
    rests()
    see(pushed(2, 1), -1, 60)
    // Not quite straight back.
    see(pushed(5, -0.8), -1, 5)
    rests()
    expect(meeting.axes).toEqual([[2, 1]])
    see(pushed(5, -1))
    expect(meeting.axes).toHaveLength(2)
  })

  it('takes a slow push, and no small one', () => {
    rests([0, 0, 0, 0])
    for (let x = 0; x <= 0.69; x += 0.02) see([x, 0, 0, 0])
    expect(meeting.axes).toEqual([])
    see([0.71, 0, 0, 0])
    expect(meeting.axes).toEqual([[0, 1]])
  })

  it('does not believe that two ways go along the same axis', () => {
    rests()
    see(pushed(2, 1))
    rests()
    see(pushed(2, -1))
    expect([meeting.axes.length, meeting.buttons]).toEqual([1, []])
  })

  it('takes the axis that moves most when a stick is pushed askew', () => {
    const askew = (right: number, down: number) => [0.12, -1, right, 0.05, -1, -down]
    rests()
    see(askew(0.8, 0.95))
    rests()
    see(askew(0.95, 0.8))
    expect(meeting.axes).toEqual([
      [5, -1],
      [2, 1],
    ])
  })

  it('does not take it for an answer when a stick comes back that was held from the start', () => {
    rests([1, 0, 0, 0])
    for (const x of [0.6, 0.25, 0]) see([x, 0, 0, 0])
    expect(meeting.axes).toEqual([])
    rests([0, 0, 0, 0])
    see([1, 0, 0, 0])
    expect(meeting.axes).toEqual([[0, 1]])
  })

  it('waits patiently for a gamepad that shows no axes yet, and wants no button before the sticks', () => {
    see([], 3, 30)
    expect([meeting.axes, meeting.buttons]).toEqual([[], []])
    rests([0, 0])
    see([0, -1])
    expect(meeting.axes).toEqual([[1, -1]])
  })

  it('hears buttons that are pressed fast one after the other, each of them once', () => {
    sticks()
    see(rest, 5)
    see(rest, 7, 2)
    see(rest)
    // Once more, but this one is known already.
    see(rest, 5, 2)
    see(rest, 6)
    expect(meeting.buttons).toEqual([5, 7, 6])
  })

  it('takes no axis but those of the sticks for a sign that there is no such button', () => {
    sticks()
    for (const v of [-0.5, 0, 0.5, 1]) see(pushed(1, v), -1, 5)
    rests()
    // A cross can be told as an axis as well, and rests in the middle like a stick.
    for (const cross of [0, 1, 0, -1, 0]) see([...rest, cross], -1, 15)
    rests()
    expect(meeting.buttons).toEqual([])
    see(pushed(0, 1), -1, 60)
    rests()
    expect(meeting.buttons).toEqual([-1])
  })

  it('is over soon for one with a single stick: any button says that there is no second one', () => {
    const plain = { ...unknown, axes: [0, 0] }
    rests([0, 0])
    see([1, 0], -1, 5)
    rests([0, 0])
    // Before the second question about the first stick is answered, a button says nothing.
    see([0, 0], 3, 5)
    expect(meeting.axes).toHaveLength(1)
    see([0, 1], -1, 5)
    rests([0, 0])
    expect(meeting.asks).toBe('Push the right stick to the right, then let go. If there is none, press any button.')
    see([0, 0], 3, 30)
    expect(meeting.asks).toMatch(/^Press the lowest of the four buttons on the right/)
    rests([0, 0])
    for (const button of [3, 1, 2, 0]) {
      see([0, 0], button, 5)
      rests([0, 0])
    }
    while (meeting.asks) {
      see([0, 1], -1, 5)
      rests([0, 0])
    }
    const { axes, buttons } = meeting
    const kept = settingsFrom(JSON.parse(JSON.stringify({ pads: { [unknown.id]: { axes, buttons } } })))
    settings = kept
    const pad = inHand(plain)
    began()
    pad.axes = [0, -1]
    frames()
    expect({ walk: walk(), look: look() }).toEqual({ walk: [0, 1], look: nothing })
    tap(pad, names[3])
    expect(began()).toEqual(['jump'])
  })

  it('takes no button for an answer that was held before the question came', () => {
    for (const push of pushes.slice(0, 2)) {
      see(rest, 4, 15)
      see(pushed(...push), 4, 30)
    }
    see(rest, 4, 15)
    expect(meeting.axes).toHaveLength(2)
    expect(meeting.asks).toMatch(/ press any button\.$/)
    see(rest)
    see(rest, 4)
    expect(meeting.axes).toHaveLength(4)
  })

  it('takes a button for a missing stick also when only one of its two ways was found', () => {
    for (const push of pushes.slice(0, 3)) {
      rests()
      see(pushed(...push), -1, 30)
    }
    rests()
    expect(meeting.asks).toMatch(/^Push the right stick down.* press any button\.$/)
    see(rest, 4, 5)
    expect(meeting.axes.slice(2)).toEqual([
      [-1, 1],
      [-1, 1],
    ])
  })

  it('is not told twice by a trigger that is a button and an axis', () => {
    sticks()
    see(rest, 6)
    // The axis takes a little longer than the button.
    for (const v of [-0.5, 0, 0.5, 1]) see(pushed(1, v), 6)
    see(rest)
    expect(meeting.buttons).toEqual([6])
  })
})
