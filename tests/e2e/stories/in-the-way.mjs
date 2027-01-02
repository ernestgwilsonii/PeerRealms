/**
 * Three things stand in the way of a car, in streets where nobody else drives: a car that somebody left there, a wall and
 * a box. The car stops before each of them by itself, and the page says how to go on. Then one push of the stick, one
 * press of an arrow or one tap is enough to get past, also when somebody sits in that other car by then and does not drive
 * on. Many more such places are in tests/unit/input/past.test.ts.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { getsIn, rides, stops, takesOver } from '../driving.mjs'
import { phone } from '../fingers.mjs'
import { Keys } from '../hands.mjs'
import { OneArrows, OneStick, OneTap, onlyTaps, THUMB } from '../one-hand.mjs'

const { abs } = Math

/** Where they stand, in the middle of a lane, which way the car comes, and on which side it is to get past them. */
const things = [
  { what: 'the car', at: [-62, 35.62], ahead: [-1, 0], side: -1 },
  { what: 'the wall', at: [-111.62, 2], ahead: [0, -1], side: -1 },
  { what: 'the box', at: [-111.62, -78], ahead: [0, -1], side: 1 },
]
const sides = { [-1]: 'left', 1: 'right' }

/** What the thumb does, once, for whoever wants to go to the left (-1) or to the right (1). */
const once = {
  async stick({ fingers }, side) {
    await fingers.push(THUMB, side * 0.8, 0)
    await wait(250)
    await fingers.lift(THUMB)
  },
  arrows: (hand, side) => hand.press(side < 0 ? 'steerLeft' : 'steerRight'),
  tap({ fingers, page }, side) {
    const { width, height } = page.viewportSize()
    return fingers.tapAt([width * (0.5 + side * 0.3), height * 0.3])
  },
}

/** Somebody else, at a computer, gets into the car that stands there, and stays in it. */
async function sitsThere(join) {
  const kai = await join('Kai', 'realm:practice-street')
  if (!(await kai.arrives('Practice Street'))) return false
  const keys = new Keys(kai)
  for (const [x, z] of [
    [-20, 30],
    [-38, 34],
  ])
    await keys.goes(x, z, 1.5)
  return getsIn(keys, -62, 32.82)
}

export default async function inTheWay({ check, join, picture }) {
  const lea = await join('Lea', 'realm:practice-street', phone(390, 844))
  check('somebody with one hand enters a street where nobody else drives', await lea.arrives('Practice Street'))
  const hands = (onlyTaps ? [OneArrows, OneArrows, OneTap] : [OneStick, OneArrows, OneTap]).map(Way => new Way(lea))
  const [first] = hands
  await first.begins()
  check('and gets into the car', await getsIn(first, 0, 24.2))

  for (const [i, { what, at, ahead, side }] of things.entries()) {
    const hand = hands[i]
    const { moves } = hand
    await takesOver(hand, first)
    /** How far they are past it, how far to the right of its middle, and the rest. */
    const now = async () => {
      const { x, z, speed, hit } = await rides(lea)
      const [dx, dz] = [x - at[0], z - at[1]]
      return { past: dx * ahead[0] + dz * ahead[1], right: dz * ahead[0] - dx * ahead[1], speed, hit: +hit.toFixed(2) }
    }

    await hand.does('go')
    // The wall is round the corner. They say so long before.
    if (i === 1) await once[moves](hand, 1)
    const waits = ([x, z]) => {
      const { driving, position } = peerrealms.session
      const far = Math.hypot(position.x - x, position.z - z)
      return Math.abs(driving.speed) < 0.1 && far > 3 && far < 14
    }
    const waiting = await lea.sees(waits, at, 20_000)
    const before = await now()
    check(`${moves}: the car stops before ${what} by itself`, waiting, before)
    check('and the page says how to go on', await lea.hears('Something is in the way'))
    await picture(lea, `in-the-way-${i}-${moves}`)
    if (i === 0) {
      check('somebody gets into it, and does not drive on', await sitsThere(join))
      await wait(500)
      const offers = await lea.page.evaluate(() => peerrealms.controls.alone.offers)
      check('the way past it is still the same then, and nobody has to wait for them', offers)
    }

    await once[moves](hand, side)
    let [far, last] = [0, before]
    for (const began = performance.now(); performance.now() < began + 15_000; await wait(20)) {
      last = await now()
      if (abs(last.past) < 1) far = last.right
      if (last.past > 6 && abs(last.right) < 0.7) break
    }
    check(`and gets past it on the ${sides[side]} then`, last.past > 6 && far * side > 1.5, { far, ...last })
    check('without touching anything', last.hit < 0.5, last)
    check('and back into its lane', abs(last.right) < 0.7, last)
    check('they stop', await stops(hand))
  }
  await hands[2].does('exit')
  check('they get out', await lea.sees(() => !peerrealms.session.driving))
}
