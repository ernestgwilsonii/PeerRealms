// @vitest-environment happy-dom
/**
 * The buttons, the stick and the words over the game, drawn into the real page. There is no layout here: everything is
 * where its own style says, and a finger comes down on the button that the test names.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type Buttons, placesFor, type Shown } from '../../../web/src/app/buttons.ts'
import { $, el } from '../../../web/src/app/dom.ts'
import { Overlay } from '../../../web/src/app/overlay.ts'
import { common } from '../../../web/src/input/actions.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import { overlap, type Rect, type Side, type Slot } from '../../../web/src/input/layout.ts'
import type { Moves } from '../../../web/src/input/settings.ts'
import { eachWithANewPage, screen } from '../input/setup.ts'
import { openPage, walking } from './setup.ts'

eachWithANewPage()

const sides: Side[] = ['left', 'right']
const places: Slot[] = ['menu', 'more', 'jump', 'interact', 'choose', 'item', 'map']
const open: Shown = { does: 'interact', text: 'Open door', said: 'open the cellar door' }
const buttons: Buttons = {
  menu: { does: 'menu', text: 'Menu' },
  jump: { does: 'jump', text: 'Jump' },
  interact: open,
  item: { does: 'slots', text: 'Pistol\n12/60' },
}

let controls: Controls
let overlay: Overlay
let done: string[]

const draw = (shown = buttons, slots: readonly Slot[] = places, key = '') => overlay.draw(slots, shown, () => key)
const button = (slot: Slot) => $('pads').querySelector<HTMLElement>(`[data-slot="${slot}"]`)!
const visible = (parent: HTMLElement) => ([...parent.children] as HTMLElement[]).filter(e => !e.hidden)
const styles = (...all: Element[]) => all.map(e => (e as HTMLElement).style.cssText)
/** Where it is, as its style says. */
function box({ style }: HTMLElement): Rect {
  const all = [style.left, style.top, style.width || style.maxWidth, style.height || style.maxHeight]
  const [x, y, w, h] = all.map(v => Number.parseFloat(v) || 0)
  return { x, y, w, h }
}
const finger = (type: string, clientX: number, clientY: number, on = $('view')) =>
  on.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', clientX, clientY, bubbles: true }))
/** A finger comes down in the middle of a button. The answer lets go of it there. */
function press(slot: Slot) {
  const { x, y, w, h } = box(button(slot))
  const at = [x + w / 2, y + h / 2, button(slot)] as const
  finger('pointerdown', ...at)
  return () => finger('pointerup', ...at)
}
/** The screen has this size now, and a camera or a bar covers so much of its sides. */
function turn(width: number, height: number, covered = '0') {
  Object.assign(screen, { width, height })
  $('safe').style.padding = covered
  dispatchEvent(new Event('resize'))
}
/** The stick is on this side. With `moves`, one hand does everything, and gets about like this. */
const wish = (side: Side, moves?: Moves) =>
  controls.preferences.change({
    side: { upright: side, sideways: side },
    hands: moves ? 'one' : 'two',
    one: { ...controls.preferences.now.one, hand: side, moves: moves ?? 'stick' },
  })

beforeEach(() => {
  openPage()
  const root = $('play')
  Object.defineProperty(root, 'clientWidth', { get: () => screen.width })
  Object.defineProperty(root, 'clientHeight', { get: () => screen.height })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const { x, y, w, h } = box(this as HTMLElement)
    return new DOMRect(x, y, w, h)
  })
  controls = new Controls({ root, probe: $('safe'), shelf: { get: () => '', set: () => {} } })
  controls.situation = () => walking
  controls.can = () => true
  controls.refresh()
  done = []
  controls.onAction = id => done.push(id)
  overlay = new Overlay(controls)
})

it.each(sides)('everything is where the layout says, with the stick on the %s', side => {
  wish(side)
  draw()
  const { places, status, log } = controls.layout
  const { menu, interact, item, map } = places
  for (const [id, r] of Object.entries({ 'b-menu-touch': menu, use: interact, item, map, where: status, log }))
    for (const v of ['x', 'y', 'w', 'h'] as const) expect(box($(id))[v]).toBeCloseTo(r![v], 0)
  // Only as wide as its words.
  expect($('where').style.width).toBe('')
})

it.each([
  ['upright', 390, 844, '0.5'],
  ['sideways', 844, 390, '0.9'],
] as const)('all buttons are as solid as the player wants them with the phone held %s', (_, width, height, solid) => {
  controls.preferences.change({ opacity: { upright: 0.5, sideways: 0.9 } })
  turn(width, height)
  draw()
  expect($('hud').style.getPropertyValue('--solid')).toBe(solid)
})

describe('a button', () => {
  it('is hidden without anything to do, and moves no other one when it comes and goes', () => {
    expect(visible($('pads'))).toEqual([])
    draw()
    const before = styles(...$('pads').children)
    draw({ ...buttons, interact: undefined, choose: { does: 'choose', text: 'Other' } })
    expect(visible($('pads')).map(b => b.dataset.slot)).toEqual(['menu', 'item', 'choose', 'jump'])
    expect(styles(...$('pads').children)).toEqual(before)
  })

  it('is left out without a place, like the map and the words, until there is one again', () => {
    const out = () => [button('interact').hidden, ...['map', 'log'].map(id => $(id).classList.contains('left-out'))]
    const full = { ...controls.arrange(places), places: {}, log: undefined }
    vi.spyOn(controls, 'arrange').mockReturnValueOnce(full)
    draw()
    expect(out()).toEqual([true, true, true])
    draw()
    expect(out()).toEqual([false, false, false])
  })

  it('has a name for the help and for style sheets, which nothing else on the page has', () => {
    expect([$('use'), $('b-menu-touch'), $('jump')]).toEqual([button('interact'), button('menu'), button('jump')])
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it('is left alone until something about it changes, and even then a finger stays on the same piece', () => {
    draw()
    const watch = new MutationObserver(() => {})
    watch.observe($('hud'), { subtree: true, childList: true, attributes: true, characterData: true })
    draw(structuredClone(buttons), [...places])
    expect(watch.takeRecords()).toHaveLength(0)
    const pieces = () => [button('interact'), ...button('interact').children]
    const before = pieces()
    draw({ ...buttons, interact: { ...open, text: 'Close door' } })
    expect(button('interact').textContent).toBe('Close door')
    expect(pieces().map(e => before.indexOf(e))).toEqual([...before.keys()])
    expect(watch.takeRecords().filter(({ target }) => !before[0].contains(target))).toHaveLength(0)
  })

  it.each<[string, Buttons, readonly Slot[], string[], Slot?]>([
    ['nothing changes', buttons, places, ['interact']],
    ['it says the same in other words', { interact: { ...open, text: 'Open' } }, places, ['interact']],
    ['it counts a shot', { item: { does: 'slots', text: 'Pistol\n11/60' } }, places, ['slots'], 'item'],
    ['it means another door', { interact: { ...open, said: 'open the garden door' } }, places, []],
    ['it does something else', { interact: { ...open, does: 'choose' } }, places, []],
    ['it disappears', {}, places, []],
    ['it loses its place', buttons, ['menu'], []],
  ])('does what it said when you pressed it, or nothing: %s', (_, after, slots, expected, slot = 'interact') => {
    draw()
    const letGo = press(slot)
    draw(after, slots)
    letGo()
    expect(done).toEqual(expected)
  })

  it.each([true, undefined])('acts at once if it says so, and otherwise when you let go: %s', now => {
    draw({ interact: { ...open, now } })
    const letGo = press('interact')
    expect(done).toHaveLength(now ? 1 : 0)
    letGo()
    expect(done).toEqual(['interact'])
  })

  it('tells a screen reader what others see, for as long as it is true', () => {
    const { attributes } = button('interact')
    const told = () =>
      Object.fromEntries([...attributes].filter(a => a.name.startsWith('aria-')).map(a => [a.name.slice(5), a.value]))
    draw({ interact: { ...open, text: 'Locked', label: 'Open door: Locked', off: true, waits: true, on: true } })
    expect(told()).toEqual({ label: 'Open door: Locked', disabled: 'true', busy: 'true', pressed: 'true' })
    draw({ interact: { ...open, off: false, waits: false, on: false } })
    expect(told()).toEqual({ pressed: 'false' })
    draw()
    expect(told()).toEqual({})
  })

  it('names the key that does the same, or no key for thumbs', () => {
    const words = ['E', 'X', ''].map(key => {
      draw(buttons, key ? [] : places, key)
      return visible(button('interact')).map(e => e.textContent)
    })
    expect(words).toEqual([['Open door', 'E'], ['Open door', 'X'], ['Open door']])
  })

  it('has smaller letters where a word would touch the rim, and only as long as it does', () => {
    document.head.append(el('style', '#pads button { font-size: 13px }'))
    // The rim is 2 pixels wide, and a word stays 2 more away from it.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return box(this).w - 4
    })
    const words = (wide: number) => {
      const shown = { ...buttons, second: { does: 'remove', text: `${wide} pixels` } } as const
      draw(shown, ['menu', 'second'])
      ;(button('second').firstElementChild as HTMLElement).style.width = `${wide}px`
      // It is as wide as that from the next change on.
      draw({ ...shown, second: { ...shown.second, off: true } }, ['menu', 'second'])
      return button('second').style.fontSize
    }
    expect([40, 41.6, 50, 200, 40].map(words)).toEqual(['', '12.5px', '10.4px', '10px', ''])
    expect(words(45)).toBe('11.6px')
    controls.preferences.change({ size: 1.2 })
    draw({ ...buttons, second: { does: 'remove', text: '45 pixels', off: true } }, ['menu', 'second'])
    expect(button('second').style.fontSize).toBe('')
  })

  it('is there without a word, too', () => {
    draw({ interact: { ...open, text: '' } })
    expect(visible($('pads'))).toEqual([button('interact')])
  })

  it('shows what strangers wrote as text', () => {
    const evil = '"><img src=x onerror=alert(1)>'
    draw({ interact: { does: 'interact', text: evil, label: evil, said: evil } })
    const b = button('interact')
    expect([b.textContent, b.getAttribute('aria-label'), b.querySelector('img')]).toEqual([evil, evil, null])
  })
})

describe('for a single hand', () => {
  it('the style sheet knows that everything is on one side, whichever way the phone is held', () => {
    const forOne = (slots = places) => {
      draw(buttons, slots)
      return $('hud').classList.contains('alone')
    }
    expect(forOne()).toBe(false)
    wish('left', 'stick')
    expect([forOne(), forOne([]), forOne()]).toEqual([true, false, true])
    turn(844, 390)
    expect(forOne()).toBe(true)
    wish('left')
    expect(forOne()).toBe(false)
  })

  it('the crosshair and passing words go to where no button is, and back again for everybody else', () => {
    const where = () => {
      draw()
      const all = ['middle-x', 'middle-y', 'words-x', 'words-y', 'words-w', 'middle-w']
      return all.map(name => $('hud').style.getPropertyValue(`--${name}`))
    }
    // The middle of the screen, as the style sheet has it.
    const usual = ['', '', '', '', '', '']
    expect(where()).toEqual(usual)
    wish('right', 'stick')
    draw()
    const { middle, words } = controls.layout
    expect(middle.y).toBeLessThan(screen.height / 2 - 40)
    const px = [middle.x, middle.y, words!.x, words!.y, words!.w].map(v => `${v}px`)
    expect(where()).toEqual([...px, ''])
    draw(buttons, [])
    expect($('hud').style.cssText).not.toMatch(/middle|words/)
    expect(where()).not.toEqual(usual)
    // Held sideways, the buttons are beside it, and nothing may run behind them.
    turn(844, 390)
    expect(where()[5]).toBe(`${controls.layout.narrow}px`)
    wish('left')
    expect(where()).toEqual(usual)
  })

  it('bigger buttons have bigger letters', () => {
    const larger = (size: number, moves?: Moves) => {
      wish('left', moves)
      const { one } = controls.preferences.now
      controls.preferences.change({ size, one: { ...one, size } })
      draw()
      return $('hud').style.getPropertyValue('--larger')
    }
    // On this screen there is no room for one and a half.
    expect([1, 1.5, 2].map(size => larger(size, 'stick'))).toEqual(['', '1.27', '1.60'])
    // With two hands they stay as they are, and the words are made to fit.
    expect(larger(1.5)).toBe('')
  })

  it.each<[Moves | undefined, boolean, boolean]>([
    [undefined, true, true],
    [undefined, false, false],
    ['stick', true, true],
    ['stick', false, false],
    ['arrows', true, false],
    ['tap', true, false],
  ])('there is a stick only where it does something: %s, walks: %s', (moves, walks, there) => {
    wish('right', moves)
    overlay.draw(places, buttons, () => '', walks)
    expect($('stick').hidden).toBe(!there)
  })

  it('an arrow is a triangle for eyes and a word for screen readers, and Stop is a word for both', () => {
    wish('right', 'arrows')
    const slots = placesFor({ context: 'foot', can: () => true, alone: 'arrows', edgeSprint: true })
    draw({ behind: { does: 'back', text: '', label: 'Step back' } }, slots)
    const words = () => [
      ...visible(button('behind')).map(e => e.textContent),
      button('behind').getAttribute('aria-label'),
    ]
    expect(words()).toEqual(['Step back'])
    draw({ behind: { does: 'back', text: 'Stop' } }, slots)
    expect(words()).toEqual(['Stop', null])
  })
})

it('a keyboard and a switch go through the buttons from the top down, and end with what acts', () => {
  const all = [...$('pads').children].map(b => (b as HTMLElement).dataset.slot)
  expect(new Set(all).size).toBe(all.length)
  const inOrder = (...some: Slot[]) => expect(all.filter(slot => some.includes(slot as Slot))).toEqual(some)
  inOrder('menu', 'more', 'previous', 'item', 'next', 'interact', 'jump', 'main')
  inOrder('piece', 'interact', 'exit', 'ahead', 'toLeft', 'toRight', 'behind', 'auto', 'look', 'jump', 'main')
})

it('everything goes back to the style sheet when somebody takes the mouse, and to its place at the next touch', () => {
  const states = [[], places, [], places].map(slots => {
    draw(buttons, slots)
    const where = styles(...$('pads').children, $('where'), $('map'), $('log')).join('')
    return [$('hud').classList.contains('touch'), !$('stick').hidden, where]
  })
  const desk = [false, false, '']
  expect(states).toEqual([desk, [true, true, expect.stringContaining('left: ')], desk, states[1]])
})

describe('the stick', () => {
  const stick = () => {
    const { x, y } = box($('stick'))
    const { style, classList, firstElementChild: knob } = $('stick')
    return { x, y, r: style.getPropertyValue('--r'), held: classList.contains('held'), knob: styles(knob!)[0] }
  }

  it.each(sides)('rests in its corner, comes to the thumb, follows it to its rim, and goes back: %s', side => {
    wish(side)
    draw()
    const { rest, radius } = controls.layout
    const before = stick()
    expect(before).toEqual({ ...rest, r: `${radius}px`, held: false, knob: '' })
    const x = rest.x + 5
    finger('pointerdown', x, 640)
    expect(stick()).toMatchObject({ x, y: 640, held: true })
    finger('pointermove', x, 620)
    expect(stick().knob).toContain('(0px, -20px)')
    finger('pointermove', x, 440)
    expect(stick()).toMatchObject({ x, y: 640, knob: expect.stringContaining(`(0px, -${radius}px)`) })
    finger('pointerup', x, 440)
    expect(stick()).toEqual(before)
  })

  it.each<[string, () => void]>([
    ['there are other buttons', () => draw(buttons, [...places, 'main'])],
    ['the browser shows its bar', () => turn(390, 790)],
  ])('stays under the thumb that walks when %s', (_, change) => {
    draw()
    finger('pointerdown', 80, 600)
    finger('pointermove', 80, 570)
    const held = stick()
    change()
    draw()
    expect(controls.intents.move.value.y).toBeGreaterThan(0)
    expect(stick()).toEqual(held)
  })
})

describe('the words and the map', () => {
  const around = (x: number, y: number, r: number): Rect => ({ x: x - r, y: y - r, w: 2 * r, h: 2 * r })
  // Those in 10 of the brief and an older iPhone, with and without a camera that covers a part.
  const sizes = ['390x844', '430x932', '375x667', '320x568', '844x390', '932x430', '667x375', '568x320']
  it.each(sizes)('cover no button, nor each other, nor the middle, on a screen of %s', size => {
    const [width, height] = size.split('x').map(Number)
    const upright = height > width
    const faults: string[] = []
    for (const covered of ['0', upright ? '47px 0 34px' : '0 47px 21px'])
      for (const alone of [undefined, 'stick', 'arrows', 'tap'] as const)
        for (const side of sides)
          for (const context of ['foot', 'build', 'driver', 'passenger'] as const) {
            turn(width, height, covered)
            wish(side, alone)
            draw({}, placesFor({ context, can: a => common.includes(a), alone, edgeSprint: true }))
            const { layout } = controls
            const words = ['log', 'where', 'map'].filter(id => !$(id).classList.contains('left-out'))
            const all: Record<string, Rect> = {
              ...layout.places,
              ...Object.fromEntries(words.map(id => [id, box($(id))])),
              ...($('stick').hidden ? {} : { stick: around(layout.rest.x, layout.rest.y, layout.radius) }),
              middle: around(layout.middle.x, layout.middle.y, 20),
              edge: { x: width, y: 0, w: 1, h: height },
            }
            for (const id of words)
              for (const other in all)
                if (other !== id && overlap(all[id], all[other]))
                  faults.push(`${id} over ${other}: ${context}, ${alone ?? 'two hands'}, stick ${side}, ${covered}`)
          }
    expect(faults).toEqual([])
  })
})
