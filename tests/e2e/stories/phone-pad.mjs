/**
 * An Xbox controller is paired with a phone, and the start page helps with that. While somebody plays with it nothing
 * lies on the picture, and a touch brings the buttons back. That it can be in one hand is in left-half and right-half.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { phone } from '../fingers.mjs'
import { oneFinger } from '../one-hand.mjs'
import { A, Pad, RT, X } from '../pad.mjs'

const REALM = 'realm:practice-phone-pad'

/** Runs in the page: how many buttons and fields lie on the picture. */
const onGlass = () =>
  [...document.querySelectorAll('#hud :is(button, input)')].filter(e => e.checkVisibility({ visibilityProperty: true }))
    .length

export default async function phonePad({ site, check, join, picture }) {
  const kit = await join('Kit', '', phone(390, 844))
  const { page } = kit
  const fingers = await oneFinger(kit)
  /** Without what the page has ready, but does not show. */
  const question = words =>
    kit.sees(
      words =>
        [...document.querySelectorAll('#hand *')].some(e => e.checkVisibility() && e.textContent.includes(words)),
      words,
      3000,
    )
  const half = () => page.evaluate(() => peerrealms.controls.preferences.half)

  await kit.sees(() => document.querySelector('#hand fieldset'))
  await fingers.tap('#hand label:has(span:text-is("Controller"))')
  check('the start page says how to pair a controller', await question('hold its small Pair button for 3 seconds'))
  check(
    'and never claims that there is none',
    await question('Turn the controller on, then press any of its buttons twice.'),
  )
  await picture(kit, 'phone-pad-start')
  let pad = await Pad.plug(kit)
  await pad.press(A)
  check('it notices the first button', await question('Connected: Xbox controller.'))
  await pad.choose('#hand fieldset:visible input[value=left]')
  check('and the controller answers in which hand it is', (await half()) === 'left')
  await pad.choose('#hand fieldset:visible input[value=both]')
  check('or that it is in both', (await half()) === 'both')

  await kit.goes(site, REALM)
  await page.reload()
  check('they enter the practice ground', await kit.arrives('Practice Ground'))
  // Not every browser here can keep a screen on, so we only look at whether it is asked to.
  await page.evaluate(() => {
    globalThis.asked = 0
    const request = async () => {
      globalThis.asked++
      return { released: false, release: async () => {} }
    }
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } })
  })
  pad = await Pad.plug(kit)
  const usual = await page.evaluate(onGlass)
  check('nobody has touched it yet, so there are buttons on the glass', usual > 2, usual)
  await kit.respawns(Math.PI)
  await pad.stick(0, 0, -1)
  const pace = await kit.pace()
  const left = await page.evaluate(onGlass)
  check('one push of the stick walks, and nothing lies on the picture any more', pace > 4 && !left, [pace, left])
  await pad.stick(0, 0, 0)
  check('the words are about the controller now', await kit.hears('Left stick to walk'))
  await picture(kit, 'phone-pad')
  check('and the phone stays awake', (await page.evaluate(() => globalThis.asked)) > 0)

  const view = () => page.evaluate(() => [peerrealms.controls.yaw, peerrealms.session.position.y])
  const [before] = await view()
  await fingers.tapAt([195, 260])
  check('a touch brings the buttons back', (await page.evaluate(onGlass)) === usual)
  const [after] = await view()
  check('and does nothing else', before === after, [before, after])
  await pad.press(A)
  check('A jumps, and they are gone again', await kit.sees(() => peerrealms.session.position.y > 1.3, undefined, 900))
  check('none is left', (await page.evaluate(onGlass)) === 0)
  await kit.stands()

  // Into a car, and then its battery is empty.
  await kit.respawns()
  for (let i = 0; i < 300 && (await kit.faces(9, 3)) > 0.8; i++) {
    await pad.stick(0, 0, -1)
    await wait(25)
  }
  await pad.stick(0, 0, 0)
  await kit.faces(9, 0)
  await kit.sees(() => peerrealms.play.interact.choice.current?.id.startsWith('sit:'))
  await pad.press(X)
  check('X gets into a car', await kit.sees(() => peerrealms.session.driving?.seat === 0))
  await pad.down(RT)
  check('and the right trigger drives', await kit.sees(() => peerrealms.session.driving.speed > 4))
  await pad.unplug()
  const gas = await page.evaluate(() => peerrealms.controls.told.z)
  check('without a battery there is no more gas', !gas, gas)
  check('and the buttons are on the glass again', (await page.evaluate(onGlass)) > 2)
  await kit.sees(() => Math.abs(peerrealms.session.driving.speed) < 1, undefined, 9000)
  await fingers.tap('#pads button:has-text("Get out")')
  check('so a finger gets out', await kit.sees(() => !peerrealms.session.driving))
}
