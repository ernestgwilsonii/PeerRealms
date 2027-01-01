/** A list over the game to choose from: more actions, seats, pieces, the things you carry. One tap chooses. */
import type { Controls } from '../input/controls.ts'
import { $, attribute, el, say, write } from './dom.ts'
import { arrives, Haste, more } from './pages.ts'

export interface Line {
  /** Always the same for the same thing. The list keeps your place by it when it changes. */
  id: string
  text: string
  about?: string
  /** The key for it. */
  key?: string
  /** In use, or switched on. */
  on?: boolean
  /** Why it cannot be done at the moment. */
  off?: string
  /** It is this colour, or stands for it. */
  color?: string
  /** What happens. The list closes first, unless this opens another one or `stays`. */
  act: () => void
  stays?: boolean
}

export interface Tab {
  name: string
  lines: readonly Line[]
}

interface Open {
  make: () => List
  /** The group that you see. */
  tab: string
  /** The line that you chose last. Whoever comes back goes on from there. */
  at?: string
}

export interface List {
  title: string
  tabs: readonly Tab[]
  /** What to say when there is nothing in it. */
  empty?: string
}

export class Sheet {
  private window = $<HTMLDialogElement>('sheet')
  private title = el('h2')
  private leave = el('button', 'Close', { type: 'button', onclick: () => this.back() })
  private names = el('div', '', { className: 'tabs' })
  private lines = el('div', '', { className: 'lines' })
  private nothing = el('p', '', { className: 'fine' })
  private note = el('p', '', { className: 'note', role: 'status' })
  private buttons = new Map<string, HTMLButtonElement>()
  /** The lists that are open, the newest last. Going back leads from one to the one before. */
  private stack: Open[] = []
  /** Where the finger or the mouse button that is down now has come down. */
  private began: EventTarget | null = null
  private haste = new Haste()
  private controls: Controls

  constructor(controls: Controls) {
    this.controls = controls
    const head = el('header')
    head.append(this.title, this.leave)
    this.window.append(head, this.names, this.note, this.lines, this.nothing, more(this.lines))
    this.window.tabIndex = -1
    // Esc, which the browser handles itself, goes back by one list too.
    this.window.addEventListener('cancel', e => {
      e.preventDefault()
      this.back()
    })
    this.window.addEventListener('pointerdown', e => {
      this.began = e.target
      this.haste.touched()
    })
    this.window.addEventListener('click', e => this.click(e), { capture: true })
    this.window.addEventListener('close', () => {
      // The browser says so a little later, and by then another list may be open.
      if (this.open) return
      // Now the buttons of the game are under the thumb.
      arrives()
      this.stack = []
      controls.refresh()
    })
  }

  get open() {
    return this.window.open
  }

  /** Before any line hears of it. Beside the window, a click closes everything. */
  private click(e: MouseEvent) {
    const { window, began } = this
    this.began = null
    // While the finger was down the list may have changed, and something else may be under it now. Keys, gamepads and
    // screen readers press without a finger.
    if (this.haste.ignores(e) || (e.detail && began && began !== e.target)) e.stopPropagation()
    else if (e.target === window && began === window) this.close()
  }

  /** The list you see. Compare it with an earlier one to find out whether that is still there. */
  get top(): object | undefined {
    return this.stack.at(-1)
  }

  /** `make` is asked again whenever something may have changed. */
  show(make: () => List) {
    this.stack.push({ make, tab: '' })
    this.anew()
    this.say('')
    if (!this.open) {
      this.controls.release()
      this.window.showModal()
    }
    this.controls.refresh()
    this.begin()
  }

  /** Another list, so no line in it is one that was there before. */
  private anew() {
    this.buttons.clear()
    this.lines.replaceChildren()
    this.draw()
  }

  /**
   * Where to begin: at the line you have come back from, at what is in use, or at the top. A thumb needs no place to
   * begin, and no ring that shows it.
   */
  private begin() {
    arrives()
    this.lines.scrollTop = 0
    const all = [...this.lines.querySelectorAll('button')]
    const { at } = this.stack.at(-1)!
    const used = all.find(b => b.dataset.id === at) ?? all.find(b => b.getAttribute('aria-pressed') === 'true')
    if (this.controls.using.device !== 'touch') return (used ?? all[0] ?? this.window).focus()
    this.window.focus()
    used?.scrollIntoView({ block: 'nearest' })
  }

  /** A word about what came of it. The game is behind the list, and so is whatever is written there. */
  say(text: string) {
    say(this.note, text)
  }

  /** These words are no longer true. */
  unsay(text: string) {
    if (this.note.textContent === text) this.say('')
  }

  /** Something in it may have changed. */
  refresh() {
    if (this.open) this.draw()
  }

  /** To the list before this one, or to the game. With `from`, only while that is still the list you see. */
  back(from = this.top) {
    if (from !== this.top) return
    this.stack.pop()
    if (!this.stack.length) return this.close()
    this.anew()
    this.begin()
  }

  close() {
    this.stack = []
    if (!this.window.open) return
    arrives()
    this.window.close()
  }

  /** The next group, or the one before. */
  turn(by: number) {
    const top = this.stack.at(-1)
    if (!top) return
    const { tabs } = top.make()
    const now = tabs.findIndex(t => t.name === top.tab)
    if (tabs.length > 1) this.choose(tabs[(Math.max(0, now) + by + tabs.length) % tabs.length].name)
  }

  private choose(name: string) {
    const top = this.stack.at(-1)!
    top.tab = name
    top.at = undefined
    this.anew()
    this.begin()
  }

  private draw() {
    const top = this.stack.at(-1)
    if (!top) return
    const { title, tabs, empty = 'Nothing here' } = top.make()
    const tab = tabs.find(t => t.name === top.tab) ?? tabs[0]
    say(this.title, title)
    attribute(this.window, 'aria-label', title)
    say(this.leave, this.stack.length > 1 ? 'Back' : 'Close')
    this.groups(
      tabs.map(({ name }) => name),
      tab?.name,
    )
    const lines = tab?.lines ?? []
    this.nothing.hidden = lines.length > 0
    say(this.nothing, empty)
    // What has gone takes its button with it. All others keep theirs, so that a press or the focus is not lost.
    const there = new Set(lines.map(line => line.id))
    const focused = document.activeElement as HTMLElement | null
    const place = [...this.lines.children].indexOf(focused as Element)
    for (const [id, b] of this.buttons)
      if (!there.has(id)) {
        b.remove()
        this.buttons.delete(id)
      }
    for (const [i, line] of lines.entries()) {
      const b = this.line(line)
      if (this.lines.children[i] !== b) this.lines.insertBefore(b, this.lines.children[i] ?? null)
    }
    if (place < 0 || document.activeElement === focused) return
    // Whatever moves loses the focus. Has the line gone, then its neighbour gets it.
    const next = focused!.isConnected ? focused : this.lines.children[Math.min(place, lines.length - 1)]
    ;((next as HTMLElement | undefined) ?? this.window).focus()
  }

  /** The same group keeps its button, or a finger on it would press nothing. */
  private groups(names: string[], now?: string) {
    const { children, hidden } = this.names
    if (hidden !== names.length < 2) this.names.hidden = !hidden
    const there = new Map([...children].map(b => [b.textContent, b]))
    for (const [name, b] of there) if (!names.includes(name!)) b.remove()
    for (const [i, name] of names.entries()) {
      const b = there.get(name) ?? el('button', name, { type: 'button', onclick: () => this.choose(name) })
      if (children[i] !== b) this.names.insertBefore(b, children[i] ?? null)
      attribute(b, 'aria-pressed', String(name === now))
    }
  }

  private line({ id, text, about, key, on, off, color, act, stays }: Line) {
    let b = this.buttons.get(id)
    if (!b) {
      b = el('button', '', { type: 'button' })
      b.dataset.id = id
      this.buttons.set(id, b)
    }
    write(b, { span: text, kbd: key, small: off ?? about })
    attribute(b, 'aria-pressed', on === undefined ? undefined : String(on))
    attribute(b, 'aria-disabled', off === undefined ? undefined : 'true')
    attribute(b, 'data-color', color)
    if (color) b.style.setProperty('--c', color)
    b.onclick = () => {
      if (off !== undefined) return
      const { length } = this.stack
      this.stack.at(-1)!.at = id
      if (!stays) this.close()
      act()
      if (stays && this.stack.length === length) this.refresh()
    }
    return b
  }
}
