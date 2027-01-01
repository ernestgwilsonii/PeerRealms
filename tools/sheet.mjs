/**
 * One place, several times, in one picture: at other hours, in other weather, from other places, at other levels of
 * detail, or with a value tried out. Prints what each of them costs. The page has to run already; no Realm file is
 * changed.
 *
 *   node tools/sheet.mjs <site> <realm> <out.jpg> <screen> "<wish>" ["<wish>" ...]
 *
 * realm    a file in realms/ without its .json, or a path
 * screen   phone (held sideways), upright, small (320 x 568) or desktop
 * wish     words with spaces between them, " " for the Realm as it is:
 *            time=18 weather=rain fog=0.4 tint=#ffaa88   another sky
 *            biome=snow height=30 water=2 seed=7         another land
 *            at=10,1,-5 turn=90 tilt=-20                 where you stand, and look, in degrees to the left and up
 *            near                                        with your own eyes
 *            zoom=60                                     with the camera so many metres away from you
 *            hud name=A_long_name                        with the buttons and words that lie over the game
 *            ?quality=low&webgl                          options of the address
 *            js: ...                                     all that follows runs in the page before the picture
 *
 * You stand on what lies below the place in `at` (x,y,z with y up), and never below the ground. So a y a little above
 * the floor of a house is inside, and 100 is on its roof. "at=0,1,0 tilt=-40 zoom=60" shows the middle of a Realm from
 * above.
 *
 * A single wish gives a picture as large as the screen. When something goes wrong on a page, this says so and ends with
 * an error. GPU=fast takes the strong graphics card of a computer that has two.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, devices } from 'playwright'
import sharp from 'sharp'
import { Problem } from '../cli/lib/problem.mjs'
import { realmsDir } from '../cli/lib/realm-files.mjs'
import { Client } from '../host/lib/core.mjs'
import { arrive, chromiumOptions, hearErrors, needBrowser, needSite } from './browser.mjs'
import { inWords, measure, settle, watch } from './cost.mjs'
import { brightness, together } from './pictures.mjs'
import { readWish } from './wishes.mjs'

const [site = '', realm, out, screen, ...wishes] = process.argv.slice(2)
const address = site.replace(/[?#].*/, '')
const screens = {
  phone: devices['Pixel 7 landscape'],
  upright: devices['Pixel 7'],
  small: { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1440, height: 810 } },
}

/** The Realm in a file, and the reason when there is none. */
function readRealm() {
  const file = /[\\/.]/.test(realm) ? realm : join(realmsDir(), `${realm}.json`)
  if (!existsSync(file)) throw new Problem(`There is no file ${file}`)
  const text = readFileSync(file, 'utf8')
  try {
    new Client(text)
  } catch (e) {
    throw new Problem(`${file} does not open: ${e.message}`)
  }
  return JSON.parse(text)
}

/** In the page: goes into the Realm and looks at it as wished. Returns why, when that does not work out. */
async function enter({ slug, hud, turn = 0, tilt, zoom }) {
  // The page would draw fewer pixels when it is slow, and no two pictures would compare.
  peerrealms.renderer.setPixelRatio = () => {}
  if (!hud) document.getElementById('hud').style.visibility = 'hidden'
  await peerrealms.enter(`mine:${slug}`)
  const { controls, session } = peerrealms
  if (!session) return document.getElementById('error').textContent
  controls.yaw = (turn * Math.PI) / 180
  if (tilt !== undefined) controls.pitch = (tilt * Math.PI) / 180
  if (zoom !== undefined) controls.zoom = zoom
  // Walls and trees hold the camera back, up to the 14 m that a player can get away. From above they must not.
  if (zoom > 14) session.client.ray = () => new Float32Array()
}

let opened = 0
/** Opens the page as a wish wants it, and waits until all of it is there. */
async function open(context, { wish, file, view, options }) {
  const page = await context.newPage()
  // Each has a name of its own. A busy browser takes a while to notice that the page before is closed.
  const slug = `sheet-${++opened}`
  const errors = hearErrors(page)
  page.on('console', m => {
    const { url } = m.location()
    // The page asks every site for a central server, and it is no mistake to have none.
    if (m.type() !== 'error' || url.endsWith('/api/realms') || errors.includes(m.text())) return
    errors.push(`${m.text()} ${url}`)
  })
  // Always the same person: characters differ in how much they cost.
  await page.addInitScript(
    realm => {
      localStorage.clear()
      Object.assign(localStorage, { name: 'Tester', look: 'Male_Adult_04', ...realm })
    },
    { [`realm-file:${slug}`]: JSON.stringify(file) },
  )
  await page.addInitScript(watch)
  await page.goto(`${address}?${options}`)
  const why = (await arrive(page)) || (await page.evaluate(enter, { slug, ...view }))
  if (why) throw new Problem(`${wish}: ${why}`)
  // Browsers stay silent until a key is pressed. This one does nothing in the game.
  await page.keyboard.press('KeyZ')
  // Trees and people arrive a little later than you do.
  await page.waitForLoadState('networkidle')
  await page.evaluate(settle)
  return { page, errors }
}

/** A picture of an open page, and what there is to say about it, in lines. */
async function look(page, { wish, view, js }) {
  await page.evaluate('shaders = 0')
  let answer
  if (js) {
    answer = await page.evaluate(js).catch(e => {
      throw new Problem(`${wish}: ${e.message.split('\n')[0]}`)
    })
    await page.waitForTimeout(1000)
  }
  const lines = inWords(await page.evaluate(measure, 60))
  // While the page draws, taking a picture of it lasts much longer.
  await page.evaluate(() => peerrealms.renderer.setAnimationLoop(null))
  const picture = await page.screenshot({ type: 'jpeg', quality: 100 })
  const [above, below] = await brightness(picture)
  lines.push(`brightness from 0 to 255: ${above} above, ${below} below`)
  if (answer !== undefined) lines.push(`js: ${JSON.stringify(answer)}`)
  // What a screen reader finds there. An open window hides everything else from it.
  const words = page.locator('dialog[open], body:not(:has(dialog[open])) #hud')
  if (view.hud) lines.push(...(await words.ariaSnapshot()).split('\n'))
  return { picture, lines }
}

try {
  if (!wishes.length || !Object.hasOwn(screens, screen))
    throw new Problem(readFileSync(import.meta.filename, 'utf8').split('*/')[0])
  if (!/\.(jpe?g|png|webp)$/.test(out)) throw new Problem(`"${out}" has to end in .jpg, .png or .webp`)
  const original = readRealm()
  const wanted = wishes.map(wish => readWish(wish, original, screen === 'desktop' ? 'high' : 'medium'))
  await needSite(address)
  needBrowser(chromium)
  mkdirSync(dirname(out), { recursive: true })

  const browser = await chromium.launch(chromiumOptions())
  const context = await browser.newContext(screens[screen])
  // Nobody has to hear of these Realms. A tab would tell the relays about each one.
  await context.routeWebSocket(/./, () => {})
  // One after the other: side by side they would slow each other down, and all numbers would be wrong.
  const pictures = []
  for (const wish of wanted) {
    const { page, errors } = await open(context, wish)
    const { picture, lines } = await look(page, wish)
    console.log([`\n${wish.wish}`, ...lines, ...errors.map(e => `ERROR ${e}`)].join('\n  '))
    pictures.push({ wish: wish.wish, picture })
    if (errors.length) process.exitCode = 1
    await page.close()
  }
  await browser.close()
  const [width, most] = ['phone', 'desktop'].includes(screen) ? [760, 2] : [380, 4]
  const all = pictures.length > 1 ? await together(pictures, width, most) : sharp(pictures[0].picture)
  await all.jpeg({ quality: 88, force: false }).toFile(out)
} catch (e) {
  if (!(e instanceof Problem)) throw e
  console.error(e.message)
  process.exit(1)
}
