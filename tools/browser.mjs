/** The browser that Playwright starts, for pictures, for trees and for the browser tests. */
import { existsSync } from 'node:fs'

/** How Chromium reaches the graphics card on each system. Linux is left to choose for itself. */
const drivers = { win32: ['--use-angle=d3d11'], darwin: ['--use-angle=metal'] }

/**
 * Without a window Chromium would draw everything on the processor. `more` are other switches it should get.
 * GPU=fast takes the strong graphics card of a computer that has two, and CHANNEL=chrome or CHANNEL=msedge the browser
 * that people have installed.
 */
export const chromiumOptions = (more = [], platform = process.platform) => ({
  channel: process.env.CHANNEL || 'chromium',
  args: [
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu',
    ...(drivers[platform] ?? []),
    ...(process.env.GPU === 'fast' ? ['--force_high_performance_gpu'] : []),
    ...more,
  ],
})

/**
 * The browser for the stories in tests/e2e. ENGINE=webkit takes the relative of Safari that Playwright has. It knows one
 * finger at a time, and never gives the mouse to a page.
 */
export function engineOf(playwright, name = process.env.ENGINE || 'chromium') {
  const engine = playwright[name]
  if (engine?.launch) return engine
  console.error(`There is no ENGINE called "${name}". There are chromium, webkit and firefox.`)
  process.exit(1)
}

/** The switches of Chromium mean nothing to the others. */
export const optionsFor = engine => (engine.name() === 'chromium' ? chromiumOptions() : {})

/** Playwright's npm package comes without browsers. `type` is its `chromium` or `webkit`. */
export function needBrowser(type) {
  // Playwright says for itself when an installed browser is not there.
  if (process.env.CHANNEL && type.name() === 'chromium') return
  if (existsSync(type.executablePath())) return
  console.error(`Playwright's browser is missing. Get it with: npx playwright install ${type.name()}`)
  process.exit(1)
}

/** Without this, somebody would wait for a browser first, only to find out that the game does not run. */
export async function needSite(url) {
  if (!/^https?:\/\//.test(url)) {
    console.error(`The address has to begin with http:// or https://, and this does not: ${url}`)
    process.exit(1)
  }
  try {
    await fetch(url, { signal: AbortSignal.timeout(5000) })
  } catch {
    console.error(`${url} does not answer. Is the game running there?`)
    process.exit(1)
  }
}

/**
 * What goes wrong on a page from now on, in a list that grows. When three.js cannot draw a surface as the code says,
 * it only warns, and the surface is black. That a browser has no WebGPU is no fault.
 */
export function hearErrors(page) {
  const errors = []
  const hear = text => errors.includes(text) || errors.push(text)
  page.on('pageerror', e => hear(e.message))
  page.on('console', m => {
    if (m.text().startsWith('THREE.') && !m.text().includes('WebGPU is not available')) hear(m.text())
  })
  return errors
}

/**
 * Waits until somebody is in the Realm of the page's address, or can use the start page when it names none. Returns
 * nothing then, and otherwise why it does not work out, as soon as the page says so.
 */
export async function arrive(page) {
  const look = () => {
    if (!('peerrealms' in globalThis)) return { why: 'this is not the page of PeerRealms' }
    const why = document.getElementById('error').textContent
    // The start page goes away when the Realm is drawn. Until then the page heeds no other wish to go somewhere.
    const there = location.hash ? document.getElementById('home')?.hidden : !document.querySelector('#places[inert]')
    return (why || there) && { why }
  }
  try {
    const { why } = await (await page.waitForFunction(look, null, { timeout: 60_000 })).jsonValue()
    return why
  } catch (e) {
    return e.message
  }
}
