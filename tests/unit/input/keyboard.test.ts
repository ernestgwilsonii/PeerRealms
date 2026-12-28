// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Ability, type ActionId, actionIds, type Context } from '../../../web/src/input/actions.ts'
import { Bindings, type Keys } from '../../../web/src/input/bindings.ts'
import { Intents } from '../../../web/src/input/intents.ts'
import { Keyboard } from '../../../web/src/input/keyboard.ts'

let intents: Intents
let keyboard: Keyboard
/** What was done once, in order. */
let done: ActionId[]
/** What this realm can do. */
let can: Ability[]
/** The keys that the player has chosen. */
let own: Keys
/** Only there is it safe to hold Ctrl. */
let mac: boolean
/** Ends what a test listens to. The page stays, and the next test must not press the keys of this one as well. */
let over: AbortController
const heard = vi.fn()

beforeEach(() => {
  document.body.innerHTML = '<input id="chat"><button id="button"><b id="inside">Build</b></button>'
  over = new AbortController()
  const { signal } = over
  const listen = window.addEventListener.bind(window)
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, f: unknown) =>
    listen(type, f as () => void, { signal }),
  )
  done = []
  can = []
  own = {}
  mac = false
  heard.mockClear()
  intents = new Intents()
  intents.can = ability => can.includes(ability)
  intents.onAction = id => done.push(id)
  intents.enter('foot')
  const bindings = new Bindings(
    () => ({ keys: own, pad: {} }),
    () => mac,
  )
  keyboard = new Keyboard(intents, bindings, heard)
})
afterEach(() => {
  over.abort()
  vi.restoreAllMocks()
})

const byId = (id: string) => document.getElementById(id)!
const send = (type: string, code: string, more: KeyboardEventInit, on: EventTarget) =>
  on.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...more }))
/** A key goes down. True when the browser gets it as well. */
const press = (code: string, more: KeyboardEventInit = {}, on: EventTarget = document.body) =>
  send('keydown', code, more, on)
/** The computer repeats a key that is held. */
const repeat = (code: string, more: KeyboardEventInit = {}, on: EventTarget = document.body) =>
  press(code, { repeat: true, ...more }, on)
const lift = (code: string, more: KeyboardEventInit = {}, on: EventTarget = document.body) =>
  send('keyup', code, more, on)

const held = () => actionIds.filter(id => intents.holds(id))
/** What began and ended since the last time. Something is lost when it was taken away and not let go of. */
const story = () => intents.take().map(e => `${e.id} ${e.down ? 'on' : e.cancelled ? 'lost' : 'off'}`)
const nowhere = { x: 0, y: 0 }

describe('a key', () => {
  it('does what it is for from the press to the release', () => {
    press('KeyW')
    expect(intents.move.value).toEqual({ x: 0, y: 1 })
    lift('KeyW')
    expect(intents.move.value).toEqual(nowhere)
    expect(story()).toEqual(['forward on', 'forward off'])
  })

  it('works as well when nothing at all has the focus', () => {
    press('KeyW', {}, document)
    expect(held()).toEqual(['forward'])
    lift('KeyW', {}, document)
    expect(held()).toEqual([])
  })

  it('is on its own: the others go on, whichever comes up first', () => {
    press('KeyW')
    press('KeyD')
    lift('KeyW')
    expect(held()).toEqual(['right'])
    press('KeyW')
    lift('KeyD')
    expect(held()).toEqual(['forward'])
  })

  it('counts by its place: W is a Z in France, and a letter nobody can type here in Russia', () => {
    for (const key of ['z', 'ц']) {
      press('KeyW', { key })
      expect(held(), key).toEqual(['forward'])
      lift('KeyW', { key })
      expect(held(), key).toEqual([])
    }
  })

  it('counts by its letter where the browser does not tell its place, also with Shift', () => {
    press('', { key: 'w' })
    press('', { key: 'Shift', shiftKey: true })
    expect(held()).toEqual(['forward', 'sprint'])
    lift('', { key: 'W', shiftKey: true })
    expect(held()).toEqual(['sprint'])
  })

  it('acts once, however long it is held', () => {
    for (const code of ['KeyE', 'Space']) {
      press(code)
      for (let i = 0; i < 3; i++) expect(repeat(code), 'the browser gets nothing of it').toBe(false)
    }
    expect(done).toEqual(['interact'])
    expect(story()).toEqual(['jump on'])
  })

  it('is not missed when it is only tapped between two steps of the simulation', () => {
    press('Space')
    lift('Space')
    press('Space')
    lift('Space')
    expect(story()).toEqual(['jump on', 'jump off', 'jump on', 'jump off'])
  })

  it.each([
    ['left', 'ShiftLeft', 'ShiftRight'],
    ['right', 'ShiftRight', 'ShiftLeft'],
  ])('ends a sprint only when the other one for it is up too, if the %s one is let go of first', (_, first, last) => {
    press(first, { shiftKey: true })
    press(last, { shiftKey: true })
    lift(first, { shiftKey: true })
    expect(held()).toEqual(['sprint'])
    lift(last)
    expect(held()).toEqual([])
  })

  it('ends what it began, even when the player has chosen other keys in between', () => {
    press('KeyW')
    own = { forward: ['KeyI'], jump: ['KeyW'] }
    lift('KeyW')
    expect(story()).toEqual(['forward on', 'forward off'])
    press('KeyW')
    expect(held()).toEqual(['jump'])
  })

  it.each(['foot', 'build', 'driver', 'passenger'] as const)(
    'is kept from the browser in "%s" when it would scroll or search, even if the player has no use for it',
    context => {
      own = Object.fromEntries(actionIds.map(id => [id, []]))
      intents.enter(context)
      const codes = ['KeyJ', 'Digit9', 'ArrowUp', 'ArrowLeft', 'Space', 'Enter', 'Backspace']
      expect(codes.filter(code => press(code))).toEqual([])
    },
  )

  it.each(['Tab', 'F5', 'F11', 'F12'])('is left to the browser when it is %s', code => {
    expect([press(code), lift(code)]).toEqual([true, true])
    expect(done).toEqual([])
  })

  it('tells that the keyboard is in use when it does something, once, and not otherwise', () => {
    press('KeyW')
    repeat('KeyW')
    expect(heard).toHaveBeenCalledTimes(1)
    lift('KeyW')
    press('KeyJ')
    press('Tab')
    press('KeyW', { ctrlKey: true })
    press('KeyW', {}, byId('chat'))
    expect(heard).toHaveBeenCalledTimes(1)
    press('KeyE')
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('does nothing and breaks nothing when it has no name: a program that fills in forms sends such events', () => {
    for (const type of ['keydown', 'keyup'])
      expect(() => byId('chat').dispatchEvent(new Event(type, { bubbles: true })), type).not.toThrow()
    expect([held(), done]).toEqual([[], []])
  })
})

describe('a key that was down before', () => {
  it('means nothing in a car until it is pressed again: walking must not become driving', () => {
    press('KeyW')
    press('KeyD')
    intents.enter('driver')
    repeat('KeyW')
    repeat('KeyD')
    expect([held(), intents.move.value]).toEqual([[], nowhere])
    lift('KeyW')
    press('KeyW')
    expect(held()).toEqual(['gas'])
  })

  it('gets you into a car, and not out again while you hold it', () => {
    intents.onAction = id => {
      done.push(id)
      intents.enter(id === 'interact' ? 'driver' : 'foot')
    }
    press('KeyE')
    repeat('KeyE')
    repeat('KeyE')
    lift('KeyE')
    expect(done).toEqual(['interact'])
    press('KeyE')
    expect(done).toEqual(['interact', 'exit'])
  })

  it.each(['inventory', 'chat', 'menu', 'transfer', 'inactive'] as const)(
    'means nothing after "%s" until it is pressed again',
    context => {
      press('KeyW')
      intents.enter(context)
      expect(held()).toEqual([])
      repeat('KeyW')
      intents.enter('foot')
      repeat('KeyW')
      expect(held()).toEqual([])
      lift('KeyW')
      press('KeyW')
      expect(held()).toEqual(['forward'])
    },
  )

  it('means nothing when it went down while something else had the keyboard', () => {
    intents.enter('menu')
    press('KeyW')
    intents.enter('foot')
    repeat('KeyW')
    expect(held()).toEqual([])
  })

  it('goes on from walking to building and back', () => {
    press('KeyW')
    intents.enter('build')
    expect(held()).toEqual(['forward'])
    intents.enter('foot')
    expect(held()).toEqual(['forward'])
    lift('KeyW')
    expect(story()).toEqual(['forward on', 'forward off'])
  })

  it('ends nothing that another device does by now', () => {
    press('KeyW')
    intents.enter('driver')
    intents.press('gas', 'pad', 'pad 7')
    lift('KeyW')
    expect(held()).toEqual(['gas'])
  })
})

describe('a release that never comes', () => {
  beforeEach(() => {
    can = ['weapons']
  })

  it('does not make the next press worth less', () => {
    press('KeyF')
    press('KeyF')
    expect(story().filter(line => line === 'fire on')).toHaveLength(2)
    lift('KeyF')
    expect(held()).toEqual([])
  })

  it('does not count as letting go on purpose: something charged would fire', () => {
    press('KeyF')
    press('KeyF')
    expect(story()).toEqual(['fire on', 'fire lost', 'fire on'])
  })

  it('does not leave you sprinting: of two Shift keys, Windows tells only about the last one', () => {
    press('ShiftLeft', { shiftKey: true })
    press('ShiftRight', { shiftKey: true })
    lift('ShiftRight', { shiftKey: false })
    expect(held()).toEqual([])
  })

  it('does no harm when all keys are forgotten, as when another window takes over', () => {
    press('KeyW')
    press('KeyF')
    intents.press('fire', 'mouse', 'mouse 0')
    keyboard.forget()
    expect(held(), 'the mouse is not a key').toEqual(['fire'])
    expect(story()).toEqual(['forward on', 'fire on', 'fire on', 'forward lost', 'fire lost'])
    keyboard.forget()
    repeat('KeyW')
    lift('KeyF')
    expect(story(), 'once is enough').toEqual([])
    press('KeyW')
    expect(held()).toEqual(['forward', 'fire'])
  })
})

describe('a key with Ctrl, Alt or Cmd', () => {
  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Alt', { altKey: true }],
    ['Ctrl and Alt', { ctrlKey: true, altKey: true }],
    ['Cmd', { metaKey: true }],
  ])('belongs to the browser: %s', (_, more) => {
    for (const code of ['KeyW', 'KeyE', 'KeyP', 'Digit1', 'ArrowLeft', 'Backspace'])
      expect(press(code, more), code).toBe(true)
    expect([held(), done]).toEqual([[], []])
  })

  it('goes on when it was down before, and still comes up', () => {
    press('KeyW')
    press('ControlLeft', { ctrlKey: true })
    press('AltLeft', { ctrlKey: true, altKey: true })
    expect(held()).toEqual(['forward'])
    lift('KeyW', { ctrlKey: true, altKey: true })
    expect(held()).toEqual([])
  })

  it('is let go of when Cmd goes down, because a Mac does not tell any more when it comes up', () => {
    press('KeyW')
    press('MetaLeft', { metaKey: true })
    expect(story()).toEqual(['forward on', 'forward lost'])
    lift('MetaLeft')
    repeat('KeyW')
    expect(held()).toEqual([])
    press('KeyW')
    expect(held()).toEqual(['forward'])
  })

  it('is let go of when only the end of Cmd is told, because the system has taken its beginning', () => {
    press('KeyW')
    lift('MetaRight')
    expect(held()).toEqual([])
  })

  it('still does what it is for on a Mac, where holding Ctrl ducks', () => {
    mac = true
    can = ['duck']
    expect(press('ControlLeft', { ctrlKey: true })).toBe(false)
    press('KeyW', { ctrlKey: true })
    expect(held()).toEqual(['forward', 'duckWhile'])
    lift('ControlLeft')
    expect(held()).toEqual(['forward'])
  })

  it('does not duck anywhere else, because Ctrl and W together close the page', () => {
    can = ['duck']
    expect(press('ControlLeft', { ctrlKey: true })).toBe(true)
    expect(held()).toEqual([])
  })
})

describe('a key where somebody writes', () => {
  const fields = ['<input>', '<input type="search">', '<textarea>', '<select>', '<p contenteditable><b></b></p>']
  it.each(fields)('is a letter and nothing else: %s', html => {
    document.body.innerHTML = html
    // Also what is inside of it.
    const field = document.body.querySelector('b') ?? document.body.firstElementChild!
    for (const code of ['KeyW', 'KeyE', 'KeyM', 'Space', 'Enter', 'Escape', 'ArrowUp', 'Backspace'])
      expect(press(code, {}, field), code).toBe(true)
    expect([held(), done]).toEqual([[], []])
    expect(heard).not.toHaveBeenCalled()
  })

  it.each(['checkbox', 'radio', 'range', 'color'])('keeps its meaning in a %s, where nobody writes', type => {
    document.body.innerHTML = `<input type="${type}">`
    const field = document.body.firstElementChild!
    press('KeyW', {}, field)
    expect(held()).toEqual(['forward'])
    intents.enter('menu')
    // What it needs itself, it still gets.
    for (const code of ['ArrowLeft', 'ArrowRight', 'Space']) expect(press(code, {}, field), code).toBe(true)
    press('KeyP', {}, field)
    expect(done).toEqual(['dismiss'])
  })

  it('does nothing in the game while it makes a word together with others, as in Japanese', () => {
    for (const code of ['KeyW', 'KeyE', 'Enter']) expect(press(code, { isComposing: true }), code).toBe(true)
    expect([held(), done]).toEqual([[], []])
  })

  it('still comes up when it was down before', () => {
    press('KeyW')
    lift('KeyW', {}, byId('chat'))
    expect(held()).toEqual([])
    press('KeyD')
    lift('KeyD', { isComposing: true }, byId('chat'))
    expect(held()).toEqual([])
  })
})

describe('a key that has just opened the chat', () => {
  it.each([
    ['writes no letter there, however long it is held', 'KeyT'],
    ['sends no empty line, which would close it again, however long it is held', 'Enter'],
  ])('%s', (_, code) => {
    const chat = byId('chat')
    intents.onAction = id => {
      done.push(id)
      intents.enter('chat')
      chat.focus()
    }
    expect(press(code)).toBe(false)
    // The field has the focus now, and so it gets the repeated ones.
    expect(repeat(code, {}, chat)).toBe(false)
    lift(code, {}, chat)
    expect([press(code, {}, chat), repeat(code, {}, chat)], 'meant for the field').toEqual([true, true])
    expect(done).toEqual(['chat'])
  })
})

it('leaves alone what another part of the page has dealt with', () => {
  byId('button').addEventListener('keydown', e => e.preventDefault())
  press('KeyE', {}, byId('button'))
  press('KeyW', {}, byId('button'))
  expect([held(), done]).toEqual([[], []])
})

describe('a button with the focus', () => {
  const buttons = [
    '<button>Build</button>',
    '<button><b>Build</b></button>',
    '<a href="#there">Help</a>',
    '<details><summary>Controls</summary></details>',
  ]
  it.each(buttons)('is pressed by Enter and Space, and they do nothing else: %s', html => {
    document.body.innerHTML = html
    const button = document.body.querySelector('b, a, summary, input, button')!
    for (const code of ['Enter', 'NumpadEnter', 'Space'])
      expect([press(code, {}, button), lift(code, {}, button)]).toEqual([true, true])
    expect([held(), done]).toEqual([[], []])
    expect(heard).not.toHaveBeenCalled()
  })

  it.each(['checkbox', 'radio'])('is ticked by Enter as well as by Space, which browsers do not do: %s', type => {
    document.body.innerHTML = `<input type="${type}">`
    const box = document.body.querySelector('input')!
    for (const code of ['Enter', 'NumpadEnter']) {
      box.checked = false
      expect(press(code, {}, box), 'or a form around it would be sent').toBe(false)
      expect(box.checked).toBe(true)
      expect([repeat(code, {}, box), repeat(code, {}, box)]).toEqual([false, false])
      expect(box.checked, 'once for each press').toBe(true)
      lift(code, {}, box)
    }
    box.checked = false
    expect(press('Space', {}, box), 'the browser does this').toBe(true)
    expect(box.checked).toBe(false)
  })

  it.each(['Enter', 'NumpadEnter', 'Space'])(
    'is pressed once, however long %s is held and wherever the focus is by then',
    code => {
      const [button, chat] = [byId('button'), byId('chat')]
      expect(press(code, {}, button)).toBe(true)
      expect([repeat(code, {}, button), repeat(code, {}, chat), repeat(code)]).toEqual([false, false, false])
      expect(done).toEqual([])
      lift(code, {}, chat)
      expect([press(code, {}, chat), repeat(code, {}, chat)], 'a new press is for the field').toEqual([true, true])
    },
  )

  it.each(['Enter', 'Space'])('is not pressed by %s when that was down before the button got the focus', code => {
    expect(repeat(code, {}, byId('button'))).toBe(false)
    lift(code, {}, byId('button'))
    expect(press(code, {}, byId('button'))).toBe(true)
  })

  it('is not taken for held any more after another window was in front', () => {
    press('Enter', {}, byId('button'))
    keyboard.forget()
    expect(repeat('Enter', {}, byId('chat'))).toBe(true)
  })

  it('leaves all other keys to the game', () => {
    expect(press('KeyW', {}, byId('inside'))).toBe(false)
    press('KeyE', {}, byId('button'))
    expect([held(), done]).toEqual([['forward'], ['interact']])
  })
})

describe('a key in a list', () => {
  beforeEach(() => intents.enter('inventory'))

  it.each<[string, ActionId]>([
    ['ArrowUp', 'up'],
    ['ArrowDown', 'down'],
    ['ArrowLeft', 'toLeft'],
    ['ArrowRight', 'toRight'],
  ])('goes on through it while it is held, as often as the computer repeats it: %s', (code, way) => {
    press(code)
    expect(done).toEqual([way])
    expect([repeat(code), repeat(code)]).toEqual([false, false])
    expect(done).toEqual([way, way, way])
    lift(code)
    expect(done).toHaveLength(3)
  })

  it('chooses and closes only once, however long it is held', () => {
    press('Escape')
    repeat('Escape')
    repeat('Escape')
    expect(done).toEqual(['dismiss'])
  })
})

describe('a key in the menu', () => {
  it.each(['Escape', 'KeyP', 'KeyM'])('closes what it has opened, with a new press: %s', code => {
    intents.onAction = id => {
      done.push(id)
      intents.enter(id === 'menu' ? 'menu' : 'foot')
    }
    press(code)
    expect(repeat(code)).toBe(false)
    lift(code)
    expect(done).toEqual(['menu'])
    expect(press(code)).toBe(false)
    repeat(code)
    expect(done).toEqual(['menu', 'dismiss'])
  })

  it('closes it when the player has chosen it for that, and Esc always does', () => {
    own = { menu: ['KeyO'] }
    intents.enter('menu')
    expect([press('KeyP'), press('KeyO'), press('Escape')]).toEqual([true, false, false])
    expect(done).toEqual(['dismiss', 'dismiss'])
  })

  it('opens and closes it when it is Esc, even if no key is left for that', () => {
    own = { menu: [] }
    press('Escape')
    lift('Escape')
    intents.enter('menu')
    press('Escape')
    expect(done).toEqual(['menu', 'dismiss'])
  })

  it('is up to the browser when it is any other', () => {
    intents.enter('menu')
    const codes = ['KeyW', 'KeyE', 'ArrowDown', 'Space', 'Enter', 'Tab', 'PageDown', 'Backspace', 'Digit1']
    expect(codes.filter(code => press(code))).toEqual(codes)
    expect([held(), done]).toEqual([[], []])
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('a key in a list', () => {
  beforeEach(() => void intents.enter('inventory'))

  it('goes through the lines, and does nothing in the game behind them', () => {
    const codes = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Escape']
    expect(codes.filter(code => press(code))).toEqual([])
    expect(done).toEqual(['up', 'down', 'toLeft', 'toRight', 'previousTab', 'nextTab', 'dismiss'])
    for (const code of ['KeyW', 'KeyE', 'Space']) expect(press(code), code).toBe(true)
    expect([held(), done.length]).toEqual([[], 7])
  })

  it('chooses once when it is Enter: the browser presses the line with the focus, and we do not do it again', () => {
    expect([press('Enter', {}, byId('button')), press('Enter')]).toEqual([true, true])
    expect(done).toEqual([])
  })
})

it.each(['chat', 'inactive'] as const)('leaves all keys alone in "%s"', context => {
  intents.enter(context)
  const codes = ['KeyW', 'KeyE', 'KeyP', 'Escape', 'Enter', 'Space', 'ArrowUp']
  expect(codes.filter(code => press(code))).toEqual(codes)
  expect([held(), done]).toEqual([[], []])
})

it('has only Esc between two realms, which gives up the journey', () => {
  intents.enter('transfer')
  const codes = ['KeyW', 'KeyE', 'KeyP', 'Escape', 'Enter', 'Space', 'ArrowUp']
  expect(codes.filter(code => !press(code))).toEqual(['Escape'])
  expect([held(), done]).toEqual([[], ['dismiss']])
})

describe('choosing a key in the settings', () => {
  let chosen: string[]
  beforeEach(() => {
    chosen = []
    intents.enter('menu')
    keyboard.capture = code => {
      chosen.push(code)
      keyboard.capture = undefined
    }
  })

  it.each(['KeyW', 'Escape', 'Enter', 'Space', 'Tab', 'F5', 'ShiftLeft', 'BracketLeft', 'KeyP'])(
    'takes %s, and nothing else happens',
    code => {
      // The button that asks for the key still has the focus.
      expect(press(code, {}, byId('button')), 'the browser gets nothing of it').toBe(false)
      lift(code, {}, byId('button'))
      expect(chosen).toEqual([code])
      expect([held(), done]).toEqual([[], []])
      expect(heard).not.toHaveBeenCalled()
    },
  )

  it('does not take the key that is still held from opening it', () => {
    expect(repeat('Enter', {}, byId('button'))).toBe(false)
    expect(chosen).toEqual([])
    press('KeyJ')
    expect(chosen).toEqual(['KeyJ'])
  })

  it('ends with Esc, and the settings stay open even if that is held a little longer', () => {
    press('Escape')
    expect(chosen).toEqual(['Escape'])
    expect(repeat('Escape'), 'the browser would close them').toBe(false)
    expect(done).toEqual([])
  })

  it('leaves the keys as they were afterwards', () => {
    press('KeyW')
    lift('KeyW')
    intents.enter('foot')
    press('KeyW')
    expect([chosen, held()]).toEqual([['KeyW'], ['forward']])
  })
})

describe('what is printed on a key', () => {
  let printed: string[]
  beforeEach(() => {
    printed = []
    keyboard.onPrinted = (code, sign) => printed.push(`${code} ${sign}`)
  })

  it('is told with each press, whatever else that does: the key is called by it', () => {
    press('KeyW', { key: 'z' })
    press('KeyJ', { key: 'j' }, byId('chat'))
    intents.enter('menu')
    press('Digit1', { key: '&' })
    keyboard.capture = () => {}
    press('BracketLeft', { key: 'ü' })
    expect(printed).toEqual(['KeyW z', 'KeyJ j', 'Digit1 &', 'BracketLeft ü'])
  })

  it.each([
    ['Semicolon', 'm'],
    ['Quote', 'ä'],
    ['Minus', 'ß'],
  ])('is told for every key that a player may choose, as on French and German keyboards for %s: %s', (code, key) => {
    press(code, { key })
    expect(printed).toEqual([`${code} ${key}`])
  })

  it.each<[what: string, more: KeyboardEventInit]>([
    ['Shift', { shiftKey: true }],
    ['Ctrl', { ctrlKey: true }],
    ['Alt', { altKey: true }],
    ['Cmd', { metaKey: true }],
    ['Caps Lock', { modifierCapsLock: true }],
    ['AltGr', { modifierAltGraph: true }],
  ])('is not what the key writes together with %s', (_, more) => {
    const e = new KeyboardEvent('keydown', { code: 'KeyE', key: '€', bubbles: true, ...more })
    // The stand-in for a browser does not know these two.
    const on = more.modifierCapsLock ? 'CapsLock' : more.modifierAltGraph ? 'AltGraph' : ''
    e.getModifierState = name => name === on
    document.body.dispatchEvent(e)
    expect(printed).toEqual([])
  })

  it('is not told when a key has no sign of its own, or only one that waits for a letter', () => {
    for (const code of ['Space', 'Enter', 'ShiftLeft', 'ArrowUp', 'Tab', 'F5']) press(code, { key: code })
    press('Space', { key: ' ' })
    press('Numpad1', { key: '1' })
    press('BracketLeft', { key: 'Dead' })
    press('KeyK', { key: 'k', isComposing: true })
    expect(printed).toEqual([])
  })
})

it('holds nothing once every key is up, whatever has happened before', () => {
  can = ['weapons', 'duck']
  // Always the same accidents: each number comes from the last one.
  let number = 7
  const any = <T>(all: readonly T[]) => {
    number = (number * 48271) % 2147483647
    return all[number % all.length]
  }
  const codes = ['KeyW', 'KeyA', 'KeyF', 'KeyE', 'Space', 'ShiftLeft', 'KeyC']
  const contexts: Context[] = ['foot', 'foot', 'build', 'driver', 'passenger', 'inventory', 'chat', 'menu', 'inactive']
  let most = 0
  for (let i = 0; i < 500; i++) {
    const code = any(codes)
    any([
      () => press(code),
      () => press(code),
      () => press(code),
      () => repeat(code),
      () => lift(code),
      () => lift(code, { ctrlKey: true }, byId('chat')),
      () => press(code, { ctrlKey: true }),
      () => press(code, {}, byId('chat')),
      () => void intents.enter(any(contexts)),
      () => lift(i % 5 ? code : 'MetaLeft'),
    ])()
    most = Math.max(most, held().length)
  }
  expect(most, 'several keys at once').toBeGreaterThan(2)
  for (const code of codes) lift(code)
  expect([held(), intents.move.value]).toEqual([[], nowhere])
})
