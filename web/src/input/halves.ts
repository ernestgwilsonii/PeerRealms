/**
 * What the buttons of a gamepad do when a single hand holds it. Both halves have the same places, so nobody has to
 * learn anything new for the other hand. What has no button here is done with the stick, or is in the list of all
 * actions.
 */
import { type ActionId, actions, type Context, PAD } from './actions.ts'
import type { Hand } from './settings.ts'

/** What your figure has in its hands. `full`: something that takes both arms. A tool without any use is `empty`. */
export const inHands = ['empty', 'weapon', 'tool', 'full'] as const
export type InHands = (typeof inHands)[number]

/** Where a finger already is comes first. The stick is the last, because pressing it takes the most strength. */
const places = ['trigger', 'bumper', 'south', 'west', 'east', 'north', 'small', 'stick'] as const
type Does = Partial<Record<(typeof places)[number], ActionId>>

/** The buttons in these places, the nearest first. On the left half the cross stands for the four round ones. */
export const reach: Record<Hand, readonly number[]> = {
  right: [PAD.rightTrigger, PAD.rightBumper, PAD.south, PAD.west, PAD.east, PAD.north, PAD.menu, PAD.rightStick],
  left: [PAD.leftTrigger, PAD.leftBumper, PAD.down, PAD.left, PAD.right, PAD.up, PAD.view, PAD.leftStick],
}

const always: Does = { north: 'more', small: 'menu' }
const plain: Does = {
  ...always,
  trigger: 'auto',
  bumper: 'look',
  south: 'jump',
  west: 'interact',
  east: 'duck',
  stick: 'auto',
}
const foot: Record<InHands, Does> = {
  empty: plain,
  weapon: { ...plain, trigger: 'fire', bumper: 'aim', east: 'nextWeapon' },
  tool: { ...plain, trigger: 'fire', east: 'nextWeapon' },
  full: { ...plain, trigger: 'drop' },
}
const elsewhere: Partial<Record<Context, Does>> = {
  build: { ...plain, trigger: 'place', west: 'remove', east: 'turnPiece' },
  driver: { ...always, trigger: 'go', bumper: 'brake', south: 'handbrake', west: 'exit', east: 'boost', stick: 'go' },
  passenger: { ...always, west: 'exit', east: 'seat' },
}
const back: Does = { trigger: 'confirm', bumper: 'dismiss', small: 'dismiss' }
/**
 * The cross goes through a list, as it always does. Whoever has the round buttons does that with the stick. Each half has a
 * button for the thumb with which to choose, because not everybody can press a trigger.
 */
const lists: Record<Hand, Does> = {
  right: { ...back, south: 'confirm', west: 'previousTab', east: 'dismiss', north: 'nextTab' },
  left: { ...back, south: 'down', west: 'toLeft', east: 'toRight', north: 'up', stick: 'confirm' },
}

/**
 * With what in your hands it means anything. With all else there, its button is free for something else. Hints name that
 * button before you have the first of these, or nobody would find out about it.
 */
export const needed: Partial<Record<ActionId, readonly [InHands, ...InHands[]]>> = {
  fire: ['weapon', 'tool'],
  aim: ['weapon'],
  reload: ['weapon'],
  nextWeapon: ['weapon', 'tool', 'empty'],
  drop: ['full'],
}

/**
 * What a button of this half is for, whatever the realm can do. Nothing, if it has no use there or is not on it. The
 * first one has it. Once the player has another button for that, it does what it does for empty hands on foot.
 */
export function onHalf(half: Hand, button: number, context: Context, hands: InHands): ActionId[] {
  const place = places[reach[half].indexOf(button)]
  if (!place) return []
  const does = context === 'foot' ? foot[hands] : (elsewhere[context] ?? lists[half])
  const spare = context === 'foot' || context === 'build' ? plain[place] : undefined
  // Of what is for lists, only the way back counts while somebody types or travels.
  return [...new Set([does[place], spare])].filter(
    id => id !== undefined && actions[id].in.includes(context),
  ) as ActionId[]
}

/** Whether this half has that button for it anyway, somewhere and with something in the hands. */
export const has = (half: Hand, button: number, id: ActionId) =>
  actions[id].in.some(context => inHands.some(hands => onHalf(half, button, context, hands).includes(id)))
