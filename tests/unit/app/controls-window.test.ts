// @vitest-environment happy-dom
/**
 * The window in which players set up their controls, and in which the help stands. happy-dom has windows, but it has no
 * layout, and it does nothing by itself with the focus. What a browser does besides is played here.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { placesFor } from '../../../web/src/app/buttons.ts'
import { ControlsWindow, preview } from '../../../web/src/app/controls-window.ts'
import { $ } from '../../../web/src/app/dom.ts'
import { store } from '../../../web/src/app/store.ts'
import { type ActionId, actionIds, actions, common, PAD } from '../../../web/src/input/actions.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import type { Side } from '../../../web/src/input/layout.ts'
import { type Held, type Learned, type Settings, usual } from '../../../web/src/input/settings.ts'
import { Armoury } from '../../../web/src/practice/armoury.ts'
import { eachWithANewPage, hold, key, pad, press, screen } from '../input/setup.ts'
import { openPage, walking } from './setup.ts'

eachWithANewPage()

type Tab = NonNullable<Parameters<ControlsWindow['open']>[0]>
const tabs: Tab[] = ['Touch', 'Looking', 'Keyboard and mouse', 'Gamepad', 'Comfort', 'Help']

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

const inputs = () => [...body().querySelectorAll('input')]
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
  oneThumb: true,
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
    ['Touch', 'One thumb, while the phone is upright', s => s.oneThumb],
    ['Touch', 'Size of the buttons', s => s.size, 1.25],
    ['Touch', 'How solid the buttons are', s => s.opacity.upright, 0.4],
    ['Looking', 'Dragging on the screen', s => s.feel.touch, 2.5],
    ['Looking', 'Mouse', s => s.feel.mouse, 0.5],
    ['Looking', 'Stick of a gamepad, and arrow keys', s => s.feel.stick, 3],
    ['Looking', 'To the sides', s => s.feel.horizontal, 1.5],
    ['Looking', 'Up and down', s => s.feel.vertical, 0.75],
    ['Looking', 'While you aim', s => s.feel.aimed, 0.3],
    ['Looking', 'Up and down the other way round', s => s.feel.invertY],
    ['Keyboard and mouse', 'Crouch: while the key is held', s => s.duck === 'hold'],
    ['Keyboard and mouse', 'Sprint: on and off', s => s.sprint === 'toggle'],
    ['Gamepad', 'How far a stick has to be pushed before it counts', s => s.dead, 0.3],
    ['Gamepad', 'Vibration', s => s.vibration],
    ['Comfort', 'Strong contrast', s => s.contrast],
    ['Comfort', 'Calm camera', s => s.calm],
    ['Comfort', 'Vibration', s => s.vibration],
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
    const seen = new Set(['version', 'keys', 'pad', 'pads', 'moved'])
    for (const tab of tabs) {
      settings.open(tab)
      for (const input of inputs()) {
        const before = controls.preferences.now
        change(input, Number(input.max))
        for (const [name, v] of Object.entries(controls.preferences.now))
          if (JSON.stringify(v) !== JSON.stringify(before[name as keyof Settings])) seen.add(name)
      }
    }
    expect(Object.keys(usual).filter(name => !seen.has(name))).toEqual([])
  })

  it('say nothing about aiming where there is nothing to aim', () => {
    const aims = () =>
      (['Touch', 'Keyboard and mouse', 'Gamepad'] as const).map(tab => {
        settings.open(tab)
        return inputs().some(input => nameOf(input).startsWith('Aim'))
      })
    expect(aims()).toEqual([false, false, false])
    controls.mechanics = new Armoury().player()
    expect(aims()).toEqual([true, true, true])
  })

  it.each<[Tab, string, string]>([
    ['Touch', 'Reset touch controls', 'side sameSide stick edgeSprint oneThumb aimByTouch size opacity moved duck'],
    ['Looking', 'Reset looking', 'feel'],
    ['Keyboard and mouse', 'Reset keyboard and mouse', 'keys duck sprint aim'],
    ['Gamepad', 'Reset gamepad', 'pad dead pads vibration duck aim'],
    ['Comfort', 'Reset comfort', 'contrast calm vibration diagnostics'],
  ])('%s: "%s" sets back everything that this part shows, and nothing else', (tab, name, mine) => {
    controls.preferences.change(other)
    settings.open(tab)
    activate(button(name))
    const back = Object.fromEntries(mine.split(' ').map(key => [key, usual[key as keyof Settings]]))
    expect(controls.preferences.now).toEqual({ ...other, ...back })
    expect(focus()).toBe(name)
  })

  it('are all set back only after a question', async () => {
    controls.preferences.change(other)
    settings.open('Comfort')
    for (const [answer, now] of [
      ['Cancel', other],
      ['Reset everything', usual],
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

  it('is that of the thumb, when there is only one, and that of the same hand as before', () => {
    const tick = () => change(field('One thumb, while the phone is upright'))
    tick()
    expect(sentence()).toBe('For your right thumb now: the stick and the buttons are on the right.')
    button('Swap sides').click()
    expect(sentence()).toBe('For your left thumb now: the stick and the buttons are on the left.')
    // Sideways it is played with two.
    turnPhone()
    expect(sentence()).toBe(walks('right'))
    tick()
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
    const slots = placesFor({ context: 'foot', can: a => a === 'duck', oneThumb: false, edgeSprint: true })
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
  const lines = () => [...body().querySelectorAll('dt')]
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
    ['Gamepad', id => !actions[id].stick],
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
    ['Gamepad', ['Menu: Start. This one stays', 'Menu: add one more']],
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
    ['buttons', 'Gamepad', 'Jump', 'South', () => tap(PAD.leftStick)],
  ])('are called what is printed on them, and keep the focus when that is found out: %s', (_, tab, does, name, use) => {
    settings.open(tab)
    row(does)[0].focus()
    expect([names(does), at(does)]).toEqual([[name, '+'], name])
    use()
    expect([names(does), at(does)]).toEqual([['A', '+'], 'A'])
  })
})

describe('the part for gamepads', () => {
  const setUp = () => button('Set up this gamepad') as HTMLButtonElement
  beforeEach(() => settings.open('Gamepad'))

  it('says what is connected, whoever has named it, and whether it has to be set up', () => {
    const none = 'No gamepad yet. Connect one and press any of its buttons twice.'
    expect([sentence(), setUp().disabled]).toEqual([none, true])
    tap(PAD.leftStick)
    expect([sentence(), setUp().disabled]).toEqual([`Connected: ${pad().id}`, false])
    const id = '<img src=x onerror=alert(1)>'
    for (const pressed of [[], [0], []]) {
      hold({ ...pad(0, 0, ...pressed), id, mapping: '' })
      frames(2)
    }
    const strange = `Connected: ${id}. Your browser does not know its buttons and sticks, so set it up first.`
    expect([sentence(), setUp().disabled]).toEqual([strange, false])
    controls.preferences.change({ pads: { [id]: learned } })
    expect(sentence()).toBe(`Connected: ${id}`)
    activate(setUp())
    expect(question().querySelector('h2')!.textContent).toBe('Set up this gamepad')
    hold()
    frames(2)
    expect([question().open, sentence(), setUp().disabled]).toEqual([false, none, true])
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
    expect(looks(() => settings.open('Gamepad'))).toBe(1)
    expect(looks(() => settings.turn(1))).toBe(0)
    expect(looks(() => settings.turn(-1))).toBe(1)
    expect(looks(() => settings.close())).toBe(0)
    expect(looks(() => settings.open('Gamepad'))).toBe(1)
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
    ['Gamepad', { Forwards: 'Left stick', Jump: 'South', Menu: 'Start', Wave: 'Actions' }, 'RT'],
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
    expect([says('With: Gamepad'), help().Jump]).toEqual([true, 'Y'])
  })
})

describe('the window', () => {
  it.each<[string, 'touch' | 'keys' | 'pad', Tab]>([
    ['at the part for thumbs', 'touch', 'Touch'],
    ['where they were for keys', 'keys', 'Comfort'],
    ['where they were for a gamepad', 'pad', 'Comfort'],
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
