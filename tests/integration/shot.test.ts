/**
 * tools/shot.mjs says whether the page is well, by its exit code too. Pages of a few lines stand in for the real one.
 * It needs Playwright's browser, which CI does not have.
 */
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import { start } from '../helpers/processes.ts'

const pages: Record<string, string> = {
  '/': 'peerrealms = {}',
  '/lost': "peerrealms = {}; document.getElementById('error').textContent = 'There is no such realm'",
  '/broken': "peerrealms = {}; setTimeout(() => { throw new Error('The sky fell down') }, 100)",
  '/other': '',
}
let site: string
let folder: string
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'peerrealms-shot-'))
  const server = createServer((request, answer) => {
    answer.setHeader('content-type', 'text/html')
    answer.end(`<p id="error"></p><script>${pages[request.url!] ?? ''}</script>`)
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return () => {
    server.close()
    rmSync(folder, { recursive: true })
  }
})

describe.runIf(existsSync(chromium.executablePath()))('a picture', () => {
  // It once waited a minute for a Realm that would never come.
  const timeout = 40_000

  test.each([
    ['of the start page, which needs no Realm', '/', 0, ''],
    ['of a page that says why you do not get in', '/lost#realm:lost', 1, 'never entered: There is no such realm'],
    ['of a page with an error', '/broken', 1, 'PAGE The sky fell down'],
    ['of another page', '/other', 1, 'never entered: this is not the page of PeerRealms'],
  ])('%s', { timeout }, async (_, page, code, why) => {
    const picture = join(folder, `${page.replace(/\W/g, '')}.png`)
    const shot = start('tools/shot.mjs', [site + page, picture, '1'])
    onTestFinished(shot.stop)
    expect(await shot.ended).toBe(code)
    expect(shot.said).toContain(why)
    if (!why) expect(shot.said).not.toMatch(/never|PAGE/)
    expect(existsSync(picture)).toBe(true)
  })
})
