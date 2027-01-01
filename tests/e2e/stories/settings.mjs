/**
 * Somebody makes the controls their own: the stick on the other side, a button in another place. It has to last, and
 * nothing may get stuck when the phone is turned round, put away or asked to show its keyboard.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'
import { cramped, zoomed } from '../layout.mjs'
import { apart } from '../player.mjs'

const [STICK, LOOK] = [1, 2]
const upright = [390, 844, { top: 47, bottom: 34 }]
const sideways = [844, 390, { left: 59, bottom: 21 }]

export default async function settings({ check, join, picture }) {
  const lou = await join('Lou', 'realm:practice-settings', phone(390, 844))
  check('a phone enters the practice ground', await lou.arrives('Practice Ground'))
  const { page } = lou
  const small = await page.evaluate(zoomed)
  check('no field makes an iPhone zoom in', !small.length, small)
  const fingers = await Fingers.of(lou)
  await fingers.hold(...upright)
  const layout = () => page.evaluate(() => peerrealms.controls.layout)
  const side = async () => (await layout()).side
  const place = async () => (await lou.look()).place
  const yaw = () => page.evaluate(() => peerrealms.controls.yaw)
  const opens = async () => {
    await fingers.tap('#b-menu-touch')
    await fingers.tap('#b-controls')
  }
  await fingers.tap('#b-menu-touch')
  const start = await page.evaluate(cramped, '#home')
  check('everything on the start page is big enough for a thumb', !start.length, start)
  await fingers.tap('#resume')
  const closes = async () => {
    await fingers.tap('#settings header button')
    await fingers.tap('#resume')
  }
  /** Which side walks and which one looks, tried with thumbs. */
  const plays = async (name, walks) => {
    await lou.respawns(Math.PI)
    const [start, from] = [await place(), await yaw()]
    await fingers.push(STICK, 0, 1)
    await wait(500)
    await fingers.lift(STICK)
    await wait(200)
    const end = await place()
    const { lane, region } = await layout()
    const { width } = page.viewportSize()
    await fingers.put(LOOK, [lane.x + lane.w / 2, lane.y + lane.h / 2])
    await fingers.drag(LOOK, 60, 0)
    await fingers.lift(LOOK)
    const beside = walks === 'left' ? region.x + region.w <= width / 2 + 40 : region.x >= width / 2 - 40
    const right = beside && apart(start, end) > 2 && (await yaw()) < from - 0.2
    check(`${name}, the ${walks} thumb walks and the other one looks`, right && (await side()) === walks)
  }

  // The other side.
  await plays('as it comes', 'left')
  await opens()
  const pictures = await page.locator('#settings .choose label:has(svg)').allInnerTexts()
  check('the settings show both sides, named, for both ways to hold a phone', pictures.length === 4, pictures)
  await picture(lou, 'settings')
  const tight = []
  for (const tab of ['Looking', 'Keyboard and mouse', 'Controller', 'Comfort', 'Help', 'Touch']) {
    await fingers.tap(`#settings nav button:text-is("${tab}")`)
    tight.push(...(await page.evaluate(cramped, '#settings')).map(what => `${tab}: ${what}`))
  }
  check('everything in them is big enough for a thumb, and not too near to the next', !tight.length, tight)
  await fingers.tap('#settings >> text=Swap sides')
  check('one tap swaps the sides at once', (await side()) === 'right')
  await closes()
  await plays('swapped', 'right')
  await fingers.hold(...sideways)
  await plays('turned round, "the same side in both" is still wanted', 'right')
  await opens()
  await fingers.tap('#settings >> text=Use the same side in both')
  await fingers.tap('#settings fieldset:has-text("phone sideways") >> text=Left')
  await closes()
  await plays('with a side of its own for each way', 'left')
  await fingers.hold(...upright)
  await plays('and upright again', 'right')

  // A button somewhere else.
  const jumps = async () => {
    await lou.respawns(Math.PI)
    await fingers.tap('#jump')
    return lou.sees(() => peerrealms.session.position.y > 1.2, undefined, 1000)
  }
  const usual = (await layout()).places
  const edits = async (dx, dy) => {
    await opens()
    await fingers.tap('#settings >> text=Move or resize single buttons')
    await fingers.put(LOOK, await fingers.middle('#editor [data-slot=jump]'))
    await fingers.drag(LOOK, dx, dy, 300)
    // Put down, not thrown: right after a throw, Chromium takes the next tap for a hand that stops it.
    await wait(200)
  }
  const note = () => page.locator('#editor .panel [role=status]').innerText()
  const { region } = await layout()
  await edits(region.x + region.w / 2 - usual.jump.x, 0)
  check('the editor says why a button cannot be there', (await note()).includes('thumb walks'), await note())
  await picture(lou, 'editor')
  await fingers.lift(LOOK)
  await fingers.tap('#editor >> text=Cancel')
  await closes()
  check('Cancel changes nothing', JSON.stringify((await layout()).places) === JSON.stringify(usual))
  await edits(10, -150)
  await fingers.lift(LOOK)
  await fingers.tap('#editor >> text=Save')
  await closes()
  const { jump } = (await layout()).places
  check('Save moves it', Math.abs(jump.y - usual.jump.y + 150) < 3, [usual.jump, jump])
  check('and it works there', await jumps())
  await fingers.hold(...sideways)
  const { jump: aside } = (await layout()).places
  await fingers.hold(...upright)
  check('each way to hold the phone has its own places', aside.y !== jump.y && (await jumps()), aside)

  await page.reload()
  check('they load the page again', await lou.arrives('Practice Ground'))
  const later = await layout()
  check(
    'and everything is as they left it',
    later.side === 'right' && later.places.jump.y === jump.y,
    later.places.jump,
  )
  await opens()
  await fingers.tap('#settings >> text=Reset touch controls')
  await closes()
  const reset = await layout()
  check('Reset brings the usual places back', reset.side === 'left' && reset.places.jump.y === usual.jump.y)

  // Whatever fingers were doing ends when the phone is turned, and does not come back by itself.
  const stands = async name => {
    await wait(300)
    const from = await place()
    await wait(400)
    check(`${name}, you stand`, apart(from, await place()) < 0.02)
  }
  await lou.respawns(Math.PI)
  await fingers.push(STICK, 0, 1)
  await wait(300)
  await fingers.hold(...sideways)
  await stands('turned round while a thumb walks')
  const [x, y] = fingers.down.get(STICK)
  await fingers.move(STICK, [x + 30, y - 30])
  await stands('a thumb that is still there from before does nothing')
  await fingers.lift(STICK)
  await plays('the next touch counts again', 'left')
  await fingers.hold(...upright)

  // The phone shows something else for a while.
  await lou.respawns(Math.PI)
  await fingers.push(STICK, 0, 1)
  await wait(300)
  await fingers.lose()
  await stands('when the phone takes the thumb away')
  await fingers.push(STICK, 0, 1)
  await wait(300)
  // Playwright tells every page that it is the one in front, unless we ask it not to.
  await fingers.browser.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const other = await page.context().newPage()
  await other.bringToFront()
  check('another page is in front', await lou.sees(() => !document.hasFocus()))
  await stands('meanwhile')
  await other.close()
  await page.bringToFront()
  await stands('back from another page')
  await fingers.lose()
  await plays('and then', 'left')

  // Its keyboard covers the lower half. Buttons that jumped up would be under the thumbs that write.
  const { places } = await layout()
  await fingers.tap('#more')
  await fingers.tap('#sheet >> text=Say something')
  const writes = await lou.sees(() => document.activeElement.id === 'chat-text')
  check('from the list of actions you can say something at once', writes)
  await page.setViewportSize({ width: 390, height: 480 })
  await wait(400)
  check('the keyboard moves no button', JSON.stringify((await layout()).places) === JSON.stringify(places))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.keyboard.type('wasd')
  const [before, line] = [await place(), page.locator('#chat-text')]
  check('letters are only letters', (await line.inputValue()) === 'wasd')
  await stands('while you write')
  const { lane } = await layout()
  await fingers.put(LOOK, [lane.x + lane.w / 2, lane.y + lane.h / 2])
  await fingers.lift(LOOK)
  const closed = await lou.sees(() => document.activeElement.id !== 'chat-text')
  check('a touch on the game closes the keyboard and does nothing else', closed && apart(before, await place()) < 0.02)
  await plays('after that', 'left')
}
