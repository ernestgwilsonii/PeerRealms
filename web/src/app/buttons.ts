/** Which buttons are over the game in each situation, and what they say. Where they are is in input/layout.ts. */
import type { Ability, ActionId, Context } from '../input/actions.ts'
import { onFoot } from '../input/context.ts'
import type { Slot } from '../input/layout.ts'
import type { Tool, Weapon } from '../input/mechanics.ts'
import type { Moves } from '../input/settings.ts'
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
  /** A single hand plays on the screen, and this is how it gets about. */
  alone?: Moves
  edgeSprint: boolean
  ducks: boolean
  /** There is no room to stand up. */
  keptDown: boolean
  sprints: boolean
  aims: boolean
  auto: boolean
  /** The only stick, or the arrows, turn the view now, and up and down do not walk. */
  looks: boolean
  /** One press of Fire holds it, and this says whether it is held now. */
  fires?: boolean
  /** The car moves, or it is about to. */
  rolls: boolean
  /** It is at a standstill now. */
  stands: boolean
  boosts: boolean
  /** They want to get out, and the car brakes for that. */
  leaves: boolean
  /** It stands before something, and waiting any longer would be of no use. */
  stuck: boolean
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

const always: Buttons = { menu: { does: 'menu', text: 'Menu' }, more: { does: 'more', text: 'Actions' } }

/** On and off with one press each. What it `said` tells the two apart, so that a second tap undoes nothing. */
const flips = (does: ActionId, text: string, on: boolean): Shown => ({ does, text, on, said: `${does} ${on}` })

/** Drawn as triangles. The words are for whoever cannot see them, but Stop is for everybody. */
const arrow = (does: ActionId, label: string): Shown => ({ does, text: '', label })

/** The four arrows, for a hand that pushes no stick. */
function arrows(m: Moment): Buttons {
  const { context, auto, rolls, looks } = m
  if (context === 'driver' && !looks)
    return {
      ahead: arrow('gas', rolls ? 'Drive faster' : 'Drive'),
      behind: rolls && !m.stuck ? { does: 'brake', text: 'Stop', said: 'stop' } : arrow('brake', 'Drive back'),
      toLeft: arrow('steerLeft', 'Steer left'),
      toRight: arrow('steerRight', 'Steer right'),
    }
  const tilts = looks || context === 'passenger'
  const stops = auto && !tilts
  return {
    ahead: tilts ? arrow('lookUp', 'Look up') : arrow('forward', auto ? 'Go faster' : 'Walk'),
    behind: tilts
      ? arrow('lookDown', 'Look down')
      : stops
        ? { does: 'back', text: 'Stop', said: 'stop' }
        : arrow('back', 'Step back'),
    toLeft: arrow('turnLeft', 'Turn left'),
    toRight: arrow('turnRight', 'Turn right'),
  }
}

/** Go and Stop are one button, and it never says what is not true. */
const goes = (does: ActionId, on: boolean, what: string): Shown =>
  on ? { does, text: 'Stop', lit: true, said: 'stop' } : { does, text: 'Go', said: what }

/** One hand: what it needs most stands round its stick or its arrows, and the rest is in the list of all actions. */
function single(m: Moment): Buttons {
  const { context, can, alone } = m
  const ways = alone === 'arrows' ? arrows(m) : {}
  /** Whoever taps to get about looks around by dragging, all the time. In a car it is for the time that it stands. */
  const look = (wanted: boolean): Buttons =>
    alone !== 'tap' && (m.looks || wanted) ? { look: flips('look', 'Look', m.looks) } : {}
  const exit: Buttons = {
    exit: { does: 'exit', text: 'Get out', waits: m.asks, lit: m.leaves, said: `exit ${m.leaves}` },
  }
  if (context === 'passenger') return { ...always, ...ways, ...exit }
  if (context === 'driver')
    return {
      ...always,
      ...(alone === 'arrows' ? ways : { auto: goes('go', m.rolls, 'drive') }),
      ...exit,
      ...(can('horn') ? { horn: { does: 'horn', text: 'Horn', now: true } } : {}),
      // Nobody needs the handbrake while the car stands. The lower arrow goes back by itself.
      ...(!m.stands
        ? { handbrake: driver.handbrake }
        : alone === 'arrows'
          ? {}
          : { handbrake: { does: 'reverse', text: 'Back', label: 'Drive back' } }),
      boost: flips('boost', 'Boost', m.boosts),
      ...look(alone === 'arrows' && !m.rolls),
    }
  if (!onFoot(context)) return {}
  const builds = context === 'build'
  const target = builds ? undefined : toDo(m)
  const { main, second, third, item, done } = hands(m)
  const { fires } = m
  return {
    ...always,
    ...(alone === 'arrows' ? ways : { auto: goes('auto', m.auto, 'walk') }),
    jump: { does: 'jump', text: 'Jump' },
    ...(can('duck') && (m.ducks || m.keptDown) ? { duck: { ...low(m), said: `duck ${m.ducks}` } } : {}),
    ...look(builds || alone === 'arrows'),
    ...(target ? { interact: target } : {}),
    ...(m.others && !builds ? { choose: { does: 'choose', text: 'Other', label: 'Other things to do here' } } : {}),
    ...(main ? { main: fires === undefined ? main : { ...main, on: fires, said: `fire ${fires}` } } : {}),
    ...(second ? { second: second.does === 'aim' ? flips('aim', 'Aim', m.aims) : second } : {}),
    ...(done ? { done } : {}),
    // To reload is in the list, and a thing that is empty does it when you fire.
    ...(builds ? { third, piece: item } : item ? { third: nextWeapon, item } : {}),
  }
}

const nextWeapon: Shown = { does: 'nextWeapon', text: 'Next', label: 'Next weapon' }

export function buttonsFor(m: Moment): Buttons {
  const { context, can } = m
  if (m.alone) return single(m)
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
  }
}

/**
 * The places that are kept free in this situation, the most important first. A place stays empty when its button has
 * nothing to do, so that no other one ever moves there and gets a press that was meant for it.
 */
export function placesFor({
  context,
  can,
  alone,
  edgeSprint,
}: Pick<Moment, 'context' | 'can' | 'alone' | 'edgeSprint'>) {
  const slots: Slot[] = ['menu', 'more']
  if (alone) {
    if (alone === 'arrows') slots.push('ahead', 'behind', 'toLeft', 'toRight')
    else if (context !== 'passenger') slots.push('auto')
    if (context === 'driver')
      slots.push('exit', 'handbrake', 'horn', 'boost', ...(alone === 'tap' ? [] : ['look' as const]))
    else if (context === 'passenger') slots.push('exit')
    else if (context === 'build') slots.push('main', 'piece', 'done', 'jump', 'look', 'second', 'third', 'duck')
    else slots.push('interact', 'jump', 'main', 'choose', 'look', 'duck', 'second', 'third', 'item')
    slots.push('map')
  } else if (context === 'driver') slots.push('gas', 'brake', 'exit', 'seat', 'handbrake', 'horn', 'map', 'boost')
  else if (context === 'passenger') slots.push('exit', 'seat', 'map')
  else {
    slots.push('jump', 'duck', 'interact', 'choose')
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
