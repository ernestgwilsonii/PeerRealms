/** Somebody plays on a phone: the thumbs do what keys and the mouse do elsewhere, and no button covers another. */
import { setTimeout as wait } from 'node:timers/promises'
import { apart } from '../player.mjs'

/** Held upright, a small one and a large one, and held sideways. Newer ones keep some room at the edges free. */
const screens = [
  { width: 320, height: 568, free: {} },
  { width: 390, height: 844, free: { top: 47, bottom: 34 } },
  { width: 844, height: 390, free: { left: 47, right: 47, bottom: 21 } },
]

/** What lies on top of something else on the screen, or partly outside. */
function clashes() {
  const parts = ['actions', 'where', 'map', 'log', 'chat', 'use', 'jump', 'palette'].map(id => ({
    id,
    ...document.getElementById(id).getBoundingClientRect().toJSON(),
  }))
  const boxes = parts.filter(part => part.width)
  const meet = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
  const screen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
  return boxes.flatMap((a, i) => [
    ...(a.left < screen.left || a.top < screen.top || a.right > screen.right || a.bottom > screen.bottom
      ? [`${a.id} sticks out`]
      : []),
    ...boxes
      .slice(i + 1)
      .filter(b => meet(a, b))
      .map(b => `${a.id} and ${b.id}`),
  ])
}

export default async function phone({ check, join, picture }) {
  const { width, height } = screens[1]
  const pia = await join('Pia', 'realm:stunts', { viewport: { width, height }, isMobile: true, hasTouch: true })
  check('a phone enters the Stunt Yard', await pia.arrives('Stunt Yard'))
  const { page } = pia
  const fingers = await page.context().newCDPSession(page)
  const touch = (type, ...touchPoints) => fingers.send('Input.dispatchTouchEvent', { type, touchPoints })
  /** Puts a finger on a button and takes it away again, as slowly as people do. */
  const press = async button => {
    const { x, y, width, height } = await page.locator(button).boundingBox()
    await touch('touchStart', { x: x + width / 2, y: y + height / 2 })
    await wait(120)
    await touch('touchEnd')
  }
  const yaw = () => page.evaluate(() => peerrealms.controls.yaw)
  const left = { id: 0, x: 90, y: 600 }
  const right = { id: 1, x: 300, y: 500 }
  const forward = { ...left, y: left.y - 60 }

  const { place: start } = await pia.look()
  await touch('touchStart', left)
  await touch('touchMove', forward)
  await wait(1200)
  const { place: there } = await pia.look()
  check('the left thumb walks', apart(start, there) > 3, [start, there])
  const before = await yaw()
  await touch('touchStart', forward, right)
  await touch('touchMove', forward, { ...right, x: right.x - 100 })
  await wait(600)
  const [turned, { place: onwards }] = [(await yaw()) - before, await pia.look()]
  await touch('touchEnd')
  check('the right thumb looks around', turned > 0.4 && turned < 0.8, `${turned.toFixed(2)}`)
  check('while the left one goes on walking', apart(there, onwards) > 1.5, [there, onwards])

  await wait(500)
  const jumps = pia.sees(ground => peerrealms.session.position.y > ground + 0.6, (await pia.look()).place[1], 1500)
  await press('#jump')
  check('Jump jumps', await jumps)

  const distance = () =>
    page.evaluate(() => {
      const { controls, session } = peerrealms
      const car = [...session.objects.cars.values()][2].group.position
      controls.yaw = Math.atan2(session.position.x - car.x, session.position.z - car.z)
      return car.distanceTo(session.position)
    })
  await touch('touchStart', left)
  await touch('touchMove', forward)
  for (let i = 0; i < 100 && (await distance()) > 3; i++) await wait(50)
  await touch('touchEnd')
  const offered = text => pia.sees(text => document.getElementById('use').textContent === text, text)
  check('next to a car there is a button to drive it', await offered('Drive'))

  const fits = async when => {
    for (const { width, height, free } of screens) {
      await page.setViewportSize({ width, height })
      await fingers.send('Emulation.setSafeAreaInsetsOverride', { insets: free })
      await pia.say({ t: 'chat', text: `A line that is long enough for two rows, ${when}` })
      await wait(500)
      const found = await page.evaluate(clashes)
      check(`${when}, nothing covers anything on ${width} x ${height}`, !found.length, found)
    }
    await page.setViewportSize({ width, height })
  }
  await fits('on foot')
  await press('#b-build')
  await fits('building')
  await press('#b-build')

  await press('#use')
  check('it gets them behind the wheel', (await offered('Get out')) && (await pia.seat()) === 0)
  await fits('driving')
  await picture(pia, 'phone')
  const { place: parked } = await pia.look()
  await touch('touchStart', left)
  await touch('touchMove', forward)
  await wait(1500)
  await touch('touchEnd')
  const { place: driven } = await pia.look()
  check('the left thumb drives', apart(parked, driven) > 5, [parked, driven])
  await press('#use')
  check('and the button gets them out again', await pia.sees(() => !peerrealms.session.driving))
}
