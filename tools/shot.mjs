/**
 * Screenshot + health check: node tools/shot.mjs <url> <out.png> [seconds] [phone|webkit|desktop]
 *
 * Waits until you are in the Realm of the address, and then the seconds (6). Ends with an error when you do not get
 * in, or when something goes wrong on the page.
 *
 * GPU=fast   takes the strong graphics card of a computer that has two
 * SLOW=4     makes the processor four times slower, as in a weak phone (not with webkit)
 * EVAL=...   is run by the page just before the picture, and what it returns is printed
 */
import { readFileSync } from 'node:fs'
import { chromium, devices, webkit } from 'playwright'
import { arrive, chromiumOptions, hearErrors, needBrowser, needSite } from './browser.mjs'

const [url, out, seconds = '6', mode = 'desktop'] = process.argv.slice(2)
if (!/\.(png|jpe?g)$/.test(out) || !(+seconds >= 0) || !['phone', 'webkit', 'desktop'].includes(mode)) {
  console.error(readFileSync(import.meta.filename, 'utf8').split('*/')[0])
  process.exit(1)
}
const type = mode === 'webkit' ? webkit : chromium
needBrowser(type)
await needSite(url)
const switches = ['--disable-features=WebRtcHideLocalIpsWithMdns']
const browser = await type.launch(mode === 'webkit' ? {} : chromiumOptions(switches))
const ctx = await browser.newContext(
  mode === 'phone'
    ? devices['Pixel 7 landscape']
    : mode === 'webkit'
      ? devices['iPhone 15 landscape']
      : { viewport: { width: 1440, height: 810 } },
)
await ctx.addInitScript(() => {
  localStorage.setItem('name', 'Tester')
})
const page = await ctx.newPage()
if (process.env.SLOW)
  await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: +process.env.SLOW })
const errors = hearErrors(page)
const said = []
page.on('console', m => {
  if (['error', 'warning'].includes(m.type()) && !errors.includes(m.text())) said.push(`${m.type()} ${m.text()}`)
})
await page.goto(url)
const why = await arrive(page)
if (!why) {
  await page.waitForTimeout(+seconds * 1000)
  if (process.env.EVAL) console.log('eval', JSON.stringify(await page.evaluate(process.env.EVAL)))
}
await page.screenshot({ path: out })
console.log(
  JSON.stringify(
    await page.evaluate(() => {
      const w = globalThis.peerrealms,
        r = w?.renderer,
        backend = /** @type {any} */ (r?.backend)
      return {
        realm: w?.session?.realm?.name,
        backend: backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2',
        gpu: backend?.device?.adapterInfo?.vendor,
        size: r?.domElement.width,
        quality: w?.quality?.name,
        stats: document.getElementById('stats')?.textContent,
        calls: r?.info.render.drawCalls,
        tris: r?.info.render.triangles,
        pos: w?.session?.position,
        home: document.getElementById('home')?.hidden === false,
        error: document.getElementById('error')?.textContent,
      }
    }),
  ),
)
if (why) console.log(`never entered: ${why}`)
for (const line of [...errors.map(e => `PAGE ${e}`), ...new Set(said)].slice(0, 12)) console.log(line.slice(0, 400))
await browser.close()
if (why || errors.length) process.exitCode = 1
