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
import { byTouch } from '../../../web/src/input/names.ts'
import type { Moves } from '../../../web/src/input/settings.ts'
import { Armoury } from '../../../web/src/practice/armoury.ts'

const contexts = ['foot', 'build', 'driver', 'passenger'] as const
const all: readonly Ability[] = [...common, 'weapons', 'inventory', 'slots', 'carry', 'secondary']
/** Every realm that there can be: with each ability, and without it. */
const realms = Array.from({ length: 2 ** all.length }, (_, i) => all.filter((_, bit) => i & (1 << bit)))
const pistol = new Armoury().player().weapon!
const lamp = { id: 'lamp', name: 'Oil lamp', does: 'Use' }
const door = { id: 'open:door', does: 'Open door', name: 'Cellar door', distance: 1.5, off: 0 }
/** How a single hand gets about. */
const waysToMove: Moves[] = ['stick', 'arrows', 'tap']

/** On foot, with nothing near and nothing in your hands. */
const moment = (has: readonly Ability[], more: Partial<Moment> = {}): Moment => ({
  context: 'foot',
  can: ability => has.includes(ability) || (ability === 'alone' && !!more.alone),
  edgeSprint: true,
  ducks: false,
  keptDown: false,
  sprints: false,
  aims: false,
  auto: false,
  looks: false,
  rolls: false,
  stands: true,
  boosts: false,
  leaves: false,
  stuck: false,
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
    const all = [undefined, ...waysToMove].flatMap(alone =>
      realms.flatMap(has => [
        full(has, { context, alone }),
        full(has, { context, alone, ducks: true, auto: true, looks: true, rolls: true, stands: false }),
        ...(has.includes('weapons') ? [full(has, { context, alone, weapon: undefined, tool: lamp })] : []),
        ...(has.includes('carry') ? [full(has, { context, alone, weapon: undefined, carried: 'Barrel' })] : []),
      ]),
    )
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
    const ways = 'auto ahead behind toLeft toRight piece'.split(' ')
    const needed = ['menu', 'more', 'done', 'jump', 'interact', 'main', 'gas', 'brake', 'exit', ...ways]
    for (const context of contexts)
      for (const side of ['left', 'right'] as const)
        for (const wish of [{}, { edgeSprint: true }, ...waysToMove.map(alone => ({ alone }))] as Partial<Moment>[]) {
          const { alone } = wish
          const slots = placesFor(full(all, { context, ...wish }))
          expect(new Set(slots).size).toBe(slots.length)
          expect(slots).toContain('map')
          const { left } = arrange({ width, height, safe }, { side, slots, alone })
          // Crouching is in the list of all actions for a single hand.
          expect(left.filter(slot => needed.includes(slot) || (slot === 'duck' && !alone))).toEqual([])
        }
  })
})

describe('the buttons for a single hand', () => {
  const always = { menu: 'Menu', more: 'Actions' }
  const arrows = { ahead: '', behind: '', toLeft: '', toRight: '' }
  const stick = { ...always, auto: 'Go' }
  const walking = { ...stick, jump: 'Jump' }
  const riding = { ...always, exit: 'Get out', horn: 'Horn', boost: 'Boost' }
  const drives = { context: 'driver', rolls: true, stands: false } as const
  const hands: Partial<Moment>[] = [{ weapon: pistol }, { tool: lamp }, { carried: 'Barrel' }]
  it.each<[string, Moves, Partial<Moment>, Partial<Record<Slot, string>>]>([
    ['on foot', 'stick', {}, walking],
    ['on foot', 'tap', {}, walking],
    ['on foot', 'arrows', {}, { ...always, ...arrows, jump: 'Jump', look: 'Look' }],
    ['while you go on by yourself', 'stick', { auto: true }, { ...walking, auto: 'Stop' }],
    [
      'while you go on by yourself',
      'arrows',
      { auto: true },
      { ...always, ...arrows, behind: 'Stop', jump: 'Jump', look: 'Look' },
    ],
    // Only as long as it is on. The list of all actions switches it on.
    ['while the stick looks around', 'stick', { looks: true }, { ...walking, look: 'Look' }],
    [
      'while the arrows look around',
      'arrows',
      { looks: true, auto: true },
      { ...always, ...arrows, jump: 'Jump', look: 'Look' },
    ],
    ['while you crouch', 'stick', { ducks: true }, { ...walking, duck: 'Stand' }],
    [
      'between two doors',
      'tap',
      { target: door, others: true },
      { ...walking, interact: 'Open door', choose: 'Other' },
    ],
    [
      'while you build',
      'stick',
      { context: 'build', target: door, others: true },
      { ...walking, look: 'Look', piece: 'Crate', main: 'Place', second: 'Remove', third: 'Turn', done: 'Done' },
    ],
    [
      'while you build',
      'tap',
      { context: 'build' },
      { ...walking, piece: 'Crate', main: 'Place', second: 'Remove', third: 'Turn', done: 'Done' },
    ],
    [
      'with a weapon',
      'stick',
      { weapon: pistol },
      { ...walking, main: 'Fire', second: 'Aim', third: 'Next', item: 'Pistol\n12/60 single' },
    ],
    ['with a lamp', 'stick', { tool: lamp }, { ...walking, main: 'Use', third: 'Next', item: 'Oil lamp' }],
    ['with something heavy in your hands', 'stick', { carried: 'Barrel' }, { ...walking, main: 'Drop' }],
    ['in a car that stands', 'stick', { context: 'driver' }, { ...riding, auto: 'Go', handbrake: 'Back' }],
    ['in a car that stands', 'tap', { context: 'driver' }, { ...riding, auto: 'Go', handbrake: 'Back' }],
    // Its lower arrow goes back.
    ['in a car that stands', 'arrows', { context: 'driver' }, { ...riding, ...arrows, look: 'Look' }],
    [
      'in a car that stands, and the stick looks around',
      'stick',
      { context: 'driver', looks: true },
      { ...riding, auto: 'Go', handbrake: 'Back', look: 'Look' },
    ],
    ['in a car that goes', 'stick', drives, { ...riding, auto: 'Stop', handbrake: 'Hand-\nbrake' }],
    ['in a car that goes', 'arrows', drives, { ...riding, ...arrows, behind: 'Stop', handbrake: 'Hand-\nbrake' }],
    ['on another seat', 'stick', { context: 'passenger' }, { ...always, exit: 'Get out' }],
    ['on another seat', 'arrows', { context: 'passenger' }, { ...always, ...arrows, exit: 'Get out' }],
  ])('are there %s, with: %s %o', (_, alone, more, texts) => {
    const there = each(buttonsFor(moment([...common, 'weapons', 'slots'], { alone, ...more })))
    expect(Object.fromEntries(there.map(([slot, { text }]) => [slot, text]))).toEqual(texts)
  })

  it('are never so many that two of them have to be held at once: only pedals, Fire and arrows are held', () => {
    const held = contexts.flatMap(context =>
      waysToMove.flatMap(alone =>
        hands.flatMap(more =>
          each(
            buttonsFor(
              full(all, { context, alone, weapon: undefined, ...more, ...(context === 'driver' ? drives : {}) }),
            ),
          )
            .filter(([, { does }]) => actions[does].kind === 'hold')
            .map(([, { does }]) => does),
        ),
      ),
    )
    const ways = 'forward back turnLeft turnRight lookUp lookDown steerLeft steerRight gas brake'.split(' ')
    expect([...new Set(held)].filter(does => !ways.includes(does)).sort()).toEqual([
      ...['aim', 'boost', 'fire', 'handbrake', 'jump'],
    ])
  })

  it.each<[string, Slot, Moves, Partial<Moment>, Partial<Moment>]>([
    ['Go does not stop you', 'auto', 'stick', {}, { auto: true }],
    ['Stop does not set you going', 'auto', 'stick', { auto: true }, {}],
    ['Go does not stop the car', 'auto', 'tap', { context: 'driver' }, drives],
    ['Stop does not start the car', 'auto', 'tap', drives, { context: 'driver' }],
    ['the lower arrow does not walk you back once you stand', 'behind', 'arrows', { auto: true }, {}],
    ['the lower arrow does not drive back once the car stands', 'behind', 'arrows', drives, { context: 'driver' }],
    ['Look does not end looking', 'look', 'arrows', {}, { looks: true }],
    ['Aim does not put the sights down', 'second', 'stick', { weapon: pistol }, { weapon: pistol, aims: true }],
    ['Stand does not make you crouch again', 'duck', 'stick', { ducks: true }, { ducks: false, keptDown: true }],
    ['Boost does not take the boost away', 'boost', 'stick', drives, { ...drives, boosts: true }],
    ['Get out does not make you stay', 'exit', 'stick', drives, { ...drives, leaves: true }],
    [
      'Fire, held by one press, is not let go of',
      'main',
      'stick',
      { weapon: pistol, fires: false },
      { weapon: pistol, fires: true },
    ],
  ])('tell apart what a second tap would undo: %s', (_, slot, alone, before, after) => {
    const [was, is] = [before, after].map(more => buttonsFor(moment(all, { alone, ...more }))[slot]!)
    // touch.ts ignores a second tap when only this has changed.
    expect(is.does === was.does && is.said === was.said).toBe(false)
  })

  it('show which of them are switched on, and that the car stops because somebody wants to get out', () => {
    const shown = (slot: Slot, more: Partial<Moment>) => buttonsFor(moment(all, { alone: 'stick', ...more }))[slot]!
    expect(shown('auto', { auto: true })).toMatchObject({ text: 'Stop', lit: true })
    expect(shown('look', { looks: true }).on).toBe(true)
    expect(shown('boost', { ...drives, boosts: true }).on).toBe(true)
    expect(shown('main', { weapon: pistol, fires: true }).on).toBe(true)
    expect(shown('main', { weapon: pistol }).on).toBeUndefined()
    expect([true, false].map(leaves => shown('exit', { ...drives, leaves }).lit)).toEqual([true, false])
  })

  it('have words for whoever cannot see the triangles', () => {
    const label = (slot: Slot, more: Partial<Moment>) => {
      const { text, label } = buttonsFor(moment(all, { alone: 'arrows', ...more }))[slot]!
      return label ?? text
    }
    const ways: Slot[] = ['ahead', 'behind', 'toLeft', 'toRight']
    const words = (more: Partial<Moment>) => ways.map(slot => label(slot, more))
    expect(words({})).toEqual(['Walk', 'Step back', 'Turn left', 'Turn right'])
    expect(words({ auto: true })).toEqual(['Go faster', 'Stop', 'Turn left', 'Turn right'])
    expect(words({ looks: true })).toEqual(['Look up', 'Look down', 'Turn left', 'Turn right'])
    expect(words({ context: 'passenger' })).toEqual(['Look up', 'Look down', 'Turn left', 'Turn right'])
    expect(words({ context: 'driver' })).toEqual(['Drive', 'Drive back', 'Steer left', 'Steer right'])
    expect(words(drives)).toEqual(['Drive faster', 'Stop', 'Steer left', 'Steer right'])
    // It would go on if something were not in its way, and waiting is of no use.
    expect(words({ ...drives, stands: true, stuck: true })).toEqual([
      ...['Drive faster', 'Drive back', 'Steer left', 'Steer right'],
    ])
    expect(words({ context: 'driver', looks: true })).toEqual(['Look up', 'Look down', 'Turn left', 'Turn right'])
  })

  // The same as above for two hands: every action has a way.
  it.each(waysToMove.flatMap(alone => contexts.map(context => [alone, context] as const)))(
    'and the list of all actions have everything that a single thumb can do: %s, %s',
    (alone, context) => {
      const there = new Set(
        [{}, { looks: true }, { ducks: true }, drives].flatMap(state =>
          hands.flatMap(more =>
            each(buttonsFor(full(all, { weapon: undefined, ...state, ...more, context, alone }))).map(
              ([, b]) => b.does,
            ),
          ),
        ),
      )
      // What is done with the stick, by dragging, by a tap on the realm or with an arrow says so. So does what the list
      // behind the name of the piece has.
      const others = /^(Stick|Push|Drag|Tap|Upper|Lower|Arrow|Look, then|Stop, then|The name of)/
      const pressed = (how = '') => how && !how.includes(LISTED) && !others.test(how)
      const m = full(all, { context, alone })
      const here = actionIds.filter(id => works(id, context, m.can) && pressed(byTouch(id, alone)))
      // Those are in the list while somebody builds: see play.test.ts.
      const without = context === 'build' ? ['interact', 'choose', 'drop'] : []
      expect(here.filter(id => !there.has(id))).toEqual(without)
    },
  )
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
    const states: Partial<Moment>[] = [
      ...[{}, { ducks: true }, { keptDown: true }, { asks: true }],
      ...waysToMove.flatMap(alone => [{ alone }, { alone, auto: true, rolls: true, stands: false }]),
    ]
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
