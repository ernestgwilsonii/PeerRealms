/** Somebody plays on a phone: walks at any speed, jumps, ducks, drives, changes seats, and goes through a PeerGate. */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'
import { cramped, fits } from '../layout.mjs'
import { apart } from '../player.mjs'

const [STICK, LOOK, THIRD, FOURTH] = [1, 2, 3, 4]

export default async function plays({ check, join, picture }) {
  const pia = await join('Pia', 'realm:practice-phone', phone(390, 844))
  check('a phone enters the practice ground', await pia.arrives('Practice Ground'))
  const { page } = pia
  const fingers = await Fingers.of(pia)
  await fingers.hold(390, 844, { top: 47, bottom: 34 })
  const { region } = await page.evaluate(() => peerrealms.controls.layout)
  const place = async () => (await pia.look()).place
  /** Looking away from the PeerGate: there is a lot of room. */
  const respawn = () => pia.respawns(Math.PI)

  // The stick begins under the thumb, wherever that comes down, and gives every speed.
  const corners = [
    [region.x + 4, region.y + 4],
    [region.x + region.w - 4, region.y + 4],
    [region.x + 4, region.y + region.h - 4],
    [region.x + region.w - 4, region.y + region.h - 4],
  ]
  const before = await place()
  for (const at of corners) {
    await fingers.put(STICK, at)
    await wait(150)
    await fingers.lift(STICK)
  }
  check('a thumb that comes down walks nowhere yet', apart(before, await place()) < 0.01)
  /** Metres in a second with the stick here, once it is under way. */
  const speed = async (x, y) => {
    await fingers.push(STICK, x, y)
    await wait(300)
    const metres = await pia.pace()
    await fingers.lift(STICK)
    await wait(150)
    return metres
  }
  await respawn()
  const speeds = []
  for (const push of [0.08, 0.3, 0.5, 0.7, 0.9]) {
    speeds.push(await speed(0, push))
    await respawn()
  }
  const told = speeds.map(v => v.toFixed(2)).join(', ')
  check(
    'the farther you push, the faster you walk',
    speeds[0] < 0.05 && speeds.every((v, i) => !i || v > speeds[i - 1]),
    told,
  )
  const [straight, aside] = [await speed(0, 0.9), await speed(0.9 * Math.SQRT1_2, 0.9 * Math.SQRT1_2)]
  check('and no faster at an angle', Math.abs(straight - aside) < 0.2, [straight, aside])
  check('at the rim you sprint', (await speed(0, 1)) > 7.5)
  await respawn()
  const { x: across, y: down } = { x: region.x + region.w / 2, y: region.y + region.h / 2 }
  const yaw = () => page.evaluate(() => peerrealms.controls.yaw)
  // Down is backwards, and that way must not lead through the PeerGate.
  for (const [edge, at, to, yaw] of [
    ['left', [17, down], [1, down], Math.PI],
    ['lower', [across, 844 - 17], [across, 844 - 1], 0],
  ]) {
    await pia.respawns(yaw)
    await fingers.put(STICK, at)
    await fingers.move(STICK, to)
    await wait(300)
    const metres = await pia.pace()
    await fingers.lift(STICK)
    check(`near the ${edge} edge of the glass the short way to it is the whole way`, metres > 7.5, metres)
  }
  await respawn()
  const [rests, turned] = [await place(), await yaw()]
  await fingers.put(STICK, [5, down])
  await fingers.move(STICK, [60, down])
  await fingers.put(LOOK, [300, down])
  await fingers.drag(LOOK, 60, 0)
  await fingers.lift(LOOK, STICK)
  const [stood, looks] = [apart(rests, await place()) < 0.02, Math.abs((await yaw()) - turned) > 0.2]
  check('a thumb at the very edge does nothing, and leaves the view to the other one', stood && looks, [stood, looks])

  // With one thumb on the stick, another finger presses buttons. For that the browser sends no clicks.
  await fingers.push(STICK, 0.6, 0)
  const jumps = page.evaluate(async () => {
    let count = 0
    let up = false
    for (const end = performance.now() + 2600; performance.now() < end; await new Promise(requestAnimationFrame)) {
      const now = peerrealms.session.position.y > 1.3
      if (now && !up) count++
      up = now
    }
    return count
  })
  const from = await place()
  await fingers.put(THIRD, await fingers.middle('#jump'))
  await wait(2000)
  await fingers.lift(THIRD)
  check('holding Jump jumps once', (await jumps) === 1, await jumps)
  check('and you go on walking meanwhile', apart(from, await place()) > 5)
  await fingers.push(STICK, 0, 0)
  const ahead = await yaw()
  const [x, y] = await fingers.middle('#jump')
  await fingers.put(THIRD, [x, y])
  await fingers.drag(THIRD, -80, -20)
  await fingers.lift(THIRD)
  check('dragging on from Jump looks around', (await yaw()) > ahead + 0.3)
  await fingers.tap('#more')
  check('the list of actions opens while you hold the stick', await page.locator('#sheet').isVisible())
  const small = await page.evaluate(cramped, '#sheet')
  check('all in it is big enough for a thumb, and not too near to the next', !small.length, small)
  const scrolled = () =>
    page.evaluate(() => Math.max(...[...document.querySelectorAll('#sheet *')].map(e => e.scrollTop)))
  await fingers.put(FOURTH, [195, 700])
  await fingers.drag(FOURTH, 0, -200)
  await fingers.lift(FOURTH)
  const way = await scrolled()
  check('another finger scrolls it, and chooses nothing', way > 100 && (await page.locator('#sheet').isVisible()), way)
  await fingers.tap('#sheet header button')
  await fingers.lift(STICK)
  await respawn()

  // A page that is zoomed in would hide a part of the game.
  const scale = () => page.evaluate(() => visualViewport.scale)
  await fingers.pinch([195, 420], 30, 150)
  check('two fingers on the game do not zoom the page', (await scale()) === 1, await scale())
  await fingers.tap('#more')
  await fingers.pinch([195, 500], 40, 80)
  const zoomed = await scale()
  check('in a list they do, for whoever needs bigger letters', zoomed > 1.3, zoomed)
  await page.keyboard.press('Escape')
  await wait(300)
  const seen = await page.evaluate(() => {
    const { left, right, top } = document.getElementById('zoomed').getBoundingClientRect()
    const { offsetLeft: x, offsetTop: y, width } = visualViewport
    return [left - x, right - x - width, top - y].every(off => Math.abs(off) < 1)
  })
  check('back in the game it says so, at the top of what you see', seen)
  await picture(pia, 'phone-zoomed')
  await fingers.pinch([195, 420], 150, 20)
  check('two fingers make it smaller again', (await scale()) === 1, await scale())
  await fingers.pinch([195, 420], 30, 150)
  check('and that is all that they do', (await scale()) === 1, await scale())
  await respawn()

  // Below the slab there is only room for somebody who ducks.
  await fingers.tap('#duck')
  check('Crouch does so, and then says how to get up again', await pia.says('duck', 'Stand'))
  await fingers.walk(-7, 0)
  await fingers.walk(-12, 0)
  const under = await place()
  check('you get below a low ceiling', Math.abs(under[0] + 12) < 1, under)
  await fingers.tap('#duck')
  check('but cannot stand up there, and are told so', await pia.hears('no room to stand up'))
  check('nor does the ceiling let you through', (await place())[1] < 1.2, await place())
  await picture(pia, 'phone-ceiling')
  await fingers.walk(-7, 0)
  check('beside it you stand again', await pia.says('duck', 'Crouch'))

  // In a car.
  await fingers.walk(9, 3.2, 0.9)
  await pia.faces(9, 0)
  check('next to a car the button says which seat you get', await pia.says('use', 'Enter driver seat'), await place())
  await fits(check, fingers, 'on foot')
  await fingers.tap('#use')
  await wait(600)
  check('and you sit in it', (await pia.seat()) === 0)
  await fits(check, fingers, 'driving')
  await page.keyboard.press('KeyZ')
  await fits(check, fingers, 'driving, with a keyboard')
  await picture(pia, 'phone')
  const car = () => page.evaluate(() => peerrealms.session.driving)
  const { heading } = await car()
  const parked = await place()
  await fingers.put(LOOK, await fingers.middle('#gas'))
  await wait(900)
  check('one thumb drives', apart(parked, await place()) > 3, [parked, await place()])
  await fingers.push(STICK, 1, 0)
  await wait(700)
  check('the other one steers, to the right', Math.sin((await car()).heading - heading) < -0.2)
  // How far they look to the left of where the car goes, because it goes on turning meanwhile.
  const toTheLeft = () =>
    page.evaluate(() => {
      const angle = peerrealms.controls.yaw - peerrealms.session.driving.heading
      return Math.atan2(Math.sin(angle), Math.cos(angle))
    })
  const angles = [await toTheLeft()]
  await fingers.drag(LOOK, -70, 0)
  angles.push(await toTheLeft())
  check('the driving thumb can look around', angles[1] > angles[0] + 0.3, angles)
  await fingers.lift(LOOK, STICK)
  await fingers.tap('#exit')
  check(
    'nobody gets out while it drives, and is told why',
    (await pia.hears('Brake first')) && (await pia.seat()) === 0,
  )
  await fingers.put(LOOK, await fingers.middle('#brake'))
  const stopped = await pia.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 5000)
  await wait(700)
  check('the brake stops it, and does not drive backwards', stopped && Math.abs((await car()).speed) < 0.1, await car())
  await fingers.lift(LOOK)
  await wait(100)
  await fingers.put(LOOK, await fingers.middle('#brake'))
  await wait(700)
  check('a second press does', (await car()).speed < -1, await car())
  await fingers.lift(LOOK)
  await fingers.put(LOOK, await fingers.middle('#handbrake'))
  await pia.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 5000)
  await fingers.lift(LOOK)

  await fingers.tap('#seat')
  await fingers.tap('#sheet >> text=Passenger seat')
  await wait(600)
  check('they can change seats', (await pia.seat()) === 1)
  const there = await place()
  await fingers.push(STICK, 1, 1)
  await wait(500)
  await fingers.lift(STICK)
  check('a passenger drives nothing', apart(there, await place()) < 0.1 && !(await page.locator('#gas').isVisible()))
  await fingers.tap('#exit')
  check('and get out', await pia.sees(() => !peerrealms.session.driving))
  await wait(400)
  const [, height] = await place()
  check('beside the car, on the ground', height < 1.2, height)

  // Walled in.
  await respawn()
  await fingers.walk(9.5, -9)
  await fingers.walk(13.1, -8)
  await pia.faces(16, -8)
  if (await pia.says('use', 'Enter driver seat')) {
    await fingers.tap('#use')
    await wait(600)
    await fingers.tap('#exit')
    check(
      'with walls on all sides nobody gets out',
      (await pia.hears('no room to get out')) && (await pia.seat()) === 0,
    )
    await fingers.put(LOOK, await fingers.middle('#gas'))
    await wait(1500)
    await fingers.lift(LOOK)
    await fingers.put(LOOK, await fingers.middle('#handbrake'))
    await pia.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 5000)
    await fingers.lift(LOOK)
    await fingers.tap('#exit')
    check('out in the open they do', await pia.sees(() => !peerrealms.session.driving), await place())
  } else check('the walled-in car can be reached', false, await place())

  // Building has its own buttons in the same places.
  await respawn()
  await fingers.tap('#more')
  await fingers.tap('#sheet >> text=Build')
  check('the list starts building', await pia.says('main', 'Place'))
  await fits(check, fingers, 'building')
  await page.keyboard.press('KeyZ')
  await fits(check, fingers, 'building, with a keyboard')
  await fingers.tap('#more')
  await fingers.tap('#sheet >> text=Stop building')

  // Through the PeerGate, without walking into it.
  await fingers.walk(0, -8.5, 0.5)
  await pia.faces(0, -12)
  check('at a PeerGate the button says where it leads', await pia.says('use', 'Travel through PeerGate'))
  check('and its name is in the middle', await pia.says('target', 'The Other Side'))
  await fingers.tap('#use')
  check('it takes you there', await pia.arrives('The Other Side'))
}
