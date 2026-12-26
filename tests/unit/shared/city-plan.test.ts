/**
 * The page draws streets, their lamps and the traffic lights by itself, while the traffic follows
 * crates/core/src/city.rs. What both of them know has to agree.
 */
import { describe, expect, it } from 'vitest'
import type { Thing } from '../../../web/src/game/types.ts'
import {
  AMBER,
  type CityPlan,
  CYCLE,
  GO,
  KERB,
  lampsOf,
  laneOf,
  lightShift,
  spanOf,
  streetAt,
} from '../../../web/src/shared/city-plan.ts'
import { core } from '../../helpers/core.ts'

const sizes = [
  [40, 12],
  [55.5, 13.25],
  [62, 14],
  [75, 18],
  [90, 20],
]

/** A city as the core understands it, and what it says about it. */
function city(blocks: number, block: number, road: number) {
  const realm = core.clean_realm(JSON.stringify({ city: { blocks, block, road } }))
  return { realm, city: JSON.parse(realm).city as CityPlan, plan: JSON.parse(core.city_plan(realm)) }
}

describe('the page and the traffic agree', () => {
  it.each([1, 2, 7])('where the streets of a city with %i blocks run', blocks => {
    for (const [block, road] of sizes) {
      const { city: c, plan } = city(blocks, block, road)
      expect(plan.streets).toHaveLength(blocks + 1)
      plan.streets.forEach((at: number, i: number) => {
        expect(streetAt(c, i)).toBeCloseTo(at, 2)
      })
      expect(spanOf(c)).toBeCloseTo(plan.span, 2)
      expect(laneOf(c)).toBeCloseTo(plan.lane, 2)
      expect(KERB).toBeCloseTo(plan.kerb, 5)
    }
  })

  it('when the traffic lights change', () => {
    const { plan } = city(3, 62, 14)
    expect([CYCLE, GO, AMBER]).toEqual([plan.cycle, plan.go, plan.amber])
    for (let i = 0; i <= 3; i++)
      for (let j = 0; j <= 3; j++)
        for (let dir = 0; dir < 4; dir++)
          for (let seconds = 0.05; seconds < CYCLE * 2; seconds += 0.5) {
            // The same sum as in the shader of town.ts. What its lamps really show is up to town.test.ts.
            const t = (seconds + lightShift(i, j, dir)) % CYCLE
            const shown = t < GO ? 0 : t < GO + AMBER ? 1 : 2
            expect(shown, `crossing ${i}, ${j}, direction ${dir}, at ${seconds}`).toBe(
              core.city_light(i, j, dir, seconds),
            )
          }
  })

  it.each(sizes)('where the lamps stand that light up the streets (blocks of %f metres)', (block, road) => {
    const { realm, city: c } = city(1, block, road)
    const things: Thing[] = JSON.parse(new core.Client(realm).city())
    const lamps = things.filter(t => t.kind === 'lamp').map(t => [t.pos[0], t.pos[2]])
    // The paint is the same on all four sides, and to the left and right of their middle.
    const { row, along } = lampsOf(c)
    const both = (v: number) => [v, -v]
    const lit = along.flatMap(both).flatMap(a =>
      both(row).flatMap(r => [
        [a, r],
        [r, a],
      ]),
    )
    const places = (list: number[][]) => new Set(list.map(p => p.map(v => Math.round(v * 10)).join()))
    expect(lamps.length).toBeGreaterThanOrEqual(8)
    expect(places(lamps)).toEqual(places(lit))
  })
})
