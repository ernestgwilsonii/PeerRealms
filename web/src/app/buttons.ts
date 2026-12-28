/** Which buttons are over the game in each situation, and what they say. Where they are is in input/layout.ts. */
import type { Ability, ActionId, Context } from '../input/actions.ts'
import { onFoot } from '../input/context.ts'
import type { Slot } from '../input/layout.ts'
import type { Tool, Weapon } from '../input/mechanics.ts'
import type { Target } from '../input/targets.ts'

/** What one button shows and does. */
export interface Shown {
  does: ActionId
  text: string
  /** For screen readers, where the text is too short for them. It has the word in it that others see. */
  label?: string
  /** Switched on. */
  on?: boolean
  /** The same for eyes, where the word itself says so already: "Stand" is there because you crouch. */
  lit?: boolean
  /** It is there but does nothing at the moment. */
  off?: boolean
  /** Something is on its way. */
  waits?: boolean
  /** It acts when you press it, and not when you let go. */
  now?: boolean
  /** What you would do, with every detail. If that has changed by the time you let go, nothing happens. */
  said?: string
}

/** Everything that decides about them. */
export interface Moment {
  context: Context
  can: (ability: Ability) => boolean
  /** The player's wishes. */
  oneThumb: boolean
  edgeSprint: boolean
  ducks: boolean
  /** There is no room to stand up. */
  keptDown: boolean
  sprints: boolean
  aims: boolean
  auto: boolean
  target?: Target
  /** Whether there is more than one thing to do. */
  others: boolean
  /** We have asked the host for something, and it has not answered yet. */
  asks: boolean
  piece: string
  weapon?: Weapon
  tool?: Tool
  /** What you hold in front of you. */
  carried?: string
}

export type Buttons = Partial<Record<Slot, Shown>>

/** What the main button says for a thing in your hands. */
function trigger({ state, name }: Weapon): Shown {
  // The moment between two shots is too short to read anything.
  const text = { ready: 'Fire', cooling: 'Fire', empty: 'Empty', reloading: 'Loading' }[state]
  // You hear that it is empty when you press it, and some realms load it then.
  return { does: 'fire', text, label: `${text}: ${name}`, off: state === 'reloading' }
}

/** What is in your hands, and beside it the way to everything else that could be there. */
const strip = (item: Shown): Buttons => ({
  previous: { does: 'previousWeapon', text: '‹', label: 'Previous weapon' },
  item,
  next: { does: 'nextWeapon', text: '›', label: 'Next weapon' },
})

function hands(m: Moment): Buttons {
  const { weapon, tool, carried } = m
  const slots = m.can('slots')
  if (m.context === 'build')
    return {
      ...(m.can('build') ? { done: { does: 'build', text: 'Done', label: 'Done building', lit: true } } : {}),
      main: { does: 'place', text: 'Place', label: `Place ${m.piece}`, said: `place ${m.piece}` },
      second: { does: 'remove', text: 'Remove' },
      third: { does: 'turnPiece', text: 'Turn' },
      previous: { does: 'previousPiece', text: '‹', label: 'Previous piece' },
      item: { does: 'pieces', text: m.piece, label: `${m.piece}: choose another piece` },
      next: { does: 'nextPiece', text: '›', label: 'Next piece' },
    }
  // Both of your arms are around it, so there is no weapon in them.
  if (carried) return { main: { does: 'drop', text: 'Drop', label: `Drop ${carried}`, said: `drop ${carried}` } }
  if (weapon)
    return {
      main: trigger(weapon),
      second: { does: 'aim', text: 'Aim', on: m.aims },
      third: { does: 'reload', text: 'Reload', off: weapon.state === 'reloading' },
      ...strip({
        // The list of quick slots has the ways to fire as well.
        does: slots ? 'slots' : 'mode',
        off: !slots && weapon.modes.length < 2,
        text: `${weapon.name}\n${weapon.ammo}/${weapon.reserve} ${weapon.mode}`,
        label: `${weapon.name}, ${weapon.ammo} loaded, ${weapon.reserve} left, ${weapon.mode}: ${slots ? 'choose another' : 'change how it fires'}`,
      }),
    }
  if (!tool) return {}
  const { name, does, waits } = tool
  return {
    main: { does: 'fire', text: does, label: `${does}: ${name}`, off: waits },
    ...strip({ does: 'slots', off: !slots, text: name, label: `${name}: choose another` }),
  }
}

const driver: Buttons = {
  gas: { does: 'gas', text: 'Go' },
  brake: { does: 'brake', text: 'Brake' },
  handbrake: { does: 'handbrake', text: 'Hand-\nbrake', label: 'Handbrake' },
  boost: { does: 'boost', text: 'Boost' },
}

/** What there is to do here, in the words of the thing itself. */
export function toDo({ target, asks }: Pick<Moment, 'target' | 'asks'>): Shown | undefined {
  if (!target) return
  const { id, does, not } = target
  return {
    does: 'interact',
    text: not ?? does,
    label: not && `${does}: ${not}`,
    off: !!not,
    waits: asks,
    said: [id, does, not].join(' '),
  }
}

const low = ({ keptDown, ducks }: Moment): Shown => ({
  does: 'duck',
  text: keptDown ? 'No\nroom' : ducks ? 'Stand' : 'Crouch',
  label: keptDown ? 'No room to stand up' : undefined,
  lit: ducks || keptDown,
})

export function buttonsFor(m: Moment): Buttons {
  const { context, can } = m
  const always: Buttons = { menu: { does: 'menu', text: 'Menu' }, more: { does: 'more', text: 'Actions' } }
  const exits: Buttons = {
    exit: { does: 'exit', text: 'Get out', waits: m.asks },
    ...(can('seats') ? { seat: { does: 'seat', text: 'Seats' } } : {}),
  }
  if (context === 'driver')
    return {
      ...always,
      ...driver,
      ...exits,
      ...(can('horn') ? { horn: { does: 'horn', text: 'Horn', now: true } } : {}),
    }
  if (context === 'passenger') return { ...always, ...exits }
  if (!onFoot(context)) return {}
  const target = toDo(m)
  return {
    ...always,
    jump: { does: 'jump', text: 'Jump' },
    ...(can('duck') ? { duck: low(m) } : {}),
    ...(can('inventory') ? { bag: { does: 'inventory', text: 'Bag' } } : {}),
    ...(target ? { interact: target } : {}),
    ...(m.others ? { choose: { does: 'choose', text: 'Other', label: 'Other things to do here' } } : {}),
    ...hands(m),
    ...(m.edgeSprint ? {} : { sprint: { does: 'sprint', text: 'Sprint', on: m.sprints } }),
    ...(m.oneThumb
      ? {
          auto: { does: 'auto', text: m.auto ? 'Stop' : 'Walk on', lit: m.auto, said: m.auto ? 'stop' : 'walk on' },
          recenter: { does: 'recenter', text: 'Center' },
        }
      : {}),
  }
}

/**
 * The places that are kept free in this situation, the most important first. A place stays empty when its button has
 * nothing to do, so that no other one ever moves there and gets a press that was meant for it.
 */
export function placesFor({
  context,
  can,
  oneThumb,
  edgeSprint,
}: Pick<Moment, 'context' | 'can' | 'oneThumb' | 'edgeSprint'>) {
  const slots: Slot[] = ['menu', 'more']
  if (context === 'driver') {
    slots.push('gas', 'brake', 'exit', 'seat', 'handbrake', 'horn', 'map')
    // With one thumb the rim of the stick does it.
    if (!(oneThumb && edgeSprint)) slots.push('boost')
  } else if (context === 'passenger') slots.push('exit', 'seat', 'map')
  else {
    slots.push('jump', 'duck', 'interact', 'choose')
    if (oneThumb) slots.push('auto', 'recenter')
    if (context === 'build' || can('weapons') || can('carry')) slots.push('main')
    if (context === 'build' || can('weapons')) slots.push('second', 'third')
    // The way out of building stands where the bag is otherwise. That is in the list of actions then.
    if (context === 'build') slots.push('done')
    else if (can('inventory')) slots.push('bag')
    if (context === 'build' || can('weapons')) slots.push('item', 'previous', 'next')
    if (!edgeSprint) slots.push('sprint')
    slots.push('map')
  }
  return slots
}
