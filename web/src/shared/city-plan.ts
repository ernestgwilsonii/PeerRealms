/**
 * Where the streets of a city run and when its traffic lights change.
 * Traffic follows crates/core/src/city.rs, so what is drawn must agree with it.
 */

/** Blocks along each side, the side of a block, and the width of a street, in metres. */
export interface CityPlan {
  blocks: number
  block: number
  road: number
}

/** Pavement above the street. */
export const KERB = 0.15
/** Seconds for one round of the traffic lights: go, amber, everyone waits, then the other way. */
export const CYCLE = 22
export const GO = 8.5
export const AMBER = 1.5

/** From one street to the next. */
export const pitchOf = (c: CityPlan) => c.block + c.road
/** Side of the whole city, outer streets included. */
export const spanOf = (c: CityPlan) => c.blocks * pitchOf(c) + c.road
/** Where street number `i` runs. */
export const streetAt = (c: CityPlan, i: number) => (i - c.blocks / 2) * pitchOf(c)
/** Middle of a driving lane, from the middle of the street. */
export const laneOf = (c: CityPlan) => c.road * 0.17

/**
 * Street lamps, seen from the middle of a block: how far out the row on each of its four sides is, and how far
 * from the middle of a row they stand. Each distance is meant to both sides.
 */
export function lampsOf(c: CityPlan) {
  const lamps = Math.max(2, Math.round(c.block / 27))
  const gap = c.block / lamps
  const along: number[] = []
  for (let at = (c.block - gap) / 2; at > -1; at -= gap) along.push(Math.max(0, at))
  return { row: c.block / 2 - 0.75, along }
}

/** Seconds by which the lights at crossing `i`, `j` are ahead. Directions: 0 north, 1 east, 2 south, 3 west. */
export const lightShift = (i: number, j: number, dir: number) => (i + j) * 5 + ((dir % 2) * CYCLE) / 2
