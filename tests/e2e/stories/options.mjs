/**
 * Somebody with a phone goes through the settings and tries whether each of them does what it says: how the stick and
 * the buttons work, how the view turns, and what the screen shows.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'

const [STICK, LOOK] = [1, 2]

export default async function options({ check, join, picture }) {
  const noa = await join('Noa', 'realm:practice-options', phone(390, 844))
  check('a phone enters the practice ground', await noa.arrives('Practice Ground'))
  const { page } = noa
  const fingers = await Fingers.of(noa)
  await fingers.hold(390, 844, { top: 47, bottom: 34 })
  const view = () => page.evaluate(() => [peerrealms.controls.yaw, peerrealms.controls.pitch])
  const all = () => page.evaluate(() => JSON.stringify(peerrealms.controls.preferences.now))
  const usual = await all()
  const opens = async tab => {
    for (const next of ['#b-menu-touch', '#b-controls', `#settings nav button:text-is("${tab}")`])
      await fingers.tap(next)
  }
  const closes = async () => {
    for (const next of ['#settings header button', '#resume']) await fingers.tap(next)
  }
  /** Touches all of these in one part of the settings, one after the other, and goes back to the game. */
  const sets = async (tab, ...what) => {
    await opens(tab)
    for (const one of what) await fingers.tap(`#settings ${one}`)
    await closes()
  }
  /** How far the view turns, to the right and up, while a thumb is dragged like this. */
  const looks = async (dx, dy) => {
    const { lane } = await page.evaluate(() => peerrealms.controls.layout)
    const before = await view()
    await fingers.put(LOOK, [lane.x + lane.w / 2, lane.y + lane.h / 2])
    await fingers.drag(LOOK, dx, dy)
    await fingers.lift(LOOK)
    const after = await view()
    return [before[0] - after[0], after[1] - before[1]]
  }
  /** How fast a thumb goes that pushes forward from here, which is so far above the middle of the stick. */
  const pace = async above => {
    await noa.respawns(Math.PI)
    const [x, y] = await fingers.stick()
    await fingers.put(STICK, [x, y - above])
    await fingers.move(STICK, [x, y - above - 70])
    await noa.pace(20)
    const speed = await noa.pace(30)
    await fingers.lift(STICK)
    await noa.stands()
    return speed
  }

  // The stick.
  const [near, far] = [await pace(0), await pace(110)]
  check('as it comes, the stick is wherever a thumb comes down, and sprints at its rim', near > 8 && far > 8, [
    near,
    far,
  ])
  await sets('Touch', '>> text=stays in its place')
  const [on, beside] = [await pace(0), await pace(110)]
  check('or it stays in its place, and nothing walks beside it', on > 8 && beside < 0.05, [on, beside])
  await sets('Touch', '>> text=is wherever your thumb comes down', '>> text=Push the stick to its rim to sprint')
  const rim = await pace(0)
  check('without sprinting at the rim it only walks there', rim > 4.5 && rim < 5.5, rim)
  await noa.respawns(Math.PI)
  await fingers.push(STICK, 0, 1)
  await fingers.tap('#sprint')
  await wait(300)
  const sprints = await noa.pace(30)
  await fingers.lift(STICK)
  await noa.stands()
  await fingers.push(STICK, 0, 1)
  await noa.pace(20)
  const later = await noa.pace(30)
  await fingers.lift(STICK)
  await noa.stands()
  check('and a button sprints, until you stop', sprints > 8 && later < 5.5, [sprints, later])
  await picture(noa, 'options-sprint')

  // Ducking.
  const ducked = yes => noa.sees(yes => peerrealms.play.body.ducked === yes, yes, 1500)
  await fingers.tap('#duck')
  const stays = await ducked(true)
  await fingers.tap('#duck')
  check('as it comes, a tap on Crouch lasts until the next one', stays && (await ducked(false)))
  await sets('Touch', 'fieldset:has-text("Crouch") >> text=while your thumb is on it')
  await fingers.put(LOOK, await fingers.middle('#duck'))
  const down = await ducked(true)
  await wait(500)
  const still = await ducked(true)
  await fingers.lift(LOOK)
  check('or for as long as a thumb is on it', down && still && (await ducked(false)))

  // Looking around.
  const [right, up] = await looks(60, -40)
  await sets('Looking', '>> text=Up and down the other way round')
  const other = await looks(60, -40)
  const same = Math.abs(other[0] - right) < 0.01 && Math.abs(other[1] + up) < 0.01
  check('up and down can be the other way round', right > 0.3 && up > 0.2 && same, [right, up, ...other])
  await opens('Looking')
  const slider = page.locator('#settings .slide input').first()
  const box = await slider.boundingBox()
  await fingers.put(LOOK, [box.x + box.width * 0.2, box.y + box.height / 2])
  await fingers.drag(LOOK, box.width * 0.3, 0)
  await fingers.lift(LOOK)
  await closes()
  const { touch } = await page.evaluate(() => peerrealms.controls.preferences.now.feel)
  const [faster] = await looks(60, 0)
  const times = faster / right
  check('a slider makes looking faster', touch > 1.5 && Math.abs(times / touch - 1) < 0.02, [touch, times])

  // What the screen shows.
  /** From 0, which is glass, to 1. */
  const solid = () =>
    page.evaluate(() => {
      const { backgroundColor } = getComputedStyle(document.getElementById('jump'))
      return Number(/, ([\d.]+)\)/.exec(backgroundColor.replace(/^rgb\(.*/, ''))?.[1] ?? 1)
    })
  const before = await solid()
  await sets('Comfort', '>> text=Strong contrast', '>> text=Calm camera', '>> text=Show what the controls are doing')
  check('strong contrast makes the buttons more solid', (await solid()) > before, [before, await solid()])
  const debug = await page.locator('#debug pre').innerText()
  check('the page shows what the controls are doing', debug.split('\n').length > 5, debug.split('\n').slice(0, 4))
  await noa.respawns(Math.PI)
  await fingers.tap('#jump')
  check('and the buttons under it still work', await noa.sees(() => peerrealms.session.position.y > 1.2))
  await picture(noa, 'options-comfort')
  await fingers.walk(9, 3.2, 0.5, STICK)
  await noa.faces(9, 0)
  await noa.says('use', 'Enter driver seat')
  await fingers.tap('#use')
  await noa.sees(() => peerrealms.session.driving)
  /** Drives a curve to the left, where there is room. How far the car turned, and how far the view did. */
  const curve = async () => {
    const heading = () => page.evaluate(() => peerrealms.session.driving.heading)
    const [from, [was]] = [await heading(), await view()]
    await fingers.put(LOOK, await fingers.middle('#gas'))
    await fingers.push(STICK, -0.8, 0)
    await wait(1500)
    await fingers.lift(STICK, LOOK)
    const turned = (await heading()) - from
    await fingers.put(LOOK, await fingers.middle('#brake'))
    await noa.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 5000)
    await fingers.lift(LOOK)
    return [Math.atan2(Math.sin(turned), Math.cos(turned)), (await view())[0] - was].map(Math.abs)
  }
  const calm = await curve()
  check('the calm camera does not turn with a car', calm[0] > 0.3 && calm[1] < 0.001, calm)
  await sets('Comfort', '>> text=Calm camera')
  await wait(1300)
  const usually = await curve()
  check('the usual one does', usually[0] > 0.3 && usually[1] > 0.2, usually)
  await fingers.tap('#exit')
  await noa.sees(() => !peerrealms.session.driving)

  // It lasts, until somebody wants the usual again.
  const mine = await all()
  await page.reload()
  check('after loading the page again', await noa.arrives('Practice Ground'))
  check('everything is as they chose it', (await all()) === mine && mine !== usual)
  await opens('Comfort')
  await fingers.tap('#settings >> text=Reset everything')
  await fingers.tap('#dialog >> text=Cancel')
  check('"Reset everything" asks first, and Cancel changes nothing', (await all()) === mine)
  await fingers.tap('#settings >> text=Reset everything')
  await fingers.tap('#dialog button.main')
  await closes()
  check('then everything is as it was at first', (await all()) === usual)
}
