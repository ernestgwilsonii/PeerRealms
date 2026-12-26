/** What the browser tests find in the page, on top of what every page has. */
import type { Inside } from '../../web/src/main.ts'

declare global {
  var peerrealms: Inside
  /** The tests put these there themselves: what keeps a player going, and the scenes they have left behind. */
  var aim: ReturnType<typeof setInterval>
  var left: WeakRef<object>[]
}
