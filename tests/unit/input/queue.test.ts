/** Out of a queue that does not move, and past somebody who waits for this car. */
import { describe, expect, it } from 'vitest'
import type { Moves } from '../../../web/src/input/settings.ts'
import { LANE, STEP } from '../../helpers/hand.ts'
import { city } from '../../helpers/ride.ts'
import { bump, car, follows, goes, hand, LEFT, leave, north, RIGHT, right, sees } from '../../helpers/street.ts'

const { abs, max } = Math

describe('somebody who drives and cannot go on either', () => {
  const ways = (['arrows', 'tap', 'stick'] as const).flatMap(moves => [[moves, -1] as const, [moves, 1] as const])
  /** They wait in the first of these cars. The car stands before it by now. */
  function waits(moves: Moves, at: { x?: number; z: number }, [other, ...more]: ReturnType<typeof car>[]) {
    const c = hand(city({ x: RIGHT, heading: 0, ...at }, { more: [other, ...more] }), moves)
    c.game.drives(other.id)
    c.alone.cruise.go()
    c.wait(4)
    return c
  }

  /** The car is in the other lane, and they come nose to nose with it there. */
  function faced(moves: Moves, more: object[] = [], { x = LEFT, z = 6, gap = 1.3, lane = LEFT } = {}) {
    const c = hand(city({ x, z, heading: 0 }, { more }), moves)
    const comes = follows(c, gap, lane)
    c.alone.cruise.go()
    return { c, comes }
  }
  /** Empty cars in its own lane, one behind the other, and the first of them so far to the south. */
  const row = (first: number, many: number, x = RIGHT) =>
    Array.from({ length: many }, (_, i) => car({ x, z: first + 6 * i }))

  it.each(ways)('is no reason to stay in a queue behind an empty car: %s, side %d', (moves, side) => {
    for (const gap of [6, 8, 12]) {
      const c = waits(moves, { z: 14 }, [car(), car({ z: -gap })])
      c.aside(side)
      expect(bump(c, 12)).toBeLessThan(0.6)
      expect([gap, right(c)]).toEqual([gap, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeLessThan(-gap - 6)
    }
  })

  it.each(ways)('may wait for others who wait, or for nothing: %s, side %d', (moves, side) => {
    for (const more of [[6, 11.5, 17], []]) {
      const others = more.map(back => car({ z: -back }))
      const c = waits(moves, { z: 14 }, [car(), ...others])
      // In the last one of a long queue there is nobody.
      c.game.drives('car0', ...others.slice(0, -1).map(({ id }) => id))
      expect([c.alone.cruise.stuck, c.alone.offers]).toEqual([false, false])
      // That is longer than any red light. And at no time does the page have to say that there is no way past them.
      let without = 0
      c.wait(18, () => (without += +(c.alone.cruise.stuck && !c.alone.offers)))
      expect([without, c.alone.cruise.stuck, c.alone.offers]).toEqual([0, true, true])
      c.aside(side)
      expect(bump(c, 12)).toBeLessThan(0.6)
      expect([more.length, right(c)]).toEqual([more.length, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeLessThan(-22)
    }
  })

  it.each(ways)('may be waiting for this car, in the other lane beside something: %s, side %d', (moves, side) => {
    for (const x of [LEFT, 37.2]) {
      const c = waits(moves, { x, z: 10 }, [car({ x: LEFT, turned: 180 }), car({ z: 2 })])
      expect([x, c.alone.cruise.halts, c.alone.offers]).toEqual([x, true, true])
      c.aside(side)
      // Between the two of them it is narrow, so it may take a few goes.
      expect(bump(c, 20)).toBeLessThan(0.6)
      expect([x, right(c)]).toEqual([x, expect.closeTo(LANE, 0)])
      expect(c.game.ride.z).toBeLessThan(-6)
    }
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'may be just where the way past something leads, and then there is room in a moment: %s',
    moves => {
      const c = waits(moves, { z: 14 }, [car({ x: LEFT, z: 1, turned: 180 }), car({ x: 39.4 })])
      c.aside(-1)
      c.wait(4)
      // It does not go round the far side of them either.
      expect([c.alone.shut, c.alone.lane.round]).toEqual([undefined, { side: -1, line: expect.closeTo(-0.9, 0) }])
      expect([c.alone.lane.yields > 0, c.game.ride.z > 5]).toEqual([true, true])
      c.game.remove('car1')
      expect(bump(c, 12)).toBeLessThan(0.6)
      expect([right(c), c.game.ride.z < -10]).toEqual([expect.closeTo(LANE, 0), true])
    },
  )

  it.each([
    // The car stays on the way past them that it has found at first, and has to go back only once more.
    [1.2, 6, 1],
    // Here it has to get in between the two. Each time it goes farther back, until it is straight.
    [0, 2, 2],
  ])('may be right beside others, and no longer be in the way once the car has gone back: %d, %d', (by, z, times) => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const others = row(z - 12, 3, RIGHT - by)
      const c = waits(moves, { x: LEFT, z: 10 }, [car({ x: LEFT, z: 0.1, turned: 180 }), ...others])
      c.aside(1)
      let [last, most] = [c.game.ride.speed, 0]
      const { often } = goes(c, 20, () => {
        const { speed } = c.game.ride
        most = max(most, abs(last - speed))
        last = speed
      })
      expect([moves, most < 0.6, c.game.ride.z < z - 17, often]).toEqual([moves, true, true, times])
      // It has not gone round to the other side of them through the oncoming lane.
      expect(right(c)).toBeCloseTo(LANE, 0)
    }
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'is no reason to stay in the other lane when its own is free: %s',
    moves => {
      for (const x of [LEFT, 37.2]) {
        // The car comes to stand right before the other one, and there it has to find out.
        const c = waits(moves, { x, z: 6 }, [car({ x: LEFT, turned: 180 })])
        expect(bump(c, 12)).toBeLessThan(0.6)
        expect([x, right(c)]).toEqual([x, expect.closeTo(LANE, 0)])
        expect(c.game.ride.z).toBeLessThan(-6)
      }
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'comes after the car as soon as that drives back, but one short go gets it into its own lane: %s',
    moves => {
      for (const [x, z, gap] of [
        [LEFT, 6, 1.3],
        [37.2, 6, 1.3],
        [LEFT, 6, 2.28],
        // Right behind the middle of a crossing it does not drive back over all of that either.
        [LEFT, -40, 1.3],
        [LEFT, -44, 1.3],
      ]) {
        const { c, comes } = faced(moves, [], { x, z, gap })
        const { often, far } = goes(c, 7, comes)
        expect([x, z, gap, often < 2, far < 2.5]).toEqual([x, z, gap, true, true])
        expect([z, right(c), c.game.ride.z < z - 12]).toEqual([z, expect.closeTo(LANE, 0), true])
      }
    },
  )

  it.each(ways)('does not keep it there either when somebody says a side meanwhile: %s, side %d', (moves, side) => {
    // On the left there is hardly any room in the second of these streets.
    for (const more of [[], row(-8, 6, 32.4)]) {
      const { c, comes } = faced(moves, more)
      for (let i = 0; i < 180 && !c.alone.cruise.backs; i++) c.wait(STEP, comes)
      c.wait(0.3, comes)
      c.aside(side)
      c.wait(14, comes)
      expect([more.length, right(c), c.game.ride.z < -6]).toEqual([more.length, expect.closeTo(LANE, 0), true])
    }
  })

  /** Beside a row of cars somebody has said that side, and now the car drives straight back onto the way past them. */
  const homes = (moves: Moves, more: object[] = row(3, 5)) => {
    const { c, comes } = faced(moves, more)
    c.wait(1, comes)
    c.aside(1)
    for (let i = 0; i < 300 && (c.alone.aside || !c.alone.makes); i++) c.wait(STEP, comes)
    c.wait(0.3, comes)
    expect([c.alone.makes, c.alone.aside]).toEqual([true, 0])
    return { c, comes }
  }

  it.each(['arrows', 'tap', 'stick'] as const)('is passed at once by whoever says the other side then: %s', moves => {
    const { c, comes } = homes(moves)
    c.aside(-1)
    const { often, far } = goes(c, 11, comes)
    // Its nose turns to that side soon, so it does not go back as far as onto that line.
    expect([often, far < 5.5]).toEqual([1, true])
    expect([right(c), c.game.ride.z < -4]).toEqual([expect.closeTo(LANE, 0), true])
  })

  it.each(['arrows', 'tap'] as const)(
    'is passed in the same way however often somebody says the same side: %s',
    moves => {
      const scene = (more: number[]) => {
        const { c, comes } = faced(moves, row(3, 5))
        c.wait(1, comes)
        // They come after the car during the press as well.
        const press = () => {
          if (moves === 'tap') return c.turn(0.3)
          c.edge('steerRight', true)
          c.wait(0.12, comes)
          c.edge('steerRight', false)
        }
        press()
        let [often, was] = [0, false]
        const each = () => {
          comes()
          const back = c.alone.cruise.keep < 0
          if (back && !was) often++
          was = back
        }
        for (const wait of more) {
          c.wait(wait, each)
          press()
        }
        const t = more.reduce((sum, wait) => sum + wait + (moves === 'tap' ? 0 : 0.12), 0)
        c.wait(14 - t, each)
        return [often, c.game.ride.z]
      }
      const [often, z] = scene([])
      expect([often, z < -4]).toEqual([2, true])
      // While its nose goes to the side, on its way ahead after that, as it drives straight back, and past them.
      for (const more of [[0.6], [1.8], [2.3], [4], [6], [8.5], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]])
        expect([more, ...scene(more)]).toEqual([more, often, expect.closeTo(z, -1)])
    },
  )

  it('may just be driving when somebody pushes the stick to the same side once more', () => {
    const { c, comes } = held('stick', 99, 99)
    c.wait(1, comes)
    c.pushed(-0.7, 0.5)
    c.wait(9, comes)
    expect([right(c), c.game.ride.z < -8]).toEqual([expect.closeTo(LANE, 0), true])
  })

  it.each(['arrows', 'tap'] as const)(
    'may be gone while the car still drives straight back. Whoever says a side then means the next crossing: %s',
    moves => {
      const { c, comes } = homes(moves)
      c.wait(1.1, comes)
      leave(c)
      c.wait(STEP)
      c.aside(-1)
      c.wait(0.3)
      expect([c.alone.makes, c.alone.guide.turning?.side]).toEqual([true, -1])
    },
  )

  it.each(['arrows', 'tap'] as const)(
    'does not make the car forget the corner that somebody has asked for, when it drives straight back: %s',
    moves => {
      for (const corner of [-1, 1]) {
        const { c, comes } = faced(moves, row(3, 5), { z: 9, gap: 4.5 })
        c.wait(0.3, comes)
        c.aside(corner)
        expect(c.alone.guide.turning?.side).toBe(corner)
        c.wait(1.5, comes)
        c.aside(1)
        for (let i = 0; i < 300 && (c.alone.aside || !c.alone.makes); i++) c.wait(STEP, comes)
        expect([corner, c.alone.makes, c.alone.aside, c.alone.guide.turning?.side]).toEqual([corner, true, 0, corner])
        c.wait(16, comes)
        expect([corner, (c.game.ride.x - 38) * corner > 12]).toEqual([corner, true])
      }
    },
  )

  it('may be in the way to a place that somebody has tapped after Back. The car gets there without trembling', () => {
    for (const backs of [0.1, 0.8, 2])
      for (const later of [0.3, 1, 2]) {
        const { c, comes } = faced('tap', row(3, 5))
        c.wait(1, comes)
        c.aside(1)
        c.wait(backs, comes)
        c.alone.back()
        c.wait(later, comes)
        c.tap(38, -30)
        expect([backs, later, goes(c, 16, comes).often < 6]).toEqual([backs, later, true])
        expect([backs, later, c.alone.guide.goal, c.game.ride.z < -20]).toEqual([backs, later, undefined, true])
      }
  })

  it('comes after the car all the same when a thumb only touches the stick while that drives straight back', () => {
    const { c, comes } = homes('stick')
    c.wait(0.2, comes)
    c.push(-0.3, 0)
    c.wait(0.5, comes)
    c.push(0, 0)
    // It still gets past them on the side that somebody has said.
    expect([c.alone.makes, c.alone.lane.round?.side]).toEqual([true, 1])
    c.wait(10, comes)
    expect([right(c), c.game.ride.z < -4]).toEqual([expect.closeTo(LANE, 0), true])
  })

  it('is no reason to drive back any more for whoever turns round then, or after a list', () => {
    const { c, comes } = homes('arrows')
    c.round()
    expect(c.alone.makes).toBe(false)
    c.wait(12, comes)
    expect(c.game.ride.z).toBeGreaterThan(30)
    const other = homes('arrows').c
    other.alone.halt()
    expect(other.alone.makes).toBe(false)
  })

  it.each([
    // Its own lane is not free behind it either, so it gets in before those.
    ['in its own lane', row(11, 5)],
    ['behind it', [car({ x: LEFT, z: 15.3 })]],
  ])('comes after the car, and there is no room to go far back: something is %s', (_, more) => {
    for (const moves of ['arrows', 'tap', 'stick'] as const) {
      const { c, comes } = faced(moves, more)
      const { often, far } = goes(c, 6, comes)
      expect([moves, often, far]).toEqual([moves, 1, expect.closeTo(2.4, 0)])
      expect([right(c), c.game.ride.z < -4]).toEqual([expect.closeTo(LANE, 0), true])
    }
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'comes after the car, which gets into its own free lane before it is at the kerb on the other side: %s',
    moves => {
      const c = hand(city({ x: LEFT - 0.8, z: 6, heading: -0.21 }), moves)
      const comes = follows(c)
      c.alone.cruise.go()
      let left = 0
      const { often } = goes(c, 6, () => {
        comes()
        left = Math.min(left, c.game.ride.x - 38)
      })
      expect([often, left > -3.8, right(c), c.game.ride.z < -4]).toEqual([1, true, expect.closeTo(LANE, 0), true])
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'comes after the car beside a row of others, and one press to that side gets it past them: %s',
    moves => {
      for (const first of [3, 5]) {
        const { c, comes } = faced(moves, row(first, 5))
        c.wait(3, comes)
        expect(c.alone.offers).toBe(true)
        c.aside(1)
        let left = 9
        // With its nose to that side each time it would get no farther than they do, and off the street in the end.
        const { often } = goes(c, 17, () => {
          comes()
          left = Math.min(left, right(c))
        })
        expect([first, often, left]).toEqual([first, 2, expect.closeTo(-LANE, 0)])
        expect([right(c), c.game.ride.z < -4]).toEqual([expect.closeTo(LANE, 0), true])
      }
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'may come nearer to the middle of the street. Then the car has to get farther away from that to go past them: %s',
    moves => {
      for (const x of [35.2, LEFT]) {
        const { c, comes } = faced(moves, row(1, 3), { x, lane: 36.4 })
        c.wait(1, comes)
        c.aside(1)
        expect([x, goes(c, 20, comes).often]).toEqual([x, 2])
        expect([x, right(c), c.game.ride.z < -6]).toEqual([x, expect.closeTo(LANE, 0), true])
      }
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'comes after the car, which has to get behind the whole row before it can go to the far side of that: %s',
    moves => {
      const { c, comes } = faced(moves, row(6, 4, 39.18), { x: 36.8 })
      c.wait(2, comes)
      c.aside(1)
      expect(goes(c, 32, comes).often).toBeLessThan(4)
      expect([right(c), c.game.ride.z < -6]).toEqual([expect.closeTo(LANE, 0), true])
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'leaves it to whoever drives whether the car goes on after that: %s',
    moves => {
      // The last of them is right before the car would go on by itself.
      for (const at of [0, 2, 3.9]) {
        for (const [says, keep] of [
          ['roll', 0],
          ['back', -2],
        ] as const) {
          const { c, comes } = homes(moves)
          c.wait(at, comes)
          expect([at, c.alone.makes, c.alone.cruise.keep]).toEqual([at, true, -2])
          c.alone[says]()
          const { z } = c.game.ride
          c.wait(4, comes)
          expect([at, says, c.alone.cruise.keep]).toEqual([at, says, keep])
          expect([at, says, c.game.ride.z > z - 0.1]).toEqual([at, says, true])
        }
      }
    },
  )

  /** They stand nose to nose in its own lane. Beside the car there is an empty one, and somebody sits in one behind it. */
  function held(moves: Moves, beside: number, behind: number) {
    const last = { ...car({ z: 10 + 1.95 + behind + 2.35 }), id: 'last' }
    const c = hand(north([car({ x: LEFT, z: 10 - beside }), last], { z: 10 }), moves)
    c.game.drives('last')
    const comes = follows(c, 1.3, RIGHT)
    c.alone.cruise.go()
    c.wait(1.5, comes)
    c.aside(-1)
    return { c, comes }
  }

  it.each(['arrows', 'tap', 'stick'] as const)(
    'comes after the car in its own lane, and others stand behind it, some way off. It still goes straight back: %s',
    moves => {
      for (const behind of [6, 8]) {
        const { c, comes } = held(moves, 3, behind)
        expect(goes(c, 17, comes).often).toBeLessThan(4)
        expect([behind, right(c), c.game.ride.z < -8]).toEqual([behind, expect.closeTo(LANE, 0), true])
      }
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'comes after the car, and others stand so near behind it that it cannot get past: it stays off the kerb: %s',
    moves => {
      for (const beside of [1, 3])
        for (const behind of [2.3, 3.2]) {
          const { c, comes } = held(moves, beside, behind)
          let [most, far] = [0, 0]
          let last = c.game.ride.speed
          c.wait(30, () => {
            comes()
            const { speed } = c.game.ride
            most = max(most, abs(speed - last))
            last = speed
            far = max(far, c.game.ride.x - RIGHT)
          })
          expect([beside, behind, most < 0.6, far < 2]).toEqual([beside, behind, true, true])
          // It does not wait for those behind it there either, but says what one can do.
          expect([beside, behind, c.alone.lane.yields, c.alone.offers]).toEqual([beside, behind, 0, true])
        }
    },
  )

  it('may come up from behind just then, and it goes on from there', () => {
    const { c, comes } = homes('arrows')
    c.wait(2.5, comes)
    expect(c.alone.makes).toBe(true)
    const nose = c.game.ride.z + 1.95 + 1
    sees(c, now => ({
      ...now,
      far(from, way, most, stays) {
        const free = now.far(from, way, most, stays)
        return way.z > 0 && !stays ? Math.min(free, max(0, (nose - from.z) / way.z)) : free
      },
    }))
    let back = 0
    const each = () => {
      comes()
      back = max(back, c.game.ride.z + 1.95)
    }
    expect(bump(c, 12, each)).toBeLessThan(0.6)
    // Nobody is there in the simulation, so it would feel no touch.
    expect(back).toBeLessThan(nose)
    expect([right(c), c.game.ride.z < -6]).toEqual([expect.closeTo(LANE, 0), true])
  })

  it('leads to a way that is too narrow farther on, and after a few goes the car stands there', () => {
    const { c, comes } = faced('arrows', [...row(-20, 8), car({ x: 37.9, z: -13 })])
    c.wait(3, comes)
    c.aside(1)
    c.wait(38, comes)
    expect([goes(c, 8, comes).often, c.alone.offers]).toEqual([0, true])
    // Whoever says the same side once more gets as many goes again.
    c.aside(1)
    expect(goes(c, 8, comes).often).toBeGreaterThan(2)
    c.aside(-1)
    c.wait(14, comes)
    expect(c.game.ride.z).toBeLessThan(-20)
  })

  it.each([
    [10, 4],
    [12, 6],
  ])('may come up right before the corner that somebody has asked for: %d metres before it', (before, gap) => {
    for (const moves of ['arrows', 'tap'] as const) {
      for (const side of [-1, 1]) {
        const { c, comes } = faced(moves, [], { z: -38 + before, gap })
        c.wait(0.05, comes)
        c.aside(side)
        c.wait(13, comes)
        const { x, z } = c.game.ride
        expect([moves, side, (x - 38) * side > 12, z]).toEqual([moves, side, true, expect.closeTo(-38, -1)])
      }
    }
  })

  it.each(['arrows', 'tap', 'stick'] as const)(
    'is somebody to wait for in the other lane as well, when they have only just stopped there: %s',
    moves => {
      const { game, alone } = waits(moves, { x: LEFT, z: 9 }, [car({ x: LEFT }), car({ z: 2 })])
      expect([alone.cruise.waits > 0, alone.cruise.halts, alone.offers]).toEqual([true, false, false])
      expect(game.ride.speed).toBeCloseTo(0, 1)
    },
  )

  it.each(['arrows', 'tap', 'stick'] as const)(
    'stands close behind the car as it turns round in a queue, and then it has to get past them: %s',
    moves => {
      for (const [behind, stood] of [
        // Here the car comes round beside them, and gets past along the kerb. So it must not turn into its own lane before that.
        [0.5, 24],
        // And here they are between the car and its own lane. It must not drive at them as soon as there is room before it.
        [1, 4],
      ]) {
        const last = car({ z: 9.9 + behind })
        const c = hand(north([car(), last], { z: 5.6 }), moves)
        c.game.drives('car0', last.id)
        c.alone.cruise.go()
        c.wait(stood)
        c.round()
        expect(bump(c, 13)).toBeLessThan(0.6)
        expect([behind, right(c), c.alone.lane.over]).toEqual([behind, expect.closeTo(LANE, 0), false])
        expect(c.game.ride.z).toBeGreaterThan(25)
      }
    },
  )

  it('does not go away from behind the car either while it drives back', () => {
    const c = hand(north([car({ z: 20 })], { z: 12 }), 'arrows')
    c.game.drives('car20')
    c.alone.back()
    c.wait(4)
    expect([c.game.ride.z, c.alone.cruise.halts]).toEqual([expect.closeTo(14.5, 0), true])
  })
})
