/** Which key, mouse button and gamepad button does what: the usual ones, or those the player has chosen instead. */
import {
  type Ability,
  type ActionId,
  actionIds,
  actions,
  type Context,
  givesWay,
  type MouseInput,
  meet,
  PAD,
  works,
} from './actions.ts'
import { has, type InHands, inHands, needed, onHalf, reach } from './halves.ts'
import type { Hand } from './settings.ts'

export type Keys = Partial<Record<ActionId, readonly string[]>>
export type Buttons = Partial<Record<ActionId, readonly number[]>>
export interface Chosen {
  keys: Keys
  /** For both hands. */
  pad: Buttons
  /** For a single hand, which has a table of its own. */
  halves?: Record<Hand, Buttons>
}

type Can = (ability: Ability) => boolean
const everything: Can = () => true

/** The way out of everything, and the ways through a list. They stay what they are, so that nobody gets stuck. */
export const fixed = (id: ActionId) => actions[id].group === 'Lists'
/** These open and close the menu, whatever else does, and can never do anything else. */
export const WAY_OUT = { key: 'Escape', button: PAD.menu } as const

/** Two actions that one press would start together. */
export interface Conflict {
  /** A key or button. */
  what: string | number
  first: ActionId
  second: ActionId
}

export class Bindings {
  private chosen: () => Chosen
  /** Whether holding Ctrl is safe. Elsewhere Ctrl and W together close the page. */
  readonly ctrl: () => boolean
  /** Which half of a gamepad a single hand holds. */
  private half: () => 'both' | Hand
  /** What the figure has in its hands. For a single hand the same button does something else then. */
  private hands: () => InHands

  constructor(
    chosen: () => Chosen,
    ctrl: () => boolean,
    half: () => 'both' | Hand = () => 'both',
    hands: () => InHands = () => 'empty',
  ) {
    this.chosen = chosen
    this.ctrl = ctrl
    this.half = half
    this.hands = hands
  }

  /** With `can`, only those that do it in this realm, and `here`, and not something else that needs them there. */
  keys(id: ActionId, can?: Can, here = actions[id].in): readonly string[] {
    const all = this.list(id, this.chosen().keys[id], actions[id].keys, WAY_OUT.key)
    const safe = this.ctrl() ? all : all.filter(key => !key.startsWith('Control'))
    return can ? safe.filter(key => this.free(id, here, context => this.key(key, context, can))) : safe
  }

  /** The same. */
  buttons(id: ActionId, can?: Can, here = actions[id].in): readonly number[] {
    const half = this.half()
    if (half !== 'both') return this.forOne(half, id, can, here)
    const all = this.forBoth(id)
    return can ? all.filter(button => this.free(id, here, context => this.button(button, context, can))) : all
  }

  private forBoth(id: ActionId) {
    return this.list(id, this.chosen().pad[id], actions[id].pad, WAY_OUT.button)
  }

  /**
   * What a single hand has is in a table of its own, where a button does many things. So this names only those that do it
   * somewhere: without `can` in any realm and with anything in the hands. The nearest comes first.
   */
  private forOne(half: Hand, id: ActionId, can: Can | undefined, here: readonly Context[]) {
    const hands = can ? [needed[id]?.[0] ?? this.hands()] : inHands
    const possible = can ?? everything
    const usual = reach[half].filter(button =>
      here.some(context => hands.some(these => this.usual(half, button, context, possible, these).includes(id))),
    )
    const own = this.mine(half)[id]?.filter(button => button !== WAY_OUT.button)
    const all = this.list(id, own, usual, this.out).filter(button =>
      hands.some(these => this.free(id, here, context => this.button(button, context, possible, these))),
    )
    const near = (button: number) => reach[half].includes(button)
    return [...all.filter(near), ...all.filter(button => !near(button))]
  }

  /** What the player has chosen for one half of a gamepad. */
  private mine(half: Hand): Buttons {
    return this.chosen().halves?.[half] ?? {}
  }

  /** The button that opens and closes the menu for these hands, whatever else does. The left one does not reach Menu. */
  get out(): number {
    return this.half() === 'left' ? PAD.view : WAY_OUT.button
  }

  /** What the mouse does for it, on the same terms. */
  clicks(id: ActionId, can: Can, here = actions[id].in): MouseInput | undefined {
    const { mouse } = actions[id]
    return mouse && this.free(id, here, context => this.mouse(mouse, context, can)) ? mouse : undefined
  }

  private list<T>(id: ActionId, own: readonly T[] | undefined, usual: readonly T[] = [], out: T) {
    if (!own || fixed(id)) return usual
    const others = own.filter(v => v !== out)
    return id === 'menu' ? [out, ...others] : others
  }

  /** Whether there is a place where it does this, or at least nothing else. */
  private free(id: ActionId, here: readonly Context[], does: (context: Context) => ActionId | undefined) {
    return here.some(context => (does(context) ?? id) === id)
  }

  /** What the player has chosen comes first, and last what gives way to something that this realm can do. */
  private find(context: Context, can: Can, has: (id: ActionId) => boolean, own: Keys | Buttons = {}) {
    const rank = (id: ActionId) => (own[id] ? 0 : givesWay(id).some(can) ? 2 : 1)
    return actionIds.filter(id => works(id, context, can) && has(id)).sort((a, b) => rank(a) - rank(b))[0]
  }

  /**
   * What a key does here, or nothing. Whatever opens the menu also closes it, but not when it leads through the menu:
   * somebody may have chosen the button for Jump, which presses things there.
   */
  key(code: string, context: Context, can: Can): ActionId | undefined {
    const id = this.find(context, can, id => this.keys(id).includes(code), this.chosen().keys)
    return id ?? (context === 'menu' && this.keys('menu').includes(code) ? 'dismiss' : undefined)
  }

  /** The same for a button of a gamepad. */
  button(button: number, context: Context, can: Can, hands = this.hands()): ActionId | undefined {
    const half = this.half()
    const id = half === 'both' ? this.withBoth(button, context, can) : this.withOne(half, button, context, can, hands)
    if (id || context !== 'menu') return id
    return button === WAY_OUT.button || this.buttons('menu').includes(button) ? 'dismiss' : undefined
  }

  private withBoth(button: number, context: Context, can: Can) {
    return this.find(context, can, id => this.forBoth(id).includes(button), this.chosen().pad)
  }

  private withOne(half: Hand, button: number, context: Context, can: Can, hands: InHands) {
    const own = this.mine(half)
    const stays = button === this.out || button === WAY_OUT.button
    const wished = (id: ActionId) => own[id]?.includes(button) && (needed[id]?.includes(hands) ?? true)
    const wishes = stays ? [] : actionIds.filter(id => wished(id) && !fixed(id) && works(id, context, can))
    // One that this hand has for it anyway is no news. It goes on doing something else in other places.
    const news = wishes.find(id => !has(half, button, id))
    if (news) return news
    // Somebody else may help with the other half, so there everything is as for both hands.
    if (!reach[half].includes(button)) return this.withBoth(button, context, can)
    // For what has another button now, or none any more, this one is not used.
    const kept = (id: ActionId) => stays || fixed(id) || (own[id]?.includes(button) ?? true)
    const id = this.usual(half, button, context, can, hands).find(kept)
    return id && works(id, context, can) ? id : wishes[0]
  }

  /** What a single hand has there. The first one counts, as long as nobody has chosen another button for that. */
  private usual(half: Hand, button: number, context: Context, can: Can, hands: InHands) {
    // Where there is nothing to aim with you can look around instead.
    return onHalf(half, button, context, hands).filter(id => id !== 'aim' || can('weapons'))
  }

  mouse(input: MouseInput, context: Context, can: Can) {
    return this.find(context, can, id => actions[id].mouse === input)
  }

  /** Every pair that would act at one press somewhere, with both hands. The usual bindings have none. */
  conflicts(): Conflict[] {
    return [...this.clashes(id => this.keys(id)), ...this.clashes(id => this.forBoth(id))]
  }

  private clashes(of: (id: ActionId) => readonly (string | number)[]) {
    const found: Conflict[] = []
    for (const [i, first] of actionIds.entries())
      for (const second of actionIds.slice(i + 1))
        if (meet(first, second))
          for (const what of of(first)) if (of(second).includes(what)) found.push({ what, first, second })
    return found
  }
}
