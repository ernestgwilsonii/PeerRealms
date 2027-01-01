/** What the browser tests find in the page, on top of what every page has. */
import type { Inside } from '../../web/src/main.ts'
import type { Armoury } from '../../web/src/practice/armoury.ts'

declare global {
  var peerrealms: Inside
  /** The tests put these there themselves: what keeps a player going, and the scenes they have left behind. */
  var aim: ReturnType<typeof setInterval>
  var left: WeakRef<object>[]
  /** The session before this one. */
  var old: Inside['session']
  var count: { presses: number; drags: number }
  /** Every kind of message that the Host was sent, in order. */
  var sent: string[]
  /** What the simulation was told, step by step. */
  var steps: { x: number; z: number; buttons: number }[]
  /** A gamepad that the test plays. */
  var pad: { id: string; index: number; connected: boolean; mapping: string; axes: number[]; buttons: object[] }
  /** The realm with weapons, and the hands of whoever plays in this window. */
  var realm: Armoury
  var hands: ReturnType<Armoury['player']>
}
