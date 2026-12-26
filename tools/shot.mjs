/** Screenshot + health check: node tools/shot.mjs <url> <out.png> [seconds] [phone|webkit|desktop] */
import { chromium, devices, webkit } from 'playwright'
import { chromiumOptions, needBrowser } from './browser.mjs'

const [url, out, seconds = '6', mode = 'desktop'] = process.argv.slice(2)
const type = mode === 'webkit' ? webkit : chromium
needBrowser(type)
const switches = ['--disable-features=WebRtcHideLocalIpsWithMdns']
if (process.env.GPU === 'fast') switches.push('--force_high_performance_gpu')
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
const errors = []
page.on('pageerror', e => errors.push('PAGE ' + e.message))
page.on('console', m => ['error', 'warning'].includes(m.type()) && errors.push(m.type() + ' ' + m.text().slice(0, 400)))
await page.goto(url)
await page
  .waitForFunction(() => globalThis.peerrealms?.session?.objects, null, { timeout: 60000 })
  .catch(e => errors.push('never entered: ' + e.message))
await page.waitForTimeout(+seconds * 1000)
if (process.env.EVAL) console.log('eval', JSON.stringify(await page.evaluate(process.env.EVAL)))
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
        stats: document.getElementById('stats').textContent,
        calls: r?.info.render.drawCalls,
        tris: r?.info.render.triangles,
        pos: w?.session?.position,
        home: !document.getElementById('home').hidden,
        error: document.getElementById('error').textContent,
      }
    }),
  ),
)
for (const e of [...new Set(errors)].slice(0, 12)) console.log(e)
await browser.close()
