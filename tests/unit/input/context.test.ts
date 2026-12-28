import { describe, expect, it } from 'vitest'
import type { Context } from '../../../web/src/input/actions.ts'
import { contextOf, onFoot, playing, type Situation } from '../../../web/src/input/context.ts'

/** You stand in a realm, and nothing else is going on. */
const standing: Situation = {
  away: false,
  inside: true,
  travelling: false,
  menu: false,
  typing: false,
  list: false,
  building: false,
}
const when = (...more: Partial<Situation>[]) => contextOf(Object.assign({}, standing, ...more))

/** Everything that can be going on. Each one lies on top of those after it. */
const layers: [what: string, now: Partial<Situation>, context: Context][] = [
  ['nobody looks at the page', { away: true }, 'inactive'],
  ['you are between two realms', { travelling: true }, 'transfer'],
  ['a window lies over the game', { menu: true }, 'menu'],
  ['the chat has the keyboard', { typing: true }, 'chat'],
  ['a list lies over the game', { list: true }, 'inventory'],
  ['you sit at the wheel', { seat: 0 }, 'driver'],
  ['you hold a piece to build', { building: true }, 'build'],
  ['you just stand there', {}, 'foot'],
]

describe('what counts at the moment', () => {
  it.each(layers)('knows that %s', (_, now, context) => {
    expect(when(now)).toBe(context)
  })

  it('is what lies on top, and what was beneath counts again when that is gone', () => {
    for (const [i, [what, , context]] of layers.entries())
      expect(when(...layers.slice(i).map(([, now]) => now)), what).toBe(context)
  })

  it.each([1, 2, 7])('lets only the first seat drive: on seat %i you are a passenger', seat => {
    expect(when({ seat })).toBe('passenger')
    expect(when({ seat, building: true })).toBe('passenger')
  })

  it('is the start page while you are in no realm, whatever is left of the last one', () => {
    expect(when({ inside: false })).toBe('menu')
    expect(when({ inside: false, typing: true, list: true, seat: 0, building: true })).toBe('menu')
  })

  it('is a journey already on the way to the first realm, with the start page still open', () => {
    expect(when({ inside: false, menu: true, travelling: true })).toBe('transfer')
  })
})

it('knows where you walk, and where you see the realm and act in it', () => {
  const all: Record<Context, [walks: boolean, plays: boolean]> = {
    foot: [true, true],
    build: [true, true],
    driver: [false, true],
    passenger: [false, true],
    inventory: [false, false],
    chat: [false, false],
    menu: [false, false],
    transfer: [false, false],
    inactive: [false, false],
  }
  for (const [context, expected] of Object.entries(all) as [Context, boolean[]][])
    expect([onFoot(context), playing(context)], context).toEqual(expected)
})
