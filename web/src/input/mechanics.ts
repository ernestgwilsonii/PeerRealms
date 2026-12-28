/**
 * The place to plug in weapons, things to carry, doors and containers. Realms where people practise have them.
 *
 * Give the controls an object of this kind, and the keys, buttons, gamepad, hints, lists and requests for everything in
 * its `can` are there. Without one, none of that is shown, because a button that does nothing is worse than no button.
 * The page never decides anything: it asks, shows the answer, and draws what `items` and `weapon` say afterwards.
 * practice/armoury.ts is a small one, and the tests play with it too.
 */
import type { Doing } from '../game/arms/arms.ts'
import type { Ability } from './actions.ts'
import type { Target } from './targets.ts'
import type { Pull } from './trigger.ts'

export type Command = 'equip' | 'unequip' | 'use' | 'inspect' | 'split' | 'drop' | 'put in' | 'take out' | 'assign'

export interface Item {
  /** Of this very thing or stack. The list keeps your place by it. */
  id: string
  name: string
  /** The heading it is listed under. */
  group: string
  count: number
  /** What can be done with it now. */
  commands: readonly Command[]
  equipped?: boolean
  /** Its quick slot, from 1. */
  slot?: number
  /** Losing it would hurt, so we ask before it is dropped. */
  valuable?: boolean
  about?: string
}

export interface Weapon {
  id: string
  name: string
  ammo: number
  reserve: number
  mode: string
  /** All of them, when there is more than one. */
  modes: readonly string[]
  state: 'ready' | 'empty' | 'reloading' | 'cooling'
}

/** Something in your hands that is no weapon: a lamp, a key, a spade. It has no rounds and no sights. */
export interface Tool {
  id: string
  name: string
  /** What its button says, such as "Use" or "Dig". */
  does: string
  /** Not at this moment. */
  waits?: boolean
}

/** What the page asks for. */
export interface Ask {
  /** Counts up. The same number again is the same request, and must not do anything twice. */
  request: number
  /** The state that the player saw, from `revision`. Refuse when it is an old one and it matters. */
  revision: number
  action: Command | 'reach' | 'reload' | 'mode' | 'drop carried' | 'weapon' | 'secondary'
  /** The target or item it is about. */
  id?: string
  count?: number
  slot?: number
  mode?: string
}

export type Answer = { ok: true; text?: string } | { ok: false; why: string }

export interface Mechanics {
  /** Of: weapons, inventory, slots, carry, secondary. */
  can: readonly Ability[]
  /** Changes with everything that happens to `items`. */
  revision: number
  /** What is in your hands, if it can be fired. */
  weapon?: Weapon
  /** What is in your hands, if it is good for something else. The same trigger uses it. */
  tool?: Tool
  /** What you hold in front of you in the realm, not in your bag. */
  carried?: { id: string; name: string }
  /** What people see in your hands. */
  doing?: Omit<Doing, 'pitch'>
  /** Yours, and those in the container you have opened. */
  items: readonly Item[]
  /** Doors, things to pick up and containers within reach. */
  targets(): readonly Target[]
  ask(what: Ask): Promise<Answer>
  /** In every step of the simulation: what the trigger does. */
  step(pull: Pull): void
}
