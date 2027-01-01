/** Draws the buttons over the game, the stick, and the words that have to go where the buttons leave room. */
import type { Point } from '../input/axes.ts'
import type { Controls } from '../input/controls.ts'
import type { Layout, Rect, Slot } from '../input/layout.ts'
import type { Buttons, Shown } from './buttons.ts'
import { $, attribute, el, write } from './dom.ts'

/** Those that the help, the tests and people's own style sheets know by name. */
const ids: Partial<Record<Slot, string>> = { interact: 'use', menu: 'b-menu-touch' }

/** In the order in which a keyboard goes through them. */
const order: Slot[] = [
  'menu',
  'more',
  'bag',
  'done',
  'previous',
  'item',
  'next',
  'piece',
  'interact',
  'choose',
  'exit',
  'seat',
  'ahead',
  'toLeft',
  'toRight',
  'behind',
  'auto',
  'look',
  'jump',
  'duck',
  'main',
  'second',
  'third',
  'sprint',
  'recenter',
  'gas',
  'brake',
  'handbrake',
  'horn',
  'boost',
]

const px = (v: number) => `${Math.round(v * 10) / 10}px`

/** Smaller letters where a word would touch the rim. Every system has letters of its own, and some are wide. */
export function fit(b: HTMLElement) {
  const { style } = b
  style.fontSize = ''
  const wide = b.firstElementChild?.getBoundingClientRect().width ?? 0
  const room = b.clientWidth - 4
  // While the game is hidden, nothing has a size.
  if (room > 0 && wide > room)
    style.fontSize = px(Math.max(10, (Number.parseFloat(getComputedStyle(b).fontSize) * room) / wide))
}

/** Where something is on the screen, or where the style sheet puts it. */
export function put(e: HTMLElement, r?: Rect) {
  const { style } = e
  style.left = r ? px(r.x) : ''
  style.top = r ? px(r.y) : ''
  style.width = r ? px(r.w) : ''
  style.height = r ? px(r.h) : ''
}

/** The bigger buttons of a single hand have bigger letters, too. */
export function letters({ style }: HTMLElement, { alone, grown }: Partial<Layout> = {}) {
  const larger = alone && grown ? 1 + (grown - 1) * 0.6 : 1
  style.setProperty('--larger', larger > 1 ? larger.toFixed(2) : '')
}

export class Overlay {
  private buttons = new Map<Slot, HTMLButtonElement>()
  private drawn = new Map<Slot, string>()
  private layout?: Layout
  private controls: Controls
  /** Where somebody holds the stick. */
  private held?: { zero: Point; knob: Point }

  constructor(controls: Controls) {
    this.controls = controls
    for (const slot of order) {
      const b = el('button', '', { type: 'button', hidden: true, id: ids[slot] ?? slot })
      b.dataset.slot = slot
      this.buttons.set(slot, b)
      $('pads').append(b)
    }
    controls.onStick = at => {
      this.held = at
      this.stick()
    }
  }

  /**
   * `places` is empty on a computer: then the style sheet says where they go. `hint` names the key for each. Without
   * `walks` there is no stick, because there is nothing for it to do.
   */
  draw(places: readonly Slot[], shown: Buttons, hint: (does: Shown['does']) => string, walks = true) {
    const touch = places.length > 0
    const before = this.layout
    if (touch) this.place(this.controls.arrange(places))
    else if (this.layout) this.place()
    // Whoever plays with arrows or taps has none.
    const [stick, none] = [$('stick'), !touch || !walks || (this.layout?.alone ?? 'stick') !== 'stick']
    if (stick.hidden !== none) stick.hidden = none
    for (const [slot, b] of this.buttons) {
      const s = touch && !this.layout!.places[slot] ? undefined : shown[slot]
      const key = s ? hint(s.does) : ''
      const now = s ? JSON.stringify([s, key]) : ''
      const same = this.drawn.get(slot) === now
      if (same && this.layout === before) continue
      this.drawn.set(slot, now)
      if (!same) this.say(b, s, key)
      if (s) fit(b)
    }
  }

  private say(b: HTMLButtonElement, s: Shown | undefined, key: string) {
    b.hidden = !s
    if (!s) return
    const { dataset } = b
    dataset.do = s.does
    dataset.said = s.said ?? s.does
    b.toggleAttribute('data-now', !!s.now)
    write(b, { span: s.text, kbd: key })
    attribute(b, 'aria-label', s.label)
    attribute(b, 'aria-pressed', s.on === undefined ? undefined : String(s.on))
    b.toggleAttribute('data-lit', !!s.lit)
    attribute(b, 'aria-disabled', s.off ? 'true' : undefined)
    attribute(b, 'aria-busy', s.waits ? 'true' : undefined)
  }

  /** Puts everything in its place, or leaves it to the style sheet. */
  private place(layout?: Layout) {
    if (layout === this.layout) return
    this.layout = layout
    for (const [slot, b] of this.buttons) put(b, layout?.places[slot])
    const { hud, where, map, log } = { hud: $('hud'), where: $('where'), map: $('map'), log: $('log') }
    hud.classList.toggle('touch', !!layout)
    hud.classList.toggle('alone', !!layout?.alone)
    letters(hud, layout)
    const { preferences, held } = this.controls
    hud.style.setProperty('--solid', String(preferences.now.opacity[held]))
    // For everybody else, the style sheet has the middle of the screen.
    const { middle, words, narrow } = layout?.alone ? layout : {}
    const at = { 'middle-x': middle?.x, 'middle-y': middle?.y, 'middle-w': narrow }
    const free = { 'words-x': words?.x, 'words-y': words?.y, 'words-w': words?.w }
    for (const [name, v] of Object.entries({ ...at, ...free }))
      hud.style.setProperty(`--${name}`, v === undefined ? '' : px(v))
    put(where, layout?.status)
    // Only as wide as its words.
    where.style.maxWidth = where.style.width
    where.style.width = ''
    put(map, layout?.places.map)
    map.classList.toggle('left-out', !!layout && !layout.places.map)
    put(log, layout?.log)
    // Only as high as its lines. When there are too many of them, the oldest are cut off.
    log.style.maxHeight = log.style.height
    log.style.height = ''
    log.classList.toggle('left-out', !!layout && !layout.log)
    this.stick()
  }

  /** The stick, where somebody holds it, or resting. */
  private stick() {
    const stick = $('stick')
    const { layout, held: at } = this
    if (!layout) return
    const { x, y } = at?.zero ?? layout.rest
    stick.classList.toggle('held', !!at)
    stick.style.setProperty('--r', px(layout.radius))
    stick.style.left = px(x)
    stick.style.top = px(y)
    const knob = stick.firstElementChild as HTMLElement
    knob.style.transform = at ? `translate(${px(at.knob.x)}, ${px(at.knob.y)})` : ''
  }
}
