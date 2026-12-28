/** The keyboard. Keys count by their place and not by what is printed on them, so W A S D is a cross on every one. */
import type { ActionId } from './actions.ts'
import type { Bindings } from './bindings.ts'
import { playing } from './context.ts'
import type { Intents } from './intents.ts'
import { codeOf } from './names.ts'

/** Here a key is a letter, or it chooses something. */
const WRITING =
  'input:not([type=checkbox], [type=radio], [type=range], [type=color]), textarea, select, [contenteditable]'
/** Whoever plays without a mouse presses these with Enter and Space. */
const PRESSED = 'button, a, summary, input'
const TICKED = '[type=checkbox], [type=radio]'
/** The browser would scroll, go back or search with these, so in the game they never reach it. */
const ours = /^(Key|Digit|Arrow|Space|Enter|Backspace)/
const searches = /^[/']$/
/** Held in a list, these go on and on. */
const steps = new Set<ActionId>(['up', 'down', 'toLeft', 'toRight'])

export class Keyboard {
  /** A key shows what is printed on it, here in the settings too. */
  onPrinted: (code: string, printed: string) => void = () => {}
  /** Set by the settings while they wait for a key to be chosen. It gets the key, and nothing else happens. */
  capture?: (code: string) => void
  /** Which keys are down, and what they do. */
  private down = new Map<string, ActionId>()
  /** These have pressed a button of the page. Until they come up they do nothing else, wherever the focus is by then. */
  private pressing = new Set<string>()
  private intents: Intents
  private bindings: Bindings
  private heard: () => void

  /** `heard` is told about every key that does something. */
  constructor(intents: Intents, bindings: Bindings, heard: () => void) {
    this.intents = intents
    this.bindings = bindings
    this.heard = heard
    addEventListener('keydown', e => this.press(e))
    addEventListener('keyup', e => {
      const code = codeOf(e)
      this.lift(code)
      // Of two Shift keys, Windows tells only about the last one.
      if (code.startsWith('Shift') && !e.shiftKey) for (const shift of ['ShiftLeft', 'ShiftRight']) this.lift(shift)
    })
  }

  private press(e: KeyboardEvent) {
    const { intents, bindings } = this
    const code = codeOf(e)
    // Somebody writes Japanese, for example: these keys are not letters yet.
    if (e.isComposing || e.defaultPrevented) return
    const changed = ['CapsLock', 'AltGraph'].some(key => e.getModifierState?.(key))
    const plain = !changed && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey
    if (plain && !code.startsWith('Numpad') && /^\S$/.test(e.key)) this.onPrinted(code, e.key)
    if (this.capture) {
      e.preventDefault()
      if (code && !e.repeat) this.capture(code)
      return
    }
    // While Cmd is held, a Mac never tells that other keys are let go of.
    if (e.metaKey || code.startsWith('Meta')) return this.forget()
    const held = e.repeat && this.down.get(code)
    if (held) {
      // It may have opened the chat, and must not write there.
      e.preventDefault()
      if (steps.has(held)) intents.press(held, 'keys', code)
      return
    }
    if (e.repeat && this.pressing.has(code)) return e.preventDefault()
    // Ctrl and Alt mean the browser, unless holding Ctrl is one of our own actions.
    if (e.altKey || (e.ctrlKey && !bindings.ctrl())) return
    const at = e.target as Element | null
    if (at?.closest?.(WRITING)) return
    if (at?.closest?.(PRESSED) && ['Enter', 'NumpadEnter', 'Space'].includes(code)) {
      // The browser presses it, and would do so again and again.
      if (e.repeat) return e.preventDefault()
      this.pressing.add(code)
      // A box to tick listens only to the space bar.
      if (code === 'Space' || !at.matches(TICKED)) return
      e.preventDefault()
      return (at as HTMLElement).click()
    }
    if (playing(intents.context) && (ours.test(code) || searches.test(e.key))) e.preventDefault()
    const id = this.meaning(code)
    if (!id) return
    e.preventDefault()
    // Held since before it could mean anything here: it needs a fresh press.
    if (e.repeat) return
    // Nobody told us that it was let go of.
    this.lift(code, true)
    this.down.set(code, id)
    this.heard()
    intents.press(id, 'keys', code)
  }

  private meaning(code: string): ActionId | undefined {
    const { context, can } = this.intents
    // The line that you write in deals with its own keys.
    if (context === 'chat') return
    const id = this.bindings.key(code, context, can)
    // In a window everything but closing it is up to the browser, and it presses the button that has the focus.
    return id === 'confirm' || (context === 'menu' && id !== 'dismiss') ? undefined : id
  }

  private lift(code: string, cancelled = false) {
    this.pressing.delete(code)
    if (code.startsWith('Meta')) return this.forget()
    const id = this.down.get(code)
    this.down.delete(code)
    if (id) this.intents.lift(id, code, cancelled)
  }

  /** As if every key had been taken away. */
  forget() {
    for (const [code, id] of this.down) this.intents.lift(id, code, true)
    this.down.clear()
    this.pressing.clear()
  }
}
