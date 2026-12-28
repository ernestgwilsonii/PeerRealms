import { describe, expect, it } from 'vitest'
import type { Ability, ActionId, Context, MouseInput } from '../../../web/src/input/actions.ts'
import { Bindings, type Chosen, fixed } from '../../../web/src/input/bindings.ts'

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
