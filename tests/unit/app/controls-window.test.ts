// @vitest-environment happy-dom
/**
 * The window in which players set up their controls, and in which the help stands. happy-dom has windows, but it has no
 * layout, and it does nothing by itself with the focus. What a browser does besides is played here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { placesFor } from '../../../web/src/app/buttons.ts'
import { ControlsWindow, preview, previewAlone } from '../../../web/src/app/controls-window.ts'
import { $ } from '../../../web/src/app/dom.ts'
import { REST, tooEarly } from '../../../web/src/app/pages.ts'
import { store } from '../../../web/src/app/store.ts'
import { type Ability, type ActionId, actionIds, actions, common, PAD } from '../../../web/src/input/actions.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import { arrange, type Rect, type Side } from '../../../web/src/input/layout.ts'
import {
  type Hand,
  type Held,
  type Learned,
  type Moves,
  type Settings,
  usual,
} from '../../../web/src/input/settings.ts'
import { Armoury } from '../../../web/src/practice/armoury.ts'
import { eachWithANewPage, hold, key, pad, press, screen } from '../input/setup.ts'
import { openPage, walking } from './setup.ts'

eachWithANewPage()

type Tab = NonNullable<Parameters<ControlsWindow['open']>[0]>
const tabs: Tab[] = ['Touch', 'Looking', 'Keyboard and mouse', 'Controller', 'Comfort', 'Help']

let controls: Controls
let settings: ControlsWindow
const question = () => $<HTMLDialogElement>('dialog')

/** The page as web/src/main.ts and web/src/app/play.ts make it. What is stored stays from one visit to the next. */
function visit() {
  openPage()
  const play = $('play')
  Object.defineProperty(play, 'clientWidth', { get: () => screen.width })
  Object.defineProperty(play, 'clientHeight', { get: () => screen.height })
  controls = new Controls({ root: play, probe: $('safe'), shelf: store })
  settings = new ControlsWindow(controls)
  const does: Partial<Record<ActionId, () => void>> = {
    dismiss: () => (question().open ? question().close() : settings.close()),
    confirm: () => (document.activeElement as HTMLElement).click(),
    previousTab: () => settings.turn(-1),
    nextTab: () => settings.turn(1),
  }
  controls.can = ability => common.includes(ability)
  controls.situation = () => ({ ...walking, menu: settings.isOpen || question().open })
  controls.onChange = () => settings.refresh()
  controls.onAction = id => does[id]?.()
  controls.refresh()
}
/** A browser gives the focus to the first button of a window, and back again when the window closes. */
function windowsTakeTheFocus() {
  const { prototype } = HTMLDialogElement
  const { showModal, close } = prototype
  const before = new Map<HTMLDialogElement, Element | null>()
  vi.spyOn(prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) {
    before.set(this, document.activeElement)
    showModal.call(this)
    this.querySelector('button')?.focus()
  })
  vi.spyOn(prototype, 'close').mockImplementation(function (this: HTMLDialogElement) {
    close.call(this)
    ;(before.get(this) as HTMLElement | null)?.focus()
  })
}
beforeEach(() => {
  localStorage.clear()
  windowsTakeTheFocus()
  visit()
})

const body = () => $('settings').querySelector('.body')!
const note = () => $('settings').querySelector('[role=status]')!.textContent
/** The part that is shown, and what has the focus. */
const part = () => $('settings').querySelector('.tabs [aria-pressed=true]')!.textContent
const focus = () => document.activeElement!.textContent
/** The words above the settings of a part. */
const sentence = () => body().querySelector('p')!.textContent
const button = (name: string, where: Element = body()) =>
  [...where.querySelectorAll('button')].find(b => b.textContent === name)!
/** A press with a key or a gamepad, which begins with the focus. */
function activate(b: HTMLElement) {
  b.focus()
  b.click()
}
/** So many pictures. For each of them the game asks the gamepads first, and then the windows do their part. */
function frames(n = 1) {
  for (let i = 0; i < n; i++) {
    controls.frame(0.016)
    vi.advanceTimersByTime(16)
  }
}
/** Connects a gamepad and presses this. */
function tap(...pressed: number[]) {
  for (const now of [[], pressed, []]) {
    hold(pad(0, 0, ...now))
    frames(2)
  }
}
/** Whoever waits for an answer goes on. */
const answered = () => vi.advanceTimersByTimeAsync(0)
function turnPhone() {
  Object.assign(screen, { width: screen.height, height: screen.width })
  dispatchEvent(new Event('resize'))
}

/** Those that you see. What belongs to another answer is still there, but hidden. */
const inputs = () => [...body().querySelectorAll('input')].filter(input => !input.closest('[hidden]'))
/** What a screen reader says for it: the words, without a picture that is hidden from it. */
const words = (e: Element) =>
  [...e.children]
    .filter(c => c.getAttribute('aria-hidden') !== 'true')
    .map(c => c.textContent)
    .join('') || e.textContent
/** The words of a field, after those of its group. */
const nameOf = (input: HTMLInputElement) =>
  [input.closest('fieldset')?.querySelector('legend'), ...input.labels!].flatMap(e => (e ? words(e) : [])).join(': ')
const field = (name: string) => inputs().find(input => nameOf(input).startsWith(name))!
const says = (name: string) => {
  const { type, checked, valueAsNumber } = field(name)
  return type === 'range' ? valueAsNumber : checked
}
/** Presses it, or moves the slider. */
function change(input: HTMLInputElement, to?: number) {
  if (input.type !== 'range') return input.click()
  input.value = String(to)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const STRANGE = 'USB Gamepad (Vendor: 0079 Product: 0006)'
const learned: Learned = {
  axes: [0, 1, 2, 3].map(axis => [axis, 1]),
  buttons: Array.from({ length: 16 }, (_, i) => i),
}
/** Everything is different from how it usually is. */
const other: Settings = {
  version: 1,
  side: { upright: 'right', sideways: 'left' },
  sameSide: false,
  stick: 'fixed',
  edgeSprint: false,
  hands: 'two',
  half: 'left',
  one: {
    hand: 'left',
    moves: 'arrows',
    size: 2,
    moved: { upright: { stick: { u: 120, v: 150, size: 1 } }, sideways: {} },
    keeps: false,
    helps: false,
    fire: 'toggle',
  },
  aimByTouch: 'hold',
  size: 1.2,
  opacity: { upright: 0.5, sideways: 0.4 },
  moved: { upright: { jump: { u: 60, v: 200, size: 1 } }, sideways: {} },
  feel: { horizontal: 2, vertical: 2, touch: 2, mouse: 2, stick: 2, aimed: 1, invertY: true },
  keys: { jump: ['KeyK'] },
  duck: 'hold',
  sprint: 'toggle',
  aim: 'toggle',
  pad: { jump: [3] },
  halves: { right: { jump: [2] }, left: { jump: [14] } },
  dead: 0.3,
  pads: { [STRANGE]: learned },
  vibration: false,
  contrast: true,
  calm: true,
  diagnostics: true,
}

describe('the settings', () => {
  it.each<[Tab, string, (s: Settings) => unknown, number?]>([
    ['Touch', 'Movement stick side, phone upright: Right', s => s.side.upright === 'right'],
    ['Touch', 'Movement stick side, phone sideways: Right', s => s.side.sideways === 'right'],
    ['Touch', 'Use the same side in both', s => s.sameSide],
    ['Touch', 'The stick: stays in its place', s => s.stick === 'fixed'],
    ['Touch', 'Push the stick to its rim to sprint', s => s.edgeSprint],
    ['Touch', 'How do you play?: One hand', s => s.hands === 'one'],
    ['Touch', 'Size of the buttons', s => s.size, 1.25],
    ['Touch', 'How solid the buttons are', s => s.opacity.upright, 0.4],
    ['Looking', 'Dragging on the screen', s => s.feel.touch, 2.5],
    ['Looking', 'Mouse', s => s.feel.mouse, 0.5],
    ['Looking', 'Sticks and arrows', s => s.feel.stick, 3],
    ['Looking', 'To the sides', s => s.feel.horizontal, 1.5],
    ['Looking', 'Up and down', s => s.feel.vertical, 0.75],
    ['Looking', 'While you aim', s => s.feel.aimed, 0.3],
    ['Looking', 'Up and down the other way round', s => s.feel.invertY],
    ['Keyboard and mouse', 'Crouch: while the key is held', s => s.duck === 'hold'],
    ['Keyboard and mouse', 'Sprint: on and off', s => s.sprint === 'toggle'],
    ['Controller', 'Which hands hold it?: Left hand', s => s.half === 'left'],
    ['Controller', 'Which hands hold it?: Right hand', s => s.half === 'right'],
    ['Controller', 'How far a stick has to be pushed before it counts', s => s.dead, 0.3],
    ['Controller', 'Vibration', s => s.vibration],
    ['Comfort', 'Strong contrast', s => s.contrast],
    [
      'Comfort',
      'Calm camera: it does not turn, glide or follow by itself. With one hand it still turns where you steer',
      s => s.calm,
    ],
    ['Comfort', 'Vibration, where the phone or controller can', s => s.vibration],
    ['Comfort', 'Show what the controls are doing', s => s.diagnostics],
  ])('%s: "%s" shows what is set, and changes it at once and for the next visit', (tab, name, of, to) => {
    const both = () => [of(controls.preferences.now), says(name)]
    settings.open(tab)
    const [before, seen] = both()
    expect(seen).toBe(before)
    change(field(name), to)
    expect(both()).toEqual(Array(2).fill(to ?? !before))
    visit()
    settings.open('Help')
    button(tab, $('settings')).click()
    expect(both()).toEqual(Array(2).fill(to ?? !before))
  })

  it('are all there, also those for weapons in a realm that has some', () => {
    controls.mechanics = new Armoury().player()
    // These are chosen by pressing something, or in the window for moving the buttons.
    const seen = new Set(['version', 'keys', 'pad', 'halves', 'pads', 'moved', 'one.moved'])
    /** The wishes for one hand stand for themselves here, because two hands never see them. */
    const all = ({ one, ...rest }: Settings) =>
      Object.entries({
        ...rest,
        ...Object.fromEntries(Object.entries(one).map(([name, v]) => [`one.${name}`, v])),
      }).map(([name, v]) => [name, JSON.stringify(v)])
    for (const hands of ['two', 'one'] as const)
      for (const tab of tabs) {
        controls.preferences.setHands(hands, 'upright')
        settings.open(tab)
        for (const input of inputs()) {
          const before = Object.fromEntries(all(controls.preferences.now))
          change(input, Number(input.max))
          for (const [name, v] of all(controls.preferences.now)) if (v !== before[name]) seen.add(name)
        }
      }
    expect(all(usual).flatMap(([name]) => (seen.has(name) ? [] : [name]))).toEqual([])
    expect(seen).toContain('one.fire')
  })

  it('say nothing about aiming where there is nothing to aim', () => {
    const aims = () =>
      (['Touch', 'Keyboard and mouse', 'Controller'] as const).map(tab => {
        settings.open(tab)
        return inputs().some(input => nameOf(input).startsWith('Aim'))
      })
    expect(aims()).toEqual([false, false, false])
    controls.mechanics = new Armoury().player()
    expect(aims()).toEqual([true, true, true])
  })

  it.each<[Tab, string, string]>([
    ['Touch', 'Reset touch controls', 'side sameSide stick edgeSprint aimByTouch size opacity moved duck'],
    ['Looking', 'Reset looking', 'feel'],
    ['Keyboard and mouse', 'Reset keyboard and mouse', 'keys duck sprint aim'],
    ['Controller', 'Reset controller', 'pad dead pads vibration duck aim'],
    ['Comfort', 'Reset comfort', 'contrast calm vibration diagnostics'],
  ])('%s: "%s" sets back everything that this part shows, and nothing else', (tab, name, mine) => {
    const before = { ...other, half: 'both' as const }
    controls.preferences.change(before)
    settings.open(tab)
    activate(button(name))
    const back = Object.fromEntries(mine.split(' ').map(key => [key, usual[key as keyof Settings]]))
    expect(controls.preferences.now).toEqual({ ...before, ...back })
    expect(focus()).toBe(name)
  })

  it('are set back for a controller in one hand as far as that hand sees them there', () => {
    controls.preferences.change({ ...other, half: 'left' })
    settings.open('Controller')
    activate(button('Reset controller'))
    const { dead, pads, vibration } = usual
    const halves = { ...other.halves, left: {} }
    const one = { ...other.one, keeps: true, helps: true, fire: 'hold' }
    expect(controls.preferences.now).toEqual({ ...other, half: 'left', halves, dead, pads, vibration, one })
  })

  it('are all set back only after a question', async () => {
    controls.preferences.change(other)
    settings.open('Comfort')
    // Nobody but the question changes who plays, and how.
    const { hands, half, one } = other
    const same = { hands, half, one: { ...usual.one, hand: one.hand, moves: one.moves } }
    for (const [answer, now] of [
      ['Cancel', other],
      ['Reset everything', { ...usual, ...same }],
    ] as const) {
      activate(button('Reset everything'))
      expect([question().querySelector('h2')!.textContent, focus()]).toEqual([
        'Set all controls back to how they usually are?',
        'Cancel',
      ])
      button(answer, question()).click()
      await answered()
      expect(controls.preferences.now).toEqual(now)
    }
  })

  it('say where a button is that has no room any more because the others are bigger', () => {
    const says = () => /no place any more is in the list of actions/.test(body().textContent!)
    settings.open('Touch')
    expect(says()).toBe(false)
    change(field('Size of the buttons'), 1.05)
    expect(says()).toBe(true)
  })

  it('say how much bigger the buttons can get on this screen, when that is less than wished', () => {
    const line = () => [...body().querySelectorAll('p')].find(p => !p.hidden && /room for/.test(p.textContent!))
    settings.open('Touch')
    const size = field('Size of the buttons')
    change(size, 1.2)
    expect(line()).toBeUndefined()
    change(size, 1.5)
    const { grown } = controls.layout
    expect(grown).toBeLessThan(1.5)
    expect(line()!.textContent).toContain(`${Math.round(grown * 100)} %`)
    // A tablet has room for that.
    Object.assign(screen, { width: 820, height: 1180 })
    dispatchEvent(new Event('resize'))
    settings.refresh()
    expect(line()).toBeUndefined()
  })

  it.each(tabs)('%s: nothing is replaced under a finger that moves a slider, or when the phone is turned', tab => {
    settings.open(tab)
    const before = [...body().querySelectorAll('input, button')]
    for (const input of inputs().filter(({ type }) => type === 'range'))
      for (const end of [input.max, input.min]) {
        change(input, Number(end))
        expect(input.value).toBe(end)
      }
    turnPhone()
    expect([...body().querySelectorAll('input, button')].map(e => before.indexOf(e))).toEqual([...before.keys()])
  })
})

describe('the part for touch with one hand', () => {
  const QUESTION = 'How do you play?'
  const shared = ['How solid the buttons are', 'Move or resize single buttons', 'Reset touch controls']
  /** What you see, from top to bottom: the name of each setting, the buttons and the sentences. */
  const lines = () =>
    [...body().children]
      .filter(e => !(e as HTMLElement).hidden)
      .map(e => (e.querySelector('legend') ?? e.querySelector('label') ?? e).textContent)
  const line = () => [...body().querySelectorAll('p')].find(p => !p.closest('[hidden]'))!.textContent
  beforeEach(() => {
    controls.preferences.setHands('one', 'upright')
    settings.open('Touch')
  })

  it('has everything that one hand needs, in this order, and nothing for two', () => {
    const keeps = 'The car keeps its speed when you lift your thumb'
    const before = [QUESTION, 'Which hand?', 'How do you move?']
    const size = ['Size of the buttons', 'Move everything to your thumb']
    const helps = 'Help with driving: the car stays in its lane and brakes before it hits something'
    expect(lines()).toEqual([...before, line(), ...size, keeps, helps, ...shared])
    change(field('How do you move?: Arrows'))
    expect(lines()).toEqual([...before, line(), ...size, helps, ...shared])
    controls.mechanics = new Armoury().player()
    settings.open('Touch')
    expect(lines()).toEqual([...before, line(), ...size, helps, 'Fire', ...shared])
  })

  it('has nothing of it for two hands', () => {
    change(field(`${QUESTION}: Two hands`))
    expect(lines()).toEqual([
      QUESTION,
      'Swap sides',
      line(),
      'Movement stick side, phone upright',
      'Movement stick side, phone sideways',
      'Use the same side in both',
      'The stick',
      'Push the stick to its rim to sprint. Without this, there is a Sprint button',
      'Crouch',
      'Size of the buttons',
      ...shared,
    ])
  })

  it.each<[string, (s: Settings) => unknown, number?]>([
    ['How do you play?: Two hands', s => s.hands === 'two'],
    ['Which hand?: Left hand', s => s.one.hand === 'left'],
    ['How do you move?: Arrows', s => s.one.moves === 'arrows'],
    ['How do you move?: Tap a place', s => s.one.moves === 'tap'],
    ['Size of the buttons: Large', s => s.one.size === 1.5],
    ['Size of the buttons: Very large', s => s.one.size === 2],
    ['The car keeps its speed', s => s.one.keeps],
    ['Help with driving', s => s.one.helps],
    ['Fire: on and off', s => s.one.fire === 'toggle'],
    ['How solid the buttons are', s => s.opacity.upright, 0.4],
  ])('"%s" shows what is set, and changes it at once and for the next visit', (name, of, to) => {
    controls.mechanics = new Armoury().player()
    settings.open('Touch')
    const both = () => [of(controls.preferences.now), says(name)]
    const [before, seen] = both()
    expect(seen).toBe(before)
    change(field(name), to)
    expect(both()).toEqual(Array(2).fill(to ?? !before))
    visit()
    expect(of(controls.preferences.now)).toBe(to ?? !before)
  })

  it('says in a line what the thumb does, which goes with the way to move', () => {
    expect(line()).toBe('Up walks, to the side turns you. A car keeps its speed until you press Stop.')
    change(field('The car keeps its speed'))
    expect(line()).toBe('Up walks, to the side turns you. A car drives while you push the stick up.')
    change(field('How do you move?: Arrows'))
    const arrows =
      'Up goes, again goes faster, down stops. Left and right turn a little with each press, or while you hold them.'
    expect(line()).toBe(`${arrows} In a city, one press to the side makes a car turn that way at the next crossing.`)
    change(field('Help with driving'))
    expect(line()).toBe(arrows)
    change(field('How do you move?: Tap a place'))
    expect(line()).toBe(
      'Tap the ground, and you go there. In a city, a tap on the left or right makes a car turn that way at the next crossing. ' +
        'Good when the phone lies on a table.',
    )
  })

  it('says with bigger buttons that some of them are farther away, and where else they are', () => {
    const more = /^Bigger buttons need more room, .* is under Actions as well\.$/
    const says = () => lines().filter(text => more.test(text!)).length
    const all = ['Normal', 'Large', 'Very large'].map(size => {
      change(field(`Size of the buttons: ${size}`))
      return says()
    })
    expect(all).toEqual([0, 1, 1])
  })

  it.each([
    [1, 'Normal'],
    [1.2, 'Normal'],
    [1.25, 'Large'],
    [1.7, 'Large'],
    [1.8, 'Very large'],
    [2, 'Very large'],
  ])('shows the nearest size for one that somebody has from before: %f is %s', (size, name) => {
    controls.preferences.changeOne({ size })
    expect(['Normal', 'Large', 'Very large'].filter(text => says(`Size of the buttons: ${text}`))).toEqual([name])
    expect(controls.preferences.now.one.size).toBe(size)
  })

  it('follows a hand that was only chosen for the controller, until somebody chooses here', () => {
    controls.preferences.change({ hands: undefined, half: 'left' })
    settings.refresh()
    expect([says('How do you play?: One hand'), says('Which hand?: Left hand')]).toEqual([true, true])
    change(field('Which hand?: Right hand'))
    const { only, half } = controls.preferences
    expect([says('Which hand?: Right hand'), only, half]).toEqual([true, 'right', 'left'])
  })

  it('shows the other lines at once, and stays where it is, with the focus on what was pressed', () => {
    const all = () => [...body().querySelectorAll('*')].filter(e => !e.closest('svg'))
    const before = all()
    body().scrollTop = 60
    for (const answer of ['Two hands', 'One hand']) {
      const pressed = field(`${QUESTION}: ${answer}`)
      const lines_ = lines()
      activate(pressed)
      expect([document.activeElement === pressed, body().scrollTop]).toEqual([true, 60])
      expect(lines()).not.toEqual(lines_)
    }
    expect(all()).toEqual(before)
  })

  it('leads to the window for moving the buttons, for one of them or for all', () => {
    const open = vi.spyOn(settings.editor, 'open').mockImplementation(() => {})
    button('Move everything to your thumb').click()
    button('Move or resize single buttons').click()
    expect(open.mock.calls).toEqual([['thumb'], []])
  })

  it('"Reset touch controls" sets back what it shows, but not who plays and how, and nothing of two hands', () => {
    controls.preferences.change({ ...other, hands: 'one' })
    activate(button('Reset touch controls'))
    const { hand, moves } = other.one
    expect(controls.preferences.now).toEqual({
      ...other,
      hands: 'one',
      one: { ...usual.one, hand, moves },
      opacity: usual.opacity,
    })
    expect(focus()).toBe('Reset touch controls')
  })

  it.each<[Moves, Hand]>([
    ['stick', 'left'],
    ['stick', 'right'],
    ['arrows', 'left'],
    ['arrows', 'right'],
    ['tap', 'left'],
    ['tap', 'right'],
  ])('has a picture for %s and the %s hand that shows where everything will be', (moves, hand) => {
    const moment = { context: 'foot' as const, can: (a: Ability) => a === 'duck', alone: moves, edgeSprint: true }
    const { region, rest, radius, places } = arrange(
      { width: 390, height: 760, safe: { left: 0, top: 0, right: 0, bottom: 0 } },
      { side: hand, slots: placesFor(moment), alone: moves },
    )
    const picture = previewAlone(hand, moves)
    const numbers = (what: string, ...names: string[]) =>
      [...picture.querySelectorAll(what)].map(e => names.map(name => Number(e.getAttribute(name))))
    const box = ['x', 'y', 'width', 'height']
    const at = ({ x, y, w, h }: Rect) => [x, y, w, h]
    // Nothing for what is not there while your hands are empty and there is nothing to do.
    const four = ['ahead', 'behind', 'toLeft', 'toRight'] as const
    const there = [
      'menu',
      'more',
      'jump',
      ...(moves === 'arrows' ? [...four, 'look' as const] : ['auto' as const]),
    ] as const
    expect(numbers('.button', ...box).toSorted()).toEqual(there.map(slot => at(places[slot]!)).toSorted())
    // Only a stick is pushed. A place to tap can be anywhere.
    expect(numbers('.stick', 'cx', 'cy', 'r')).toEqual(moves === 'stick' ? [[rest.x, rest.y, radius]] : [])
    expect(numbers('.walk', ...box)).toEqual(moves === 'stick' ? [at(region)] : [])
    expect(picture.querySelectorAll('.tap')).toHaveLength(moves === 'tap' ? 1 : 0)
    // Each arrow points up and is turned then. Left stays left for both hands.
    const turned = [...picture.querySelectorAll('.arrow')].map(e => e.getAttribute('transform')).toSorted()
    const middle = ({ x, y, w, h }: Rect) => `translate(${x + w / 2} ${y + h / 2})`
    const turns = [0, 180, 270, 90]
    expect(turned).toEqual(
      moves === 'arrows' ? four.map((slot, i) => `${middle(places[slot]!)} rotate(${turns[i]})`).toSorted() : [],
    )
  })

  it('draws the pictures anew for the other hand only', () => {
    const drawn = () => [...body().querySelectorAll('fieldset:not([hidden]) .phone')].map(e => e.outerHTML)
    const right = drawn()
    expect(right).toEqual((['stick', 'arrows', 'tap'] as const).map(moves => previewAlone('right', moves).outerHTML))
    const picture = body().querySelector('fieldset:not([hidden]) .phone')
    change(field('Size of the buttons: Large'))
    expect(body().querySelector('fieldset:not([hidden]) .phone')).toBe(picture)
    change(field('Which hand?: Left hand'))
    expect(drawn()).toEqual((['stick', 'arrows', 'tap'] as const).map(moves => previewAlone('left', moves).outerHTML))
    expect(drawn()).not.toEqual(right)
  })
})

describe('the window for one thumb', () => {
  const more = () => button('More', $('settings'))
  /** A finger comes down on it and is lifted. */
  const touch = (on: Element) => {
    for (const type of ['pointerdown', 'click'])
      on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, detail: 1 }))
  }
  const later = (ms = REST) => vi.advanceTimersByTime(ms)
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') }))
    const { preferences } = controls
    // As web/src/main.ts does it.
    preferences.watch(() => void document.body.classList.toggle('one-hand', !!preferences.only))
    preferences.setHands('one', 'upright')
    settings.open('Touch')
    later()
  })
  afterEach(() => document.body.classList.remove('one-hand'))

  it('leaves the buttons of the game alone while it is closed, also when the hand changes', () => {
    settings.close()
    later()
    const { hand } = controls.preferences.now.one
    controls.preferences.changeOne({ hand: hand === 'left' ? 'right' : 'left' })
    expect(tooEarly()).toBe(false)
  })

  it('has a button for the next page at its end, so nothing has to be dragged', () => {
    expect([more(), more().hidden]).toEqual([$('settings').lastElementChild, true])
    Object.defineProperty(body(), 'clientHeight', { value: 200 })
    Object.defineProperty(body(), 'scrollHeight', { value: 900 })
    body().dispatchEvent(new Event('scroll'))
    expect(more().hidden).toBe(false)
    touch(more())
    expect(body().scrollTop).toBeGreaterThan(100)
  })

  it.each<[string, () => void]>([
    ['it has opened', () => settings.open('Touch')],
    ['another part was chosen', () => touch(button('Comfort', $('settings')))],
    ['it has come to the thumb', () => touch(field('How do you play?: One hand'))],
    ['it has gone to the other thumb', () => touch(field('Which hand?: Left hand'))],
    ['"More" was pressed', () => touch(more())],
  ])('does nothing for a second tap by accident, right after %s', (what, comes) => {
    if (what === 'it has come to the thumb') controls.preferences.setHands('two', 'upright')
    later()
    comes()
    const { now } = controls.preferences
    const last = () =>
      inputs()
        .filter(input => input.type !== 'range' && !input.checked)
        .at(-1)!
    for (const ms of [0, REST - 1]) {
      later(ms)
      touch(last())
      expect(controls.preferences.now).toBe(now)
    }
    later(1)
    touch(last())
    expect(controls.preferences.now).not.toBe(now)
  })
})

describe('the window for one thumb, when it has closed', () => {
  it('leaves a moment in which nothing below it hears a press', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') }))
    document.body.classList.add('one-hand')
    settings.open('Touch')
    vi.advanceTimersByTime(REST)
    expect(tooEarly()).toBe(false)
    settings.close()
    expect(tooEarly()).toBe(true)
    vi.advanceTimersByTime(REST)
    expect(tooEarly()).toBe(false)
    document.body.classList.remove('one-hand')
  })
})

describe('the side of the stick', () => {
  const lefts = () => ['upright', 'sideways'].map(held => says(`Movement stick side, phone ${held}: Left`))
  const walks = (side: string, hand = side === 'left' ? 'right' : 'left') =>
    `For ${hand}-handed players now: the stick that walks is on the ${side}, the buttons are on the ${hand}.`
  beforeEach(() => settings.open('Touch'))

  it('is swapped with one press, for both ways of holding the phone', () => {
    // It is the first thing there, and looks like what most people are here for.
    expect(body().querySelector('button')).toBe(button('Swap sides'))
    expect(button('Swap sides').classList).toContain('main')
    for (const [now, side] of [
      [[false, false], 'right'],
      [[true, true], 'left'],
    ] as const) {
      button('Swap sides').click()
      expect([lefts(), sentence()]).toEqual([now, walks(side)])
    }
  })

  it('can be another one for each way of holding it, and then it follows when you turn the phone', () => {
    change(field('Use the same side in both'))
    change(field('Movement stick side, phone sideways: Right'))
    expect([lefts(), sentence()]).toEqual([[true, false], walks('left')])
    turnPhone()
    expect(sentence()).toBe(walks('right'))
    button('Swap sides').click()
    expect(lefts()).toEqual([true, true])
    button('Swap sides').click()
    expect(lefts()).toEqual([true, false])
    // Both get the side that is in use.
    change(field('Use the same side in both'))
    expect(lefts()).toEqual([false, false])
  })

  it.each<[Held, Side, number, number]>([
    ['upright', 'left', 390, 760],
    ['upright', 'right', 390, 760],
    ['sideways', 'left', 760, 390],
    ['sideways', 'right', 760, 390],
  ])('has a picture for %s and %s that shows where everything will be', (held, side, width, height) => {
    Object.assign(screen, { width, height })
    dispatchEvent(new Event('resize'))
    controls.preferences.change({ side: { upright: side, sideways: side } })
    const slots = placesFor({ context: 'foot', can: a => a === 'duck', edgeSprint: true })
    const { region, rest, radius, places } = controls.arrange(slots.filter(slot => slot !== 'map'))
    const picture = preview(held, side)
    const numbers = (what: string, ...names: string[]) =>
      [...picture.querySelectorAll(what)].map(e => names.map(name => Number(e.getAttribute(name))))
    const box = ['x', 'y', 'width', 'height']
    expect(numbers('.stick', 'cx', 'cy', 'r')).toEqual([[rest.x, rest.y, radius]])
    expect(numbers('.walk', ...box)).toEqual([[region.x, region.y, region.w, region.h]])
    expect(numbers('.button', ...box)).toEqual(Object.values(places).map(({ x, y, w, h }) => [x, y, w, h]))
    // "Walk" is over the half with the stick, and "Look" over the other one.
    const quarters = numbers('text', 'x', 'y').map(([x, y]) => [x / width, y < height])
    expect(rest.x < width / 2 ? 'left' : 'right').toBe(side)
    expect(quarters).toEqual((side === 'left' ? [0.25, 0.75] : [0.75, 0.25]).map(x => [x, true]))
    expect(picture.textContent).toBe('WalkLook')
  })
})

describe('keys and buttons', () => {
  const keyboard = 'Keyboard and mouse'
  /** Those that you see. */
  const lines = () => [...body().querySelectorAll('dt')].filter(dt => !dt.hidden)
  /** The buttons in the line of an action. */
  const row = (label: string) => [
    ...(lines()
      .find(dt => dt.textContent === label)
      ?.nextElementSibling?.querySelectorAll('button') ?? []),
  ]
  const names = (label: string) => row(label).map(b => b.textContent)
  /** What has the focus, if that is in this line. */
  const at = (label: string) => names(label)[row(label).indexOf(document.activeElement as HTMLButtonElement)]
  /** Presses one of them, answers the question, and goes on. */
  async function ask(label: string, i: number, answer: () => void) {
    activate(row(label)[i])
    answer()
    await answered()
  }

  it.each<[Tab, (id: ActionId) => boolean]>([
    [keyboard, () => true],
    // A stick does these, and no button can.
    ['Controller', id => !actions[id].stick],
  ])('%s: can be chosen for everything but the ways through lists', (tab, can) => {
    settings.open(tab)
    const possible = actionIds.filter(id => {
      const { group, needs } = actions[id]
      return group !== 'Lists' && (!needs || common.includes(needs)) && can(id)
    })
    const missing = possible.map(id => actions[id].label).filter(label => !row(label).length)
    expect([missing, lines().length]).toEqual([[], possible.length])
    expect(body().querySelectorAll('dl:empty')).toHaveLength(0)
  })

  it('can be chosen for what only one hand needs while one hand holds the controller', async () => {
    const all = actionIds.map(id => actions[id]).filter(({ needs }) => needs === 'alone')
    const there = () => all.flatMap(({ label }) => (row(label).length ? [label] : []))
    // One hand on the screen says nothing about a keyboard, nor about who holds the controller.
    controls.preferences.change({ hands: 'one', half: 'both' })
    settings.open(keyboard)
    expect(there()).toEqual([])
    settings.open('Controller')
    expect(there()).toEqual([])
    const menu = row('Settings and help')[0]
    change(field('Which hands hold it?: Left hand'))
    expect(there()).toEqual(all.map(({ label }) => label))
    expect([row('Settings and help')[0] === menu, body().querySelectorAll('dd:not([hidden])').length]).toEqual([
      true,
      lines().length,
    ])
    // The other half of it is for nothing here, but it is heard.
    tap(PAD.rightStick)
    await ask(actions.turnRound.label, 0, () => {
      frames(2)
      tap(PAD.up)
    })
    expect([names(actions.turnRound.label), at(actions.turnRound.label)]).toEqual([['D-pad Up', '+'], 'D-pad Up'])
    change(field('Which hands hold it?: Both hands'))
    expect(there()).toEqual([])
  })

  it('shows the buttons that these hands have, and what you change is only for them', async () => {
    settings.open('Controller')
    tap(PAD.rightStick)
    const hold = (hands: string) => {
      change(field(`Which hands hold it?: ${hands}`))
      return ['Jump', 'More actions', 'Menu', actions.auto.label].map(label => names(label).slice(0, -1).join())
    }
    const both = ['A', 'View', 'Menu', '']
    expect(hold('Both hands')).toEqual(both)
    expect(hold('Left hand')).toEqual(['D-pad Down', 'D-pad Up', 'View', 'LT,L3'])
    expect(hold('Right hand')).toEqual(['A', 'Y', 'Menu', 'RT,R3'])
    await ask('Jump', 0, () => {
      frames(2)
      tap(PAD.north)
    })
    expect(note()).toBe('Y does "Jump" now, and where it does, nothing is left for "More actions".')
    expect(hold('Right hand')[0]).toBe('Y')
    expect(hold('Left hand')[0]).toBe('D-pad Down')
    expect(hold('Both hands')).toEqual(both)
    // The way out stays for each of them.
    change(field('Which hands hold it?: Left hand'))
    expect(row('Menu').map(b => b.ariaLabel)).toEqual(['Menu: View. This one stays', 'Menu: add one more'])
  })

  it('can be chosen for weapons as soon as you are in a realm that has them', () => {
    settings.open(keyboard)
    expect(names('Reload')).toEqual([])
    settings.close()
    controls.mechanics = new Armoury().player()
    settings.open(keyboard)
    expect(names('Reload')).toEqual(['R', '+'])
  })

  it.each<[Tab, string[]]>([
    [
      keyboard,
      ['Menu: Esc. This one stays', 'Menu: P. Choose another', 'Menu: M. Choose another', 'Menu: add one more'],
    ],
    ['Controller', ['Menu: Start. This one stays', 'Menu: add one more']],
  ])('%s: say what they do to those who only hear them, and nobody can take away the way out', (tab, all) => {
    settings.open(tab)
    expect(row('Menu').map(b => b.ariaLabel)).toEqual(all)
    expect(row('Menu').map(b => b.disabled)).toEqual(all.map((_, i) => !i))
  })

  it.each<[string, number, () => void, string[], string]>([
    ['takes the place of the old one', 0, () => press('KeyK'), ['K', 'Right Shift', '+'], 'K'],
    ['is one more', 2, () => press('KeyK'), ['Shift', 'Right Shift', 'K', '+'], 'K'],
    [
      'is taken away',
      0,
      () => button('Take the old one away', question()).click(),
      ['Right Shift', '+'],
      'Right Shift',
    ],
    ['stays after Esc', 1, () => press('Escape'), ['Shift', 'Right Shift', '+'], 'Right Shift'],
    ['stays after ten seconds', 2, () => vi.advanceTimersByTime(10_000), ['Shift', 'Right Shift', '+'], '+'],
  ])('one %s, and people go on from the same line', async (_, i, answer, now, next) => {
    settings.open(keyboard)
    const others = () => [...body().querySelectorAll('button')].filter(b => !row('Sprint').includes(b))
    const before = others()
    await ask('Sprint', i, answer)
    expect([question().open, names('Sprint'), at('Sprint')]).toEqual([false, now, next])
    // Whatever has kept its name is still the same button.
    expect(others().map(b => before.indexOf(b))).toEqual([...before.keys()])
  })

  it('are four at the most', async () => {
    settings.open(keyboard)
    await ask('Sprint', 2, () => press('KeyK'))
    await ask('Sprint', 3, () => press('KeyL'))
    expect([names('Sprint'), at('Sprint')]).toEqual([['Shift', 'Right Shift', 'K', 'L'], 'L'])
    await ask('Sprint', 3, () => button('Take the old one away', question()).click())
    expect([names('Sprint'), at('Sprint')]).toEqual([['Shift', 'Right Shift', 'K', '+'], '+'])
  })

  it('keep the focus in their line when several of them go at once', async () => {
    settings.open(keyboard)
    row('Sprint')[2].focus()
    controls.preferences.change({ keys: { sprint: [] } })
    expect([names('Sprint'), at('Sprint')]).toEqual([['+'], '+'])
    controls.preferences.change({ keys: {} })
    await ask('Sprint', 2, () => {
      controls.preferences.change({ keys: { sprint: [] } })
      press('Escape')
    })
    expect([names('Sprint'), at('Sprint')]).toEqual([['+'], '+'])
  })

  it('are missed where they were taken away, and the window says so until you go on', async () => {
    settings.open(keyboard)
    await ask('Jump', 0, () => press('KeyC'))
    expect([names('Jump'), names('Crouch')]).toEqual([['C', '+'], ['+']])
    expect(note()).toBe('C does "Jump" now, and nothing is left for "Crouch".')
    await ask('Crouch', 0, () => press('KeyK'))
    expect(note()).toBe('')
    await ask('Crouch', 0, () => press('KeyC'))
    expect(note()).toBe('C does "Crouch" now, and nothing is left for "Jump".')
    settings.turn(1)
    expect(note()).toBe('')
  })

  it.each([
    ['Win32', 'Ctrl cannot be used here: together with W it closes the page.', ['+']],
    ['MacIntel', '', ['Ctrl', '+']],
  ])('are not Ctrl where that closes the page: %s', (platform, warns, duck) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    settings.open(keyboard)
    expect([sentence(), names('Crouch while held')]).toEqual([warns, duck])
  })

  it.each<[string, Tab, string, string, () => void]>([
    // On a French keyboard, A is where others have Q. Some browsers say so only when somebody presses it.
    ['keys', keyboard, 'Choose what to do', 'Q', () => key('keydown', 'KeyQ', { key: 'a' })],
    ['buttons', 'Controller', 'Jump', 'South', () => tap(PAD.leftStick)],
  ])('are called what is printed on them, and keep the focus when that is found out: %s', (_, tab, does, name, use) => {
    settings.open(tab)
    row(does)[0].focus()
    expect([names(does), at(does)]).toEqual([[name, '+'], name])
    use()
    expect([names(does), at(does)]).toEqual([['A', '+'], 'A'])
  })
})

describe('the part for controllers', () => {
  const setUp = () => button('Set up this controller') as HTMLButtonElement
  beforeEach(() => settings.open('Controller'))

  const [toPhone, toComputer] = [
    /^New to this phone\? Press the Xbox button .* open Settings, then Bluetooth, and choose the controller\.$/,
    /^New to this computer\? Connect it with a cable, or in the Bluetooth settings of the computer\.$/,
  ]
  it.each([
    ['a phone', ['pointer', 'any-pointer'], toPhone],
    // Its touch screen is not what they point with first.
    ['a laptop with a touch screen', ['any-pointer'], toComputer],
    ['a computer', [], toComputer],
  ])('says how to connect a new one to what they have: %s', (_, coarse, words) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse.some(what => query === `(${what}: coarse)`) }))
    settings.open('Controller')
    const all = [...body().querySelectorAll('p')].filter(p => !p.hidden).map(p => p.textContent!)
    expect(all.filter(text => /^New to/.test(text))).toEqual([expect.stringMatching(words)])
  })

  it('says what is connected, but not by its long name, and whether it has to be set up', () => {
    const none = 'Turn the controller on, then press any of its buttons twice.'
    /** How to connect one, as long as none is heard. */
    const help = () => [...body().querySelectorAll('p')].some(p => !p.hidden && /^New to this /.test(p.textContent!))
    const now = () => [sentence(), help(), setUp().disabled]
    expect(now()).toEqual([none, true, true])
    tap(PAD.leftStick)
    expect(now()).toEqual(['Connected: Xbox controller.', false, false])
    const id = '<img src=x onerror=alert(1)>'
    for (const pressed of [[], [0], []]) {
      hold({ ...pad(0, 0, ...pressed), id, mapping: '' })
      frames(2)
    }
    const strange = 'Connected: controller. Your browser does not know its buttons and sticks, so set it up first.'
    expect(now()).toEqual([strange, false, false])
    controls.preferences.change({ pads: { [id]: learned } })
    expect(sentence()).toBe('Connected: controller.')
    activate(setUp())
    expect(question().querySelector('h2')!.textContent).toBe('Set up this controller')
    hold()
    frames(2)
    expect([question().open, ...now()]).toEqual([false, none, true, true])
  })

  it('asks which hands hold it, and goes by the hand on the screen until somebody says so', () => {
    const lit = () => ['Both hands', 'Left hand', 'Right hand'].filter(hand => says(`Which hands hold it?: ${hand}`))
    expect(lit()).toEqual(['Both hands'])
    controls.preferences.change({ hands: 'one', one: { ...usual.one, hand: 'left' } })
    expect(lit()).toEqual(['Left hand'])
    change(field('Which hands hold it?: Both hands'))
    expect([lit(), controls.preferences.only]).toEqual([['Both hands'], 'left'])
  })

  it('has what helps a single hand to drive and to fire, and nothing that would do nothing for it', () => {
    controls.mechanics = new Armoury().player()
    settings.open('Controller')
    const there = () =>
      ['Crouch', 'Aim', 'The car keeps', 'Help with driving', 'Fire'].filter(name =>
        inputs().some(input => nameOf(input).startsWith(name)),
      )
    expect(there()).toEqual(['Crouch', 'Aim'])
    change(field('Which hands hold it?: Right hand'))
    expect(there()).toEqual(['The car keeps', 'Help with driving', 'Fire'])
    // Two hands on the screen have no such wishes.
    expect(controls.preferences.setHands('two', 'upright')).toBeUndefined()
    for (const name of ['The car keeps', 'Help with driving', 'Fire: on and off']) change(field(name))
    expect(controls.preferences.now.one).toMatchObject({ keeps: false, helps: false, fire: 'toggle' })
  })

  it('says how the hands that hold it get through lists', () => {
    tap(PAD.rightStick)
    const lists = () => [...body().querySelectorAll('p')].flatMap(p => p.textContent!.match(/In lists, .*/) ?? [])
    const says = (hands: string) => {
      change(field(`Which hands hold it?: ${hands}`))
      return [...lists(), ...[...body().querySelectorAll('p')].flatMap(p => p.textContent!.match(/^\S+ always/) ?? [])]
    }
    expect(says('Right hand')).toEqual([
      'In lists, the stick goes up and down, RT chooses and RB goes back.',
      'Menu always',
    ])
    expect(says('Left hand')).toEqual([
      'In lists, the stick goes up and down, LT chooses and LB goes back.',
      'View always',
    ])
    expect(says('Both hands')).toEqual([
      'In lists, the cross goes up and down, A chooses and B goes back.',
      'Menu always',
    ])
  })

  it('shows where both sticks are, and from where on that counts', () => {
    tap(PAD.leftStick)
    const circles = body().querySelector<HTMLElement>('.sticks')!
    const dots = () => [...circles.querySelectorAll('i')].map(i => [i.style.transform, i.classList.contains('counts')])
    hold({ ...pad(), axes: [0.1, 0, 0, -1] })
    frames(2)
    expect(dots()).toEqual([
      ['translate(4px, 0px)', false],
      ['translate(0px, -40px)', true],
    ])
    change(field('How far a stick has to be pushed before it counts'), 0.05)
    frames(2)
    // The middle that does not count is as wide as the dot moves in there, to both sides.
    expect([dots()[0][1], circles.style.getPropertyValue('--dead')]).toEqual([true, '4px'])
  })

  it('looks at the sticks only while somebody can see them', () => {
    // The page measures itself again for two seconds.
    vi.advanceTimersByTime(2000)
    const looks = (what: () => void) => {
      what()
      frames(2)
      return vi.getTimerCount()
    }
    expect(looks(() => settings.open('Controller'))).toBe(1)
    expect(looks(() => settings.turn(1))).toBe(0)
    expect(looks(() => settings.turn(-1))).toBe(1)
    expect(looks(() => settings.close())).toBe(0)
    expect(looks(() => settings.open('Controller'))).toBe(1)
  })
})

describe('the help', () => {
  const help = () =>
    Object.fromEntries(
      [...body().querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling!.textContent]),
    )
  const never = actionIds.map(id => actions[id]).filter(({ needs }) => needs && !common.includes(needs))

  it.each([
    ['Touch', { Forwards: 'Stick up', Jump: 'Jump', 'Look left': 'Drag', Wave: 'Actions' }, 'Fire, and slide to aim'],
    [
      'Keyboard and mouse',
      { Forwards: 'W', Sprint: 'Shift or Right Shift', 'Look up': 'Mouse or Up arrow', Wave: '1' },
      'Left click or F',
    ],
    ['Controller', { Forwards: 'Left stick', Jump: 'South', Menu: 'Start', Wave: 'Actions' }, 'RT'],
  ])('says how everything is done that some realm can do: %s', (device, some, fire) => {
    settings.open('Help')
    change(field(`With: ${device}`))
    expect(help()).toMatchObject(some)
    expect(never.filter(({ label }) => label in help())).toEqual([])
    controls.mechanics = new Armoury().player()
    settings.open('Help')
    change(field(`With: ${device}`))
    expect(help()).toMatchObject({ 'Fire, or use what you hold': fire })
  })

  it('is about what you use, and about what you have chosen', () => {
    controls.preferences.change({ keys: { jump: ['KeyK'], sprint: [] }, pad: { jump: [PAD.north] } })
    settings.open('Help')
    expect([says('With: Keyboard and mouse'), help().Jump, help().Sprint]).toEqual([true, 'K', undefined])
    settings.close()
    tap(PAD.leftStick)
    settings.open('Help')
    expect([says('With: Controller'), help().Jump]).toEqual([true, 'Y'])
  })

  it.each<[Moves, Record<string, string>, string[]]>([
    ['stick', { Forwards: 'Stick up', 'Look left': 'Stick to the side' }, []],
    ['arrows', { Forwards: 'Upper arrow', 'Look left': 'Arrow to the side', 'Walk slowly': 'Upper arrow, once' }, []],
    ['tap', { Forwards: 'Tap the ground', 'Look left': 'Drag' }, ['Walk slowly']],
  ])('says how one hand does it on the screen: %s', (moves, some, never) => {
    controls.preferences.change({ hands: 'one', one: { ...usual.one, moves } })
    settings.open('Help')
    change(field('With: Touch'))
    // Nobody steps aside with a single thumb: that turns.
    expect(help()).toMatchObject({ ...some, Jump: 'Jump' })
    expect(['Step left', ...never].filter(label => label in help())).toEqual([])
    // With keys nothing is another way.
    change(field('With: Keyboard and mouse'))
    expect(help()).toMatchObject({ Forwards: 'W', 'Step left': 'A' })
  })

  it.each<[Hand, Record<string, string>]>([
    ['right', { Jump: 'A', Menu: 'Menu', 'Extra speed': 'B' }],
    ['left', { Jump: 'D-pad Down', Menu: 'View', 'Extra speed': 'D-pad Right' }],
  ])('says how one hand does it with half a controller: %s', (half, some) => {
    // The other hand could play on the screen. That says nothing about the controller.
    controls.preferences.change({ hands: 'one', one: { ...usual.one, moves: 'arrows' }, half })
    tap(PAD.rightStick)
    settings.open('Help')
    expect(says('With: Controller')).toBe(true)
    const stick = { Forwards: 'Stick up', 'Look left': 'Stick to the side', Drive: 'Stick up' }
    expect(help()).toMatchObject({ ...some, ...stick, Sprint: 'Push the stick to its rim' })
    expect(['Step left', 'Look up'].filter(label => label in help())).toEqual([])
    change(field('With: Touch'))
    expect(help()).toMatchObject({ Forwards: 'Upper arrow', Drive: 'Upper arrow', Jump: 'Jump' })
    controls.preferences.change({ half: 'both' })
    change(field('With: Controller'))
    expect(help()).toMatchObject({ Forwards: 'Left stick', Drive: 'RT', 'Step left': 'Left stick' })
  })

  it('has what only one hand needs just for the device that one hand plays with', () => {
    const label = actions.turnRound.label
    const where = () =>
      ['Touch', 'Keyboard and mouse', 'Controller'].filter(device => {
        settings.open('Help')
        change(field(`With: ${device}`))
        return label in help()
      })
    const { preferences } = controls
    expect(where()).toEqual([])
    preferences.change({ hands: 'one', half: 'both' })
    expect(where()).toEqual(['Touch'])
    preferences.change({ hands: 'two', half: 'right' })
    expect(where()).toEqual(['Controller'])
  })
})

describe('the window', () => {
  it.each<[string, 'touch' | 'keys' | 'pad', Tab]>([
    ['at the part for thumbs', 'touch', 'Touch'],
    ['where they were for keys', 'keys', 'Comfort'],
    ['where they were for a controller', 'pad', 'Comfort'],
  ])('opens %s, and the name of the part has the focus', (_, device, tab) => {
    settings.open('Comfort')
    settings.close()
    controls.using = { ...controls.using, device }
    settings.open()
    expect([part(), focus()]).toEqual([tab, tab])
  })

  it('stops you, and a thumb that stays on the stick does nothing until it comes down again', () => {
    const thumb = (type: string, clientY: number) => {
      const finger = { pointerId: 7, pointerType: 'touch', clientX: 90, clientY, bubbles: true, cancelable: true }
      $('play').dispatchEvent(new PointerEvent(type, finger))
    }
    const { intents } = controls
    const now = () => [settings.isOpen, intents.context, intents.move.value.y]
    thumb('pointerdown', 740)
    thumb('pointermove', 670)
    expect(now()).toEqual([false, 'foot', 1])
    settings.open()
    thumb('pointermove', 660)
    expect(now()).toEqual([true, 'menu', 0])
    button('Close', $('settings')).click()
    thumb('pointermove', 650)
    expect(now()).toEqual([false, 'foot', 0])
    thumb('pointerup', 650)
    thumb('pointerdown', 740)
    thumb('pointermove', 670)
    expect(now()).toEqual([false, 'foot', 1])
  })

  it('gives the mouse back, whatever was open before it', () => {
    const back = vi.spyOn(controls.mouse, 'release')
    settings.open()
    expect(back).toHaveBeenCalled()
  })

  it('stays when it was closed and opened again before the browser has told of the first', () => {
    settings.open()
    settings.close()
    settings.open()
    $('settings').dispatchEvent(new Event('close'))
    expect([settings.isOpen, controls.intents.context]).toEqual([true, 'menu'])
  })

  it('lies under the one for moving the buttons, which follows the phone, and comes back after it', () => {
    settings.open('Touch')
    activate(button('Move or resize single buttons'))
    const open = () => ['editor', 'settings'].map(id => $<HTMLDialogElement>(id).open)
    const stick = () => $('editor').querySelector<HTMLElement>('[data-slot=stick]')!.style.cssText
    const upright = stick()
    turnPhone()
    expect([open(), settings.isOpen, stick() === upright]).toEqual([[true, true], true, false])
    settings.close()
    expect([open(), part(), focus()]).toEqual([[false, true], 'Touch', 'Move or resize single buttons'])
    settings.close()
    expect([open(), settings.isOpen]).toEqual([[false, false], false])
  })

  it('goes from part to part with the shoulder buttons, round and round, and shows its name and its top', () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
    settings.open('Comfort')
    for (const [pressed, tab] of [
      [PAD.rightBumper, 'Help'],
      [PAD.rightBumper, 'Touch'],
      [PAD.leftBumper, 'Help'],
    ] as const) {
      body().scrollTop = 300
      tap(pressed)
      const name = scrolled.mock.contexts.at(-1) as HTMLElement
      expect([part(), focus(), name.textContent, body().scrollTop]).toEqual([tab, tab, tab, 0])
    }
  })

  it.each<[string, Tab, string]>([
    ['a question', 'Comfort', 'Reset everything'],
    ['the window for moving the buttons', 'Touch', 'Move or resize single buttons'],
  ])('shows the same part again after %s, whatever the gamepad pressed there', (_, tab, name) => {
    settings.open(tab)
    tap(PAD.leftStick)
    activate(button(name))
    tap(PAD.rightBumper)
    expect(part()).toBe(tab)
  })
})
