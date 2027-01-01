// @vitest-environment happy-dom
/**
 * Choosing a key or button by pressing it, and getting to know a gamepad that the browser does not know. happy-dom has
 * windows, but does nothing by itself with the focus or with a key that is held. What a browser does is played here.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Capture, knows } from '../../../web/src/app/capture.ts'
import { show } from '../../../web/src/app/dialogs.ts'
import { $, el } from '../../../web/src/app/dom.ts'
import { store } from '../../../web/src/app/store.ts'
import { type ActionId, PAD } from '../../../web/src/input/actions.ts'
import { Controls, JUMP } from '../../../web/src/input/controls.ts'
import { Introduction } from '../../../web/src/input/gamepad.ts'
import type { Hand } from '../../../web/src/input/settings.ts'
import { Armoury } from '../../../web/src/practice/armoury.ts'
import { eachWithANewPage, ground, hold, key, pad } from '../input/setup.ts'
import { openPage, walking } from './setup.ts'

eachWithANewPage()

let controls: Controls
let capture: Capture
/** The settings lie over the game while somebody chooses. */
let menu: boolean
/** What was done besides. Nobody should do anything with a key that is only for us. */
let done: ActionId[]

/** The page as web/src/main.ts makes it. What the browser has stored stays from one visit to the next. */
function visit() {
  openPage()
  controls = new Controls({ root: $('play'), probe: $('safe'), shelf: store })
  capture = new Capture(controls)
  ;[menu, done] = [true, []]
  controls.situation = () => ({ ...walking, menu })
  controls.can = ability => ['duck', 'seats', 'horn', 'build'].includes(ability)
  controls.onAction = id => done.push(id)
  // The page measures itself again for two seconds.
  vi.advanceTimersByTime(2000)
}
beforeEach(() => {
  localStorage.clear()
  visit()
})

/** So many pictures. For each of them the game asks the gamepads first, and then the windows do their part. */
function frames(n = 1) {
  for (let i = 0; i < n; i++) {
    controls.frame(0.016)
    vi.advanceTimersByTime(16)
  }
}
const window = () => $<HTMLDialogElement>('dialog')
const asks = () => window().querySelector('h2')!.textContent
const status = () => window().querySelector('[role=status]')!
const click = (text: string) => [...window().querySelectorAll('button')].find(b => b.textContent === text)!.click()
/** What has come of it by now. */
const said = <T>(answer: Promise<T>) =>
  Promise.race([answer, vi.advanceTimersByTimeAsync(0).then(() => 'still waits' as const)])
/** Whoever still listened would make all keys or buttons deaf, and a timer would close the next window. */
const left = () => [window().open, controls.keyboard.capture, controls.pads.capture, vi.getTimerCount()]
const nothing = [false, undefined, undefined, 0]

const keys = (id: ActionId) => controls.bindings.keys(id)
const buttons = (id: ActionId) => controls.bindings.buttons(id)
/** Pressed and let go of. */
function tap(...pressed: number[]) {
  for (const now of [pressed, []]) {
    hold(pad(0, 0, ...now))
    frames(2)
  }
}

describe('a new key', () => {
  it.each<[string, ActionId, number, string, string[]]>([
    ['takes the place of the old one', 'sprint', 1, 'KeyK', ['ShiftLeft', 'KeyK']],
    ['can be one more', 'sprint', 2, 'KeyK', ['ShiftLeft', 'ShiftRight', 'KeyK']],
    ['can be the same one again', 'sprint', 1, 'ShiftRight', ['ShiftLeft', 'ShiftRight']],
    ['is there only once', 'sprint', 2, 'ShiftLeft', ['ShiftLeft', 'ShiftRight']],
    ['never drives Esc out of the menu', 'menu', 3, 'Space', ['Escape', 'KeyP', 'KeyM', 'Space']],
  ])('%s, also on the next visit', async (_, id, index, code, now) => {
    const answer = capture.choose('keys', id, index)
    // It is only for us: the browser must not scroll or press a button with it, and nobody jumps.
    expect(key('keydown', code)).toBe(false)
    await said(answer)
    expect([keys(id), done, left()]).toEqual([now, [], nothing])
    visit()
    expect(keys(id)).toEqual(now)
  })

  it('is asked for by the name of the action, and is not one that was held before', async () => {
    const answer = capture.choose('keys', 'respawn', 0)
    expect(asks()).toBe('Press the new key for "Back to where people arrive"')
    expect(status().textContent).toBe('Esc leaves everything as it is. Delete takes the old one away.')
    key('keydown', 'KeyK', { repeat: true })
    expect(await said(answer)).toBe('still waits')
  })

  it.each([
    ['a click', () => click('Take the old one away')],
    // All keys are for the question, so without a mouse nobody could get to the button.
    ['Delete', () => key('keydown', 'Delete')],
  ])('can be taken away again with %s, one after the other', async (_, takes) => {
    for (const now of [['ShiftRight'], []]) {
      const answer = capture.choose('keys', 'sprint', 0)
      takes()
      expect([await said(answer), keys('sprint'), left()]).toEqual(['', now, nothing])
    }
  })

  it('can be Delete where there is no old one to take away', async () => {
    const answer = capture.choose('keys', 'sprint', 2)
    expect(status().textContent).toBe('Esc leaves everything as it is.')
    key('keydown', 'Delete')
    await said(answer)
    expect(keys('sprint')).toEqual(['ShiftLeft', 'ShiftRight', 'Delete'])
  })

  it.each(['Tab', 'MetaLeft', 'OSRight', 'AltRight', 'F5', 'F12', 'CapsLock', 'ContextMenu', 'BrowserBack'])(
    'cannot be %s, and there are ten more seconds for another one',
    async code => {
      const answer = capture.choose('keys', 'jump', 0)
      vi.advanceTimersByTime(9900)
      expect(key('keydown', code)).toBe(false)
      expect(status().textContent).toBe('That key belongs to the browser or the computer. Try another one.')
      vi.advanceTimersByTime(9900)
      key('keydown', 'KeyK')
      expect([await said(answer), keys('jump'), left()]).toEqual(['', ['KeyK'], nothing])
    },
  )

  it('is asked for with the reason why the last one was wrong, until there is another reason', () => {
    void capture.choose('keys', 'jump', 0)
    key('keydown', 'F5')
    capture.refresh()
    expect(status().textContent).toBe('That key belongs to the browser or the computer. Try another one.')
  })

  it('can be Ctrl only on a Mac: elsewhere that closes the page together with W', async () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
    const answer = capture.choose('keys', 'jump', 0)
    key('keydown', 'ControlLeft')
    expect(status().textContent).toBe('Ctrl cannot be used here: together with W it closes the page.')
    platform.mockReturnValue('MacIntel')
    key('keydown', 'ControlLeft')
    expect(await said(answer)).toBe('Ctrl does "Jump" now, and nothing is left for "Crouch while held".')
  })

  const worlds = 'nothing is left for "Do what the button says" and "Get out".'
  it.each<[string, ActionId, string, string, Partial<Record<ActionId, string[]>>]>([
    ['is taken from what has it, and says so', 'jump', 'KeyC', 'nothing is left for "Crouch".', { duck: [] }],
    ['names everything that is left without one', 'respawn', 'KeyE', worlds, { interact: [], exit: [] }],
    ['says nothing of what has another one', 'jump', 'KeyP', '', { menu: ['Escape', 'KeyM'] }],
    ['is shared by two that never meet', 'jump', 'KeyH', '', { horn: ['KeyH'] }],
    ['leaves the lists their ways', 'jump', 'Enter', '', { confirm: ['Enter'], chat: ['KeyT'] }],
    ['says nothing of what the mouse still does', 'jump', 'KeyF', '', { place: [] }],
    ['says nothing of what no realm can do yet', 'jump', 'KeyG', '', { drop: [] }],
  ])('%s', async (_, id, code, says, others) => {
    const answer = capture.choose('keys', id, 0)
    key('keydown', code)
    const text = String(await said(answer))
    expect(keys(id)).toEqual([code])
    expect(Object.fromEntries(Object.keys(others).map(other => [other, keys(other as ActionId)]))).toEqual(others)
    expect(text.replace(/^.* now, and /, '')).toBe(says)
  })

  it('is called what is printed on it, and what only this realm can do has a name, too', async () => {
    controls.mechanics = new Armoury().player()
    const answer = capture.choose('keys', 'jump', 0)
    key('keydown', 'KeyG', { key: 'ü' })
    expect(await said(answer)).toBe('Ü does "Jump" now, and nothing is left for "Put down what you carry".')
  })
})

describe('a new button of the gamepad', () => {
  it('is the next one, and not the one that has opened the question and is still held', async () => {
    tap()
    hold(pad(0, 0, PAD.south))
    frames()
    const answer = capture.choose('pad', 'jump', 0)
    expect(asks()).toBe('Press the new button of the controller for "Jump"')
    expect(status().textContent).toBe('Menu leaves everything as it is.')
    frames(5)
    tap()
    expect(await said(answer)).toBe('still waits')
    hold(pad(0, 0, PAD.west))
    frames()
    expect(await said(answer)).toBe('X does "Jump" now, and nothing is left for "Do what the button says".')
    frames(30)
    // The first press was still for the settings. The second one was only for us, however long it lasts.
    expect([buttons('jump'), done, left()]).toEqual([[PAD.west], ['confirm'], nothing])
  })

  it('can come from a gamepad that is only connected now', async () => {
    const answer = capture.choose('pad', 'jump', 1)
    expect(status().textContent).toBe('No controller yet. Connect one and press the button twice.')
    // The browser tells of a gamepad when one of its buttons is pressed. So this press is not the answer yet.
    tap(PAD.view)
    expect(await said(answer)).toBe('still waits')
    tap(PAD.rightStick)
    expect(await said(answer)).toBe('R3 does "Jump" now, and nothing is left for "Look straight ahead".')
    expect(buttons('jump')).toEqual([PAD.south, PAD.rightStick])
  })

  it('is asked for in other words when a gamepad comes or goes meanwhile', () => {
    void capture.choose('pad', 'jump', 0)
    // The settings do this whenever something has changed.
    const says = () => {
      frames(2)
      capture.refresh()
      return status().textContent
    }
    const strange = (...pressed: number[]) => ({ ...pad(0, 0, ...pressed), id: 'Wheel', mapping: '' as const })
    const heard = [[3], [], [3], []].map(pressed => {
      hold(strange(...pressed))
      return says()
    })
    const [none, unknown] = [heard[0], heard[3]]
    expect(heard).toEqual([none, none, unknown, unknown])
    expect(none).toMatch(/^No controller yet/)
    expect(unknown).toBe('Your browser does not know this controller. Set it up first.')
    hold()
    expect(says()).toBe(none)
  })

  it('may open the menu as well, but still leads through the windows, so that nobody gets stuck there', async () => {
    tap()
    const answer = capture.choose('pad', 'menu', 1)
    frames()
    tap(PAD.south)
    await said(answer)
    expect(buttons('menu')).toEqual([PAD.menu, PAD.south])
    tap(PAD.south)
    expect(done).toEqual(['confirm'])
  })

  describe('for one hand', () => {
    const [right, left] = [
      () => controls.preferences.now.halves.right,
      () => JSON.stringify([controls.preferences.now.halves.left, controls.preferences.now.pad]),
    ]
    beforeEach(() => {
      controls.preferences.change({
        half: 'right',
        halves: { right: {}, left: { jump: [PAD.up] } },
        pad: { duck: [16] },
      })
      tap()
    })
    const give = async (id: ActionId, button: number, index = 0) => {
      const answer = capture.choose('pad', id, index)
      frames()
      tap(button)
      return said(answer)
    }

    it('is only for that hand, and says what the button did where it does something else now', async () => {
      const others = left()
      // In a car it still opens that list.
      const lost = 'Y does "Jump" now, and where it does, nothing is left for "More actions".'
      expect(await give('jump', PAD.north)).toBe(lost)
      expect([buttons('jump'), buttons('more'), right()]).toEqual([[PAD.north], [PAD.north], { jump: [PAD.north] }])
      expect(controls.bindings.button(PAD.south, 'foot', controls.intents.can)).toBeUndefined()
      expect(await give('jump', PAD.east)).toBe(
        'B does "Jump" now, and where it does, nothing is left for "Crouch" and "Turn the piece".',
      )
      expect(left()).toBe(others)
    })

    it('counts more than an older wish for the same one', async () => {
      await give('jump', PAD.east)
      expect(await give('duck', PAD.east)).toMatch(/^B does "Crouch" now, .* nothing is left for "Jump"/)
      expect(right()).toEqual({ jump: [], duck: [PAD.east] })
    })

    it('can be one more, and one of them can be taken away, such as the stick that is pressed by accident', async () => {
      expect(buttons('auto')).toEqual([PAD.rightTrigger, PAD.rightStick])
      const answer = capture.choose('pad', 'auto', 1)
      click('Take the old one away')
      expect([await said(answer), buttons('auto')]).toEqual(['', [PAD.rightTrigger]])
      expect(controls.bindings.button(PAD.rightStick, 'foot', controls.intents.can)).toBeUndefined()
      expect(await give('jump', PAD.rightStick, 1)).toBe('')
      expect(buttons('jump')).toEqual([PAD.south, PAD.rightStick])
    })
  })

  it.each<['both' | Hand, number, string, number[]]>([
    ['right', PAD.menu, 'Menu', [PAD.south]],
    ['left', PAD.view, 'View', [PAD.down]],
    // Whoever holds the left half may still press the usual one with something else.
    ['left', PAD.menu, 'View', [PAD.down]],
    ['both', PAD.view, 'Menu', [PAD.view]],
  ])('is not the way out that these hands reach: %s, button %i', async (half, button, out, now) => {
    controls.preferences.change({ half })
    tap()
    tap(PAD.rightStick)
    const answer = capture.choose('pad', 'jump', 0)
    frames()
    expect(status().textContent).toBe(`${out} leaves everything as it is.`)
    tap(button)
    await said(answer)
    expect([buttons('jump'), left()]).toEqual([now, nothing])
  })

  it('does not go when Enter, which has opened the question, is held a moment too long', async () => {
    const answer = capture.choose('pad', 'jump', 0)
    // The first button of a window gets the focus, and a browser presses it for every Enter that it hears of.
    const first = window().querySelector('button')!
    const enter = { code: 'Enter', key: 'Enter', repeat: true, bubbles: true, cancelable: true }
    if (first.dispatchEvent(new KeyboardEvent('keydown', enter))) first.click()
    await said(answer)
    expect(buttons('jump')).toEqual([PAD.south])
  })
})

it.each<[string, 'keys' | 'pad', () => void]>([
  ['Esc', 'keys', () => key('keydown', 'Escape')],
  ['the menu button', 'pad', () => tap(PAD.menu)],
  ['Cancel', 'keys', () => click('Cancel')],
  ['Cancel', 'pad', () => click('Cancel')],
  ['ten seconds', 'keys', () => vi.advanceTimersByTime(100)],
  ['ten seconds', 'pad', () => vi.advanceTimersByTime(100)],
  ['a key of the browser and ten more', 'keys', () => key('keydown', 'Tab') || vi.advanceTimersByTime(10_000)],
  // A browser closes a window by itself when somebody uses the Back of an Android phone.
  ['Back', 'keys', () => window().close()],
])('%s leaves everything as it was (%s)', async (_, kind, leave) => {
  tap()
  const before = controls.preferences.now
  const answer = capture.choose(kind, 'jump', 0)
  frames()
  vi.advanceTimersByTime(9900 - 16)
  expect(await said(answer)).toBe('still waits')
  leave()
  expect([await said(answer), left(), done]).toEqual(['', nothing, []])
  expect(controls.preferences.now).toBe(before)
})

it.each<[string, () => Promise<unknown>, RegExp]>([
  ['a key', () => capture.choose('keys', 'jump', 0), /^$/],
  ['a gamepad', () => capture.introduce(), /^Nothing was pushed/],
])('%s keeps no other window waiting for ever, such as an invitation that was on its way', async (_, wait, words) => {
  tap(PAD.north)
  tap(PAD.north)
  const answer = wait()
  void show(controls, d => d.append(el('h2', 'Invite people to Garden')))
  await vi.advanceTimersByTimeAsync(31_000)
  expect([asks(), ...left()]).toEqual(['Invite people to Garden', true, undefined, undefined, 0])
  expect(await said(answer)).toMatch(words)
})

describe('a gamepad that the browser does not know', () => {
  const NAME = 'USB Gamepad (Vendor: 0079 Product: 0006)'
  const things = [...Introduction.sticks, ...Introduction.buttons]
  type Push = Record<number, 1 | -1>
  /** For each thing that it has to show: which axis goes which way, or the number of the button. */
  const sticks: Push[] = [{ 3: 1 }, { 4: -1 }, { 0: 1 }, { 1: 1 }]
  const answers = [...sticks, ...[2, 1, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 13, 12]]
  /** It is the second one that is plugged in. */
  function holds(...what: (number | Push)[]) {
    const pushed: Push = Object.assign({}, ...what.filter(v => typeof v === 'object'))
    const axes = Array.from({ length: 5 }, (_, i) => pushed[i] ?? 0)
    const pressed = what.filter(v => typeof v === 'number')
    hold(pad(), { ...pad(0, 0, ...pressed), index: 1, id: NAME, mapping: '', axes })
  }
  /** And lets go again. */
  function shows(what: number | Push) {
    holds(what)
    frames(2)
    holds()
    frames(14)
  }
  const known = () => knows(controls, NAME)
  const introduced = () => {
    const ready = capture.introduce()
    frames(14)
    return ready
  }

  beforeEach(() => {
    holds()
    frames(2)
    shows(2)
  })

  it('is asked for everything, and then plays like every other one, also on the next visit', async () => {
    const ready = introduced()
    for (const [i, thing] of things.entries()) {
      expect(status().textContent).toMatch(new RegExp(`^${i + 1} of 20: (Push|Press) ${thing}`))
      // This one has no small button left of the middle.
      shows(i === 12 ? sticks[0] : answers[i])
    }
    expect([await said(ready), known(), left(), done]).toEqual(['', true, nothing, []])
    visit()
    menu = false
    holds()
    frames(2)
    holds({ 4: 1 }, 2)
    frames(2)
    expect(controls.read(ground)).toEqual({ x: 0, z: -1, buttons: JUMP })
    shows(9)
    expect(done).toEqual(['menu'])
  })

  const late = 'Nothing was pushed or pressed for half a minute, so this controller is as unknown as before.'
  it.each<[string, () => void, string?]>([
    ['somebody cancels it', () => click('Cancel')],
    ['the browser closes the window', () => window().close()],
    ['it is unplugged', () => hold(pad())],
    ['another one has its place', () => hold(pad(), { ...pad(), index: 1 })],
    [
      'nothing is pushed for half a minute, which nobody would understand without a word',
      () => {
        vi.advanceTimersByTime(30_100)
      },
      late,
    ],
  ])('stays unknown when %s', async (_, leave, words = '') => {
    const ready = introduced()
    // Each answer gives half a minute more.
    for (const stick of sticks.slice(2)) {
      shows(stick)
      vi.advanceTimersByTime(29_000)
    }
    expect(await said(ready)).toBe('still waits')
    leave()
    frames(2)
    expect([await said(ready), known(), left(), done]).toEqual([words, false, nothing, []])
    expect(controls.preferences.now.pads).toEqual({})
  })

  it('says so as well when it was to be set up for one of its buttons', async () => {
    const chosen = capture.choose('pad', 'jump', 0)
    frames(2)
    vi.advanceTimersByTime(30_100)
    expect(await said(chosen)).toBe(late)
  })

  it('is asked for each thing once, so that nobody hears it again and again', () => {
    void introduced()
    const words = status().firstChild
    frames(5)
    expect(status().firstChild).toBe(words)
  })

  it('does nothing else with the last press, however long that is held', async () => {
    const ready = introduced()
    for (const answer of answers.slice(0, -1)) shows(answer)
    holds(12)
    frames()
    expect([await said(ready), known()]).toEqual(['', true])
    frames(30)
    expect(done).toEqual([])
  })

  it('is set up before one of its buttons can be chosen', async () => {
    const unwilling = capture.choose('pad', 'jump', 0)
    click('Cancel')
    frames()
    expect([await said(unwilling), window().open]).toEqual(['', false])
    const chosen = capture.choose('pad', 'jump', 0)
    expect(asks()).toBe('Set up this controller')
    frames(14)
    for (const answer of answers) shows(answer)
    await said(chosen)
    expect(asks()).toBe('Press the new button of the controller for "Jump"')
    frames(2)
    shows(3)
    expect(await said(chosen)).toBe('West does "Jump" now, and nothing is left for "Do what the button says".')
  })

  it('has to be set up again after it was forgotten', () => {
    const axes = [0, 1, 2, 3].map((axis): [number, 1] => [axis, 1])
    controls.preferences.change({ pads: { [NAME]: { axes, buttons: [0, 1, 2] } } })
    shows(2)
    expect(known()).toBe(true)
    controls.preferences.reset('pad')
    expect(known()).toBe(false)
  })
})

it('a gamepad that the browser knows can be set up anew, and does nothing else meanwhile', async () => {
  tap()
  tap(PAD.north)
  expect(knows(controls, pad().id!)).toBe(true)
  done = []
  const ready = capture.introduce()
  frames(14)
  // They would press "Cancel", which has the focus, and close the window.
  tap(PAD.south)
  tap(PAD.east)
  expect([await said(ready), done]).toEqual(['still waits', []])
})

it('without a gamepad there is nothing to set up, and its buttons are called by their places', async () => {
  expect([await capture.introduce(), left()]).toEqual(['', nothing])
  expect([knows(controls, 'Nobody'), capture.nameOf(PAD.south)]).toEqual([false, 'South'])
})
