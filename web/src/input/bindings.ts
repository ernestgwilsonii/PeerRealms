/** Which key, mouse button and gamepad button does what: the usual ones, or those the player has chosen instead. */
import {
  type Ability,
  type ActionId,
  actionIds,
  actions,
  type Context,
  type MouseInput,
  meet,
  PAD,
  works,
} from './actions.ts'

export type Keys = Partial<Record<ActionId, readonly string[]>>
export type Buttons = Partial<Record<ActionId, readonly number[]>>
export interface Chosen {
  keys: Keys
  pad: Buttons
}

type Can = (ability: Ability) => boolean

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

  constructor(chosen: () => Chosen, ctrl: () => boolean) {
    this.chosen = chosen
    this.ctrl = ctrl
  }

  /** With `can`, only those that do it in this realm, and `here`, and not something else that needs them there. */
  keys(id: ActionId, can?: Can, here = actions[id].in): readonly string[] {
    const all = this.list(id, this.chosen().keys[id], actions[id].keys, WAY_OUT.key)
    const safe = this.ctrl() ? all : all.filter(key => !key.startsWith('Control'))
    return can ? safe.filter(key => this.free(id, here, context => this.key(key, context, can))) : safe
  }

  buttons(id: ActionId, can?: Can, here = actions[id].in): readonly number[] {
    const all = this.list(id, this.chosen().pad[id], actions[id].pad, WAY_OUT.button)
    return can ? all.filter(button => this.free(id, here, context => this.button(button, context, can))) : all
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
    const rank = (id: ActionId) => {
      const { unless } = actions[id]
      return own[id] ? 0 : unless && can(unless) ? 2 : 1
    }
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

  button(button: number, context: Context, can: Can): ActionId | undefined {
    const id = this.find(context, can, id => this.buttons(id).includes(button), this.chosen().pad)
    return id ?? (context === 'menu' && this.buttons('menu').includes(button) ? 'dismiss' : undefined)
  }

  mouse(input: MouseInput, context: Context, can: Can) {
    return this.find(context, can, id => actions[id].mouse === input)
  }

  /** Every pair that would act at one press somewhere. The usual bindings have none. */
  conflicts(): Conflict[] {
    return [...this.clashes(id => this.keys(id)), ...this.clashes(id => this.buttons(id))]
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
