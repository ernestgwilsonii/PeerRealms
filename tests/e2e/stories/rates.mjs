/**
 * The same thumbs, keys and sticks on screens with 30, 60 and 120 pictures a second. Nobody may be quicker, turn
 * farther, jump higher or shoot more often because their screen is better.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { arm } from '../armed.mjs'
import { Fingers, phone } from '../fingers.mjs'
import { Pad } from '../pad.mjs'

const [WALK, SPRINT] = [5, 9]
/** Three in a hundred: what the ground and the moments at which we look make of it. */
const about = (value, right) => Math.abs(value - right) < right * 0.03

/** Runs in the page: holds this button for so many steps of the simulation, and says what happened meanwhile. */
async function holds([id, steps]) {
  const { controls, session } = peerrealms
  const button = document.getElementById(id)
  const { x, y, width, height } = button.getBoundingClientRect()
  const touch = (type, buttons) =>
    button.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 77,
        pointerType: 'touch',
        clientX: x + width / 2,
        clientY: y + height / 2,
        buttons,
      }),
    )
  const ground = session.position.y
  const from = controls.told.step
  let [high, jumps, up] = [0, 0, false]
  touch('pointerdown', 1)
  while (controls.told.step < from + steps) {
    const over = session.position.y - ground
    high = Math.max(high, over)
    if (over > 0.5 && !up) jumps++
    up = over > (up ? 0.1 : 0.5)
    await new Promise(done => setTimeout(done, 2))
  }
  touch('pointerup', 0)
  return { high: +high.toFixed(2), jumps }
}

export default async function rates({ check, join }) {
  /** What the screen with 30 pictures a second gave. The others have to give the same. */
  const first = {}
  for (const rate of [30, 60, 120]) {
    const player = await join('Hertz', 'realm:practice-rates', { ...phone(390, 844), rate })
    const { page } = player
    const says = what => `${rate} pictures a second: ${what}`
    const same = (what, value, right = first[what] ?? value) => {
      first[what] ??= value
      check(says(what), about(value, right), +value.toFixed(2))
    }
    const fingers = await Fingers.of(player)
    if (!(await player.arrives('Practice Ground'))) return check(says('into the practice ground'), false)
    const drawn = await page.evaluate(async () => {
      const from = performance.now()
      for (let i = 0; i < 30; i++) await new Promise(requestAnimationFrame)
      return 30_000 / (performance.now() - from)
    })
    check(says('that is about what the page draws'), drawn > rate * 0.75 && drawn < rate * 1.1, drawn.toFixed(0))

    /** Does something until it is steady, and measures that for a second. */
    const steady = async (start, measure, stop) => {
      await player.respawns(Math.PI)
      await start()
      await wait(400)
      const found = await measure()
      await stop()
      return found
    }
    const keys = (codes, measure) =>
      steady(
        () => Promise.all(codes.map(code => page.keyboard.down(code))),
        measure,
        () => Promise.all(codes.map(code => page.keyboard.up(code))),
      )
    const speed = () => player.pace()
    /** Degrees a second. */
    const turning = () =>
      page.evaluate(async () => {
        const { controls } = peerrealms
        const from = { yaw: controls.yaw, step: controls.told.step }
        while (controls.told.step < from.step + 60) await new Promise(requestAnimationFrame)
        return (Math.abs(controls.yaw - from.yaw) * 180 * 60) / Math.PI / (controls.told.step - from.step)
      })
    const stick = (far, measure) =>
      steady(
        () => fingers.push(1, 0, far),
        measure,
        () => fingers.lift(1),
      )

    same('walking', await keys(['KeyW'], speed), WALK)
    same('walking at an angle', await keys(['KeyW', 'KeyD'], speed), WALK)
    same('sprinting', await keys(['KeyW', 'ShiftLeft'], speed), SPRINT)
    same('the stick half way', await stick(0.5, speed))
    same('the stick at its rim', await stick(1, speed), SPRINT)
    same('turning with an arrow key', await keys(['ArrowRight'], turning))

    /** However many parts the browser tells about it in, the same way must turn the view as far. */
    const alike = async (what, moves, back = async () => {}) => {
      const found = []
      for (const parts of [1, 10, 40]) {
        await back()
        await wait(120)
        const before = await page.evaluate(() => peerrealms.controls.yaw)
        await moves(parts)
        await wait(120)
        const after = await page.evaluate(() => peerrealms.controls.yaw)
        found.push(+(((after - before) * 180) / Math.PI).toFixed(3))
      }
      first[what] ??= found[0]
      const all = found[0] !== 0 && found.every(degrees => degrees === first[what])
      check(says(`${what} turns as far, told at once or in ten or forty parts`), all, found)
    }
    await alike('a drag of 100 points', async parts => {
      await fingers.put(2, [330, 380])
      for (let i = 1; i <= parts; i++) await fingers.move(2, [330 - (100 * i) / parts, 380])
      await fingers.lift(2)
    })

    await player.respawns(Math.PI)
    const { high, jumps } = await page.evaluate(holds, ['jump', 150])
    check(says('one press is one jump'), jumps === 1, jumps)
    same('as high', high)

    await arm(player)
    await player.says('main', 'Fire')
    const shots = async (weapon, steps) => {
      for (let i = 0; i < 3 && (await page.evaluate(() => hands.weapon.id)) !== weapon; i++) await fingers.tap('#next')
      await wait(200)
      const before = await page.evaluate(() => hands.shots.length)
      await page.evaluate(holds, ['main', steps])
      await wait(200)
      return (await page.evaluate(() => hands.shots.length)) - before
    }
    const once = await shots('pistol', 60)
    check(says('one press is one shot of a pistol'), once === 1, once)
    // Ten a second. One more or less is the moment at which the thumb lifts.
    const many = await shots('rifle', 120)
    check(says('a rifle shoots as often'), Math.abs(many - 20) <= 1, many)

    const pad = await Pad.plug(player)
    for (const [name, far] of [
      ['the right stick of a gamepad', 1],
      ['the same stick half way', 0.5],
    ])
      same(
        name,
        await steady(
          () => pad.stick(1, far, 0),
          turning,
          () => pad.stick(1, 0, 0),
        ),
      )
    await page.mouse.click(195, 300)
    const has = await player.sees(() => peerrealms.controls.mouse.state === 'locked')
    check(says('a click gives the mouse to the game'), has)
    await alike(
      'a mouse that moves 300 points',
      parts => page.mouse.move(340, 300, { steps: parts }),
      () => page.mouse.move(40, 300),
    )
    // Three pages that draw as fast as they can would leave nothing for each other.
    await player.browser.close()
  }
}
