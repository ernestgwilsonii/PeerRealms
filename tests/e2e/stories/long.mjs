/**
 * A long evening on a phone: it is turned, lists and windows open and close, and one PeerGate follows another, more
 * than twenty times each. Nothing may pile up, and at the end one press still does one thing.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'
import { apart } from '../player.mjs'

const [STICK, LOOK] = [1, 2]
/** Parts of the settings, each with its own number of buttons. A round ends with the same one before and after. */
const PARTS = 5
const TIMES = 5 * PARTS
const JOURNEYS = 22

export default async function long({ check, join }) {
  const mia = await join('Mia', 'realm:practice-long', phone(390, 844))
  check('a phone enters the practice ground', await mia.arrives('Practice Ground'))
  const { page } = mia
  const fingers = await Fingers.of(mia)
  const { browser } = fingers
  const place = async () => (await mia.look()).place
  await browser.send('Performance.enable')
  /** What the page holds on to, once the browser has thrown away what nobody needs any more. */
  const holds = async () => {
    for (let i = 0; i < 3; i++) {
      await browser.send('HeapProfiler.collectGarbage')
      await wait(150)
    }
    const { metrics } = await browser.send('Performance.getMetrics')
    const now = Object.fromEntries(metrics.map(({ name, value }) => [name, value]))
    return { listeners: now.JSEventListeners, nodes: now.Nodes, megabytes: +(now.JSHeapUsedSize / 1e6).toFixed(1) }
  }

  const upright = () => fingers.hold(390, 844, { top: 47, bottom: 34 })
  const sideways = left => fingers.hold(844, 390, left ? { left: 47, bottom: 21 } : { right: 47, bottom: 21 })
  /** Turns the phone with a thumb on the stick, there and back, and opens everything once. */
  let wrong = []
  const evening = async i => {
    await fingers.push(STICK, 0, 0.6)
    await wait(80)
    await sideways(i % 2)
    const { x, z } = await page.evaluate(() => peerrealms.controls.told)
    if (x || z) wrong.push(`walks on after turn ${i}`)
    await fingers.lift(STICK)
    await fingers.tap('#more')
    if (!(await page.locator('#sheet').isVisible())) wrong.push(`no list in round ${i}`)
    await fingers.tap('#sheet header button')
    await upright()
    await fingers.tap('#b-menu-touch')
    await page.tap('#b-controls')
    await page
      .locator('#settings nav button')
      .nth(i % PARTS)
      .tap()
    await page.tap('#settings header button')
    await page.tap('#resume')
    await wait(50)
    if (!(await page.evaluate(() => peerrealms.controls.enabled))) wrong.push(`no way back in round ${i}`)
  }
  await upright()
  // Away from the PeerGate: every round takes them a little farther.
  await mia.respawns(Math.PI)
  for (let i = 0; i < PARTS; i++) await evening(i)
  const before = await holds()
  for (let i = 0; i < TIMES; i++) await evening(i)
  const after = await holds()
  check(`turning the phone ${2 * TIMES} times leaves no thumb behind`, !wrong.length, wrong)
  check('no more listeners than before', after.listeners <= before.listeners + 2, [before, after])
  check('nor elements', after.nodes <= before.nodes + 40, [before.nodes, after.nodes])
  check('nor memory', after.megabytes < before.megabytes + 4, [before.megabytes, after.megabytes])

  // From one PeerGate to the next, always with the stick held.
  wrong = []
  await mia.respawns(0)
  const travels = async i => {
    const from = await page.evaluate(() => peerrealms.session.realm.name)
    const to = from === 'Practice Ground' ? 'The Other Side' : 'Practice Ground'
    await mia.faces(0, from === 'Practice Ground' ? -12 : -10)
    await fingers.push(STICK, 0, 0)
    await fingers.push(STICK, 0, 1)
    if (!(await mia.arrives(to))) throw new Error(`journey ${i} did not lead to ${to}`)
    const there = await place()
    await wait(120)
    if (apart(there, await place()) > 0.05) wrong.push(`walks on in ${to}, journey ${i}`)
    await fingers.lift(STICK)
  }
  for (let i = 0; i < 4; i++) await travels(i)
  const first = await holds()
  for (let i = 0; i < JOURNEYS; i++) await travels(i)
  const last = await holds()
  check(`${JOURNEYS} journeys, and nobody walks on in the next realm by the old press`, !wrong.length, wrong)
  check('no more listeners than after the first ones', last.listeners <= first.listeners + 4, [first, last])
  check('nor elements', last.nodes <= first.nodes + 60, [first.nodes, last.nodes])
  check('nor memory', last.megabytes < first.megabytes + 12, [first.megabytes, last.megabytes])

  // One press is still one press.
  await page.evaluate(() => {
    const { intents, look } = peerrealms.controls
    globalThis.count = { presses: 0, drags: 0 }
    const [press, drag] = [intents.press, look.drag]
    intents.press = (...all) => {
      count.presses++
      return press.apply(intents, all)
    }
    look.drag = (...all) => {
      count.drags++
      return drag.apply(look, all)
    }
  })
  await fingers.tap('#duck')
  const { presses } = await page.evaluate(() => count)
  check('a tap is one press', presses === 1, presses)
  await fingers.tap('#duck')
  await fingers.put(LOOK, [300, 300])
  await fingers.move(LOOK, [280, 300])
  await wait(100)
  const { drags } = await page.evaluate(() => count)
  check('and one move turns the view once', drags === 1, drags)
  await fingers.lift(LOOK)
  const down = await page.evaluate(() => [...peerrealms.controls.touch.fingers].length)
  check('no finger is remembered that has gone', down === 0, down)
}
