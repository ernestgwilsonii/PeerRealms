/**
 * One finger after the other, and each only for a moment. That is all the touch that Playwright knows in its relative of
 * Safari, so this story keeps to it: ENGINE=webkit npm run test:e2e -- taps
 */
import { setTimeout as wait } from 'node:timers/promises'
import { phone } from '../fingers.mjs'
import { zoomed } from '../layout.mjs'

export default async function taps({ check, join, picture }) {
  const width = 402
  const wyn = await join('Wyn', 'realm:practice-taps', phone(width, 714))
  check('a phone enters the practice ground', await wyn.arrives('Practice Ground'))
  const { page } = wyn
  const tap = async what => {
    const b = await page.locator(what).first().boundingBox()
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    await wait(250)
  }
  const visible = what => page.locator(what).isVisible()
  const stick = () => page.evaluate(() => peerrealms.controls.layout.rest.x)
  const context = () => page.evaluate(() => peerrealms.controls.intents.context)
  const buttons = () => page.evaluate(() => peerrealms.controls.told.buttons)
  await picture(wyn, 'taps')

  // The highest that they get from now on.
  await page.evaluate(() => {
    const { position } = peerrealms.session
    const ground = position.y
    globalThis.high = 0
    const look = () => {
      globalThis.high = Math.max(globalThis.high, position.y - ground)
      requestAnimationFrame(look)
    }
    look()
  })
  await tap('#jump')
  await wyn.pace(60)
  const high = await page.evaluate(() => globalThis.high)
  check('Jump jumps', high > 1.2 && high < 1.8, high)
  await tap('#duck')
  const low = await buttons()
  await tap('#duck')
  check('Crouch does so, and gets up again', low === 4 && (await buttons()) === 0, low)

  const before = await stick()
  await tap('#b-menu-touch')
  await tap('#b-controls')
  check('the menu leads to the settings', await visible('#settings'))
  await tap('#settings >> text=Swap sides')
  const after = await stick()
  check('Swap sides mirrors the stick', Math.abs(before + after - width) < 1, [before, after])
  await tap('#settings header button')
  await tap('#resume')
  check('and back to the game', (await context()) === 'foot')

  await tap('#more')
  await tap('#sheet >> text=Say something')
  check(
    'a line to write in has the keyboard at once',
    await page.evaluate(() => document.activeElement?.id === 'chat-text'),
  )
  const small = await page.evaluate(zoomed)
  check('and does not make an iPhone zoom in', !small.length, small)
  await page.keyboard.type('hello')
  await page.keyboard.press('Enter')
  await wait(300)
  check('what you write is said', (await page.locator('#log').innerText()).includes('hello'))
  await tap('#more')
  await tap('#sheet >> text=Close')
  check('and the list closes', !(await visible('#sheet')) && (await context()) === 'foot')
}
