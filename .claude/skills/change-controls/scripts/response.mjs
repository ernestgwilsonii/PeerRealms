/**
 * How long a touch takes to show, in milliseconds:
 *
 *   npm start -- --practice --no-open
 *   node .claude/skills/change-controls/scripts/response.mjs [site]
 *
 * It counts from the moment at which the browser has the touch until the end of the first picture in which the view, the
 * place or the height has changed. The site is the one of `npm start` if you name none. Take the page that players get:
 * the one of `npm run dev` is slower. SLOW=4 in front makes the processor four times slower, as in a weak phone, and
 * GPU=fast takes the strong graphics card. A real phone adds the time of its glass and its screen.
 */
import '../../../../cli/lib/settings.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { serverPort } from '../../../../cli/lib/ports.mjs'
import { Fingers, phone } from '../../../../tests/e2e/fingers.mjs'
import { Player } from '../../../../tests/e2e/player.mjs'
import { needSite } from '../../../../tools/browser.mjs'

const TIMES = 24
const start = process.argv[2] ?? `http://localhost:${serverPort()}/`
await needSite(start)

/** Runs in the page: gets ready to time the next event of this type, until this has changed. */
function prepare() {
  const { camera, session } = peerrealms
  const all = {
    look: () => camera.quaternion.toArray(),
    walk: () => [session.position.x, session.position.z],
    jump: () => [session.position.y],
  }
  globalThis.times = (what, type) => {
    const before = all[what]()
    let since = 0
    addEventListener(type, e => (since ||= e.timeStamp), { capture: true, once: true })
    const { port1, port2 } = new MessageChannel()
    const limit = performance.now() + 3000
    return new Promise(done => {
      // This message arrives after everything else that belongs to the picture.
      port1.onmessage = () => {
        const now = performance.now()
        const changed = all[what]().some((v, i) => Math.abs(v - before[i]) > 1e-4)
        if ((since && changed) || now > limit) return done(now > limit ? Number.NaN : now - since)
        requestAnimationFrame(() => port2.postMessage(0))
      }
      port2.postMessage(0)
    })
  }
}

const screen = { ...phone(390, 844), deviceScaleFactor: 3 }
const pia = await Player.open(new URL('?quality=medium', start).href, 'Pia', 'realm:practice', screen)
try {
  if (!(await pia.arrives('Practice Ground'))) throw new Error('Never got in. Was it started with --practice?')
  const { page } = pia
  const fingers = await Fingers.of(pia)
  if (process.env.SLOW) await fingers.browser.send('Emulation.setCPUThrottlingRate', { rate: +process.env.SLOW })
  // The first pictures take longer, because everything is made for them.
  await wait(5000)
  await page.evaluate(prepare)

  /** Does it many times, each at another moment between two pictures. `act` sends the event that counts. */
  const measure = async (what, type, act, ready) => {
    const all = []
    for (let i = 0; i < TIMES; i++) {
      await ready?.(i)
      await wait(100 + Math.random() * 40)
      const time = page.evaluate(([what, type]) => globalThis.times(what, type), [what, type])
      await wait(30)
      await act(i)
      all.push(await time)
    }
    const seen = all.filter(ms => !Number.isNaN(ms)).sort((a, b) => a - b)
    const [middle, slow] = [seen[seen.length >> 1], seen[Math.floor(seen.length * 0.95)]].map(ms => ms?.toFixed(0))
    console.log(`${what.padEnd(5)} ${middle} ms, one in twenty over ${slow} ms, ${all.length - seen.length} never seen`)
  }

  await pia.respawns(Math.PI)
  const [x, y] = [300, 420]
  await fingers.put(2, [x, y])
  await measure('look', 'pointermove', i => fingers.move(2, [i % 2 ? x : x + 24, y]))
  await fingers.lift(2)

  const fresh = async i => {
    await fingers.lift(...fingers.down.keys())
    if (i % 6 === 0) await pia.respawns(Math.PI)
    else await wait(300)
    await fingers.put(1, await fingers.stick())
  }
  await measure('walk', 'pointermove', async i => fingers.move(1, await fingers.stick(0, i % 2 ? -1 : 1)), fresh)
  await fingers.lift(1)

  await pia.respawns(Math.PI)
  const jump = await fingers.middle('#jump')
  const land = async i => {
    if (!i) return
    await fingers.lift(3)
    await wait(1000)
  }
  await measure('jump', 'pointerdown', () => fingers.put(3, jump), land)

  const { fps, width, gpu } = await page.evaluate(() => ({
    fps: Math.round(peerrealms.fps),
    width: document.querySelector('canvas').width,
    gpu: /** @type {any} */ (peerrealms.renderer.backend).device?.adapterInfo?.vendor ?? 'WebGL 2',
  }))
  console.log(`${fps} pictures a second, ${width} dots wide, drawn by ${gpu}`)
  if (pia.errors.length) console.log('ERROR', pia.errors)
} finally {
  await pia.browser.close()
}
