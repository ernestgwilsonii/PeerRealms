// @vitest-environment happy-dom
/**
 * Windows in pages, for a single thumb that cannot drag, and that sometimes taps twice. happy-dom has no layout, so the
 * tests say where everything lies.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { el } from '../../../web/src/app/dom.ts'
import { guard, more as moreOf, pager, REST } from '../../../web/src/app/pages.ts'

let window: HTMLElement
let box: HTMLElement
/** Tells that the box has another size now. */
let resized: () => void
/** Something else has come under the thumb. */
let anew: () => void
let done: string[]

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(any-pointer: coarse)' }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(heard: () => void) {
        resized = heard
      }
      observe() {}
    },
  )
  document.body.className = 'one-hand'
  window = el('dialog')
  box = el('div')
  window.append(box)
  document.body.replaceChildren(window)
  anew = pager(window, box)
  done = []
})
afterEach(() => {
  document.body.className = ''
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const more = () => window.querySelector<HTMLButtonElement>('.more')!
/** Where the box begins on the screen. */
const TOP = 300

/** How high a field is, or what lies in a group. One field or two lines of them can have a name beside it, middle by middle. */
type Part = number | Part[] | { name: number; field: number } | { name: number; lines: number[] }
/** Around everything in the box. */
const RIM = 4
/** One that is so high is a heading. */
const HEAD = 20

/** Puts these into the box, which has room for so much of them at once. */
function fill(room: number, parts: Part[], apart = 12) {
  const high = room + 2 * RIM
  const lay = (into: Element, e: HTMLElement, from: number, height: number) => {
    into.append(e)
    e.getBoundingClientRect = () => new DOMRect(0, TOP + from - box.scrollTop, 100, height)
  }
  /** Below each other, from there on. Tells where the last one ends. */
  const put = (into: Element, all: Part[], from: number): number => {
    for (const part of all) {
      let end: number
      if (typeof part === 'number') {
        lay(into, el(part === HEAD ? 'legend' : 'button'), from, part)
        end = from + part
      } else if (Array.isArray(part)) {
        const group = el('fieldset')
        end = put(group, part, from)
        lay(into, group, from, end - from)
      } else if ('lines' in part) {
        const { name, lines } = part
        end = put(into, lines, from)
        lay(into, el('dt'), (from + end - name) / 2, name)
      } else {
        const most = Math.max(part.name, part.field)
        lay(into, el('dt'), from + (most - part.name) / 2, part.name)
        lay(into, el('button'), from + (most - part.field) / 2, part.field)
        end = from + most
      }
      from = end + apart
    }
    return from - apart
  }
  box.replaceChildren()
  const all = put(box, parts, RIM) + RIM
  box.style.padding = `${RIM}px`
  let scrolled = 0
  const most = Math.max(0, all - high)
  const has = (name: string, how: PropertyDescriptor) =>
    Object.defineProperty(box, name, { configurable: true, ...how })
  has('clientHeight', { value: high })
  has('scrollHeight', { value: Math.max(all, high) })
  has('scrollTop', { get: () => scrolled, set: (v: number) => (scrolled = Math.max(0, Math.min(most, v))) })
  box.getBoundingClientRect = () => new DOMRect(0, TOP, 100, high)
  resized()
}
const fields = () => [...box.querySelectorAll('button, legend, dt')]
/** Which of them can be seen as a whole. */
const whole = () =>
  fields().flatMap((e, i) => {
    const { top, bottom } = e.getBoundingClientRect()
    return top >= TOP && bottom <= TOP + box.clientHeight && !e.closest('.cut') ? [i] : []
  })
/** A browser tells a moment later that the box is scrolled. */
function press() {
  more().click()
  box.dispatchEvent(new Event('scroll'))
}
/** The pages, one after the other, until the first one comes again. */
function pages() {
  const all: number[][] = []
  do {
    all.push(whole())
    vi.advanceTimersByTime(REST)
    press()
  } while (box.scrollTop && all.length < 50)
  return all
}

/** What a browser sends for a finger that stays down for so long. Keys and gamepads send no more than a click. */
function tap(on: Element, ms = 0) {
  const send = (type: string) =>
    on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, detail: 1 }))
  send('pointerdown')
  vi.advanceTimersByTime(ms)
  send('pointerup')
  return send('click')
}

describe('the button for the next page', () => {
  it('is there for one thumb, when there is more than fits', () => {
    fill(200, [56, 56, 56])
    expect([more().hidden, more().textContent]).toEqual([true, 'More'])
    fill(200, [56, 56, 56, 56])
    expect(more().hidden).toBe(false)
  })

  it('is not there for the rim alone, when all fields can be seen', () => {
    fill(192, [56, 56, 56])
    Object.defineProperty(box, 'clientHeight', { value: 197 })
    resized()
    expect(more().hidden).toBe(true)
  })

  it.each([
    ['somebody plays with two hands', () => document.body.classList.remove('one-hand')],
    ['there is no touch screen', () => vi.stubGlobal('matchMedia', () => ({ matches: false }))],
  ])('is not there when %s', (_, so) => {
    so()
    fill(200, [56, 56, 56, 56])
    expect(more().hidden).toBe(true)
  })

  it('comes and goes with what is in the window, also when its size stays the same', async () => {
    fill(200, [56, 56, 56])
    Object.defineProperty(box, 'scrollHeight', { value: 300 })
    box.append(el('button'))
    await vi.waitFor(() => expect(more().hidden).toBe(false))
    Object.defineProperty(box, 'scrollHeight', { value: 200, configurable: true })
    box.lastElementChild!.toggleAttribute('hidden', true)
    await vi.waitFor(() => expect(more().hidden).toBe(true))
  })

  it('goes on by one page, and from the end back to the beginning', () => {
    fill(192, Array(8).fill(56))
    expect(pages()).toEqual([
      [0, 1, 2],
      [3, 4, 5],
      [5, 6, 7],
    ])
    expect(box.scrollTop).toBe(0)
  })

  it.each<[string, number, Part[]]>([
    ['of different heights', 192, [56, 90, 56, 130, 56, 56, 74, 90, 192, 56, 56]],
    ['in groups that fit', 192, [56, [HEAD, 56, 56], [HEAD, 56], 56, [HEAD, 56, 56], 56]],
    ['in groups that are higher than a page', 192, [30, [HEAD, 56, 56, 56, 56], 56, [HEAD, [56, 56, 56, 56], 56]]],
    ['in a window with room for one and a half', 90, [56, 56, 56, 56]],
    ['beside their names', 190, [HEAD, ...Array(7).fill({ name: 20, field: 48 }), { name: 40, field: 104 }]],
    ['answers that fit, but not together with their question', 120, [56, [HEAD, 116], 56, 56]],
    ['a group that fits, but not together with its heading', 200, [HEAD, 56, 56, 56, HEAD, [56, 56, 56], HEAD, 56, 56]],
  ])('shows each field as a whole on one of the pages: %s', (_, high, parts) => {
    fill(high, parts)
    expect([...new Set(pages().flat())].sort((a, b) => a - b)).toEqual(fields().map((_, i) => i))
  })

  it('begins the next page with the heading that would have been the last thing on this one', () => {
    fill(200, [56, 56, HEAD, 56, 56, 56])
    expect(whole()).toEqual([0, 1])
    press()
    expect(whole()).toEqual([2, 3, 4])
  })

  it('keeps a question together with its answers, if they fit', () => {
    fill(200, [56, 56, [HEAD, 56, 56], 56, 56])
    expect(whole()).toEqual([0, 1])
    press()
    expect(whole()).toEqual([2, 3, 4])
  })

  /** What the edges would cut, and is not shown therefore. */
  const hidden = () => fields().flatMap((e, i) => (e.closest('.cut') ? [i] : []))

  it('comes with fields that are whole: what the edge would cut is not shown, on the way there either', () => {
    fill(250, Array(8).fill(56))
    expect(hidden()).toEqual([3])
    const seen = pages().map(() => {
      press()
      return [whole(), hidden()]
    })
    expect(seen).toEqual([
      [[3, 4, 5], [6]],
      [[5, 6, 7], [4]],
      [[0, 1, 2], [3]],
    ])
    box.scrollTop = 30
    box.dispatchEvent(new Event('scroll'))
    expect([whole(), hidden()]).toEqual([
      [1, 2, 3],
      [0, 4],
    ])
    document.body.className = ''
    resized()
    expect(hidden()).toEqual([])
  })

  it.each<[string, Part[], number[]]>([
    ['one that is higher than the window would never be whole', [300, 56], []],
    ['of a big group, only the lines that are cut', [56, [HEAD, 56, 56, 56], 56], [3]],
    ['a small group as a whole', [56, 56, [HEAD, 40], 56], [2, 3]],
    ['no heading without anything below it', [56, 56, [HEAD, 56, 56], 56], [2, 3]],
    ['no name without the field beside it', [56, 56, { name: 10, field: 80 }, 56], [2, 3]],
    ['no field without its name', [56, 56, { name: 80, field: 10 }, 56], [2, 3]],
  ])('shows nothing in halves: %s', (_, parts, cut) => {
    fill(180, parts)
    expect(hidden()).toEqual(cut)
  })

  it('leaves out nothing where two lines and the name between them are higher than the window', () => {
    // A small phone held sideways, and the buttons for one action, which are two lines there.
    const row = { name: 20, lines: [48, 48] }
    fill(99, [56, row, row, 56])
    const all = pages()
    expect(new Set(all.flat()).size).toBe(fields().length)
    expect(all.filter(page => !page.length)).toEqual([])
  })

  it('goes on earlier where it lies over the lower end itself, and shows there what is cut', () => {
    window.replaceChildren(box, moreOf(box, false))
    box.style.setProperty('scroll-padding-bottom', '70px')
    fill(262, Array(8).fill(56))
    expect([more().hidden, hidden()]).toEqual([false, []])
    // Three are clear of the button, so the fourth is the first one of the next page.
    const starts: number[] = []
    do {
      starts.push(whole()[0])
      vi.advanceTimersByTime(REST)
      press()
      expect(hidden()).toEqual([])
    } while (box.scrollTop)
    expect(starts).toEqual([0, 3, 4])
  })

  it('leaves out no line of a text that is higher than the window', () => {
    fill(192, [56, 700, 56])
    let end = 0
    do {
      // Each page begins before the last one ends.
      expect(box.scrollTop).toBeLessThanOrEqual(Math.max(0, end - 20))
      end = box.scrollTop + box.clientHeight
      more().click()
    } while (box.scrollTop)
    expect(end).toBe(box.scrollHeight)
  })
})

describe('right after something else has come under the thumb', () => {
  beforeEach(() => {
    fill(192, Array(8).fill(56))
    for (const [i, b] of box.querySelectorAll('button').entries()) b.onclick = () => void done.push(`${i}`)
    vi.advanceTimersByTime(REST)
  })
  const field = () => box.querySelector('button')!

  it.each([
    ['the window has opened', () => anew()],
    ['"More" was pressed', () => more().click()],
  ])('a press does nothing: %s', (_, comes) => {
    comes()
    const { scrollTop } = box
    vi.advanceTimersByTime(REST - 1)
    for (const on of [field(), more()]) tap(on)
    expect([done, box.scrollTop]).toEqual([[], scrollTop])
    vi.advanceTimersByTime(1)
    tap(field())
    expect(done).toEqual(['0'])
  })

  it('it goes by when the finger came down, and not by when it is lifted', () => {
    anew()
    vi.advanceTimersByTime(REST - 100)
    tap(field(), 200)
    expect(done).toEqual([])
    tap(field(), 200)
    expect(done).toEqual(['0'])
  })

  it('a box is not ticked either', () => {
    const tick = el('input', '', { type: 'checkbox' })
    box.append(tick)
    anew()
    expect(tap(tick)).toBe(false)
    vi.advanceTimersByTime(REST)
    expect(tap(tick)).toBe(true)
  })

  it('keys and gamepads go on at once: they press what has the focus, and not a place', () => {
    anew()
    field().click()
    expect(done).toEqual(['0'])
  })

  it('it is so in every window: what lies below the one that has gone comes under the same thumb', () => {
    const other = el('dialog')
    const button = el('button', '', { onclick: () => void done.push('other') })
    other.append(button)
    document.body.append(other)
    guard(other)
    anew()
    tap(button)
    expect(done).toEqual([])
    vi.advanceTimersByTime(REST)
    tap(button)
    expect(done).toEqual(['other'])
  })

  it('with two hands every press counts', () => {
    document.body.className = ''
    anew()
    tap(field())
    expect(done).toEqual(['0'])
  })
})
