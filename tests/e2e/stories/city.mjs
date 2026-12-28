/** Two people in a city with traffic, on the central server. */
import { setTimeout as wait } from 'node:timers/promises'
import { apart } from '../player.mjs'
import { shareCity } from '../together.mjs'

/** Steps in front of a passing car, waits for it to stop, and takes the wheel. */
async function stopCar(player) {
  await player.page.evaluate(() => {
    globalThis.aim = setInterval(() => {
      const { objects, position } = peerrealms.session
      const traffic = [...objects.cars].filter(([id]) => id.startsWith('traffic')).map(([, car]) => car.group.position)
      const [near] = traffic.sort((a, b) => a.distanceTo(position) - b.distanceTo(position))
      if (near) peerrealms.controls.yaw = Math.atan2(position.x - near.x, position.z - near.z)
    }, 50)
  })
  const { keyboard } = player.page
  await keyboard.down('KeyW')
  await keyboard.down('ShiftLeft')
  let driving = false
  for (let i = 0; i < 120 && !driving; i++) {
    if (await player.page.evaluate(() => peerrealms.session.client.car_near())) await keyboard.press('KeyE')
    await wait(500)
    driving = (await player.seat()) === 0
  }
  await keyboard.up('KeyW')
  await keyboard.up('ShiftLeft')
  await player.page.evaluate(() => clearInterval(globalThis.aim))
  return driving
}

export default async function city({ check, join, picture }) {
  const cal = await join('Cal', 'realm:city')
  const cat = await join('Cat', 'realm:city')
  check('two players enter Midtown', (await cal.arrives('Midtown')) && (await cat.arrives('Midtown')))
  await wait(3000)
  await shareCity(check, cal, cat)
  check('people walk about', (await cal.page.evaluate(() => peerrealms.session.town.walkers.length)) > 0)
  check('you can stop a car and take it', await stopCar(cal))
  const drives = async key => {
    const { place: start } = await cal.look()
    await cal.hold([key], 1500)
    await wait(400)
    return apart(start, (await cal.look()).place)
  }
  // When it stopped, the next car may have come up right behind it. In front there was only you.
  const back = await drives('KeyS')
  check('and drive it away', back > 2 || (await drives('KeyW')) > 2, back)
  await picture(cat, 'city')
}
