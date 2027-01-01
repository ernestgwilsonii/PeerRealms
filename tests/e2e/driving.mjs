/** What the stories have in common in which one thumb drives. */

/** Runs in the page: remembers how hard the car was stopped, in metres per second for each step of the simulation. */
const watch = () => {
  let [speed, step] = [0, 0]
  globalThis.hit = 0
  const look = () => {
    const now = peerrealms.controls.told.step
    const v = Math.abs(peerrealms.session.driving?.speed ?? 0)
    if (now > step) {
      globalThis.hit = Math.max(globalThis.hit, (speed - v) / (now - step))
      speed = v
      step = now
    }
    requestAnimationFrame(look)
  }
  look()
}

/** Goes to the driver's door of a car, which is at this place, and gets in. Says whether they sit at the wheel then. */
export async function getsIn(hand, x, z) {
  const { player, page } = hand
  await hand.goes(x, z, 0.6)
  await player.faces(x, z + 2.8)
  await player.sees(() => peerrealms.play.interact.choice.current?.id.startsWith('sit:'))
  await hand.does('interact')
  const sits = await player.sees(() => peerrealms.session.driving?.seat === 0)
  await page.evaluate(watch)
  return sits
}

/** Where the car is, which way it looks and how fast it is, and how hard it was ever stopped. Braking makes that 0.3. */
export const rides = ({ page }) =>
  page.evaluate(() => {
    const { driving, position } = peerrealms.session
    return { x: position.x, z: position.z, heading: driving.heading, speed: driving.speed, hit: globalThis.hit }
  })

/** From now on the same finger gets about in the way of this hand. */
export async function takesOver(hand, before) {
  const { moves, side, page } = hand
  hand.fingers = before.fingers
  await page.evaluate(one => peerrealms.controls.preferences.changeOne(one), { moves, hand: side })
  // The buttons are in other places then.
  await page.waitForTimeout(200)
}

/** Stops the car. Says whether it stands then. */
export async function stops(hand) {
  await hand.stopsWalking()
  return hand.player.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 3000)
}
