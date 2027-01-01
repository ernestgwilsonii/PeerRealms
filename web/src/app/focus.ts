/** Going through windows and lists without a mouse or a finger: with a gamepad, or with the arrow keys. */
import { nextOf, type Way } from '../input/focus.ts'
import { $ } from './dom.ts'
import { tooEarly } from './pages.ts'

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select, a[href], summary'
/** The parts of windows that scroll, under a head that stays. */
const SCROLLS = '.body, .lines'

/** What lies on top. Only there anything can be chosen. */
export const topmost = () =>
  ['dialog', 'editor', 'settings', 'sheet'].map(id => $<HTMLDialogElement>(id)).find(d => d.open) ?? $('home')

interface Place {
  e: HTMLElement
  r: DOMRect
}

function reachable(): Place[] {
  const all = [...topmost().querySelectorAll<HTMLElement>(FOCUSABLE)]
  return (
    all
      .filter(e => !e.closest('[inert], [hidden], details:not([open]) > :not(summary)'))
      // A box to tick is as wide as its words: that is what people see and press.
      .map(e => ({ e, r: (e.closest('label') ?? e).getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0)
  )
}

/** The next one that way among these, if there is any. */
function next(among: Place[], now: Element | null, way: Way) {
  const rects = among.map(({ r }) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))
  const at = among.findIndex(({ e }) => e === now)
  const to = nextOf(rects, at, way)
  return to === at ? undefined : among[to]?.e
}

const changed = (e: HTMLElement) => {
  for (const type of ['input', 'change']) e.dispatchEvent(new Event(type, { bubbles: true }))
}

/** A slider or a list of its own takes left and right for itself. */
function adjust(e: Element | null, by: 1 | -1) {
  if (e instanceof HTMLInputElement && e.type === 'range') {
    if (by > 0) e.stepUp()
    else e.stepDown()
  } else if (e instanceof HTMLSelectElement) {
    const next = e.selectedIndex + by
    if (next < 0 || next >= e.options.length) return true
    e.selectedIndex = next
  } else return false
  changed(e)
  return true
}

export function moveFocus(way: Way) {
  const now = document.activeElement
  if ((way === 'left' || way === 'right') && adjust(now, way === 'left' ? -1 : 1)) return
  const all = reachable()
  const part = now?.closest(SCROLLS)
  // What has been scrolled away lies behind the head of the window, but it comes before the buttons there.
  const beside = all.filter(({ e }) => part?.contains(e))
  // From elsewhere, only what is in sight.
  const inSight = all.filter(({ e, r }) => {
    const box = e.closest(SCROLLS)?.getBoundingClientRect()
    return e === now || !box || (r.bottom > box.top && r.top < box.bottom)
  })
  const to = (part && next(beside, now, way)) ?? next(inSight, now, way)
  // The ring round it shows also for people who came here with a mouse.
  to?.focus({ focusVisible: true } as FocusOptions)
  to?.scrollIntoView({ block: 'nearest' })
}

export const pressFocused = () => (document.activeElement as HTMLElement | null)?.click()

/** A second finger in a window. */
interface Second {
  /** What it presses if it is lifted there. */
  on?: HTMLElement
  /** What it moves when it goes on its way. */
  box?: Element
  from: { x: number; y: number }
  at: { x: number; y: number }
  scrolls: boolean
}
/** Past this way a finger scrolls, and presses nothing any more. In points. */
const SLIP = 10

/** The nearest thing around it that has more in it than can be seen. */
function scroller(e: Element | null) {
  while (e) {
    const { overflowX, overflowY } = getComputedStyle(e)
    const [wide, high] = [e.scrollWidth > e.clientWidth, e.scrollHeight > e.clientHeight]
    if ((high && /auto|scroll/.test(overflowY)) || (wide && /auto|scroll/.test(overflowX))) return e
    e = e.parentElement
  }
}

/**
 * While one finger is on the glass, phones send no click for another one, and it scrolls nothing. A thumb that still
 * rests where the stick was must not make every window deaf, so here a second finger does both as well.
 */
export function hearEveryFinger() {
  const seconds = new Map<number, Second>()
  let done: { e: Element; at: number } | undefined
  addEventListener('pointerdown', e => {
    // Whatever is clicked after this is another press.
    done = undefined
    const target = e.target as Element | null
    if (e.pointerType !== 'touch' || e.isPrimary || !target?.closest || target.closest('#play')) return
    const on = target.closest<HTMLElement>('button, a, summary, label, input, select') ?? undefined
    // A slider goes along with any finger by itself.
    const box = target.closest('input[type=range]') ? undefined : scroller(target)
    const at = { x: e.clientX, y: e.clientY }
    seconds.set(e.pointerId, { on: tooEarly() ? undefined : on, box, from: at, at, scrolls: false })
  })
  addEventListener('pointermove', e => {
    const finger = seconds.get(e.pointerId)
    if (!finger) return
    const { from, at, box } = finger
    finger.scrolls ||= Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLIP
    if (!finger.scrolls) return
    box?.scrollBy(at.x - e.clientX, at.y - e.clientY)
    finger.at = { x: e.clientX, y: e.clientY }
  })
  // Now the browser itself scrolls or zooms with it.
  addEventListener('pointercancel', e => void seconds.delete(e.pointerId))
  addEventListener('pointerup', e => {
    const { on, box, scrolls } = seconds.get(e.pointerId) ?? {}
    seconds.delete(e.pointerId)
    const over = document.elementFromPoint(e.clientX, e.clientY)
    if (!on || !over || !on.contains(over) || (box && scrolls)) return
    on.click()
    done = { e: on, at: performance.now() }
  })
  // Should a browser ever send its own click after all, once is enough.
  addEventListener(
    'click',
    e => {
      if (!e.isTrusted || !done || performance.now() - done.at > 500 || !done.e.contains(e.target as Node)) return
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true,
  )
}
