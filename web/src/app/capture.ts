/** Waits for a key or button that the player wants for something, or gets to know a gamepad. */
import {
  type Ability,
  type ActionId,
  actionIds,
  actions,
  type Context,
  common,
  meet,
  useful,
} from '../input/actions.ts'
import { fixed, WAY_OUT } from '../input/bindings.ts'
import type { Controls } from '../input/controls.ts'
import { Introduction } from '../input/gamepad.ts'
import { has, type InHands, inHands } from '../input/halves.ts'
import { buttonName, keyName } from '../input/names.ts'
import type { Hand } from '../input/settings.ts'
import { show } from './dialogs.ts'
import { el, say } from './dom.ts'

/** These belong to the browser and the computer, and not every one of them tells when it is let go of. */
const taken = /^(Tab|(Meta|OS|Alt|F\d|Fn|Audio|Media|Browser|Launch).*|(Caps|Num|Scroll)Lock|ContextMenu|PrintScreen)$/
/** Takes the old key away, for whoever has no mouse to press the button for it. */
const AWAY = 'Delete'
/** With a gamepad alone there may be no way to press Cancel, so after this long nothing changes, in milliseconds. */
const WAIT = 10_000
/** The same for each thing that a gamepad is asked to show. */
const PATIENCE = 30_000
const LATE = 'Nothing was pushed or pressed for half a minute, so this controller is as unknown as before.'

/** Whether we know which button and which stick of this gamepad is which. */
export function knows({ preferences }: Controls, gamepad: string) {
  const there = [...(navigator.getGamepads?.() ?? [])].some(pad => pad?.id === gamepad && pad.mapping === 'standard')
  return there || Object.hasOwn(preferences.now.pads, gamepad)
}

type Done<T> = (v?: T | 'nothing') => void

interface Question<T> {
  text: string
  /** What else to know about it. That can change while we wait. */
  about: () => string
  /** Whether there is an old one, which could be taken away. */
  old: boolean
  /** Starts listening, and gives back how to stop. With `say` it answers something that will not do. */
  begin: (done: Done<T>, say: (text: string) => void) => () => void
}

export class Capture {
  /** Another gamepad is used now, or none any more. */
  refresh: () => void = () => {}
  private controls: Controls

  constructor(controls: Controls) {
    this.controls = controls
  }

  /** In place of the one that is there at `index`, or one more. Says what else has changed by that. */
  async choose(kind: 'keys' | 'pad', id: ActionId, index: number) {
    const { active } = this.controls.pads
    // Before that, nobody can say which one of its buttons this is.
    if (kind === 'pad' && active && !knows(this.controls, active.id)) {
      const words = await this.introduce()
      if (!knows(this.controls, active.id)) return words
    }
    const old = index < this.of(kind, id).length
    const chosen = await (kind === 'keys' ? this.key(id, old) : this.button(id, old))
    return chosen === undefined ? '' : this.set(kind, id, index, chosen)
  }

  private of(kind: 'keys' | 'pad', id: ActionId): readonly (string | number)[] {
    const { bindings } = this.controls
    return kind === 'keys' ? bindings.keys(id) : bindings.buttons(id)
  }

  /** The key or button does only this from now on, wherever it could mean both. Says what has none any more. */
  set(kind: 'keys' | 'pad', id: ActionId, index: number, chosen: string | number | 'nothing') {
    const { half } = this.controls.preferences
    const now = [...this.of(kind, id)]
    if (chosen === 'nothing') now.splice(index, 1)
    else now[index] = chosen
    const own = [...new Set(now)]
    const one = kind === 'pad' && half !== 'both'
    const without = one ? this.forOne(half, id, own as number[], chosen as number) : this.forBoth(kind, id, own, chosen)
    if (!without.length) return ''
    const names = without.map(other => `"${actions[other].label}"`)
    const last = names.pop()
    const all = names.length ? `${names.join(', ')} and ${last}` : last
    return `${this.nameOf(chosen)} does "${actions[id].label}" now, and ${one ? 'where it does, ' : ''}nothing is left for ${all}.`
  }

  /** Whatever else the key or button did loses it. */
  private forBoth(kind: 'keys' | 'pad', id: ActionId, own: (string | number)[], chosen: string | number) {
    const { preferences, intents } = this.controls
    const of = (action: ActionId) => this.of(kind, action)
    const wish: Partial<Record<ActionId, (string | number)[]>> = { [id]: own }
    const others = actionIds.filter(other => meet(id, other) && !fixed(other) && of(other).includes(chosen))
    for (const other of others) wish[other] = of(other).filter(v => v !== chosen)
    preferences.change({ [kind]: { ...preferences.now[kind], ...wish } })
    // The mouse may still do it, or nobody could do it anyway.
    return others.filter(
      other => !of(other).length && !(kind === 'keys' && actions[other].mouse) && useful(other, intents.can),
    )
  }

  /** One hand has few buttons, and each of them means something else on foot, in a car and so on. There the rest stays. */
  private forOne(half: Hand, id: ActionId, own: number[], chosen: number) {
    const { preferences } = this.controls
    const { halves } = preferences.now
    const before = this.reached()
    const mine = Object.entries(halves[half]) as [ActionId, readonly number[]][]
    // Of two wishes for one button the new one counts. What this hand has there anyway is there again as soon as it can.
    const over = (other: ActionId) => meet(id, other) && !has(half, chosen, other)
    const others = mine.map(([other, all]) => [other, over(other) ? all.filter(v => v !== chosen) : all])
    preferences.change({ halves: { ...halves, [half]: { ...Object.fromEntries(others), [id]: own } } })
    const now = this.reached()
    return actionIds.filter(other => other !== id && before.get(other)!.some(place => !now.get(other)!.includes(place)))
  }

  /** Where, and with what in the hands, this hand has a button for what. */
  private reached() {
    const { bindings, intents } = this.controls
    const can = (ability: Ability) => ability === 'alone' || common.includes(ability) || intents.can(ability)
    const places = (id: ActionId) => {
      const mine = bindings.buttons(id)
      const does = (context: Context, hands: InHands) => mine.some(b => bindings.button(b, context, can, hands) === id)
      return actions[id].in.flatMap(context =>
        inHands.filter(hands => does(context, hands)).map(hands => `${context} ${hands}`),
      )
    }
    return new Map(actionIds.map(id => [id, places(id)]))
  }

  /** What is written on it. */
  nameOf(v: string | number) {
    const { using, pads } = this.controls
    return typeof v === 'string' ? keyName(v, using.local) : buttonName(v, pads.active?.brand ?? 'other')
  }

  private key(id: ActionId, old: boolean) {
    const { keyboard, bindings } = this.controls
    const out = `${this.nameOf(WAY_OUT.key)} leaves everything as it is.`
    return this.wait<string>({
      text: `Press the new key for "${actions[id].label}"`,
      about: () => (old ? `${out} ${this.nameOf(AWAY)} takes the old one away.` : out),
      old,
      begin: (done, say) => {
        keyboard.capture = code => {
          if (code === WAY_OUT.key) done()
          else if (old && code === AWAY) done('nothing')
          else if (taken.test(code)) say('That key belongs to the browser or the computer. Try another one.')
          else if (code.startsWith('Control') && !bindings.ctrl())
            say('Ctrl cannot be used here: together with W it closes the page.')
          else done(code)
        }
        return () => {
          keyboard.capture = undefined
        }
      },
    })
  }

  private button(id: ActionId, old: boolean) {
    const { pads, bindings } = this.controls
    const out: number[] = [bindings.out, WAY_OUT.button]
    return this.wait<number>({
      text: `Press the new button of the controller for "${actions[id].label}"`,
      about: () => {
        // Only a press makes browsers show a gamepad. So the first one is for them, and the second one is the answer.
        if (!pads.active) return 'No controller yet. Connect one and press the button twice.'
        if (!knows(this.controls, pads.active.id)) return 'Your browser does not know this controller. Set it up first.'
        return `${this.nameOf(out[0])} leaves everything as it is.`
      },
      old,
      begin: done => {
        pads.capture = button => done(out.includes(button) ? undefined : button)
        return () => {
          pads.capture = undefined
        }
      },
    })
  }

  private async wait<T>({ text, about, old, begin }: Question<T>) {
    let answer: T | 'nothing' | undefined
    await show(this.controls, (d, close) => {
      const note = el('p', about(), { className: 'fine', role: 'status' })
      const done: Done<T> = v => {
        answer = v
        close()
      }
      let timer = setTimeout(done, WAIT)
      const stop = begin(done, no => {
        say(note, no)
        clearTimeout(timer)
        timer = setTimeout(done, WAIT)
      })
      let before = about()
      this.refresh = () => {
        if (about() !== before) say(note, about())
        before = about()
      }
      // At once: another window may be waiting for this one to close.
      const end = () => {
        clearTimeout(timer)
        stop()
        this.refresh = () => {}
      }
      d.addEventListener('close', end, { once: true })
      const buttons = el('div', '', { className: 'stack' })
      // The harmless one comes first, and has the focus.
      buttons.append(el('button', 'Cancel', { type: 'button', onclick: () => done() }))
      if (old) buttons.append(el('button', 'Take the old one away', { type: 'button', onclick: () => done('nothing') }))
      d.append(el('h2', text), note, buttons)
    })
    return answer
  }

  /**
   * The player pushes and presses everything as asked, and we find out how this gamepad counts it. A gamepad that the
   * browser does not know does nothing before. Says why it has come to nothing, unless they wanted it so.
   */
  async introduce() {
    const { pads, preferences } = this.controls
    const { active } = pads
    if (!active) return ''
    const introduction = new Introduction()
    const all = Introduction.sticks.length + Introduction.buttons.length
    let words = ''
    await show(this.controls, (d, close) => {
      const ask = el('p', '', { role: 'status' })
      d.append(el('h2', 'Set up this controller'), ask, el('button', 'Cancel', { type: 'button', onclick: close }))
      // What is pressed here is only for us, and not for the button that has the focus.
      pads.capture = () => {}
      let before = -1
      let since = 0
      const look = (now: number) => {
        if (!d.open) return
        const pad = navigator.getGamepads()[active.index]
        if (pad?.id !== active.id) return close()
        introduction.see(
          pad.axes,
          pad.buttons.map(b => b.pressed),
          now,
        )
        const { asks, axes, buttons } = introduction
        const shown = axes.length + buttons.length
        if (shown !== before) since = now
        before = shown
        if (now - since > PATIENCE) {
          words = LATE
          return close()
        }
        if (asks) {
          say(ask, `${shown + 1} of ${all}: ${asks}`)
          return void requestAnimationFrame(look)
        }
        preferences.change({ pads: { ...preferences.now.pads, [active.id]: { axes, buttons } } })
        close()
      }
      requestAnimationFrame(look)
    })
    pads.capture = undefined
    // The last button may still be down, and it was only for us.
    this.controls.letGo()
    return words
  }
}
