/** Windows and lists for a single thumb: a button goes on by one page, so nothing has to be dragged. */
import { el } from './dom.ts'

/** Whether they come to the thumb of one hand. The style sheet one-hand.css goes by the same. */
export const byOneThumb = () =>
  document.body.classList.contains('one-hand') && matchMedia('(any-pointer: coarse)').matches

/** So long a press does nothing after something else has come under the thumb, in milliseconds. */
export const REST = 350
/** When that was. There is only one thumb, so it is the same for every window. */
let came = Number.NEGATIVE_INFINITY

/** Something else has come under the thumb: whoever taps twice by accident would press it. */
export const arrives = () => {
  came = performance.now()
}

/** Whether a finger that comes down now does it too early. */
export const tooEarly = () => {
  const ms = performance.now() - came
  return byOneThumb() && ms >= 0 && ms < REST
}

/** Tells which presses in a window come too early. */
export class Haste {
  private early?: boolean

  /** A finger has come down. */
  touched() {
    this.early = tooEarly()
  }

  /** Whether this click should do nothing. Keys and gamepads press without a finger, and what has the focus. */
  ignores({ detail }: MouseEvent) {
    const early = this.early ?? tooEarly()
    this.early = undefined
    return detail > 0 && early
  }
}

const guarded = new WeakSet<HTMLElement>()

/** Nothing in here hears a press that comes too early. Asking for it again changes nothing. */
export function guard(e: HTMLElement) {
  if (guarded.has(e)) return
  guarded.add(e)
  const haste = new Haste()
  e.addEventListener('pointerdown', () => haste.touched())
  const hear = (press: MouseEvent) => {
    if (!haste.ignores(press)) return
    // Without this, a box would be ticked all the same.
    press.preventDefault()
    press.stopImmediatePropagation()
  }
  e.addEventListener('click', hear, { capture: true })
}

/** So much of a text that is higher than a page is on the next page too: no line of it is cut on both. */
const AGAIN = 28
/** What is no higher than so much of a page can wait for the next one. Of a big group, some lines can be seen already. */
const SMALL = 0.45
/** These say nothing without what comes after them. */
const HEADS = 'legend, h3'
/** Nobody wants a part of one of these. */
const WHOLE = `button, label, img, .slide, ${HEADS}`

interface Thing {
  e: Element
  top: number
  bottom: number
}

/** Whether some lines of it are better than nothing. */
const isLong = ({ e, top, bottom }: Thing, most: number, page: number) =>
  bottom - top > (e.matches(WHOLE) ? page : most)

/** What lies in it, one after the other. Of whatever is higher than `most`, that is what lies in there. */
function things(box: Element, most: number, page: number): Thing[] {
  const all = [...box.children].flatMap(e => {
    const { top, bottom, height } = e.getBoundingClientRect()
    // A heading stands on the same page as what it is about, so that needs room as well.
    const head =
      height && e.previousElementSibling?.matches(HEADS)
        ? top - e.previousElementSibling.getBoundingClientRect().top
        : 0
    return head + height > most && e.children.length && !e.matches(WHOLE) ? things(e, most, page) : [{ e, top, bottom }]
  })
  // A heading ends where the first thing below it ends. So the two stay together, if there is room for both.
  for (const [i, t] of all.slice(0, -1).entries())
    if (t.e.matches(HEADS) && !isLong(all[i + 1], most, page) && all[i + 1].bottom - t.top <= page)
      t.bottom = all[i + 1].bottom
  return all
}

const cutBy = (all: Thing[], line: number) => all.filter(t => t.top < line - 1 && t.bottom > line + 1)

/** The nearest line above this one that cuts nothing. What stands side by side can be of different height. */
function above(all: Thing[], line: number): number {
  const cut = cutBy(all, line)
  return cut.length ? above(all, Math.min(...cut.map(t => t.top))) : line
}

function below(all: Thing[], line: number): number {
  const cut = cutBy(all, line)
  return cut.length ? below(all, Math.max(...cut.map(t => t.bottom))) : line
}

/** Above the first thing in it and below the last, for the ring around that. */
const rimOf = (box: Element) => Number.parseFloat(getComputedStyle(box).paddingTop) || 0
/** How much of a page one can see. On the start page, the button for the next one lies over its lower end. */
const pageOf = (box: Element) =>
  box.clientHeight - (Number.parseFloat(getComputedStyle(box).getPropertyValue('scroll-padding-bottom')) || 0)

/** How far the box is scrolled on its next page. After the last one, that is the beginning. */
function next(box: HTMLElement) {
  const { scrollTop, clientHeight, scrollHeight } = box
  const page = pageOf(box)
  const rim = rimOf(box)
  if (scrollTop + clientHeight >= scrollHeight - rim - 1) return 0
  const { top } = box.getBoundingClientRect()
  // On a page of its own it begins below the rim, so there is that much less room for it.
  const room = page - rim
  const all = things(box, room, room)
  const line = above(all, top + page)
  const from = (line: number) => Math.min(...all.map(t => t.top).filter(y => y >= line)) - top - rim
  const step = from(line - 1)
  if (step >= 1 && step < Infinity) return scrollTop + step
  // Nothing fits here as a whole. What begins next may be only one line of something.
  return scrollTop + Math.min(from(top + rim + 1), page - AGAIN)
}

/**
 * What the edges of the box cut off, although it would be whole on a page of its own, and what stands beside that. A name
 * and two lines of buttons may be higher than a page. Before nothing at all is to be seen, half of something is.
 */
function halves(box: HTMLElement) {
  const { top } = box.getBoundingClientRect()
  const whole = pageOf(box)
  const end = top + whole
  const page = whole - rimOf(box)
  const small = page * SMALL
  const all = things(box, small, page).filter(t => !isLong(t, small, page))
  const [from, to] = [below(all, top), above(all, end)]
  const inSight = all.filter(t => t.bottom > top && t.top < end)
  const cut = inSight.filter(t => t.top < from - 1 || t.bottom > to + 1)
  return cut.length < inSight.length ? cut.map(({ e }) => e) : []
}

/**
 * The button for the next page of this box. It is there for one thumb, and only when there is more than fits. `hides`: what
 * the edges cut off is not to be seen.
 */
export function more(box: HTMLElement, hides = true) {
  const button = el('button', 'More', { type: 'button', className: 'more', hidden: true })
  button.onclick = () => {
    box.scrollTop = next(box)
    arrives()
  }
  let cut: Element[] = []
  const look = () => {
    const one = byOneThumb()
    button.hidden = !one || box.scrollHeight - box.clientHeight <= rimOf(box) + 1
    // Half a word helps nobody. It is shown as soon as it is whole.
    for (const e of cut) e.classList.remove('cut')
    cut = one && hides ? halves(box) : []
    for (const e of cut) e.classList.add('cut')
  }
  new ResizeObserver(look).observe(box)
  box.addEventListener('scroll', look)
  // The box can be as big as before, and have more in it.
  const what = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] }
  new MutationObserver(look).observe(box, what)
  return button
}

/** Puts that button at the end of a window. Call what it gives back when something else has come under the thumb. */
export function pager(window: HTMLElement, box: HTMLElement) {
  window.append(more(box))
  guard(window)
  return arrives
}
