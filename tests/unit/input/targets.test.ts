import { beforeEach, describe, expect, it } from 'vitest'
import { Choice, ranked, type Target } from '../../../web/src/input/targets.ts'

/** Something to do that is so far aside of where you look, in radians, and so far away, in metres. */
const thing = (id: string, off: number, distance = 2, more: Partial<Target> = {}): Target => ({
  id,
  does: `Use ${id}`,
  name: id,
  off,
  distance,
  ...more,
})
const ids = (targets: readonly Target[]) => targets.map(target => target.id)

/** The same things in every order there is. */
function orders<T>(all: readonly T[]): T[][] {
  if (all.length < 2) return [[...all]]
  return all.flatMap((first, i) => orders(all.filter((_, j) => j !== i)).map(rest => [first, ...rest]))
}

describe('the order of things to do', () => {
  it('goes by where you look, then by how near it is, then by the name of the thing', () => {
    const all = [
      thing('b', 0.01, 1),
      thing('c', 0.01, 1),
      thing('a', 0.01, 3),
      thing('near but aside', 0.4, 0.5),
      thing('far aside', 1.5, 0.5),
    ]
    for (const mixed of orders(all)) expect(ids(ranked(mixed))).toEqual(ids(all))
  })

  it('does not count what nobody can see: a hair more to the side, or a hand farther away', () => {
    expect(ids(ranked([thing('far', 0.01, 3), thing('near', 0.03, 1)]))).toEqual(['near', 'far'])
    expect(ids(ranked([thing('b', 0, 2), thing('a', 0, 2.1)]))).toEqual(['a', 'b'])
  })

  it.each([0, 0.05, 0.3, 1.1, 2.9])('counts a clear difference, also beside %f radians', off => {
    expect(ids(ranked([thing('near', off + 0.09, 0.5), thing('ahead', off, 4)]))).toEqual(['ahead', 'near'])
    expect(ids(ranked([thing('a', off, 1.3), thing('b', off, 1)]))).toEqual(['b', 'a'])
  })

  it('starts with the driver when the seats of one car are all the same', () => {
    const seats = [3, 1, 0, 2].map(seat => thing(`sit:3:${seat}`, 0, 1.5))
    expect(ids(ranked(seats))).toEqual(['sit:3:0', 'sit:3:1', 'sit:3:2', 'sit:3:3'])
  })

  it('leaves the list alone that it was given', () => {
    const list = Object.freeze([thing('b', 1), thing('a', 0)])
    expect(ids(ranked(list))).toEqual(['a', 'b'])
    expect(ids(list)).toEqual(['b', 'a'])
  })
})

let choice: Choice
beforeEach(() => {
  choice = new Choice()
})
/** What the button means, after a look at what there is. */
const see = (...targets: Target[]) => {
  choice.update(targets)
  return choice.current?.id
}

describe('the button', () => {
  it('means nothing where there is nothing to do', () => {
    expect(see()).toBeUndefined()
    expect(choice.all).toEqual([])
    see(thing('door', 0))
    expect(see()).toBeUndefined()
    expect(choice.all).toEqual([])
  })

  it('means the best thing first, and the list has all of them', () => {
    expect(see(thing('chest', 0.6), thing('door', 0.1), thing('key', 0.3))).toBe('door')
    expect(ids(choice.all)).toEqual(['door', 'key', 'chest'])
  })

  it('stays with its thing while the hand shakes', () => {
    /** The door is straight ahead at 0, and the key a little to the right of it. */
    const look = (at: number) => see(thing('door', Math.abs(at), 2), thing('key', Math.abs(at - 0.1), 1))
    expect(look(-0.02)).toBe('door')
    for (const at of [0.1, 0, 0.09, 0.02, 0.1, 0.05, 0.1]) expect(look(at), `looking at ${at}`).toBe('door')
  })

  it.each([
    ['stays when another thing is only a little nearer to the middle', 0.4, 0.29, 'door'],
    ['changes when another thing is clearly nearer to the middle', 0.4, 0.27, 'key'],
  ])('%s', (_, door, key, now) => {
    expect(see(thing('door', 0.1), thing('key', 0.9))).toBe('door')
    expect(see(thing('door', door), thing('key', key))).toBe(now)
  })

  it('changes once when you turn slowly from one thing to another, and once on the way back', () => {
    const seen = ['']
    const look = (at: number) => {
      const now = see(thing('door', Math.abs(at)), thing('key', Math.abs(at - 0.6)))!
      if (now !== seen.at(-1)) seen.push(now)
    }
    // A hand that turns and shakes at the same time.
    const shake = (i: number) => 0.03 * (i % 2 ? 1 : -1)
    for (let i = 0; i <= 100; i++) look(i * 0.006 + shake(i))
    for (let i = 100; i >= 0; i--) look(i * 0.006 + shake(i))
    expect(seen).toEqual(['', 'door', 'key', 'door'])
  })

  it('goes on to the next thing as soon as its own is out of reach', () => {
    see(thing('door', 0), thing('key', 0.9))
    expect(see(thing('key', 0.9))).toBe('key')
    // The door is back, but you look at the key now.
    expect(see(thing('door', 0.9), thing('key', 0.85))).toBe('key')
  })

  it('knows the news about its thing', () => {
    see(thing('door', 0, 2, { does: 'Open door' }))
    see(thing('door', 0.05, 1.5, { does: 'Close door' }))
    expect(choice.current).toMatchObject({ id: 'door', does: 'Close door', distance: 1.5 })
  })

  it('says why something cannot be done, instead of offering what you do not look at', () => {
    const locked = thing('door', 0, 2, { not: 'Locked' })
    for (let i = 0; i < 2; i++) expect(see(locked, thing('key', 0.9))).toBe('door')
    expect(choice.current?.not).toBe('Locked')
  })

  it('leaves a thing that cannot be done any more when there is a better one that can', () => {
    see(thing('seat 1', 0.05), thing('seat 2', 0.1))
    expect(see(thing('seat 1', 0.1, 2, { not: 'Taken' }), thing('seat 2', 0))).toBe('seat 2')
    // Now that one is taken as well. Nothing is better any more, so nothing changes.
    const [one, two] = [thing('seat 1', 0, 2, { not: 'Taken' }), thing('seat 2', 0.1, 2, { not: 'Taken' })]
    expect(see(one, two)).toBe('seat 2')
  })
})

describe('a choice from the list', () => {
  const [door, key, chest] = [thing('door', 0), thing('key', 0.9), thing('chest', 1.4)]

  it('counts at once, and stays wherever you look', () => {
    see(door, key, chest)
    choice.pick('chest')
    expect(choice.current?.id).toBe('chest')
    for (let i = 0; i < 3; i++) expect(see(door, key, chest)).toBe('chest')
    expect(see(door, key, thing('chest', 3))).toBe('chest')
  })

  it('can be changed for another one', () => {
    see(door, key, chest)
    choice.pick('chest')
    choice.pick('key')
    expect(see(door, key, chest)).toBe('key')
  })

  it('stays when it cannot be done, and the button says why', () => {
    see(door, key)
    choice.pick('key')
    expect(see(door, thing('key', 0.9, 2, { not: 'Too heavy' }))).toBe('key')
    expect(choice.current?.not).toBe('Too heavy')
  })

  it('ends when it is out of reach, and does not come back by itself', () => {
    see(door, key)
    choice.pick('key')
    expect(see(door)).toBe('door')
    expect(see(door, key)).toBe('door')
  })

  it('of something that has just gone puts nothing else on the button', () => {
    see(door, key)
    choice.pick('chest')
    expect(choice.current?.id).toBe('door')
    expect(see(door, key)).toBe('door')
    // It is not remembered for later either.
    expect(see(door, key, chest)).toBe('door')
  })

  it('is forgotten in another realm, even if the same thing is there', () => {
    see(door, key)
    choice.pick('key')
    choice.clear()
    expect([choice.current, choice.all]).toEqual([undefined, []])
    expect(see(door, key)).toBe('door')
  })
})
