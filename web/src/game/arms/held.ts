/** What somebody has in their hands, as the host tells everybody. A `light` is a lamp that is on. */
export const all = ['nothing', 'pistol', 'rifle', 'bow', 'lamp', 'light', 'barrel'] as const
export type Held = (typeof all)[number]
/** What can be fired. */
export type Fires = 'pistol' | 'rifle' | 'bow'

export const fires = (what: Held): what is Fires => what === 'pistol' || what === 'rifle' || what === 'bow'
/** Anything else, from a newer host or a broken one, is nothing. */
export const heldFrom = (v: unknown): Held => all.find(what => what === v) ?? 'nothing'
