/**
 * How big the game is on the screen, and when that changes. A phone changes it all the time: bars come and go, the
 * keyboard slides in, somebody turns it round. Sizes are measured when something happens, never while a finger moves.
 */
import { clamp, type Sides } from './axes.ts'
import type { Stage } from './layout.ts'

export interface Size {
  width: number
  height: number
}

/** What the browser tells about itself. */
export interface Measured extends Size {
  /** The part of the page that can be seen. Zoomed in, or behind a keyboard, it is smaller than the page. */
  seen?: { top: number; height: number; scale: number }
  /** Somebody writes, so the keyboard of a phone is probably there. */
  typing: boolean
}

/** From here on the page is zoomed in. */
const ZOOMED = 1.01

/**
 * The size the game should have. `before` is the last one: a keyboard or a zoomed page changes nothing, because the
 * controls would jump away under the thumbs.
 */
export function sizeOf({ width, height, seen, typing }: Measured, before?: Size): Size | undefined {
  if (width < 1 || height < 1) return before
  if (before) {
    const turned = width > height !== before.width > before.height
    // A keyboard only takes away from the height. Anything else is another window, or another way of holding it.
    const keyboard = typing && width === before.width && height < before.height
    const zoomed = !turned && seen && Math.abs(seen.scale - 1) > ZOOMED - 1
    if (keyboard || zoomed) return before
  }
  // Held sideways, Safari can push the page down behind its own bar and still give the height of the whole screen.
  const pushed = seen && seen.top < 0 && seen.height > 0 ? Math.min(0, seen.height + seen.top - height) : 0
  return height + pushed < 1 ? before : { width, height: height + pushed }
}

/**
 * Upright on an iPhone, Safari has a bar below the page and tells nobody how high it is. A thumb reaches over that. It is
 * what is left of the screen without the page and the clock, and an app from the Home Screen has none.
 */
function barBelow({ width, height }: Size) {
  const { platform, standalone } = navigator as Navigator & { standalone?: boolean }
  if (platform !== 'iPhone' || standalone || height < width) return 0
  // Beside the clock there is a camera on all but the oldest ones.
  const clock = screen.height > 750 ? 55 : 20
  return clamp(screen.height - height - clock, 0, 110)
}

/** After a turn some phones need two seconds until their sizes are final, and they do not tell. */
const AGAIN = [100, 300, 600, 1000, 2000]
/** A keyboard needs a moment to go, and the page is small for as long. In milliseconds. */
const GOING = 500

const writes = (e: Element | null) =>
  !!e?.matches('input:not([type=checkbox], [type=radio], [type=range], [type=color]), textarea')

export class Viewport {
  stage: Stage = { width: 0, height: 0, safe: { left: 0, top: 0, right: 0, bottom: 0 } }
  /** The page is zoomed in, so a part of the game is out of sight. Only two fingers can undo that. */
  zoomed = false
  onChange: (stage: Stage) => void = () => {}
  /** The phone was turned round: whatever fingers were doing has no meaning any more. */
  onTurn: () => void = () => {}
  private root: HTMLElement
  private probe: HTMLElement
  private timers: ReturnType<typeof setTimeout>[] = []
  /** When somebody left the last field that they wrote in. */
  private wrote = Number.NEGATIVE_INFINITY

  /** `probe` has the safe distances to the edges as its padding: only a style sheet can read them. */
  constructor(root: HTMLElement, probe: HTMLElement) {
    this.root = root
    this.probe = probe
    const measure = () => this.measure()
    if ('ResizeObserver' in globalThis) {
      const watch = new ResizeObserver(measure)
      watch.observe(root)
      // The distances can also change without the size of the page. The probe gets another size then.
      watch.observe(probe)
    }
    addEventListener('resize', measure)
    addEventListener('orientationchange', () => {
      // From one side over to the other the size stays the same, but no finger is where it was.
      this.onTurn()
      this.settle()
    })
    addEventListener('focusout', ({ target, relatedTarget }) => {
      if (!writes(target as Element | null)) return
      this.wrote = performance.now()
      this.settle()
      if (writes(relatedTarget as Element | null)) return
      // After the keyboard, iPhones leave the page pushed up. Near a selected text they lose the end of touches.
      globalThis.getSelection?.()?.removeAllRanges()
      scrollTo(0, 0)
    })
    globalThis.visualViewport?.addEventListener('resize', measure)
    globalThis.visualViewport?.addEventListener('scroll', measure)
  }

  /** Now, and again until nothing moves any more. */
  settle() {
    this.measure()
    for (const timer of this.timers) clearTimeout(timer)
    this.timers = AGAIN.map(ms => setTimeout(() => this.measure(), ms))
  }

  /** For the style sheet: where the part is that you see, and that two fingers may zoom now also over the game. */
  private magnified({ scale, offsetLeft: x, offsetTop: y, width: w }: VisualViewport) {
    const { classList, style } = document.documentElement
    this.zoomed = scale > ZOOMED
    classList.toggle('zoomed', this.zoomed)
    if (!this.zoomed) return
    for (const [name, v] of Object.entries({ x, y, w, scale })) style.setProperty(`--seen-${name}`, String(v))
  }

  measure() {
    const { root, stage } = this
    const view = globalThis.visualViewport
    if (view) this.magnified(view)
    // Without our own correction, or it would be added to itself.
    root.style.height = ''
    const typing = writes(document.activeElement) || performance.now() - this.wrote < GOING
    const size = sizeOf(
      {
        width: root.clientWidth,
        height: root.clientHeight,
        seen: view ? { top: view.offsetTop, height: view.height, scale: view.scale } : undefined,
        typing,
      },
      stage.width ? stage : undefined,
    )
    if (!size) return
    if (size.height !== root.clientHeight) root.style.height = `${size.height}px`
    const { paddingLeft, paddingTop, paddingRight, paddingBottom } = getComputedStyle(this.probe)
    const px = (v: string) => Math.max(0, Number.parseFloat(v) || 0)
    const safe: Sides = {
      left: px(paddingLeft),
      top: px(paddingTop),
      right: px(paddingRight),
      bottom: px(paddingBottom),
    }
    const below = barBelow(size)
    const next: Stage = below ? { ...size, safe, below } : { ...size, safe }
    if (JSON.stringify(next) === JSON.stringify(stage)) return
    this.stage = next
    // For the windows, too: how high they can be, and a thumb still gets to their upper end.
    document.documentElement.style.setProperty('--below', `${below}px`)
    if (stage.width && size.width > size.height !== stage.width > stage.height) this.onTurn()
    this.onChange(next)
  }
}
