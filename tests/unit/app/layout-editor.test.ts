// @vitest-environment happy-dom
/** Moving the buttons about on the real page, above all with the thumbs of somebody who holds an iPhone. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buttonsFor, placesFor } from '../../../web/src/app/buttons.ts'
import { $, el } from '../../../web/src/app/dom.ts'
import { LayoutEditor } from '../../../web/src/app/layout-editor.ts'
import { put } from '../../../web/src/app/overlay.ts'
import { REST } from '../../../web/src/app/pages.ts'
import { store } from '../../../web/src/app/store.ts'
import { type Ability, common } from '../../../web/src/input/actions.ts'
import type { Point } from '../../../web/src/input/axes.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import { atTop } from '../../../web/src/input/editing.ts'
import { overlap, type Rect } from '../../../web/src/input/layout.ts'
import { type OneHand, Preferences, type Settings, usual } from '../../../web/src/input/settings.ts'
import { Armoury } from '../../../web/src/practice/armoury.ts'
import { eachWithANewPage, screen } from '../input/setup.ts'
import { openPage } from './setup.ts'

eachWithANewPage()

type Situation = 'foot' | 'build' | 'driver'
let controls: Controls
let editor: LayoutEditor

/** An iPhone held both ways, with what its camera and its bar cover, and the smallest iPhone there is. */
const phones = {
  upright: [390, 844, '47px 0px 34px'],
  sideways: [844, 390, '0px 47px 21px'],
  small: [320, 568, '0px'],
  smallSideways: [568, 320, '0px'],
} as const
/** Somewhere with room on all sides, for the middle of a button. */
const free = { upright: { x: 300, y: 540 }, sideways: { x: 600, y: 110 } }
const alsoFree = { x: 230, y: 520 }
/** The stick stays on the side of its thumb. */
const beside = { upright: { x: 110, y: 680 }, sideways: { x: 140, y: 250 } }

/** The phone is turned, or it is another one. */
function hold(phone: keyof typeof phones) {
  const [width, height, safe] = phones[phone]
  Object.assign(screen, { width, height })
  $('safe').style.padding = safe
  dispatchEvent(new Event('resize'))
}

beforeEach(() => {
  localStorage.clear()
  openPage()
  const root = $('play')
  Object.defineProperty(root, 'clientWidth', { get: () => screen.width })
  Object.defineProperty(root, 'clientHeight', { get: () => screen.height })
  controls = new Controls({ root, probe: $('safe'), shelf: store })
  controls.can = ability => common.includes(ability)
  editor = new LayoutEditor(controls)
  // As the page does it.
  controls.onChange = () => editor.refresh()
  hold('upright')
})

const one = <T extends HTMLElement>(which: string) => $('editor').querySelector<T>(which)!
const boxes = () => [...$('editor').querySelectorAll<HTMLButtonElement>('[data-slot]')]
const box = (slot: string) => boxes().find(b => b.dataset.slot === slot)!
const rectOf = ({ style }: HTMLElement): Rect => {
  const [x, y, w, h] = [style.left, style.top, style.width, style.height].map(Number.parseFloat)
  return { x, y, w, h }
}
const at = (slot: string) => rectOf(box(slot))
const places = () => Object.fromEntries(boxes().map(b => [b.dataset.slot!, rectOf(b)] as const))
const middle = ({ x, y, w, h }: Rect) => ({ x: x + w / 2, y: y + h / 2 })
const nameOf = (e: HTMLElement) => e.ariaLabel || e.getAttribute('aria-label') || e.textContent
const button = (name: string) => [...$('editor').querySelectorAll('button')].find(b => nameOf(b) === name)!
const press = (name: string, times = 1) => Array.from({ length: times }, () => button(name).click())
const note = () => one('p').textContent
const faint = () => one('.panel').classList.contains('faint')
const solid = () => [one<HTMLInputElement>('input').value, $('editor').style.getPropertyValue('--solid')]

function choose(situation: Situation) {
  const list = one<HTMLSelectElement>('select')
  list.value = situation
  list.dispatchEvent(new Event('change'))
}

/** A finger takes hold of the middle of a button. A button that is gone hears nothing more of its finger. */
function take(slot: string, pointerId = 1) {
  const b = box(slot)
  let now = middle(at(slot))
  const tell = (type: string) => {
    const where = { clientX: now.x, clientY: now.y, bubbles: true }
    const e = new PointerEvent(type, { pointerId, pointerType: 'touch', isPrimary: pointerId === 1, ...where })
    if (b.isConnected) b.dispatchEvent(e)
  }
  const to = (there: Point) => {
    now = there
    tell('pointermove')
  }
  tell('pointerdown')
  return { to, lift: () => tell('pointerup'), cancel: () => tell('pointercancel') }
}
function drag(slot: string, to: Point) {
  const finger = take(slot)
  finger.to(to)
  finger.lift()
}

/** True when the editor has used it, and the browser does nothing with it. */
function key(slot: string, name: string, more = {}) {
  const e = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more })
  box(slot).dispatchEvent(e)
  return e.defaultPrevented
}

/** Where the game puts everything with what is saved, as exactly as the page says it. */
function inGame(context: Situation) {
  const { now, only } = controls.preferences
  const { can } = controls.intents
  const alone = only && now.one.moves
  const slots = placesFor({ context, can, alone, edgeSprint: now.edgeSprint })
  const { rest, radius, places } = controls.arrange(slots)
  const there = { x: rest.x - radius, y: rest.y - radius, w: 2 * radius, h: 2 * radius }
  const stick = (alone ?? 'stick') === 'stick' ? { stick: there } : {}
  const said = (r: Rect) => {
    const e = el('i')
    put(e, r)
    return rectOf(e)
  }
  return Object.fromEntries(Object.entries({ ...places, ...stick }).map(([slot, r]) => [slot, said(r)]))
}
/** The menu and the map always stay where they are, so nobody can take hold of them. */
const movable = (context: Situation) => ({ ...inGame(context), menu: undefined, map: undefined })

describe('what you see', () => {
  it.each([
    ['jump', 'foot', free],
    ['main', 'build', free],
    ['gas', 'driver', free],
    ['stick', 'foot', beside],
  ] as const)('is what the game shows after Save, in every situation: %s moved in %s', (slot, situation, to) => {
    editor.open()
    const seen = (['upright', 'sideways'] as const).flatMap(held => {
      hold(held)
      choose(situation)
      drag(slot, to[held])
      expect(middle(at(slot))).toEqual(to[held])
      return (['foot', 'build', 'driver'] as const).map(now => {
        choose(now)
        return { held, now, places: places() }
      })
    })
    press('Save')
    for (const { held, now, places } of seen) {
      hold(held)
      expect(places).toEqual(movable(now))
    }
  })

  it.each<Partial<Settings>>([
    { side: { upright: 'left', sideways: 'right' }, sameSide: false },
    { size: 1.4, edgeSprint: false },
  ])('goes by the other wishes too: %j', wish => {
    controls.preferences.change(wish)
    editor.open()
    for (const held of ['upright', 'sideways'] as const) {
      hold(held)
      expect(places()).toEqual(movable('foot'))
    }
  })

  it('has the menu in its place, from where everything can be set back', () => {
    editor.open()
    expect(rectOf(one('.fixed'))).toEqual(inGame('foot').menu)
    expect(box('menu')).toBeUndefined()
  })

  it('tells what has no room in this situation, and nothing any more about the last one', () => {
    hold('small')
    editor.open()
    choose('build')
    expect(note()).toMatch(/no room for these here.*list of actions: Turn\.$/)
    choose('foot')
    expect(note()).not.toMatch(/no room/)
  })

  it('has words that fit, like the buttons in the game', () => {
    document.head.append(el('style', '#editor [data-slot] { font-size: 13px }'))
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return rectOf(this).w - 4
    })
    // Every letter is 8 pixels wide.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.textContent.length * 8, 13)
    })
    editor.open()
    choose('build')
    expect(['second', 'third', 'jump'].map(slot => box(slot).style.fontSize)).toEqual(['10.8px', '', ''])
  })

  it('has names that can be read out', () => {
    hold('small')
    editor.open()
    for (const situation of ['foot', 'driver', 'build'] as const) {
      choose(situation)
      expect(boxes().map(nameOf)).toEqual(boxes().map(() => expect.stringMatching(/\w\w/)))
    }
    // Two that grow until there is no room for another one, which shows only the name of a piece.
    for (const [slot, times] of [
      ['main', 3],
      ['next', 1],
    ] as const) {
      box(slot).focus()
      press('Bigger', times)
    }
    expect(note()).toBe('Then there would be no room for Piece: choose another piece.')
  })

  it('shows weapons, and their names only as text', () => {
    const ann = new Armoury().player()
    ann.bag[0].name = '<img src="x">'
    controls.mechanics = ann
    editor.open()
    expect(box('item').textContent).toMatch('<img src="x">')
    expect(one('img')).toBeNull()
    expect(places()).toEqual(movable('foot'))
  })

  it.each([
    [
      'before they are in a realm',
      () => {
        controls.can = () => false
      },
    ],
    [
      'while their hands are empty',
      () => {
        const ann = new Armoury().player()
        controls.mechanics = ann
        return ann.ask({ request: 1, revision: ann.revision, action: 'unequip', id: 'pistol' })
      },
    ],
  ])('has words for people on every button, also %s', async (_, happens) => {
    await happens()
    editor.open()
    const without = (['foot', 'build', 'driver'] as const).flatMap(situation => {
      choose(situation)
      // Only the name that the code has for this place.
      return boxes().flatMap(b => (b.textContent === b.dataset.slot ? [b.textContent] : []))
    })
    expect(without).toEqual([])
  })

  it('fits a small phone when it was saved on a bigger one, which finds its own again', () => {
    editor.open()
    drag('jump', alsoFree)
    press('Save')
    const { moved } = controls.preferences.now
    hold('small')
    editor.open()
    const all = Object.values(places())
    for (const [i, r] of all.entries()) {
      expect(Math.min(r.x, r.y, 320 - r.x - r.w, 568 - r.y - r.h)).toBeGreaterThanOrEqual(0)
      expect(all.slice(i + 1).filter(other => overlap(r, other))).toEqual([])
    }
    press('Save')
    expect(controls.preferences.now.moved).toMatchObject(moved)
  })
})

describe('a finger that drags', () => {
  beforeEach(() => editor.open())

  it.each([
    ['where the other thumb walks', () => rectOf(one('.walk')), /thumb walks/],
    ['into the free view', () => rectOf(one('.free')), /free for looking/],
    ['over the menu', () => rectOf(one('.fixed')), /menu always stays/],
    ['over the map', () => inGame('foot').map, /map of a town/],
  ])('hears why a button cannot go %s, and finds it back at its last good place', (_, place, why) => {
    const finger = take('jump')
    finger.to(free.upright)
    const bad = middle(place())
    finger.to(bad)
    // It goes along with the finger all the same.
    expect(middle(at('jump')).x).toBeCloseTo(bad.x, 0)
    expect(box('jump').classList).toContain('bad')
    expect(note()).toMatch(why)
    finger.lift()
    expect(middle(at('jump'))).toEqual(free.upright)
    expect(box('jump').classList).not.toContain('bad')
    expect(note()).toMatch(why)
    drag('jump', alsoFree)
    expect(note()).toBe('')
  })

  it.each(['upright', 'sideways'] as const)('cannot leave a button beyond the edge or under the camera: %s', held => {
    hold(held)
    const { width, height, safe } = controls.viewport.stage
    for (const beyond of [-90, 90]) {
      drag('jump', { x: beyond < 0 ? beyond : width + beyond, y: beyond < 0 ? beyond : height + beyond })
      const { x, y, w, h } = at('jump')
      const room = [x - safe.left, y - safe.top, width - safe.right - x - w, height - safe.bottom - y - h]
      expect(Math.min(...room)).toBeGreaterThanOrEqual(0)
    }
  })

  it('makes others give way at once, and they go back when it moves on', () => {
    const duck = at('duck')
    const finger = take('jump')
    finger.to(middle(duck))
    expect(overlap(at('duck'), at('jump'))).toBe(false)
    finger.to(free.upright)
    expect(at('duck')).toEqual(duck)
  })

  it.each(['lift', 'cancel'] as const)('sees what is behind the panel, until %s', end => {
    const finger = take('jump')
    finger.to(free.upright)
    expect(faint()).toBe(true)
    // A quick finger, or a mouse, is soon beside the button.
    expect(box('jump').hasPointerCapture(1)).toBe(true)
    finger[end]()
    expect(faint()).toBe(false)
    const { jump } = places()
    finger.to(alsoFree)
    expect(at('jump')).toEqual(jump)
  })

  it.each(['touchend', 'touchcancel'])(
    'that goes without a word shows the panel again at once with the last %s',
    type => {
      take('jump').to(free.upright)
      expect(faint()).toBe(true)
      one('div').dispatchEvent(new TouchEvent(type, { bubbles: true }))
      expect(faint()).toBe(false)
    },
  )

  it.each<[string, () => unknown]>([
    ['no finger is there any more', () => one('div').dispatchEvent(new TouchEvent('touchend', { bubbles: true }))],
    ['the phone takes it away', () => one('div').dispatchEvent(new TouchEvent('touchcancel', { bubbles: true }))],
    ['a call comes in', () => dispatchEvent(new Event('blur'))],
    // The browser says of the first of all fingers that it is the first.
    ['the next one is the first again', () => {}],
  ])('that goes without a word lets go when %s, and the next one can drag', (_, happens) => {
    const before = at('duck')
    const lost = take('jump')
    lost.to(free.upright)
    // In a bad place: that of the menu.
    lost.to(middle(one<HTMLElement>('.fixed') && rectOf(one('.fixed'))))
    expect([faint(), box('jump').classList.contains('bad')]).toEqual([true, true])
    happens()
    drag('duck', alsoFree)
    expect(at('duck')).not.toEqual(before)
    expect(middle(at('duck'))).toEqual(alsoFree)
    expect([faint(), box('jump').classList.contains('bad')]).toEqual([false, false])
    expect(middle(at('jump'))).toEqual(free.upright)
  })

  it('keeps its button while another finger comes and goes', () => {
    const finger = take('jump')
    finger.to(free.upright)
    const other = new Touch({ identifier: 5, target: $('editor') })
    one('div').dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [other] }))
    expect(faint()).toBe(true)
    finger.to(alsoFree)
    finger.lift()
    expect(middle(at('jump'))).toEqual(alsoFree)
  })

  it('goes on when something else changes, such as a gamepad that is plugged in', () => {
    const finger = take('jump')
    finger.to(alsoFree)
    controls.onChange()
    finger.to(free.upright)
    finger.lift()
    expect(middle(at('jump'))).toEqual(free.upright)
  })

  it('lets go when the phone is turned, and then everything can be pressed and dragged again', () => {
    const finger = take('jump')
    finger.to(free.upright)
    hold('sideways')
    finger.lift()
    // A faint panel lets all taps through.
    expect(faint()).toBe(false)
    drag('jump', free.sideways)
    expect(middle(at('jump'))).toEqual(free.sideways)
  })

  it('does nothing any more once Esc has closed the window', () => {
    const before = controls.preferences.now
    const finger = take('jump')
    finger.to(free.upright)
    // The browser closes it by itself.
    $<HTMLDialogElement>('editor').close()
    finger.to(alsoFree)
    finger.lift()
    expect(controls.preferences.now).toEqual(before)
  })

  it('leaves its button where it let go, while the other thumb still drags another one', () => {
    const [first, second] = [take('jump', 1), take('duck', 2)]
    first.to(free.upright)
    second.to({ x: 346, y: 774 })
    first.to(alsoFree)
    first.lift()
    second.to({ x: 340, y: 774 })
    second.lift()
    expect(middle(at('jump'))).toEqual(alsoFree)
  })

  it('keeps hold of its button when another finger taps the same one', () => {
    const first = take('jump', 1)
    first.to(free.upright)
    take('jump', 2).lift()
    first.to(alsoFree)
    first.lift()
    expect(middle(at('jump'))).toEqual(alsoFree)
  })
})

describe('without a finger, the editor', () => {
  beforeEach(() => editor.open())

  it.each([
    ['ArrowLeft', [-1, 0, 0]],
    ['ArrowRight', [1, 0, 0]],
    ['ArrowUp', [0, -1, 0]],
    ['ArrowDown', [0, 1, 0]],
    ['+', [0, 0, 1]],
    ['=', [0, 0, 1]],
    ['-', [0, 0, -1]],
  ])('moves the button that has the focus, or makes it bigger or smaller, with %s: %j', (name, change) => {
    drag('jump', free.upright)
    box('jump').focus()
    press('Bigger')
    const before = at('jump')
    expect(key('jump', name)).toBe(true)
    const now = at('jump')
    const [from, to] = [middle(before), middle(now)]
    const by = [to.x - from.x, to.y - from.y, now.w - before.w]
    expect(by.map(v => (Math.abs(v) < 1 ? 0 : Math.sign(v)))).toEqual(change)
  })

  it('goes by the focus, also after a finger has dragged another button', () => {
    drag('jump', free.upright)
    box('jump').focus()
    // A finger that drags does not take the focus along.
    drag('choose', { x: 300, y: 250 })
    const before = places()
    key('jump', '+')
    expect(at('jump').w).toBeGreaterThan(before.jump.w)
    expect(at('choose')).toEqual(before.choose)
  })

  it.each([
    ['Tab', {}],
    ['Enter', {}],
    // The zoom, and back to the page before.
    ['+', { ctrlKey: true }],
    ['-', { metaKey: true }],
    ['ArrowLeft', { altKey: true }],
  ])('leaves %s to the browser with %j', (name, more) => {
    const before = places()
    expect(key('jump', name, more)).toBe(false)
    expect(places()).toEqual(before)
  })

  it('puts nothing in a bad place, and marks what cannot go on only until you choose something else', () => {
    box('jump').focus()
    for (let i = 0; i < 40; i++) key('jump', 'ArrowLeft')
    expect(note()).toMatch(/thumb walks/)
    expect(box('jump').classList).toContain('bad')
    expect(overlap(at('jump'), rectOf(one('.walk')))).toBe(false)
    box('duck').focus()
    expect(box('jump').classList).not.toContain('bad')
  })

  it('says when something is in the way that is there only in another situation', () => {
    hold('smallSideways')
    for (let i = 0; i < 2; i++) key('jump', 'ArrowLeft')
    expect(note()).toMatch(/no room for a button that is there while building/)
  })

  it('has buttons for the size, which wait until something is chosen', () => {
    const wait = () => ['Bigger', 'Smaller'].map(name => button(name).disabled)
    expect(wait()).toEqual([true, true])
    const before = places()
    take('jump').lift()
    expect(places()).toEqual(before)
    expect(wait()).toEqual([false, false])
    expect(box('jump').classList).toContain('chosen')
    const { w } = at('jump')
    press('Bigger')
    expect(at('jump').w).toBeGreaterThan(w)
    press('Smaller', 2)
    expect(at('jump').w).toBeLessThan(w)
    choose('driver')
    expect(wait()).toEqual([true, true])
  })
})

describe('the window', () => {
  /** Changes something of everything: both ways to hold the phone, a size, and how solid the buttons are. */
  function change() {
    drag('jump', free.upright)
    press('Bigger')
    const slider = one<HTMLInputElement>('input')
    slider.value = '0.4'
    slider.dispatchEvent(new Event('input'))
    hold('sideways')
    drag('jump', free.sideways)
    hold('upright')
  }

  it('shows while you move the slider how solid the buttons will be', () => {
    editor.open()
    const slider = one<HTMLInputElement>('input')
    for (const value of ['0.3', '0.75']) {
      slider.value = value
      slider.dispatchEvent(new Event('input'))
      expect(solid()).toEqual([value, value])
    }
  })

  it('keeps nothing before Save, and then both ways to hold the phone, also for the next visit', () => {
    const before = controls.preferences.now
    editor.open()
    change()
    expect(middle(at('jump'))).toEqual(free.upright)
    expect(solid()).toEqual(['0.4', '0.4'])
    expect(controls.preferences.now).toBe(before)
    const seen = places()
    press('Save')
    expect(editor.isOpen).toBe(false)
    controls.preferences.now = new Preferences(store).now
    expect(controls.preferences.now.opacity).toEqual({ upright: 0.4, sideways: 0.85 })
    editor.open()
    expect(places()).toEqual(seen)
    hold('sideways')
    expect(middle(at('jump'))).toEqual(free.sideways)
  })

  it.each([
    ['Cancel', () => press('Cancel')],
    // The browser closes the window by itself.
    ['Esc', () => $<HTMLDialogElement>('editor').close()],
  ])('gives everything back with %s', (_, leave) => {
    const saved = JSON.stringify(controls.preferences.now)
    editor.open()
    const before = [places(), solid()]
    change()
    leave()
    expect(JSON.stringify(controls.preferences.now)).toBe(saved)
    editor.open()
    expect([places(), solid()]).toEqual(before)
    hold('sideways')
    expect(places()).toEqual(movable('foot'))
  })

  it('sets back only the way you hold the phone now, and only with Save', () => {
    editor.open()
    const usual = places()
    change()
    press('Save')
    const { moved } = controls.preferences.now
    for (const [then, left] of [
      ['Cancel', moved.upright],
      ['Save', {}],
    ] as const) {
      editor.open()
      box('duck').focus()
      press('Reset')
      expect(places()).toEqual(usual)
      expect(button('Bigger').disabled).toBe(true)
      press(then)
      expect(controls.preferences.now.moved).toEqual({ upright: left, sideways: moved.sideways })
    }
  })

  it('draws nothing while it is closed', () => {
    editor.refresh()
    expect(one('div').children).toHaveLength(0)
  })

  it('has a panel that goes out of the way, and back', () => {
    editor.open()
    const [there, back] = [1, 2].map(() => {
      press('Move this panel out of the way')
      return one('.panel').classList.contains('low')
    })
    expect([there, back]).toEqual([true, false])
  })

  it('chooses nothing by itself and keeps the focus, each time it opens', () => {
    const window = $<HTMLDialogElement>('editor')
    const { showModal } = window
    // A browser gives the focus to the first thing in the window that can have it.
    window.showModal = () => {
      showModal.call(window)
      one('button:not([disabled]), select').focus()
    }
    for (let i = 0; i < 2; i++) {
      editor.open()
      expect(window.contains(document.activeElement)).toBe(true)
      expect(one('.chosen')).toBeNull()
      box('duck').focus()
      editor.close()
    }
  })
})

/** A tap on the glass, where nothing is. */
function tap({ x, y }: Point) {
  const where = { clientX: x, clientY: y, pointerId: 1, isPrimary: true, bubbles: true, cancelable: true, detail: 1 }
  for (const type of ['pointerdown', 'pointerup', 'click']) $('editor').dispatchEvent(new PointerEvent(type, where))
}

describe('single taps, for one hand that cannot drag', () => {
  beforeEach(() => {
    controls.preferences.change({ hands: 'one' })
    editor.open()
  })
  /** Below all the others. */
  const [low, beside] = [
    { x: 60, y: 770 },
    { x: 130, y: 770 },
  ]

  it('choose a button and then its place, as often as they like', () => {
    take('jump').lift()
    for (const to of [low, beside]) {
      tap(to)
      expect(middle(at('jump'))).toEqual(to)
      expect(box('jump').classList).toContain('chosen')
    }
    const { x, y } = middle(at('stick'))
    take('stick').lift()
    tap({ x: x - 6, y: y - 70 })
    expect(middle(at('stick'))).toEqual({ x: x - 6, y: y - 70 })
    expect(middle(at('jump'))).toEqual({ x: beside.x - 6, y: beside.y - 70 })
    press('Save')
    expect(inGame('foot')).toMatchObject(places())
  })

  it('say why a button cannot go there, and it stays', () => {
    take('jump').lift()
    tap(low)
    tap(middle(rectOf(one('.free'))))
    expect(note()).toMatch(/free for looking/)
    expect(middle(at('jump'))).toEqual(low)
    expect(box('jump').className).toBe('chosen')
  })

  it('do nothing before something is chosen', () => {
    const before = places()
    tap(low)
    expect(places()).toEqual(before)
  })

  it('are not mistaken for the end of a drag, after which some browsers send a click', () => {
    const finger = take('jump')
    finger.to(low)
    finger.lift()
    const [x, y] = [low.x + 40, low.y]
    $('editor').dispatchEvent(new PointerEvent('click', { clientX: x, clientY: y, bubbles: true, detail: 1 }))
    expect(middle(at('jump'))).toEqual(low)
  })

  it('do nothing with two hands, which nobody has told about them', () => {
    editor.close()
    controls.preferences.change({ hands: 'two' })
    editor.open()
    take('jump').lift()
    const before = places()
    tap(free.upright)
    expect(places()).toEqual(before)
  })
})

describe('for one hand', () => {
  const play = (wish: Partial<OneHand> = {}) =>
    controls.preferences.change({ hands: 'one', one: { ...usual.one, ...wish } })
  const zones = () => ['.walk', '.free'].map(name => rectOf(one(name)))
  /** So high is the panel, which has no size here. It is as wide as the screen. */
  const high = (value: number) => {
    Object.defineProperty(one('.panel'), 'offsetHeight', { configurable: true, value })
    Object.defineProperty(one('.panel'), 'offsetWidth', { configurable: true, get: () => screen.width })
  }
  /** Where the panel is, from its upper to its lower edge. */
  const panel = () => {
    const bottom = screen.height - Number.parseFloat(one('.panel').style.getPropertyValue('--up'))
    return [bottom - one('.panel').offsetHeight, bottom]
  }
  /** Whether it lies over some of the buttons round the thumb. */
  const covers = () => {
    const [from, to] = panel()
    const near = Object.entries(places()).filter(([slot]) => !atTop.has(slot))
    return near.filter(([, r]) => r.y < to && r.y + r.h > from).map(([slot]) => slot)
  }

  it.each([
    ['stick', 'right', 1],
    ['stick', 'left', 2],
    ['arrows', 'right', 1.5],
    ['tap', 'left', 1],
  ] as const)('is what the game shows after Save, in every situation: %s, %s hand, size %d', (moves, hand, size) => {
    play({ moves, hand, size })
    editor.open()
    const seen = (['upright', 'sideways'] as const).flatMap(held => {
      hold(held)
      choose('foot')
      const before = at('jump')
      const to = { x: before.x + before.w / 2, y: before.y + before.h / 2 - 90 }
      drag('jump', to)
      if (moves === 'stick') drag('stick', { ...middle(at('stick')), y: middle(at('stick')).y + 9 })
      else expect(box('stick')).toBeUndefined()
      return (['foot', 'build', 'driver'] as const).map(now => {
        choose(now)
        return { held, now, places: places() }
      })
    })
    press('Save')
    for (const { held, now, places } of seen) {
      hold(held)
      // It also keeps places for what this Realm has nothing for. They are not shown.
      expect(inGame(now)).toMatchObject(places)
    }
  })

  /** Every button that the game has in this situation at some time: while they crouch, while a car rolls, and so on. */
  function sometimes(alone: OneHand['moves'], context: Situation, armed: boolean) {
    const can = (ability: Ability) => common.includes(ability) || (armed && ability === 'weapons')
    const weapon = armed ? controls.mechanics?.weapon : undefined
    const target = { id: 'gate', does: 'Open', name: 'the gate', distance: 1, off: 0 }
    const times = ['ducks', 'looks', 'rolls', 'stands', 'auto'] as const
    const no = { keptDown: false, sprints: false, aims: false, boosts: false, leaves: false, stuck: false, asks: false }
    const usual = { ...no, context, can, alone, edgeSprint: true, target, others: true, piece: 'Wall', weapon }
    const all = Array.from({ length: 2 ** times.length }, (_, n) => {
      const now = Object.fromEntries(times.map((time, i) => [time, !!(n & (1 << i))]))
      return Object.keys(buttonsFor({ ...usual, ...(now as Record<(typeof times)[number], boolean>) }))
    })
    return new Set([...all.flat(), ...(alone === 'stick' ? ['stick'] : [])].filter(slot => slot !== 'menu'))
  }

  it.each(
    (['stick', 'arrows', 'tap'] as const).flatMap(moves =>
      (['foot', 'build', 'driver'] as const).map(situation => [moves, situation] as const),
    ),
  )('shows every button that there can be, and nothing else: %s, %s', (moves, situation) => {
    play({ moves })
    for (const armed of [false, true]) {
      if (armed) controls.mechanics = new Armoury().player()
      editor.open()
      choose(situation)
      expect(new Set(boxes().map(b => b.dataset.slot))).toEqual(sometimes(moves, situation, armed))
    }
  })

  it('has words for people on every button, also on those that are only there at times', () => {
    controls.can = () => false
    for (const moves of ['stick', 'arrows', 'tap'] as const) {
      play({ moves })
      editor.open()
      for (const situation of ['foot', 'build', 'driver'] as const) {
        choose(situation)
        for (const b of boxes()) {
          expect(nameOf(b), `${moves} ${situation}`).toMatch(/\w\w/)
          expect(nameOf(b), `${moves} ${situation}`).not.toBe(b.dataset.slot)
        }
      }
      editor.close()
    }
  })

  it('keeps what two hands have changed, and the other way round', () => {
    editor.open()
    drag('jump', free.upright)
    press('Save')
    const two = controls.preferences.now
    play({ size: 1.2, helps: false })
    editor.open()
    const [mine, solid] = [places(), two.opacity]
    expect(middle(at('jump'))).not.toEqual(free.upright)
    drag('stick', { ...middle(at('stick')), y: middle(at('stick')).y - 30 })
    expect(places()).not.toEqual(mine)
    press('Save')
    const { now } = controls.preferences
    expect([now.moved, now.opacity]).toEqual([two.moved, solid])
    expect(now.one).toMatchObject({ size: 1.2, helps: false, moved: { upright: { stick: {} }, sideways: {} } })
    controls.preferences.change({ hands: 'two' })
    editor.open()
    expect(middle(at('jump'))).toEqual(free.upright)
    press('Reset')
    press('Save')
    expect(controls.preferences.now).toMatchObject({ moved: { upright: {} }, one: now.one })
  })

  it('moves everything along with the stick, and what is kept free for the thumb and the view', () => {
    play()
    controls.mechanics = new Armoury().player()
    editor.open()
    const [before, kept] = [places(), zones()]
    const finger = take('stick')
    const { x, y } = middle(at('stick'))
    finger.to({ x: x - 10, y: y - 40 })
    for (const [slot, r] of Object.entries(places()))
      if (!atTop.has(slot)) expect(r, slot).toEqual({ ...before[slot], x: before[slot].x - 10, y: before[slot].y - 40 })
    expect(zones().map((r, i) => r.y - kept[i].y)).toEqual([-40, -40])
    // As high as this, the map would have no place.
    finger.to({ x, y: 100 })
    expect(note()).toMatch(/map of a town/)
    finger.lift()
    expect(at('item')).toEqual(before.item)
  })

  it('says what stays free for its thumb, which does not only walk', () => {
    play({ moves: 'tap' })
    editor.open()
    drag('jump', middle(rectOf(one('.walk'))))
    expect(note()).toBe('That stays free for your thumb.')
  })

  it('says that it goes with taps, too', () => {
    editor.open()
    expect(note()).toMatch(/^Drag a button/)
    editor.close()
    play()
    editor.open()
    expect(note()).toBe('Tap a button, then tap where you want it. Or drag it.')
  })

  it('leaves how solid the buttons are to the settings, where that can be changed without dragging', () => {
    editor.open()
    expect(one('label').hidden).toBe(false)
    editor.close()
    play()
    editor.open()
    expect(one('label').hidden).toBe(true)
  })

  it.each([
    ['stick', 'upright', 170],
    ['arrows', 'upright', 170],
    ['tap', 'upright', 100],
  ] as const)('has its panel beside the buttons, in reach and not over them: %s, %s', (moves, held, height) => {
    play({ moves })
    hold(held)
    high(height)
    editor.open()
    expect(covers()).toEqual([])
    const [from, to] = panel()
    const near = Object.entries(places()).filter(([slot]) => !atTop.has(slot))
    const [top, bottom] = [Math.min(...near.map(([, r]) => r.y)), Math.max(...near.map(([, r]) => r.y + r.h))]
    expect(Math.min(Math.abs(top - to), Math.abs(from - bottom))).toBeLessThan(9)
  })

  it('has a panel that goes to the other side of the buttons, and stays there', () => {
    play({ size: 2 })
    hold('sideways')
    high(120)
    editor.open()
    const first = panel()
    // There is room for it nowhere, so it lies over some of them.
    const under = covers()
    expect(under.length).toBeGreaterThan(0)
    press('Move this panel out of the way')
    expect(panel()).not.toEqual(first)
    expect(covers()).not.toEqual(under)
    for (const [from, to] of [first, panel()]) {
      expect(from).toBeGreaterThanOrEqual(0)
      expect(to).toBeLessThanOrEqual(screen.height)
    }
    const now = panel()
    drag('jump', { ...middle(at('jump')), y: middle(at('jump')).y + 4 })
    expect(panel()).toEqual(now)
    editor.close()
    editor.open()
    expect(panel()).toEqual(first)
  })

  it('has a panel that comes to the other side by itself, but only when all of them have moved', () => {
    play()
    high(170)
    editor.open()
    const first = panel()
    const { x, y } = middle(at('stick'))
    drag('jump', { x: middle(at('jump')).x + 80, y: first[0] + 50 })
    box('jump').focus()
    press('Bigger', 5)
    expect(panel()).toEqual(first)
    const finger = take('stick')
    finger.to({ x, y: y - 150 })
    // Not under a finger that has not let go yet.
    expect(panel()).toEqual(first)
    finger.lift()
    expect(panel()[0]).toBeGreaterThan(middle(at('stick')).y)
  })

  describe('that brings everything to its thumb', () => {
    beforeEach(() => play())
    const seen = () =>
      [...$('editor').querySelectorAll('.panel button')].filter(b => !b.closest('[hidden]')) as HTMLElement[]

    it('says what to do, and has no more to press than that needs', () => {
      editor.open('thumb')
      expect(note()).toBe('Touch the place where your thumb rests.')
      expect(seen().map(nameOf).sort()).toEqual(['Cancel', 'Move this panel out of the way', 'Save'])
      // Nothing single can be chosen or dragged.
      expect((one('div') as HTMLElement).inert).toBe(true)
      editor.close()
      editor.open()
      expect(seen()).toHaveLength(6)
      expect((one('div') as HTMLElement).inert).toBe(false)
    })

    it.each([
      ['stick', ['stick']],
      ['arrows', ['ahead', 'behind']],
      ['tap', ['jump']],
    ] as const)('shows it at once with every touch, and saves the last: %s', (moves, slots) => {
      play({ moves })
      editor.open('thumb')
      const round = () => {
        const all = slots.map(slot => middle(at(slot)))
        const mean = (way: 'x' | 'y') => all.reduce((sum, p) => sum + p[way], 0) / all.length
        return { x: mean('x'), y: mean('y') }
      }
      // Jump is not in the middle, but it stays as far from there.
      const { x, y } = moves === 'tap' ? round() : { x: 270, y: 560 }
      tap({ x: 270, y: 560 })
      const first = round()
      if (moves !== 'tap') expect(first).toEqual({ x, y })
      else expect(first).not.toEqual({ x, y })
      expect(note()).toBe('Save it, or touch another place.')
      tap({ x: 262, y: 640 })
      expect(round()).toEqual({ x: first.x - 8, y: first.y + 80 })
      const last = places()
      press('Save')
      expect(inGame('foot')).toMatchObject(last)
      expect(controls.preferences.now.one.moved.sideways).toEqual({})
    })

    it.each([1, 2])('leaves the place free where a thumb rests, also when the buttons are big: size %d', size => {
      play({ size })
      high(120)
      editor.open('thumb')
      for (let i = 0; i < 2; i++) {
        const { y } = middle(rectOf(one('.walk')))
        expect(panel()[1]).toBeLessThan(y - 60)
        tap({ x: 262, y: y + 40 })
      }
    })

    it('goes along with a finger that is still looking for its place, but not with a second one', () => {
      editor.open('thumb')
      const touch = (type: string, x: number, y: number, pointerId = 1) =>
        $('editor').dispatchEvent(
          new PointerEvent(type, { clientX: x, clientY: y, pointerId, isPrimary: pointerId === 1, bubbles: true }),
        )
      touch('pointerdown', 270, 560)
      touch('pointermove', 262, 600)
      expect(middle(rectOf(one('.walk')))).toEqual({ x: 262, y: 600 })
      expect(faint()).toBe(true)
      touch('pointerdown', 262, 700, 2)
      touch('pointermove', 262, 700, 2)
      touch('pointerup', 262, 600)
      touch('pointermove', 262, 700)
      expect(middle(rectOf(one('.walk')))).toEqual({ x: 262, y: 600 })
      expect(faint()).toBe(false)
    })

    it('comes as near as everything fits, and says so', () => {
      editor.open('thumb')
      const count = boxes().length
      tap({ x: 60, y: 120 })
      expect(note()).toBe('As near as everything fits. Save it, or touch another place.')
      expect(boxes().filter(b => rectOf(b).w > 0)).toHaveLength(count)
      // Everything is as far up and to the side as it goes.
      const { y } = middle(rectOf(one('.walk')))
      expect(y).toBeLessThan(500)
      tap({ x: 262, y: 640 })
      expect(note()).toBe('Save it, or touch another place.')
    })

    it('says it again after a turn, and saves both ways to hold the phone', () => {
      editor.open('thumb')
      tap({ x: 262, y: 640 })
      hold('sideways')
      expect(note()).toBe('Touch the place where your thumb rests.')
      tap({ x: 640, y: 230 })
      press('Save')
      const { upright, sideways } = controls.preferences.now.one.moved
      expect([upright, sideways].map(m => Object.keys(m))).toEqual([['stick'], ['stick']])
    })

    it('gives everything back with Cancel', () => {
      const before = controls.preferences.now
      editor.open('thumb')
      tap({ x: 262, y: 640 })
      press('Cancel')
      expect([editor.isOpen, controls.preferences.now]).toEqual([false, before])
    })

    it('is only for one hand', () => {
      controls.preferences.change({ hands: 'two' })
      editor.open('thumb')
      const before = places()
      tap(free.upright)
      expect(places()).toEqual(before)
      expect(note()).toMatch(/^Drag a button/)
    })
  })

  describe('that taps twice by accident', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(any-pointer: coarse)' }))
      document.body.classList.add('one-hand')
      play()
    })
    afterEach(() => {
      document.body.classList.remove('one-hand')
      vi.unstubAllGlobals()
      vi.useRealTimers()
    })
    const tapOn = (name: string) =>
      button(name).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))

    it('moves nothing with the tap that has opened it, and saves nothing', () => {
      editor.open('thumb')
      const before = places()
      vi.advanceTimersByTime(REST - 1)
      tap({ x: 262, y: 640 })
      tapOn('Cancel')
      expect([places(), editor.isOpen]).toEqual([before, true])
      vi.advanceTimersByTime(1)
      tap({ x: 262, y: 640 })
      expect(places()).not.toEqual(before)
    })

    it('presses nothing on a panel that has just come there', () => {
      high(100)
      editor.open('thumb')
      const before = panel()
      vi.advanceTimersByTime(REST)
      tap({ x: 262, y: 680 })
      expect(panel()).not.toEqual(before)
      tapOn('Save')
      expect(editor.isOpen).toBe(true)
      vi.advanceTimersByTime(REST)
      tapOn('Save')
      expect(editor.isOpen).toBe(false)
    })
  })
})
