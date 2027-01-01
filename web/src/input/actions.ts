/**
 * Everything a player can do, in one list: what it is called, where it works, and which key, mouse button and gamepad
 * button does it until the player chooses others. The help, the settings, the hints and a test for keys that would do
 * two things at once are all made from it.
 */

/** Exactly one of these is true at any time, and it decides what a key means. */
export type Context =
  | 'foot'
  /** On foot, with a piece to build in your hand. */
  | 'build'
  | 'driver'
  | 'passenger'
  /** A list over the game: things you carry, seats, more actions. */
  | 'inventory'
  | 'chat'
  /** The start page, a window or the settings. */
  | 'menu'
  /** On the way to another realm. */
  | 'transfer'
  /** Nobody is looking at the page. */
  | 'inactive'

/** What not every realm and not every host can do. Whatever needs it is left out where it is missing. */
export type Ability =
  | 'build'
  | 'duck'
  | 'seats'
  | 'horn'
  // Only realms where people practise have these. See mechanics.ts.
  | 'weapons'
  | 'inventory'
  | 'slots'
  | 'carry'
  // Nothing has this one yet.
  | 'secondary'
  // Not the realm but the player: one hand does everything, on the screen or on a gamepad.
  | 'alone'

/** What nearly every realm and its host can do. The help says nothing about the rest, except where there is some of it. */
export const common: readonly Ability[] = ['build', 'duck', 'seats', 'horn']

export type Group = 'Walking' | 'Looking' | 'World' | 'Building' | 'Weapons' | 'Things' | 'Driving' | 'People' | 'Lists'

export type MouseInput = 'left' | 'right' | 'wheel up' | 'wheel down'

export interface Action {
  /** What it does, for the help, the settings and screen readers. */
  label: string
  group: Group
  /** `hold`: for as long as it is pressed. `press`: once for each press. */
  kind: 'hold' | 'press'
  in: readonly Context[]
  needs?: Ability
  /** Where a realm can do one of these, that gets the keys and buttons which both use. In the list of all actions it stays. */
  unless?: Ability | readonly Ability[]
  /** Places on the keyboard, named after the letters of an American one, as `KeyboardEvent.code` does. */
  keys?: readonly string[]
  mouse?: MouseInput
  /** How it is done with the mouse without a button. */
  move?: string
  /** Buttons of a gamepad, counted as the browser counts them when it knows the pad. */
  pad?: readonly number[]
  /** How it is done by touch. */
  touch?: string
  /** The same for a single thumb, where that is another way: with a stick, with arrows, or by tapping a place. */
  thumb?: Thumb
  /** How it is done on a gamepad without a button. */
  stick?: string
}

/** One text for all three ways, or one for each. An empty one means that it cannot be done like that. */
export type Thumb = string | { stick: string; arrows: string; tap?: string }

/** By touch these are in the list of all actions, because they have no button of their own. */
export const LISTED = 'Actions'

/** Buttons of a standard gamepad. Their names differ from maker to maker, so these say where they are. */
export const PAD = {
  south: 0,
  east: 1,
  west: 2,
  north: 3,
  leftBumper: 4,
  rightBumper: 5,
  leftTrigger: 6,
  rightTrigger: 7,
  view: 8,
  menu: 9,
  leftStick: 10,
  rightStick: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const

const foot = ['foot', 'build'] as const
const car = ['driver', 'passenger'] as const
/** Wherever you see the realm around you. */
const world = [...foot, ...car] as const

type How = Partial<Omit<Action, 'label' | 'group' | 'kind'>>
type Entry = Omit<Action, 'group' | 'in'> & Pick<How, 'in'>

const hold = (label: string, how: How): Entry => ({ label, kind: 'hold', ...how })
const press = (label: string, how: How): Entry => ({ label, kind: 'press', ...how })

function group<Id extends string>(name: Group, where: readonly Context[], all: Record<Id, Entry>) {
  const entries = Object.entries<Entry>(all).map(([id, entry]) => [id, { in: where, ...entry, group: name }])
  return Object.fromEntries(entries) as Record<Id, Action>
}

const left = 'Left stick'
const drag = { move: 'Mouse', touch: 'Drag', stick: 'Right stick' }
const turns = { thumb: { stick: 'Stick to the side', arrows: 'Arrow to the side', tap: 'Drag' } }
const tilts = { thumb: { stick: 'Drag', arrows: 'Look, then the arrows', tap: 'Drag' } }
const steers = { thumb: { stick: 'Stick to the side', arrows: 'Arrow to the side', tap: 'Tap on that side' } }

type Slot = `slot${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
/** The keys 1 to 9, and 0 for the tenth. */
const quickSlots = Object.fromEntries(
  Array.from({ length: 10 }, (_, i) => [
    `slot${i + 1}`,
    press(`Quick slot ${i + 1}`, { keys: [`Digit${(i + 1) % 10}`] }),
  ]),
) as Record<Slot, Entry>

const list = {
  ...group('Walking', foot, {
    forward: hold('Forwards', {
      keys: ['KeyW'],
      touch: 'Stick up',
      thumb: { stick: 'Stick up', arrows: 'Upper arrow', tap: 'Tap the ground' },
      stick: left,
    }),
    back: hold('Backwards', {
      keys: ['KeyS'],
      touch: 'Stick down',
      thumb: { stick: 'Stick down', arrows: 'Lower arrow', tap: '' },
      stick: left,
    }),
    left: hold('Step left', { keys: ['KeyA'], touch: 'Stick left', thumb: '', stick: left }),
    right: hold('Step right', { keys: ['KeyD'], touch: 'Stick right', thumb: '', stick: left }),
    slow: hold('Walk slowly', {
      keys: ['KeyZ'],
      touch: 'Push the stick a little',
      thumb: { stick: 'Push the stick a little', arrows: 'Upper arrow, once', tap: '' },
      stick: `${left}, a little`,
    }),
    sprint: hold('Sprint', {
      keys: ['ShiftLeft', 'ShiftRight'],
      pad: [PAD.leftStick],
      touch: 'Push the stick to its rim, or Sprint',
      thumb: { stick: 'Push the stick to its rim', arrows: 'Upper arrow, three times', tap: LISTED },
    }),
    jump: hold('Jump', { keys: ['Space'], pad: [PAD.south], touch: 'Jump' }),
    duck: hold('Crouch', { needs: 'duck', keys: ['KeyC'], pad: [PAD.east], touch: 'Crouch', thumb: LISTED }),
    duckWhile: hold('Crouch while held', { needs: 'duck', keys: ['ControlLeft'] }),
    auto: press('Walk on by yourself, until you stop it', {
      touch: LISTED,
      thumb: { stick: 'Go', arrows: 'Upper arrow', tap: 'Go' },
    }),
    turnRound: press('Turn round', { in: [...foot, 'driver'], needs: 'alone', touch: LISTED }),
    respawn: press('Back to where people arrive', { in: world, keys: ['Backspace'], touch: LISTED }),
  }),
  ...group('Looking', world, {
    turnLeft: hold('Look left', { keys: ['ArrowLeft'], ...drag, ...turns }),
    turnRight: hold('Look right', { keys: ['ArrowRight'], ...drag, ...turns }),
    lookUp: hold('Look up', { keys: ['ArrowUp'], ...drag, ...tilts }),
    lookDown: hold('Look down', { keys: ['ArrowDown'], ...drag, ...tilts }),
    look: press('Look around with the stick or arrows, until you press it again', {
      in: [...foot, 'driver'],
      needs: 'alone',
      touch: LISTED,
      thumb: { stick: LISTED, arrows: 'Look', tap: '' },
    }),
    recenter: press('Look straight ahead', { keys: ['KeyV'], pad: [PAD.rightStick], touch: LISTED }),
    eyes: press('Through your own eyes, or from behind', { keys: ['KeyN'], touch: LISTED }),
    nearer: press('Camera nearer', { unless: 'weapons', mouse: 'wheel up', touch: LISTED }),
    farther: press('Camera farther away', { unless: 'weapons', mouse: 'wheel down', touch: LISTED }),
  }),
  ...group('World', world, {
    interact: press('Do what the button says', {
      in: foot,
      keys: ['KeyE'],
      pad: [PAD.west],
      touch: 'The button that says it',
    }),
    choose: press('Choose what to do', { in: foot, keys: ['KeyQ'], pad: [PAD.up], touch: 'Other' }),
    menu: press('Menu', { keys: ['Escape', 'KeyP', 'KeyM'], pad: [PAD.menu], touch: 'Menu' }),
    more: press('More actions', { unless: 'inventory', keys: ['KeyO'], pad: [PAD.view], touch: LISTED }),
    invite: press('Invite friends', { touch: LISTED }),
    settings: press('Settings', { touch: LISTED }),
  }),
  ...group('Building', ['build'], {
    build: press('Build', {
      in: foot,
      needs: 'build',
      unless: ['secondary', 'slots'],
      keys: ['KeyB'],
      pad: [PAD.right],
      touch: `${LISTED}, and Done to stop`,
    }),
    place: press('Place the piece', { keys: ['KeyF'], mouse: 'left', pad: [PAD.rightTrigger], touch: 'Place' }),
    remove: press('Remove what you look at', {
      keys: ['KeyX'],
      mouse: 'right',
      pad: [PAD.leftTrigger],
      touch: 'Remove',
    }),
    turnPiece: press('Turn the piece', { keys: ['KeyR'], pad: [PAD.north], touch: 'Turn' }),
    pieces: press('Choose a piece or a colour', { pad: [PAD.left], touch: 'The name of the piece' }),
    previousPiece: press('Previous piece', {
      keys: ['BracketLeft'],
      pad: [PAD.leftBumper],
      touch: '‹ beside the piece',
      thumb: 'The name of the piece',
    }),
    nextPiece: press('Next piece', {
      keys: ['BracketRight'],
      pad: [PAD.rightBumper],
      touch: '› beside the piece',
      thumb: 'The name of the piece',
    }),
  }),
  ...group('Weapons', ['foot'], {
    fire: hold('Fire, or use what you hold', {
      needs: 'weapons',
      keys: ['KeyF'],
      mouse: 'left',
      pad: [PAD.rightTrigger],
      touch: 'Fire, and slide to aim',
    }),
    aim: hold('Aim', { needs: 'weapons', keys: ['KeyX'], mouse: 'right', pad: [PAD.leftTrigger], touch: 'Aim' }),
    reload: press('Reload', {
      needs: 'weapons',
      keys: ['KeyR'],
      pad: [PAD.north],
      touch: 'Reload',
      thumb: `Fire, when it is empty, or ${LISTED}`,
    }),
    previousWeapon: press('Previous weapon', {
      needs: 'weapons',
      keys: ['BracketLeft'],
      mouse: 'wheel up',
      pad: [PAD.leftBumper],
      touch: '‹ beside the weapon',
      thumb: LISTED,
    }),
    nextWeapon: press('Next weapon', {
      needs: 'weapons',
      keys: ['BracketRight'],
      mouse: 'wheel down',
      pad: [PAD.rightBumper],
      touch: '› beside the weapon',
      thumb: 'Next',
    }),
    // It has no key of its own: a list with all quick slots and ways to fire is one press away.
    mode: press('Change how your weapon fires', { needs: 'weapons', touch: LISTED }),
    secondary: press('Second ability', { needs: 'secondary', keys: ['KeyB'], pad: [PAD.left], touch: LISTED }),
  }),
  ...group('Things', foot, {
    inventory: press('What you carry', {
      needs: 'inventory',
      keys: ['KeyI'],
      pad: [PAD.view],
      touch: 'Bag',
      thumb: LISTED,
    }),
    drop: press('Put down what you carry', { needs: 'carry', keys: ['KeyG'], pad: [PAD.down], touch: 'Drop' }),
    // With a weapon in your hands, a touch on that does it as well. Whoever builds has a piece in them.
    slots: press('Choose a quick slot', { in: ['foot'], needs: 'slots', pad: [PAD.right], touch: LISTED }),
    ...(Object.fromEntries(Object.entries(quickSlots).map(([id, slot]) => [id, { ...slot, needs: 'slots' }])) as Record<
      Slot,
      Entry
    >),
  }),
  ...group('Driving', ['driver'], {
    steerLeft: hold('Steer left', { keys: ['KeyA'], touch: 'Stick left', ...steers, stick: left }),
    steerRight: hold('Steer right', { keys: ['KeyD'], touch: 'Stick right', ...steers, stick: left }),
    gas: hold('Drive', {
      keys: ['KeyW'],
      pad: [PAD.rightTrigger],
      touch: 'Go',
      thumb: { stick: 'Stick up', arrows: 'Upper arrow', tap: 'Tap the road' },
    }),
    brake: hold('Brake. At a stop, let go and press again to reverse', {
      keys: ['KeyS'],
      pad: [PAD.leftTrigger],
      touch: 'Brake',
      thumb: { stick: 'Stick down', arrows: 'Lower arrow', tap: 'Stop, then Back' },
    }),
    go: press('Drive on by yourself, until you stop it', {
      needs: 'alone',
      touch: 'Go',
      thumb: { stick: 'Go', arrows: 'Upper arrow', tap: 'Go' },
    }),
    reverse: press('Drive slowly backwards, until you stop it', {
      needs: 'alone',
      touch: 'Back',
      thumb: { stick: 'Back', arrows: 'Lower arrow, when the car stands', tap: 'Back' },
    }),
    handbrake: hold('Handbrake', { keys: ['Space'], pad: [PAD.south], touch: 'Handbrake' }),
    boost: hold('Extra speed', { keys: ['ShiftLeft', 'ShiftRight'], pad: [PAD.leftStick], touch: 'Boost' }),
    horn: press('Horn', { needs: 'horn', keys: ['KeyH'], pad: [PAD.north], touch: 'Horn' }),
    exit: press('Get out', { in: car, keys: ['KeyE'], pad: [PAD.west], touch: 'Get out' }),
    seat: press('Change seats', {
      in: car,
      needs: 'seats',
      keys: ['KeyQ'],
      pad: [PAD.up],
      touch: 'Seats',
      thumb: LISTED,
    }),
  }),
  ...group('People', foot, {
    chat: press('Say something', { in: world, keys: ['Enter', 'KeyT'], touch: LISTED }),
    wave: press('Wave', { unless: 'slots', keys: ['Digit1'], touch: LISTED }),
    dance: press('Dance', { unless: 'slots', keys: ['Digit2'], touch: LISTED }),
    cheer: press('Cheer', { unless: 'slots', keys: ['Digit3'], touch: LISTED }),
    yes: press('Nod', { unless: 'slots', keys: ['Digit4'], touch: LISTED }),
    no: press('Shake your head', { unless: 'slots', keys: ['Digit5'], touch: LISTED }),
    clap: press('Clap', { unless: 'slots', keys: ['Digit6'], touch: LISTED }),
  }),
  ...group('Lists', ['inventory', 'menu'], {
    confirm: press('Choose', { keys: ['Enter'], pad: [PAD.south], touch: 'Tap' }),
    dismiss: press('Back', {
      in: ['inventory', 'menu', 'chat', 'transfer'],
      keys: ['Escape'],
      pad: [PAD.east],
      touch: 'Close',
    }),
    up: press('Up', { keys: ['ArrowUp'], pad: [PAD.up], touch: 'Scroll', stick: left }),
    down: press('Down', { keys: ['ArrowDown'], pad: [PAD.down], touch: 'Scroll', stick: left }),
    toLeft: press('Left', { keys: ['ArrowLeft'], pad: [PAD.left], stick: left }),
    toRight: press('Right', { keys: ['ArrowRight'], pad: [PAD.right], stick: left }),
    previousTab: press('Previous group', { keys: ['PageUp'], pad: [PAD.leftBumper], touch: 'Tap its name' }),
    nextTab: press('Next group', { keys: ['PageDown'], pad: [PAD.rightBumper], touch: 'Tap its name' }),
  }),
}

export type ActionId = keyof typeof list
export const actions: Readonly<Record<ActionId, Action>> = list
export const actionIds = Object.keys(list) as ActionId[]

export const isAction = (name: string): name is ActionId => Object.hasOwn(list, name)

/** Whether it means something here, in this realm. */
export function works(id: ActionId, context: Context, can: (ability: Ability) => boolean) {
  const { in: where, needs } = actions[id]
  return where.includes(context) && (!needs || can(needs))
}

/** Whether there is any use for it in this realm, or in most others. */
export function useful(id: ActionId, can: (ability: Ability) => boolean) {
  const { needs } = actions[id]
  return !needs || common.includes(needs) || can(needs)
}

/** For what it gives up its keys and buttons. */
export const givesWay = (id: ActionId) => [actions[id].unless ?? []].flat() as readonly Ability[]

/** Whether there can be a moment when one press would have to choose between these two. */
export function meet(a: ActionId, b: ActionId) {
  const [p, q] = [actions[a], actions[b]]
  const never = (p.needs && givesWay(b).includes(p.needs)) || (q.needs && givesWay(a).includes(q.needs))
  return a !== b && !never && p.in.some(context => q.in.includes(context))
}
