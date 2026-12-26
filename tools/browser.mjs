/** The browser that Playwright starts, for pictures, for trees and for the browser tests. */
import { existsSync } from 'node:fs'

/** How Chromium reaches the graphics card on each system. Linux is left to choose for itself. */
const drivers = { win32: ['--use-angle=d3d11'], darwin: ['--use-angle=metal'] }

/** Without a window Chromium would draw everything on the processor. `more` are other switches it should get. */
export const chromiumOptions = (more = [], platform = process.platform) => ({
  channel: 'chromium',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', ...(drivers[platform] ?? []), ...more],
})

/** Playwright's npm package comes without browsers. `type` is its `chromium` or `webkit`. */
export function needBrowser(type) {
  if (existsSync(type.executablePath())) return
  console.error(`Playwright's browser is missing. Get it with: npx playwright install ${type.name()}`)
  process.exit(1)
}
