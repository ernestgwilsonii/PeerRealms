/** Which one of the contexts counts at the moment. Whatever lies on top has the last word. */
import type { Context } from './actions.ts'

export interface Situation {
  /** The page is hidden, or another window has taken over. */
  away: boolean
  /** In a realm at all. */
  inside: boolean
  /** Between two realms. */
  travelling: boolean
  /** The start page or a window lies over the game. */
  menu: boolean
  /** The chat has the keyboard. */
  typing: boolean
  /** A list lies over the game. */
  list: boolean
  /** Your seat, when you are in a car. The driver's is 0. */
  seat?: number
  building: boolean
}

export function contextOf(s: Situation): Context {
  if (s.away) return 'inactive'
  if (s.travelling) return 'transfer'
  if (s.menu || !s.inside) return 'menu'
  if (s.typing) return 'chat'
  if (s.list) return 'inventory'
  if (s.seat !== undefined) return s.seat ? 'passenger' : 'driver'
  return s.building ? 'build' : 'foot'
}

/** Whether you walk. Only then does a change of context leave you walking. */
export const onFoot = (context: Context) => context === 'foot' || context === 'build'
/** Whether there is anything to move, on foot or at the wheel. Whoever only rides along looks around instead. */
export const moving = (context: Context) => onFoot(context) || context === 'driver'
/** Whether you see the realm and act in it, with nothing on top. */
export const playing = (context: Context) => moving(context) || context === 'passenger'
