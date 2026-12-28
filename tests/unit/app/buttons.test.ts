// @vitest-environment happy-dom
/** Which buttons are over the game, what they say, and whether each of them does something and can be found. */
import { describe, expect, it } from 'vitest'
import { type Buttons, buttonsFor, type Moment, placesFor, type Shown, toDo } from '../../../web/src/app/buttons.ts'
import {
  type Ability,
  type ActionId,
  actionIds,
  actions,
  type Context,
  common,
  LISTED,
  works,
} from '../../../web/src/input/actions.ts'
import { arrange, type Slot } from '../../../web/src/input/layout.ts'
import type { Weapon } from '../../../web/src/input/mechanics.ts'
import { Armoury } from '../../../web/src/practice/armoury.ts'

const contexts = ['foot', 'build', 'driver', 'passenger'] as const
const all: readonly Ability[] = [...common, 'weapons', 'inventory', 'slots', 'carry', 'secondary']
/** Every realm that there can be: with each ability, and without it. */
const realms = Array.from({ length: 2 ** all.length }, (_, i) => all.filter((_, bit) => i & (1 << bit)))
const pistol = new Armoury().player().weapon!
const lamp = { id: 'lamp', name: 'Oil lamp', does: 'Use' }
const door = { id: 'open:door', does: 'Open door', name: 'Cellar door', distance: 1.5, off: 0 }

/** On foot, with nothing near and nothing in your hands. */
const moment = (has: readonly Ability[], more: Partial<Moment> = {}): Moment => ({
  context: 'foot',
  can: ability => has.includes(ability),
  oneThumb: false,
  edgeSprint: true,
  ducks: false,
  keptDown: false,
  sprints: false,
  aims: false,
  auto: false,
  others: false,
  asks: false,
  piece: 'Crate',
  ...more,
})
/** As much as there can be at the same moment. Whoever carries something heavy has no weapon in their hands. */
const full = (has: readonly Ability[], more: Partial<Moment> = {}) =>
  moment(has, {
    target: door,
    others: true,
    oneThumb: true,
    edgeSprint: false,
    weapon: has.includes('weapons') ? pistol : undefined,
    ...more,
  })
const one = (slot: Slot, more: Partial<Moment> = {}) => buttonsFor(full(all, more))[slot]!
const each = (buttons: Buttons) => Object.entries(buttons) as [Slot, Shown][]

describe('the buttons', () => {
  const walking = { menu: 'Menu', more: 'Actions', jump: 'Jump', duck: 'Crouch' }
  const riding = { menu: 'Menu', more: 'Actions', exit: 'Get out', seat: 'Seats' }
  const pedals = { gas: 'Go', brake: 'Brake', handbrake: 'Hand-\nbrake', boost: 'Boost' }
  const strip = { previous: '‹', next: '›' }
  it.each<[string, readonly Ability[], Partial<Moment>, Partial<Record<Slot, string>>]>([
    ['on foot', common, {}, walking],
    ['at a door', common, { target: door }, { ...walking, interact: 'Open door' }],
    [
      'between two doors',
      common,
      { target: door, others: true },
      { ...walking, interact: 'Open door', choose: 'Other' },
    ],
    [
      'while you build',
      common,
      { context: 'build' },
      { ...walking, ...strip, done: 'Done', main: 'Place', second: 'Remove', third: 'Turn', item: 'Crate' },
    ],
    [
      'with a weapon',
      ['duck', 'weapons', 'slots'],
      { weapon: pistol },
      { ...walking, ...strip, main: 'Fire', second: 'Aim', third: 'Reload', item: 'Pistol\n12/60 single' },
    ],
    [
      'with something that is no weapon: it has no rounds and no sights',
      ['duck', 'weapons', 'slots'],
      { tool: lamp },
      { ...walking, ...strip, main: 'Use', item: 'Oil lamp' },
    ],
    ['with a bag', ['duck', 'inventory'], {}, { ...walking, bag: 'Bag' }],
    ['with something heavy in your hands', ['duck', 'carry'], { carried: 'Barrel' }, { ...walking, main: 'Drop' }],
    [
      'with something heavy in your hands, where people have weapons',
      ['duck', 'weapons', 'slots', 'carry'],
      { carried: 'Barrel' },
      { ...walking, main: 'Drop' },
    ],
    [
      'while you build with something heavy beside you',
      ['duck', 'build', 'carry'],
      { context: 'build', carried: 'Barrel' },
      { ...walking, ...strip, done: 'Done', main: 'Place', second: 'Remove', third: 'Turn', item: 'Crate' },
    ],
    ['for one thumb', common, { oneThumb: true }, { ...walking, auto: 'Walk on', recenter: 'Center' }],
    ['for a stick that does not sprint', common, { edgeSprint: false }, { ...walking, sprint: 'Sprint' }],
    ['at the wheel', common, { context: 'driver' }, { ...riding, ...pedals, horn: 'Horn' }],
    ['on another seat', common, { context: 'passenger' }, riding],
    ['on foot, with an old host', [], {}, { menu: 'Menu', more: 'Actions', jump: 'Jump' }],
    ['on another seat, with an old host', [], { context: 'passenger' }, { ...riding, seat: undefined }],
  ])('are there %s', (_, has, more, texts) => {
    expect(Object.fromEntries(each(buttonsFor(moment(has, more))).map(([slot, { text }]) => [slot, text]))).toEqual(
      texts,
    )
  })

  it.each(['inventory', 'chat', 'menu', 'transfer', 'inactive'] as const)('are gone while you are in: %s', context => {
    expect(buttonsFor(full(all, { context }))).toEqual({})
  })

  // 1.5 of the brief: "Do not ship dead buttons".
  it.each(contexts)('all do something and have a place, whatever the realm can do: %s', context => {
    const all = realms.flatMap(has => [
      full(has, { context }),
      ...(has.includes('weapons') ? [full(has, { context, weapon: undefined, tool: lamp })] : []),
      ...(has.includes('carry') ? [full(has, { context, weapon: undefined, carried: 'Barrel' })] : []),
    ])
    const faults = all.flatMap(m => {
      const places = placesFor(m)
      return each(buttonsFor(m)).flatMap(([slot, { does, off }]) => [
        ...(off || works(does, context, m.can) ? [] : [`${does} does nothing`]),
        // While you build, the way out of that has the place of the bag, which is in the list of actions then.
        ...(places.includes(slot) || (context === 'build' && slot === 'bag') ? [] : [`${slot} has no place`]),
      ])
    })
    expect([...new Set(faults)]).toEqual([])
  })

  it('do what their place is called, except for the bag and for what is in your hands', () => {
    const hands: Slot[] = ['main', 'second', 'third', 'previous', 'item', 'next']
    const does = (context: Context) => hands.map(slot => one(slot, { context }).does)
    expect(does('foot')).toEqual(['fire', 'aim', 'reload', 'previousWeapon', 'slots', 'nextWeapon'])
    expect(does('build')).toEqual(['place', 'remove', 'turnPiece', 'previousPiece', 'pieces', 'nextPiece'])
    const others = each(buttonsFor(full(all))).filter(([slot]) => ![...hands, 'bag'].includes(slot))
    for (const [slot, { does }] of others) expect(does).toBe(slot)
  })

  // T16 of the brief: "Every available action has a reachable path".
  const weapon: ActionId[] = ['fire', 'aim', 'reload', 'previousWeapon', 'nextWeapon']
  it.each<[string, Partial<Moment>, ActionId[]]>([
    // Nobody has something heavy in their arms and a weapon as well.
    ['on foot', {}, ['drop']],
    ['with empty hands', { weapon: undefined }, [...weapon, 'drop']],
    ['with something heavy in your arms', { weapon: undefined, carried: 'Barrel' }, weapon],
    // What you carry is in the list then: see play.test.ts.
    ['while you build', { context: 'build' }, ['drop']],
    ['at the wheel', { context: 'driver' }, []],
    ['on another seat', { context: 'passenger' }, []],
  ])('and the list of all actions have everything that a finger can do %s', (_, more, without) => {
    const m = full(all, more)
    const there = [...each(buttonsFor(m)).map(([, { does }]) => does), ...without]
    // Those that are done with the stick or by dragging need neither. Some only have a key.
    const pressed = ({ touch = 'Stick' }) => !touch.startsWith(LISTED) && !/^(Stick|Push|Drag)/.test(touch)
    const here = actionIds.filter(id => works(id, m.context, m.can) && pressed(actions[id]))
    expect(here.filter(id => !there.includes(id))).toEqual([])
  })

  it.each([
    [320, 568],
    [390, 844],
    [430, 932],
    [568, 320],
    [844, 390],
    [932, 430],
  ])('that nobody can play without have room on a screen of %i x %i', (width, height) => {
    const upright = height > width
    const safe = upright ? { left: 0, top: 20, right: 0, bottom: 0 } : { left: 44, top: 0, right: 0, bottom: 21 }
    const needed = 'menu more done jump duck interact main gas brake exit auto recenter'.split(' ')
    for (const context of contexts)
      for (const side of ['left', 'right'] as const)
        for (const wish of [{ oneThumb: false }, { oneThumb: upright }, { oneThumb: upright, edgeSprint: true }]) {
          const slots = placesFor(full(all, { context, ...wish }))
          expect(new Set(slots).size).toBe(slots.length)
          expect(slots).toContain('map')
          const { left } = arrange({ width, height, safe }, { side, slots, oneThumb: wish.oneThumb })
          expect(left.filter(slot => needed.includes(slot))).toEqual([])
        }
  })
})

describe('a button', () => {
  it('to stop building stands out, and is there only where people may build', () => {
    expect(one('done', { context: 'build' })).toMatchObject({ does: 'build', text: 'Done', lit: true })
    expect(buttonsFor(full(['duck'], { context: 'build' })).done).toBeUndefined()
  })

  it.each<[Weapon['state'], string, boolean]>([
    ['ready', 'Fire', false],
    ['cooling', 'Fire', false],
    // Whoever presses it hears why nothing happens, or loads it that way.
    ['empty', 'Empty', false],
    ['reloading', 'Loading', true],
  ])('says how the weapon is: %s', (state, text, off) => {
    const weapon = { ...pistol, state }
    expect(one('main', { weapon })).toMatchObject({ text, off, label: expect.stringContaining('Pistol') })
    expect(one('third', { weapon }).off).toBe(state === 'reloading')
  })

  it('for something that is no weapon says what that is good for, and when it has to wait', () => {
    const more = { weapon: undefined, tool: lamp }
    expect(one('main', more)).toMatchObject({ does: 'fire', text: 'Use', label: 'Use: Oil lamp' })
    expect(one('main', more).off).toBeFalsy()
    expect(one('main', { ...more, tool: { ...lamp, does: 'Dig', waits: true } })).toMatchObject({
      text: 'Dig',
      off: true,
    })
    expect(one('item', more)).toMatchObject({ does: 'slots', off: false, label: 'Oil lamp: choose another' })
  })

  // 4 of the brief: "For more than one supported firing mode, expose a labeled mode selector ... on all devices".
  it.each<[string, readonly Ability[], string[], ActionId, boolean]>([
    ['the quick slots, where there are some', ['weapons', 'slots'], ['single'], 'slots', false],
    ['how it fires, where there are none', ['weapons'], ['single', 'automatic'], 'mode', false],
    ['nothing, where there is nothing to choose', ['weapons'], ['single'], 'mode', true],
  ])('with the name of the weapon leads to %s', (_, has, modes, does, off) => {
    const { item } = buttonsFor(moment(has, { weapon: { ...pistol, modes } }))
    expect(item).toMatchObject({ does, off })
    expect(item!.label).toContain(does === 'slots' ? ': choose another' : ': change how it fires')
  })

  it.each<[Slot, Partial<Moment>, string]>([
    ['second', { aims: true }, 'Aim'],
    ['sprint', { sprints: true }, 'Sprint'],
  ])('shows whether it is switched on: %s %o', (slot, more, text) => {
    expect(one(slot)).toMatchObject({ text, on: false })
    expect(one(slot, more)).toMatchObject({ text, on: true })
  })

  // "Stand, pressed" would tell a screen reader the opposite of what is true.
  it.each<[Slot, Partial<Moment>, string, string]>([
    ['duck', { ducks: true }, 'Crouch', 'Stand'],
    ['duck', { keptDown: true }, 'Crouch', 'No\nroom'],
    ['auto', { auto: true }, 'Walk on', 'Stop'],
  ])('says what it does next, and is lit for eyes only while it is switched on: %s %o', (slot, more, off, on) => {
    expect(one(slot)).toMatchObject({ text: off, lit: false })
    expect(one(slot, more)).toMatchObject({ text: on, lit: true })
    expect([one(slot).on, one(slot, more).on]).toEqual([undefined, undefined])
  })

  it('says why something cannot be done, and a screen reader also hears what', () => {
    expect(toDo({ target: undefined, asks: false })).toBeUndefined()
    expect(one('interact')).toMatchObject({ text: 'Open door', label: undefined, off: false, waits: false })
    expect(one('interact', { target: { ...door, not: 'Locked' }, asks: true })).toMatchObject({
      text: 'Locked',
      label: 'Open door: Locked',
      off: true,
      waits: true,
    })
    expect(one('exit', { context: 'passenger', asks: true }).waits).toBe(true)
  })

  it.each<[Slot, Context, string, Partial<Moment>?]>([
    ['main', 'build', 'Place Crate'],
    ['item', 'build', 'Crate: choose another piece'],
    ['previous', 'build', 'Previous piece'],
    ['next', 'build', 'Next piece'],
    ['item', 'foot', 'Pistol, 12 loaded, 60 left, single: choose another'],
    ['previous', 'foot', 'Previous weapon'],
    ['next', 'foot', 'Next weapon'],
    ['choose', 'foot', 'Other things to do here'],
    ['main', 'foot', 'Fire: Pistol'],
    ['main', 'foot', 'Drop Barrel', { carried: 'Barrel' }],
    ['handbrake', 'driver', 'Handbrake'],
  ])('with few words or none tells a screen reader more: %s, %s: %s', (slot, context, label, more) => {
    expect(one(slot, { context, ...more }).label).toBe(label)
  })

  it('is called by what everybody reads on it, so that whoever controls the page by voice can say that', () => {
    const states: Partial<Moment>[] = [{}, { ducks: true }, { keptDown: true }, { auto: true }, { asks: true }]
    const weapons = (['ready', 'empty', 'reloading', 'cooling'] as const).map(state => ({
      weapon: { ...pistol, state },
    }))
    const locked = { target: { ...door, not: 'Locked' } }
    const strange = [...states, ...weapons, locked].flatMap(more =>
      contexts.flatMap(context =>
        each(buttonsFor(full(all, { ...more, context }))).flatMap(([, { text, label }]) => {
          // An arrow has no word, and a word that is cut in two is still one.
          const seen = text.replace('-\n', '').split('\n')[0].toLowerCase()
          return !label || /[‹›]/.test(text) || label.toLowerCase().includes(seen) ? [] : [`${text}: ${label}`]
        }),
      ),
    )
    expect(strange).toEqual([])
  })

  it('for the horn sounds when you press it, and not when you let go', () => {
    expect(one('horn', { context: 'driver' }).now).toBe(true)
  })
})

// 6 of the brief: "If a prompt changes between press and release, cancel instead of acting on the replacement".
describe('a press', () => {
  /** touch.ts compares this when the finger goes. */
  const meant = ({ does, said = does }: Shown) => `${does}: ${said}`
  it.each<[string, Slot, Partial<Moment>, Partial<Moment>]>([
    ['on a door does not open another one', 'interact', {}, { target: { ...door, id: 'open:gate' } }],
    ['on Open does not close what is open by now', 'interact', {}, { target: { ...door, does: 'Close door' } }],
    ['on Locked does not open the door', 'interact', { target: { ...door, not: 'Locked' } }, {}],
    ['on Stop does not make you walk on', 'auto', { auto: true }, { auto: false }],
    ['on Drop does not put down anything else', 'main', { carried: 'Barrel' }, { carried: 'Lamp' }],
    ['on Drop does not fire what you have in your hands after that', 'main', { carried: 'Barrel' }, {}],
    ['on Fire does not put down what you have just picked up', 'main', {}, { carried: 'Barrel' }],
  ])('%s', (_, slot, before, after) => {
    expect(meant(one(slot, after))).not.toBe(meant(one(slot, before)))
  })

  it.each<[string, Slot, Partial<Moment>]>([
    ['you have come nearer', 'interact', { target: { ...door, distance: 0.4, off: 0.2 } }],
    ['the host is asked', 'interact', { asks: true }],
    ['a shot was fired', 'item', { weapon: { ...pistol, ammo: 11 } }],
    ['the weapon is loaded', 'third', { weapon: { ...pistol, state: 'reloading' } }],
  ])('still counts when only this has changed: %s', (_, slot, after) => {
    expect(meant(one(slot, after))).toBe(meant(one(slot)))
  })
})
