import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { engineOf, needBrowser } from '../../tools/browser.mjs'
import { build, hasRust } from '../lib/build.mjs'
import { ports } from '../lib/ports.mjs'
import { practiceRealms } from '../lib/practice.mjs'
import { Problem } from '../lib/problem.mjs'
import { root, startNode } from '../lib/run.mjs'
import { needPort, startServer } from '../lib/server.mjs'

export const usage = 'npm run test:e2e -- [story]'
export const about = 'real browsers playing together; the stories are in tests/e2e/stories'
export const takes = { words: Infinity }

export default async function test({ words }) {
  if (!hasRust())
    throw new Problem('The browser tests play on the central server, and that needs Rust: https://rustup.rs')
  needBrowser(engineOf(await import('playwright')))
  const port = ports.tests
  await needPort(port, () => 'Are the tests still running in another window?')
  build()
  // Everything stays where somebody has left it, so each story has a practice ground of its own.
  const stories = readdirSync(join(root, 'tests/e2e/stories')).map(file => file.replace('.mjs', ''))
  await startServer({ port, realms: practiceRealms(stories) })
  startNode('tests/e2e/run.mjs', [`http://127.0.0.1:${port}/`, ...words])
}
