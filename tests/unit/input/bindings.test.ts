import { describe, expect, it } from 'vitest'
import {
  type Ability,
  type ActionId,
  actionIds,
  type Context,
  type MouseInput,
} from '../../../web/src/input/actions.ts'
import { Bindings, type Chosen, fixed } from '../../../web/src/input/bindings.ts'
import { type InHands, reach } from '../../../web/src/input/halves.ts'
import type { Hand } from '../../../web/src/input/settings.ts'

const words = (text: string) => text.trim().split(/\s+/)

/** Every key of a big keyboard, by its place. */
const keyboard = [
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter => `Key${letter}`),
  ...[...'0123456789'].flatMap(digit => [`Digit${digit}`, `Numpad${digit}`]),
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  ...words(`Escape Backquote Minus Equal Backspace Tab BracketLeft BracketRight Backslash IntlBackslash CapsLock
    Semicolon Quote Enter ShiftLeft Comma Period Slash ShiftRight ControlLeft MetaLeft AltLeft Space AltRight MetaRight
    ContextMenu ControlRight Insert Delete Home End PageUp PageDown ArrowUp ArrowLeft ArrowDown ArrowRight NumLock
    NumpadEnter NumpadAdd NumpadSubtract NumpadMultiply NumpadDivide NumpadDecimal PrintScreen ScrollLock Pause`),
]
const mouse: Record<string, MouseInput> = {
  'left-click': 'left',
  'right-click': 'right',
  'wheel-up': 'wheel up',
  'wheel-down': 'wheel down',
}
/** The buttons of a gamepad as the brief calls them, in the order in which browsers count them. */
const pad = words('South East West North LB RB LT RT View Menu L3 R3 Up Down Left Right')
const button = (name: string) => pad.indexOf(name)

const abilities: Ability[] = ['build', 'duck', 'seats', 'horn', 'weapons', 'inventory', 'slots', 'carry', 'secondary']
type Can = (ability: Ability) => boolean
/** A realm with a host that can do these things, and nothing else of the kind. */
const realm =
  (...these: Ability[]): Can =>
  ability =>
    these.includes(ability)

/** What the player has chosen. `ctrl` is whether holding Ctrl is safe, as on a Mac. */
const having = (chosen: Partial<Chosen> = {}, ctrl = false) => {
  const all: Chosen = { keys: {}, pad: {}, ...chosen }
  return new Bindings(
    () => all,
    () => ctrl,
  )
}

/** What every key and button does here, by its name. */
function everything(bindings: Bindings, context: Context, can: Can) {
  const does: Record<string, ActionId | undefined> = {}
  for (const code of keyboard) does[code] = bindings.key(code, context, can)
  for (const [name, input] of Object.entries(mouse)) does[name] = bindings.mouse(input, context, can)
  for (const name of pad) does[name] = bindings.button(button(name), context, can)
  return does
}

/** One line for each action, as in the tables of the brief: what it is, and every way to do it. */
const table = (...parts: string[]) =>
  Object.fromEntries(
    parts.flatMap(part =>
      part
        .split('\n')
        .map(words)
        .flatMap(([id, ...ways]) => ways.map(way => [way, id])),
    ),
  )

const looking = `
  turnLeft        ArrowLeft
  turnRight       ArrowRight
  lookUp          ArrowUp
  lookDown        ArrowDown
  recenter        KeyV R3
  menu            Escape KeyP Menu`
/** The brief says nothing about these. They are on keys that it leaves free. */
const ours = `
  menu            KeyM
  eyes            KeyN
  chat            Enter KeyT
  respawn         Backspace`
const gestures = `
  wave            Digit1
  dance           Digit2
  cheer           Digit3
  yes             Digit4
  no              Digit5
  clap            Digit6`
const walking = `
  forward         KeyW
  back            KeyS
  left            KeyA
  right           KeyD
  slow            KeyZ
  sprint          ShiftLeft ShiftRight L3
  jump            Space South
  interact        KeyE West
  choose          KeyQ Up`
const building = `
  place           KeyF left-click RT
  remove          KeyX right-click LT
  turnPiece       KeyR North
  pieces          Left
  previousPiece   BracketLeft LB
  nextPiece       BracketRight RB`
const driving = `
  steerLeft       KeyA
  steerRight      KeyD
  gas             KeyW RT
  brake           KeyS LT
  handbrake       Space South
  boost           ShiftLeft ShiftRight L3
  exit            KeyE West`
const lists = (back: string) => `
  confirm         Enter South
  dismiss         ${back}
  up              ArrowUp Up
  down            ArrowDown Down
  toLeft          ArrowLeft Left
  toRight         ArrowRight Right
  previousTab     PageUp LB
  nextTab         PageDown RB`

type Tables = { usually: string[]; more?: Partial<Record<Ability, string>> }

const onFoot: Tables['more'] = {
  duck: 'duck KeyC East',
  carry: 'drop KeyG Down',
  inventory: 'inventory KeyI View',
  slots: `
    slot1         Digit1
    slot2         Digit2
    slot3         Digit3
    slot4         Digit4
    slot5         Digit5
    slot6         Digit6
    slot7         Digit7
    slot8         Digit8
    slot9         Digit9
    slot10        Digit0`,
}
const inYourHands: Tables['more'] = {
  // Whoever builds has a piece in their hands. There the same button ends building.
  slots: `${onFoot.slots}
    slots         Right`,
  weapons: `
    fire            KeyF left-click RT
    aim             KeyX right-click LT
    reload          KeyR North
    previousWeapon  BracketLeft wheel-up LB
    nextWeapon      BracketRight wheel-down RB`,
  secondary: 'secondary KeyB Left',
}

/** What is there in every realm, and what comes with each ability. */
const tables = {
  foot: { usually: [looking, ours, gestures, walking], more: { ...onFoot, ...inYourHands } },
  build: { usually: [looking, ours, gestures, walking, building], more: onFoot },
  driver: { usually: [looking, ours, driving], more: { horn: 'horn KeyH North', seats: 'seat KeyQ Up' } },
  passenger: { usually: [looking, ours, 'exit KeyE West'], more: { seats: 'seat KeyQ Up' } },
  inventory: { usually: [lists('Escape East')] },
  // Whatever opens the menu closes it, too.
  menu: { usually: [lists('Escape KeyP KeyM East Menu')] },
} satisfies Partial<Record<Context, Tables>>
const playing: Context[] = ['foot', 'build', 'driver', 'passenger']

describe('the usual keys and buttons', () => {
  /** Not in the brief, and they give way where a realm needs the same key or button. More about them below. */
  const apart = new Set<ActionId | undefined>(['more', 'nearer', 'farther', 'build'])

  it.each(Object.entries(tables) as [Context, Tables][])(
    'does what the brief says in every realm: %s',
    (context, t) => {
      const usual = having()
      for (const these of [[], ...abilities.map(one => [one]), abilities]) {
        const found = Object.entries(everything(usual, context, realm(...these))).filter(([, id]) => !apart.has(id))
        const expected = table(...t.usually, ...these.map(ability => t.more?.[ability] ?? ''))
        expect(Object.fromEntries(found), `with ${these.join(', ') || 'nothing special'}`).toEqual(expected)
      }
    },
  )

  it('opens the list of all actions with View, moves the camera with the wheel, and builds with B', () => {
    // Nothing in here needs them for anything else.
    const can = realm('build', 'duck', 'seats', 'horn')
    for (const context of playing) {
      const does = everything(having(), context, can)
      expect([does.View, does['wheel-up'], does['wheel-down']], context).toEqual(['more', 'nearer', 'farther'])
    }
    // The same key begins and ends it.
    for (const context of ['foot', 'build'] as const) expect(having().key('KeyB', context, can)).toBe('build')
    expect(having().key('KeyB', 'foot', realm())).toBeUndefined()
  })

  it('ends building with B and with the right of the cross in every realm, also where they begin something else', () => {
    const all = realm(...abilities)
    const does = (context: Context, can = all) => [
      having().key('KeyB', context, can),
      having().button(button('Right'), context, can),
    ]
    expect([does('foot'), does('build')]).toEqual([
      ['secondary', 'slots'],
      ['build', 'build'],
    ])
    expect(does('foot', realm('build'))).toEqual(['build', 'build'])
  })

  it('still opens the list of all actions with View in a car, where View is not needed for your bag', () => {
    for (const context of ['driver', 'passenger'] as const)
      expect(having().button(button('View'), context, realm('inventory')), context).toBe('more')
  })

  it('ducks with the left Ctrl only where holding it cannot close the page', () => {
    const [mac, others] = [having({}, true), having({}, false)]
    expect(mac.key('ControlLeft', 'foot', realm('duck'))).toBe('duckWhile')
    expect(mac.keys('duckWhile')).toEqual(['ControlLeft'])
    expect(others.key('ControlLeft', 'foot', realm('duck'))).toBeUndefined()
    expect(others.keys('duckWhile')).toEqual([])
  })

  it('does nothing in the game while you write, travel or do not look', () => {
    for (const context of ['chat', 'transfer', 'inactive'] as const) {
      const does = Object.values(everything(having(), context, realm(...abilities)))
      expect(
        does.filter(id => id && !fixed(id)),
        context,
      ).toEqual([])
    }
  })

  it('leaves the chat with East, because with only a gamepad there is no other way out', () => {
    expect(having().button(button('East'), 'chat', realm())).toBe('dismiss')
  })

  it('does nothing with buttons that only some gamepads have', () => {
    const beyond = [-1, 16, 17, 20, 63].map(n => having().button(n, 'foot', realm(...abilities)))
    expect(beyond.filter(Boolean)).toEqual([])
  })

  it('has no conflict, with Ctrl and without', () => {
    expect(having({}, false).conflicts()).toEqual([])
    expect(having({}, true).conflicts()).toEqual([])
  })
})

describe('what the player has chosen', () => {
  const foot = (bindings: Bindings, code: string, can = realm()) => bindings.key(code, 'foot', can)

  it('takes the place of all the usual keys, and leaves the gamepad as it was', () => {
    const mine = having({ keys: { sprint: ['KeyJ', 'KeyK'] } })
    expect(['KeyJ', 'KeyK', 'ShiftLeft', 'ShiftRight'].map(code => foot(mine, code))).toEqual([
      'sprint',
      'sprint',
      undefined,
      undefined,
    ])
    expect(mine.button(button('L3'), 'foot', realm())).toBe('sprint')
  })

  it('takes the place of the usual button of the gamepad, and leaves the keys as they were', () => {
    const mine = having({ pad: { jump: [16, button('LB')] } })
    expect([16, button('LB'), button('South')].map(n => mine.button(n, 'foot', realm()))).toEqual([
      'jump',
      'jump',
      undefined,
    ])
    expect(foot(mine, 'Space')).toBe('jump')
  })

  it('may be that nothing does it', () => {
    const mine = having({ keys: { respawn: [] }, pad: { recenter: [] } })
    expect(foot(mine, 'Backspace')).toBeUndefined()
    expect(mine.button(button('R3'), 'foot', realm())).toBeUndefined()
    expect([mine.keys('respawn'), mine.buttons('recenter')]).toEqual([[], []])
  })

  it('counts at once, and the usual keys are back as soon as it is gone', () => {
    let now: Chosen = { keys: {}, pad: {} }
    const bindings = new Bindings(
      () => now,
      () => false,
    )
    expect(foot(bindings, 'Space')).toBe('jump')
    now = { keys: { jump: ['KeyJ'] }, pad: {} }
    expect([foot(bindings, 'Space'), foot(bindings, 'KeyJ')]).toEqual([undefined, 'jump'])
    now = { keys: {}, pad: {} }
    expect([foot(bindings, 'Space'), foot(bindings, 'KeyJ')]).toEqual(['jump', undefined])
  })

  it('stays, also when a newer version uses the same key or button for something else', () => {
    // Stored by a version that could not carry things yet. "Put down" is on G and on the cross.
    const old = having({ keys: { wave: ['KeyG'] }, pad: { chat: [button('Down')] } })
    expect(foot(old, 'KeyG', realm('carry'))).toBe('wave')
    expect(old.button(button('Down'), 'foot', realm('carry'))).toBe('chat')
  })

  it('works in every realm, also in one that needs the usual key for something else', () => {
    const mine = having({ keys: { wave: ['KeyJ'], build: ['KeyU'] } })
    expect(foot(mine, 'KeyJ', realm('slots'))).toBe('wave')
    expect(foot(mine, 'KeyU', realm('build', 'secondary'))).toBe('build')
  })

  it('never changes the ways through a list and out of it, whatever is stored', () => {
    const ids = words('confirm dismiss up down toLeft toRight previousTab nextTab') as ActionId[]
    const wrong = having({
      keys: Object.fromEntries(ids.map(id => [id, ['KeyJ']])),
      pad: Object.fromEntries(ids.map(id => [id, []])),
    })
    expect(everything(wrong, 'inventory', realm())).toEqual(table(lists('Escape East')))
    expect(ids.every(fixed)).toBe(true)
    expect((['jump', 'menu', 'interact', 'gas'] as const).some(fixed)).toBe(false)
  })

  it('leaves the usual button of a gamepad to the menu as well, because there may be nothing else to press', () => {
    for (const pad of [{ menu: [] }, { menu: [16] }, { jump: [9] }]) {
      const mine = having({ pad })
      for (const context of playing) expect(mine.button(button('Menu'), context, realm()), context).toBe('menu')
      expect(mine.button(button('Menu'), 'menu', realm())).toBe('dismiss')
    }
    expect(having({ pad: { menu: [16] } }).button(16, 'foot', realm())).toBe('menu')
  })

  it('leaves Esc to the menu, whatever else opens it', () => {
    for (const keys of [['KeyO'], []])
      for (const context of playing)
        expect(having({ keys: { menu: keys } }).key('Escape', context, realm()), context).toBe('menu')
    const other = having({ keys: { menu: ['KeyO'] } })
    expect([foot(other, 'KeyO'), foot(other, 'KeyP')]).toEqual(['menu', undefined])
    // In a list it closes the list, and where nothing works it does nothing either.
    expect(other.key('Escape', 'inventory', realm())).toBe('dismiss')
    expect(other.key('Escape', 'inactive', realm())).toBeUndefined()
  })

  it('cannot take Esc away from the menu, even if it was stored for something else', () => {
    expect(foot(having({ keys: { jump: ['Escape'] } }), 'Escape')).toBe('menu')
  })

  it('may be Ctrl on a Mac', () => {
    const mine = ['ControlLeft', 'KeyC', 'ControlRight']
    expect(having({ keys: { duck: mine } }, true).keys('duck')).toEqual(mine)
  })

  it('is left out if it is Ctrl, where holding that can close the page', () => {
    expect(having({ keys: { duck: ['ControlLeft', 'KeyC', 'ControlRight'] } }, false).keys('duck')).toEqual(['KeyC'])
  })
})

describe('the search for conflicts', () => {
  /** Which two do the same key or button, whichever is named first. */
  const pairs = (chosen: Partial<Chosen>) =>
    having(chosen)
      .conflicts()
      .map(({ what, first, second }) => `${what}: ${[first, second].sort().join(' and ')}`)
      .sort()

  it('finds two things on one key, and on one button of the gamepad', () => {
    expect(pairs({ keys: { jump: ['KeyE'] } })).toEqual(['KeyE: interact and jump'])
    expect(pairs({ pad: { jump: [button('West')] } })).toEqual(['2: interact and jump'])
  })

  it('names two neighbours in the list once, and nothing as its own rival', () => {
    expect(pairs({ keys: { duck: ['Space'] } })).toEqual(['Space: duck and jump'])
    expect(pairs({ keys: { jump: ['KeyC'] } })).toEqual(['KeyC: duck and jump'])
  })

  it('names every pair when three things are on one key', () => {
    expect(pairs({ keys: { jump: ['KeyE'], recenter: ['KeyE'] } })).toEqual([
      'KeyE: exit and recenter',
      'KeyE: interact and jump',
      'KeyE: interact and recenter',
      'KeyE: jump and recenter',
    ])
  })

  it('allows one key for two things that never happen in the same place', () => {
    expect(pairs({ keys: { jump: ['KeyJ'], gas: ['KeyJ'] }, pad: { jump: [16], gas: [16] } })).toEqual([])
  })

  it('warns of things that you meet only in some realms, before you get there', () => {
    expect(pairs({ keys: { wave: ['KeyG'] } })).toEqual(['KeyG: drop and wave'])
  })

  it('has nothing more to say once the other one has another key', () => {
    expect(pairs({ keys: { jump: ['KeyE'], interact: ['KeyJ'] } })).toEqual([])
  })
})

describe('one hand on a gamepad', () => {
  /** Everything is possible here, also what only one hand needs. */
  const all = realm(...abilities, 'alone')
  const contexts: Context[] = [...playing, 'inventory', 'menu', 'chat', 'transfer', 'inactive']
  const allHands: InHands[] = ['empty', 'weapon', 'tool', 'full']
  /** These mean nothing without the right thing in the hands. */
  const needy: ActionId[] = ['fire', 'aim', 'nextWeapon', 'drop']
  /** Whoever holds a half of it has chosen `own` for that. The other half and both hands have wishes that mean nothing here. */
  const holding = (half: 'both' | Hand, hands: InHands = 'empty', own: Chosen['pad'] = {}) => {
    const others = { jump: [16], more: [], menu: [button('L3'), button('R3')], interact: [button('East')] }
    const halves = { right: others, left: others, ...(half === 'both' ? {} : { [half]: own }) }
    return new Bindings(
      () => ({ keys: {}, pad: half === 'both' ? own : {}, halves }),
      () => false,
      () => half,
      () => hands,
    )
  }
  /** The names of the buttons that a hint could show. */
  const hints = (bindings: Bindings, id: ActionId, context: Context, can = all) =>
    bindings.buttons(id, can, [context]).map(i => pad[i] ?? i)

  it('changes nothing for both hands, whatever is in them and whatever somebody has chosen', () => {
    for (const pad of [{}, { jump: [button('LB'), 16], menu: [], duck: [] }])
      for (const context of contexts)
        for (const can of [realm(), realm(...abilities), all]) {
          const before = having({ pad })
          for (const hands of allHands) {
            const now = holding('both', hands, pad)
            expect(everything(now, context, can)).toEqual(everything(before, context, can))
            const ways = (bindings: Bindings) => actionIds.map(id => bindings.buttons(id, can, [context]))
            expect(ways(now)).toEqual(ways(before))
          }
        }
  })

  it.each<[string, InHands, Context, Ability, ActionId | undefined]>([
    ['RT', 'weapon', 'foot', 'weapons', undefined],
    ['East', 'weapon', 'foot', 'weapons', undefined],
    // There is nothing to aim, so you can look around instead.
    ['RB', 'weapon', 'foot', 'weapons', 'look'],
    ['RT', 'full', 'foot', 'carry', undefined],
    ['East', 'empty', 'foot', 'duck', undefined],
    ['East', 'empty', 'passenger', 'seats', undefined],
    ['RB', 'empty', 'foot', 'alone', undefined],
    ['RT', 'empty', 'driver', 'alone', undefined],
  ])('does nothing else with a button for what a realm cannot do: %s, %s (%s) without "%s"', (...a) => {
    const [name, hands, context, missing, does] = a
    const bindings = holding('right', hands)
    expect(bindings.button(button(name), context, all)).toBeDefined()
    expect(bindings.button(button(name), context, ability => ability !== missing && all(ability))).toBe(does)
  })

  it('opens and closes the menu with Menu on both halves, and with View on the left one, whatever is stored', () => {
    const [menu, view] = [button('Menu'), button('View')]
    for (const half of ['right', 'left'] as const)
      for (const own of [{}, { menu: [] }, { menu: [16] }, { menu: [menu, view] }, { jump: [menu, view] }]) {
        const bindings = holding(half, 'empty', own)
        const out = half === 'left' ? [menu, view] : [menu]
        for (const way of out) {
          for (const context of playing) expect(bindings.button(way, context, all), context).toBe('menu')
          expect(bindings.button(way, 'menu', all)).toBe('dismiss')
        }
        expect([bindings.out, bindings.buttons('menu')[0]]).toEqual(Array(2).fill(out.at(-1)))
      }
  })

  it('closes the menu with whatever else opens it, if that has nothing to do there', () => {
    // On the left half L3 chooses, as it does for everybody who uses that half.
    expect(holding('right', 'empty', { menu: [button('R3')] }).button(button('R3'), 'menu', all)).toBe('dismiss')
    expect(holding('left', 'empty', { menu: [button('L3')] }).button(button('L3'), 'menu', all)).toBe('confirm')
  })

  it('does first of all what the player has chosen, on this half and on the other one', () => {
    const mine = holding('right', 'weapon', { wave: [button('East')], jump: [button('RT'), button('LB')] })
    const does = (name: string, context: Context) => mine.button(button(name), context, all)
    expect(['East', 'RT', 'LB'].map(name => does(name, 'foot'))).toEqual(['wave', 'jump', 'jump'])
    // In a car nobody jumps or waves, and there the half has its own say again.
    expect(['East', 'RT', 'LB'].map(name => does(name, 'driver'))).toEqual(['boost', 'go', undefined])
    // While somebody builds, both can still be done.
    expect(['East', 'RT'].map(name => does(name, 'build'))).toEqual(['wave', 'jump'])
  })

  /** What a button of the right half does for somebody who has chosen `own`. */
  const does = (own: Chosen['pad'], name: string, hands: InHands = 'empty', context: Context = 'foot') =>
    holding('right', hands, own).button(button(name), context, all)

  it('leaves a button without any use when what it did has another one, or none any more', () => {
    expect(does({ jump: [button('East')] }, 'South')).toBeUndefined()
    // For a thumb that presses the stick by accident.
    expect(does({ auto: [button('RT')] }, 'R3')).toBeUndefined()
    expect(does({ auto: [] }, 'RT')).toBeUndefined()
    // It goes on doing what else it did, in other places and with other things in the hands.
    expect(does({ jump: [] }, 'South', 'empty', 'driver')).toBe('handbrake')
    expect(does({ auto: [] }, 'R3', 'empty', 'driver')).toBe('go')
    expect(does({ duck: [] }, 'East', 'weapon')).toBe('nextWeapon')
  })

  it('does what it does with empty hands as soon as firing, or placing, has another button', () => {
    const [fire, build] = [{ fire: [button('RB')] }, { place: [button('RB')], turnPiece: [] }]
    expect([does(fire, 'RB', 'weapon'), does(fire, 'RT', 'weapon'), does(fire, 'RB')]).toEqual(['fire', 'auto', 'look'])
    expect(['RB', 'RT', 'East'].map(name => does(build, name, 'empty', 'build'))).toEqual(['place', 'auto', 'duck'])
    // Nobody walks on by themselves in a car.
    expect(does({ go: [] }, 'RT', 'empty', 'driver')).toBeUndefined()
    expect(does({ ...fire, auto: [] }, 'RT', 'weapon')).toBeUndefined()
  })

  it('goes on doing everything else when somebody gives an action one button more', () => {
    const own = { auto: [button('RT'), button('R3'), button('LB')], look: [button('RB'), 16], duck: [button('East')] }
    expect(['RT', 'RB', 'East'].map(name => does(own, name, 'weapon'))).toEqual(['fire', 'aim', 'nextWeapon'])
    expect(['RT', 'RB', 'East'].map(name => does(own, name, 'empty', 'build'))).toEqual(['place', 'look', 'turnPiece'])
    expect(['RT', 'R3', 'LB', 'RB', 'East'].map(name => does(own, name))).toEqual([
      'auto',
      'auto',
      'auto',
      'look',
      'duck',
    ])
    // Only when nothing else needs it there any more does it count in that place as well.
    const seats = { seat: [button('East')] }
    expect(does(seats, 'East', 'empty', 'driver')).toBe('boost')
    expect(does({ ...seats, boost: [button('RB')] }, 'East', 'empty', 'driver')).toBe('seat')
  })

  it('has a table for each hand and one for both, and none of them changes another', () => {
    const [mine, others] = [{ jump: [button('RB')] }, { jump: [button('North')], auto: [], duck: [button('RT')] }]
    const having = (half: 'both' | Hand, chosen: Omit<Chosen, 'keys'>) =>
      new Bindings(
        () => ({ keys: {}, ...chosen }),
        () => false,
        () => half,
      )
    const right = having('right', { pad: others, halves: { right: mine, left: others } })
    expect(['RB', 'South', 'North', 'RT', 'East'].map(name => right.button(button(name), 'foot', all))).toEqual([
      'jump',
      undefined,
      'more',
      'auto',
      'duck',
    ])
    const both = having('both', { pad: {}, halves: { right: others, left: others } })
    const none = having('both', { pad: {} })
    expect(everything(both, 'foot', all)).toEqual(everything(none, 'foot', all))
    // Whoever helps with the other half finds everything there as it is for both hands.
    expect(
      having('left', { pad: others, halves: { right: mine, left: {} } }).button(button('North'), 'foot', all),
    ).toBe('jump')
  })

  it('does what needs something in the hands only with that, so the button is free for something else before', () => {
    const own = { fire: [button('East')], reload: [button('North')], drop: [button('West')], aim: [button('South')] }
    const does = (hands: InHands) =>
      ['East', 'North', 'West', 'South'].map(name => holding('right', hands, own).button(button(name), 'foot', all))
    expect(does('weapon')).toEqual(['fire', 'reload', 'interact', 'aim'])
    expect(does('tool')).toEqual(['fire', 'more', 'interact', 'jump'])
    expect(does('full')).toEqual(['duck', 'more', 'drop', 'jump'])
    expect(does('empty')).toEqual(['duck', 'more', 'interact', 'jump'])
    // It takes the first weapon out of the bag as well.
    expect(holding('right', 'empty', { nextWeapon: [button('R3')] }).button(button('R3'), 'foot', all)).toBe(
      'nextWeapon',
    )
  })

  it('never changes the ways through a list and out of it, whatever is stored', () => {
    const ids = words('confirm dismiss up down toLeft toRight previousTab nextTab') as ActionId[]
    for (const half of ['right', 'left'] as const)
      for (const stored of [[], [button('RB'), button('LB')]]) {
        const wrong = holding(half, 'empty', Object.fromEntries(ids.map(id => [id, stored])))
        for (const context of ['inventory', 'menu'] as const)
          expect(everything(wrong, context, all)).toEqual(everything(holding(half), context, all))
      }
  })

  it('names only buttons that this hand reaches, and each of them does what the hint says', () => {
    for (const half of ['right', 'left'] as const)
      for (const hands of allHands)
        for (const context of contexts) {
          const bindings = holding(half, hands)
          for (const id of actionIds) {
            const named = bindings.buttons(id, all, [context])
            const does = reach[half].filter(i => bindings.button(i, context, all) === id)
            // The next test is about those that need something else in the hands.
            if (does.length || !needy.includes(id))
              expect(named, `${id} with the ${half} hand (${context}, ${hands})`).toEqual(does)
          }
        }
  })

  it('names the button for what needs something in the hands also before that is in them', () => {
    // Or the help would not say how to fire until somebody has a weapon.
    for (const hands of allHands) {
      const [right, left] = [holding('right', hands), holding('left', hands)]
      expect(needy.map(id => hints(right, id, 'foot'))).toEqual([['RT'], ['RB'], ['East'], ['RT']])
      expect(needy.map(id => hints(left, id, 'foot'))).toEqual([['LT'], ['LB'], ['Right'], ['LT']])
      // Whoever builds has the piece on the trigger, and puts down what they carry from the list.
      expect(hints(right, 'drop', 'build')).toEqual([])
    }
    const mine = holding('right', 'empty', { fire: [button('RB')], reload: [button('East')] })
    expect((['fire', 'reload', 'aim'] as const).map(id => hints(mine, id, 'foot'))).toEqual([['RB'], ['East'], []])
  })

  it('says in the help where things are before anybody is in a realm, as for both hands', () => {
    const nowhere = () => false
    const ids = ['duck', 'seat', 'look', 'go'] as const
    expect(
      ids.map(id =>
        holding('right')
          .buttons(id, nowhere)
          .map(i => pad[i]),
      ),
    ).toEqual([['East'], ['East'], ['RB'], ['RT', 'R3']])
    // Somebody has crouching elsewhere, and there is only one thing to be said about it.
    const mine = holding('left', 'empty', { duck: [button('LB')], wave: [button('Right')] })
    expect(mine.buttons('duck', nowhere).map(i => pad[i])).toEqual(['LB'])
  })

  it('names the nearest one first', () => {
    const [right, left] = [holding('right'), holding('left')]
    expect(hints(right, 'auto', 'foot')).toEqual(['RT', 'R3'])
    expect(hints(left, 'go', 'driver')).toEqual(['LT', 'L3'])
    expect(hints(right, 'confirm', 'inventory')).toEqual(['RT', 'South'])
    expect(hints(right, 'dismiss', 'menu')).toEqual(['RB', 'East', 'Menu'])
    expect(hints(left, 'dismiss', 'menu')).toEqual(['LB', 'View'])
  })

  it('names what the player has chosen instead, and what is near before what is on the other half', () => {
    const chosen = { jump: [button('Up'), button('RB'), 16] }
    expect(hints(holding('right', 'empty', chosen), 'jump', 'foot')).toEqual(['RB', 'Up', 16])
    expect(hints(holding('left', 'empty', chosen), 'jump', 'foot')).toEqual(['Up', 'RB', 16])
    // There is another action on it now, so this one has to be in the list of all actions.
    expect(hints(holding('right', 'empty', { wave: [button('East')] }), 'duck', 'foot')).toEqual([])
    // Nobody has to reach over to the button that is always there.
    expect(hints(holding('left', 'empty', { menu: [button('Menu'), 16] }), 'menu', 'foot')).toEqual(['View', 16])
  })

  it('names nothing for what this hand has no button for, so that the list of all actions has it', () => {
    for (const id of ['horn', 'gas', 'recenter', 'chat', 'reverse'] as const)
      expect(hints(holding('right'), id, 'driver'), id).toEqual([])
    // With a weapon in the hands other things are more important than to crouch and to look around.
    expect((['duck', 'look'] as const).map(id => hints(holding('left', 'weapon'), id, 'foot'))).toEqual([[], []])
    expect((['duck', 'look'] as const).map(id => hints(holding('left'), id, 'foot'))).toEqual([['Right'], ['LB']])
  })

  it('opens the list of all actions also where View opens your bag', () => {
    expect(hints(having(), 'more', 'foot')).toEqual([])
    expect(hints(holding('right'), 'more', 'foot')).toEqual(['North'])
    expect(hints(holding('left'), 'more', 'foot')).toEqual(['Up'])
  })

  it('shows in the settings what this hand really has, whatever it holds at the moment', () => {
    const shown = (half: Hand, own: Chosen['pad'] = {}) => {
      const [first, ...rest] = allHands.map(hands => {
        const bindings = holding(half, hands, own)
        return Object.fromEntries(
          actionIds.map(id => [
            id,
            bindings
              .buttons(id)
              .map(i => pad[i] ?? i)
              .join(' '),
          ]),
        )
      })
      for (const other of rest) expect(other).toEqual(first)
      return first
    }
    const right = { jump: 'South', fire: 'RT', auto: 'RT R3', aim: 'RB', look: 'RB', nextWeapon: 'East', duck: 'East' }
    // A button that does something else now is gone from the line of what it did.
    expect(shown('right', { jump: [button('RT')] })).toMatchObject({ jump: 'RT', auto: 'R3', fire: '', go: 'RT R3' })
    expect(shown('right')).toMatchObject({ ...right, more: 'North', menu: 'Menu', seat: 'East', reload: '', gas: '' })
    expect(shown('left')).toMatchObject({ jump: 'Down', auto: 'LT L3', aim: 'LB', more: 'Up', menu: 'View', gas: '' })
    const own = { jump: [button('RB')], auto: [button('RT')], duck: [], gas: [button('RT')], menu: [16] }
    expect(shown('right', own)).toMatchObject({ jump: 'RB', auto: 'RT', duck: '', gas: 'RT', menu: 'Menu 16' })
  })

  it('knows of no conflicts, because the same button is for one thing after the other', () => {
    expect(holding('right').conflicts()).toEqual([])
    expect(holding('left', 'weapon', { jump: [button('Left')], duck: [button('Left')] }).conflicts()).toEqual([])
  })

  it('leaves the keyboard and the mouse as they are', () => {
    const plain = everything(having(), 'foot', all)
    const one = everything(holding('right', 'weapon'), 'foot', all)
    for (const what of [...keyboard, ...Object.keys(mouse)]) expect(one[what], what).toBe(plain[what])
  })

  it('counts at once when the half, or what is in the hands, is another one', () => {
    let half: 'both' | Hand = 'both'
    let hands: InHands = 'empty'
    const bindings = new Bindings(
      () => ({ keys: {}, pad: {} }),
      () => false,
      () => half,
      () => hands,
    )
    const does = (name: string) => bindings.button(button(name), 'foot', all)
    expect(does('North')).toBe('reload')
    half = 'right'
    expect([does('North'), does('RT')]).toEqual(['more', 'auto'])
    hands = 'weapon'
    expect(does('RT')).toBe('fire')
    half = 'left'
    expect([does('North'), does('LT')]).toEqual(['reload', 'fire'])
  })
})
