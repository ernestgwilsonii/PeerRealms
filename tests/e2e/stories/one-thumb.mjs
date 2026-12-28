/**
 * Somebody has only one hand free, so one finger does everything: it walks, turns, looks around, builds, drives and goes
 * through a PeerGate. First in the right lower corner, because most people are right-handed, then in the left one.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'
import { fits } from '../layout.mjs'
import { apart } from '../player.mjs'

/** The only one there is. */
const THUMB = 1

export default async function oneThumb({ check, join, picture }) {
  const una = await join('Una', 'realm:practice-one-thumb', phone(390, 844))
  check('a phone enters the practice ground', await una.arrives('Practice Ground'))
  const { page } = una
  const fingers = await Fingers.of(una)
  await fingers.hold(390, 844, { top: 47, bottom: 34 })
  const tap = what => fingers.tap(what, THUMB)
  const place = async () => (await una.look()).place
  const view = () => page.evaluate(() => [peerrealms.controls.yaw, peerrealms.controls.pitch])
  const alone = () => page.evaluate(() => peerrealms.controls.auto)
  const sets = async what => {
    for (const next of ['#b-menu-touch', '#b-controls', `#settings >> text=${what}`, '#settings header button'])
      await tap(next)
    await tap('#resume')
  }
  /** Pushes the stick. Says how far that led, and how far the view turned meanwhile, in radians to the right. */
  const walks = async (right, forward, ms = 600) => {
    const [from, [before]] = [await place(), await view()]
    await fingers.push(THUMB, right, forward)
    await wait(ms)
    const [after] = await view()
    await fingers.lift(THUMB)
    await una.stands()
    return { far: apart(from, await place()), turned: before - after }
  }
  /** Drags over the game, above the stick and beside the buttons. Says how far the view turned to the right, and up. */
  const looks = async (dx, dy) => {
    const side = await page.evaluate(() => peerrealms.controls.layout.side)
    const before = await view()
    await fingers.put(THUMB, [side === 'left' ? 320 : 70, 420])
    await fingers.drag(THUMB, dx, dy)
    await fingers.lift(THUMB)
    const after = await view()
    return [before[0] - after[0], after[1] - before[1]]
  }

  await sets('One thumb')
  check('the page explains how it goes', await una.hears('Your thumb walks at the bottom'))
  const covered = await page.evaluate(() => {
    const words = document.getElementById('hint').getBoundingClientRect()
    return [...document.querySelectorAll('#pads button')]
      .filter(b => b.checkVisibility())
      .filter(b => {
        const r = b.getBoundingClientRect()
        return r.left < words.right && words.left < r.right && r.top < words.bottom && words.top < r.bottom
      })
      .map(b => b.textContent)
  })
  check('and no button lies on these words', !covered.length, covered)
  await picture(una, 'one-thumb')

  for (const side of ['right', 'left']) {
    if (side === 'left') await sets('Swap sides')
    const name = `in the ${side} corner`
    const far = await page.evaluate(left => {
      const places = Object.entries(peerrealms.controls.layout.places)
      const beside = places.filter(([, { x, w }]) => (left ? x > innerWidth / 2 : x + w < innerWidth / 2))
      return beside.map(([slot]) => slot).filter(slot => !['menu', 'map'].includes(slot))
    }, side === 'left')
    check(`${name}: everything is on that side`, !far.length, far)

    await una.respawns(Math.PI)
    const ahead = await walks(0, 1)
    check(`${name}: straight ahead the view stays`, ahead.far > 2 && !ahead.turned, ahead)
    const [right, left] = [await walks(0.7, 0.7), await walks(-0.7, 0.7)]
    check(`${name}: the view turns with the way`, right.turned > 0.3 && left.turned < -0.3, [right, left])
    const aside = await walks(1, 0)
    check(`${name}: to the side it does not`, aside.far > 2 && !aside.turned, aside)
    const [turned, up] = await looks(-60, -40)
    check(`${name}: above the stick the thumb looks around`, turned < -0.3 && up > 0.2, [turned, up])
    const own = await walks(0.7, 0.7, 300)
    await wait(1300)
    const again = await walks(0.7, 0.7)
    check(`${name}: right after that the view is left alone`, !own.turned && again.turned > 0.3, [own, again])
    await tap('#recenter')
    check(`${name}: Center looks straight ahead`, Math.abs((await view())[1] + 0.1) < 0.01, await view())

    await una.respawns(Math.PI)
    await tap('#auto')
    const walking = [await una.pace(30), (await looks(-60, 0))[0], await una.pace(30)]
    const on = walking[0] > 4 && walking[1] < -0.3 && walking[2] > 4
    check(`${name}: Walk on walks while the thumb looks`, on && (await una.says('auto', 'Stop')), walking)
    await tap('#auto')
    await una.stands()
    check(`${name}: Stop ends that`, (await una.pace(30)) < 0.05 && (await una.says('auto', 'Walk on')))
  }

  // Walking on ends with everything that gives the thumb something else to do.
  const ends = async (why, what) => {
    await una.respawns(Math.PI)
    await tap('#auto')
    const on = (await una.pace(20)) > 4
    await what()
    await una.stands()
    check(`walking on ends with ${why}`, on && !(await alone()) && (await una.pace(30)) < 0.05)
  }
  await ends('the stick', () => walks(0, -1, 300))
  await ends('the menu', async () => {
    await tap('#b-menu-touch')
    await tap('#resume')
  })
  await ends('another app', () => page.evaluate(() => dispatchEvent(new Event('blur'))))
  await ends('the phone on its side', async () => {
    await fingers.hold(844, 390, { left: 59, bottom: 21 })
    check('sideways there is room for two thumbs', !(await page.locator('#auto').isVisible()))
    await fingers.hold(390, 844, { top: 47, bottom: 34 })
  })
  await fits(check, fingers, 'with one thumb')

  await tap('#more')
  await tap('#sheet >> text=Build')
  check('one thumb builds', await una.says('main', 'Place'))
  await fits(check, fingers, 'with one thumb, building')
  const things = async () => (await una.look()).things
  await una.respawns(Math.PI)
  const before = await things()
  await tap('#main')
  check('it places a piece', await una.sees(n => peerrealms.session.objects.things.size === n + 1, before))
  await tap('#second')
  check('and removes it again', await una.sees(n => peerrealms.session.objects.things.size === n, before))
  await tap('#more')
  await tap('#sheet >> text=Stop building')

  await fingers.walk(9, 3.2, 0.5, THUMB)
  await una.faces(9, 0)
  await una.says('use', 'Enter driver seat')
  await tap('#auto')
  await tap('#use')
  check(
    'it gets into a car, and that ends walking on',
    (await una.sees(() => peerrealms.session.driving)) && !(await alone()),
  )
  await fits(check, fingers, 'with one thumb, driving')
  const speed = () => page.evaluate(() => peerrealms.session.driving.speed)
  await fingers.push(THUMB, 0, 1)
  await wait(900)
  const fast = await speed()
  await fingers.push(THUMB, 0, -1)
  const stops = await una.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 5000)
  await fingers.lift(THUMB)
  check('the stick is Go and Brake as well', fast > 3 && stops, fast)
  await tap('#exit')
  check('it gets out', await una.sees(() => !peerrealms.session.driving))
  await una.stands()

  await una.respawns()
  await fingers.walk(0, -6, 0.5, THUMB)
  await una.faces(0, -12)
  await tap('#auto')
  check('it walks on through a PeerGate', await una.arrives('The Other Side'))
  check('and stands there', !(await alone()) && (await una.pace(30)) < 0.05)
}
