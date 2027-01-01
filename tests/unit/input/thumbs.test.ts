/**
 * Four thumbs drive round a block of the real city: see tests/helpers/thumbs.ts. The numbers in cruise.ts, lane.ts and
 * stride.ts come from such rounds.
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import { Alone } from '../../../web/src/input/alone.ts'
import { clamp, type Point, push as pushed, shorter } from '../../../web/src/input/axes.ts'
import { Drive } from '../../../web/src/input/drive.ts'
import { lock, type Ride, streetFor } from '../../../web/src/input/ride.ts'
import { city, type Driver } from '../../helpers/ride.ts'
import { dice, shaking, type Thumb, thumbs } from '../../helpers/thumbs.ts'
import { wayThrough } from '../../helpers/way.ts'

const { abs, atan2, hypot, max, min, round, sign, sin } = Math
const STEP = 1 / 60

/** The middle of the lane round a block, with a point every half metre, and whether it bends there. */
function wayRound(side: 'right' | 'left') {
  const [west, north, east, south] = side === 'right' ? [40.38, -35.62, 111.62, 35.62] : [116.38, -40.38, 35.62, 40.38]
  // North on the first side, round all corners, and as far as the start.
  const corners = [
    [west, 20],
    [west, north],
    [east, north],
    [east, south],
    [west, south],
    [west, 20],
  ] as const
  return wayThrough(corners, side === 'right' ? 5 : 8)
}

const games: Driver[] = []
afterEach(() => {
  for (const game of games.splice(0)) game.free()
})

/** Drives round. Says how much of the time the car was beside its lane, how far at most, and how hard it was stopped. */
function drives(who: Thumb, moves: 'stick' | 'arrows' | 'short presses', side: 'right' | 'left', helps: boolean) {
  const way = wayRound(side)
  const game = city({ x: way[0]!.x, z: way[0]!.y, heading: 0 })
  games.push(game)
  const [alone, pedals, shakes] = [new Alone(), new Drive(), shaking(who, dice(7))]
  const edge = (id: ActionId, down: boolean) => alone.edge({ id, down, device: 'touch', source: 'finger 1' })
  const seen: { wheel: number; heading: number; per: number }[] = []
  let [at, beside, far, bump, last, steps] = [0, 0, 0, 0, 0, 0]
  let thumb = { x: 0, y: 0 }
  // For arrows: the one that is pressed, the last one, and when the thumb can do the next thing.
  let [arrow, rested, next, free] = [0, 0, 0, 0]
  /** The street on which they have pressed already. */
  let said = ''

  /** The wheel that they want, as they see it: the way to a point of the lane a little ahead. */
  const wants = ({ x, z, heading, speed }: Ride) => {
    const slow = max(0, who.sees - 0.18) + max(0, who.moves - 0.09)
    const ahead = way[min(way.length - 1, at + round(2 * max(5 + 4 * slow, speed * (0.75 + 1.3 * slow))))]!
    const [dx, dz] = [ahead.x - x, ahead.y - z]
    const err = shorter(atan2(-dx, -dz) - heading)
    const per = (hypot(dx, dz) * lock(max(speed, 3))) / (2 * max(3, speed))
    // Who sees that the car stays in its lane by itself lets it.
    const fine = helps && abs(err) < 0.09 && hypot(way[at]!.x - x, way[at]!.y - z) < 1.2
    seen.push({ wheel: fine ? 0 : clamp(-sin(clamp(err, -1.4, 1.4)) / per, -1, 1), heading, per })
    return seen[max(0, seen.length - 1 - round(who.sees / STEP))]!
  }
  /** The thumb goes there, not at once and not straight, and it shakes. */
  const pushes = (wheel: number): Point => {
    const near = min(1, STEP / who.moves)
    thumb = { x: thumb.x + (wheel - thumb.x) * near, y: thumb.y + (who.arc * wheel - thumb.y) * near }
    const shake = shakes()
    return pushed(thumb.x + shake.x, thumb.y + shake.y)
  }
  /** The thumb presses an arrow. It needs its time for that, and cannot press for a shorter moment than it can. */
  const presses = (now: number, { wheel, heading, per }: (typeof seen)[number], ride: Ride) => {
    // They reckon with most of what the car has turned since then.
    const wish = wheel + (0.75 * shorter(ride.heading - heading)) / per
    const want = abs(wish) > 0.3 ? sign(wish) : 0
    const id = (way: number): ActionId => (way < 0 ? 'steerLeft' : 'steerRight')
    if (arrow && now >= free && want !== arrow && wish * arrow < 0.12) {
      edge(id(arrow), false)
      arrow = 0
      free = now + 0.03
    } else if (next && now >= free) {
      edge(id(next), true)
      arrow = rested = next
      next = 0
      free = now + who.least
    } else if (want && !arrow && !next && now >= free) {
      next = want
      free = now + (want === rested ? who.again : who.over)
    }
  }

  /** One press before each crossing, as short as this thumb can, and nothing else. */
  const signals = (now: number, ride: Ride) => {
    const street = streetFor(ride)
    const id = side === 'right' ? 'steerRight' : 'steerLeft'
    if (arrow && now >= free) {
      edge(id, false)
      arrow = 0
    } else if (street && street.next < 26 && street.next > 15 && street.id !== said) {
      edge(id, true)
      said = street.id
      arrow = 1
      free = now + who.least
    }
  }

  while (at < way.length - 4 && steps < 90 / STEP) {
    const { ride } = game
    const how = wants(ride)
    let push = { x: 0, y: 0 }
    if (moves === 'stick') push = pushes(how.wheel)
    else if (moves === 'arrows') presses(steps * STEP, how, ride)
    else signals(steps * STEP, ride)
    const hand = { push, brake: 0, handbrake: false, keeps: true }
    const p = alone.drive(hand, ride, { moves: moves === 'stick' ? 'stick' : 'arrows', helps })
    // They have pressed Go, and that is all that they do about its speed.
    if (!steps) alone.cruise.go()
    const { x, z, handbrake, boost } = pedals.step(p)
    game.step(x, z, +handbrake | (+boost << 1))
    const now = game.ride
    let off = Number.POSITIVE_INFINITY
    for (let i = at; i < min(way.length, at + 60); i++) {
      const d = hypot(way[i]!.x - now.x, way[i]!.y - now.z)
      if (d < off) [off, at] = [d, i]
    }
    beside += +(off > 2.2)
    far = max(far, off)
    bump = max(bump, last - now.speed)
    last = now.speed
    steps++
  }
  return { round: at >= way.length - 4, seconds: steps * STEP, beside: (100 * beside) / steps, far, bump }
}

describe.each(Object.entries(thumbs))('a %s thumb', (name, who) => {
  it.each(['stick', 'arrows'] as const)('drives round a block with the %s, and stays on the street', moves => {
    for (const side of ['right', 'left'] as const) {
      const lap = drives(who, moves, side, true)
      expect(lap.round).toBe(true)
      expect(lap.seconds).toBeLessThan(side === 'right' ? 40 : 45)
      // The kerb is 4.6 metres from the middle of the lane, and a wall would take all speed away in one step.
      expect(lap.beside).toBeLessThan(name === 'usual' ? 0.1 : 4)
      expect(lap.far).toBeLessThan(name === 'usual' ? 2.2 : 3.5)
      expect(lap.bump).toBeLessThan(1)
    }
  })
})

it.each(Object.entries(thumbs))('a %s thumb drives round a block with one short press for each corner', (_, who) => {
  for (const side of ['right', 'left'] as const) {
    const lap = drives(who, 'short presses', side, true)
    expect(lap.round).toBe(true)
    expect(lap.seconds).toBeLessThan(50)
    expect(lap.far).toBeLessThan(2.2)
    expect(lap.bump).toBeLessThan(1)
  }
})

it('stays on the street with a stick also where nobody holds the lane', () => {
  for (const who of [thumbs.usual, thumbs.slower, thumbs.trembling]) {
    const lap = drives(who, 'stick', 'right', false)
    expect(lap.round).toBe(true)
    expect(lap.beside).toBeLessThan(2)
  }
})
