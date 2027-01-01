/**
 * One thumb drives through a city with traffic: out of the place where the car stands, and round the block. With the
 * stick as far as the first street, with arrows round the next corner, and round the last one with nothing but taps.
 * What four different thumbs make of whole rounds is in tests/unit/input/thumbs.test.ts.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { clamp, shorter } from '../../../web/src/input/axes.ts'
import { lock } from '../../../web/src/input/ride.ts'
import { wayThrough } from '../../helpers/way.ts'
import { getsIn, rides, stops, takesOver } from '../driving.mjs'
import { phone } from '../fingers.mjs'
import { OneArrows, OneStick, OneTap, onlyTaps, THUMB } from '../one-hand.mjs'

const { PI, abs, atan2, hypot, max, min, round, sign, sin } = Math

/** From the middle of the block to the middle of the lane round it, in metres. Everybody drives on the right. */
const LANE = 35.62
/**
 * From the car's place on to the street, west, and north. Then north and east, and at last east and south.
 * @type {[x: number, z: number][][]}
 */
const parts = [
  [
    [3.5, 27],
    [3.5, LANE],
    [-LANE, LANE],
    [-LANE, 0],
  ],
  [
    [-LANE, 8],
    [-LANE, -LANE],
    [0, -LANE],
  ],
  [
    [-8, -LANE],
    [LANE, -LANE],
    [LANE, 0],
  ],
]
/** From the middle of the lane to the kerb, with half a car, in metres. */
const KERB = 3.6

/** What the thumb does, for whoever wants the wheel turned this far. `left` is what is left to the corner. */
const thumbs = {
  stick: ({ fingers }, { wheel }) => fingers.push(THUMB, wheel * 0.8, 0),

  async arrows(hand, { wheel }) {
    const { pressed = 0, fingers } = hand
    if (pressed && wheel * pressed < 0.12) {
      hand.pressed = 0
      await fingers.lift(THUMB)
    } else if (!pressed && abs(wheel) > 0.3) {
      hand.pressed = sign(wheel)
      await fingers.put(THUMB, await fingers.middle(hand.button(wheel < 0 ? 'steerLeft' : 'steerRight')))
    }
  },

  /** One tap on the right half of the picture, somewhere before the crossing. */
  async tap(hand, { left }) {
    if (hand.tapped || left > 30) return
    hand.tapped = true
    const { width, height } = hand.page.viewportSize()
    await hand.fingers.tapAt([width * 0.8, height * 0.3])
  },
}

export default async function oneLap({ check, join, picture }) {
  const lea = await join('Lea', 'realm:city', phone(390, 844))
  check('somebody with one hand enters Midtown', await lea.arrives('Midtown'))
  const ways = onlyTaps ? [OneTap, OneTap, OneTap] : [OneStick, OneArrows, OneTap]
  const hands = ways.map(Way => new Way(lea))
  const [first] = hands
  await first.begins()
  check('and gets into the car', await getsIn(first, 3.5, 24.2))

  for (const [i, places] of parts.entries()) {
    const hand = hands[i]
    const { moves } = hand
    await takesOver(hand, first)
    const way = wayThrough(places, 5)
    const [cornerX, cornerZ] = places.at(-2)
    let [at, far, time, hit, shown] = [0, 0, 0, 0, false]
    const began = performance.now()
    await hand.does('go')
    while (at < way.length - 4 && time < 60) {
      const { x, z, heading, speed, ...last } = await rides(lea)
      hit = last.hit
      // The nearest point of the way, and how far it is beside the car.
      let off = Number.POSITIVE_INFINITY
      for (let k = at; k < min(way.length, at + 60); k++) {
        const d = hypot(way[k].x - x, way[k].y - z)
        if (d < off) [off, at] = [d, k]
      }
      far = max(far, off)
      const ahead = way[min(way.length - 1, at + round(2 * max(5, speed * 0.8)))]
      const [dx, dz] = [ahead.x - x, ahead.y - z]
      const err = clamp(shorter(atan2(-dx, -dz) - heading), -PI / 2, PI / 2)
      const wheel = clamp((-sin(err) * 2 * max(3, speed)) / (hypot(dx, dz) * lock(max(speed, 3))), -1, 1)
      await thumbs[moves](hand, { wheel, left: abs(cornerX - x) + abs(cornerZ - z) })
      if (at > way.length / 2 && !shown) {
        shown = true
        await picture(lea, `one-lap-${i}-${moves}`)
      }
      await wait(15)
      time = (performance.now() - began) / 1000
    }
    if (hand.fingers.down.size) await hand.fingers.lift(THUMB)
    const how = { time: +time.toFixed(1), far: +far.toFixed(1), hit: +hit.toFixed(2) }
    check(`${moves}: one thumb takes the car round the corner`, at >= way.length - 4, how)
    check('and never leaves the street', far < KERB, how)
    check('and stops it', await stops(hand))
  }
  await first.does('exit')
  check('they get out', await lea.sees(() => !peerrealms.session.driving))
}
