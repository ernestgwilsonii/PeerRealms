import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { needBrowser } from '../../tools/browser.mjs'
import { build, hasRust } from '../lib/build.mjs'
import { Problem } from '../lib/problem.mjs'
import { realmsDir } from '../lib/realm-files.mjs'
import { startNode } from '../lib/run.mjs'
import { needPort, startServer } from '../lib/server.mjs'

export const usage = 'npm run test:e2e -- [story]'
export const about = 'real browsers playing together; the stories are in tests/e2e/stories'
export const takes = { words: Infinity }

const port = 7799

export default async function test({ words }) {
  if (!hasRust())
    throw new Problem('The browser tests play on the central server, and that needs Rust: https://rustup.rs')
  const { chromium } = await import('playwright')
  needBrowser(chromium)
  await needPort(port, 'Are the tests still running in another window?')
  build()
  // The players in the tests build things, so give them a copy of the Realms.
  const realms = mkdtempSync(join(tmpdir(), 'peerrealms-test-'))
  process.on('exit', () => rmSync(realms, { recursive: true, force: true, maxRetries: 5 }))
  cpSync(realmsDir, realms, { recursive: true })
  await startServer({ port, realms })
  startNode('tests/e2e/run.mjs', [`http://127.0.0.1:${port}/`, ...words])
}
