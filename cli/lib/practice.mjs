/**
 * The places where the controls are tried, by the browser tests and by people: a practice ground with a marked floor, a
 * PeerGate, a low ceiling and cars, one of them shut in, and a street where nobody else drives and three things stand in
 * the way. With them come copies of all other Realms, because what people build is saved, and here nobody wants to keep
 * it.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { examplesDir, realmsDir } from './realm-files.mjs'
import { root } from './run.mjs'

const fixtures = join(root, 'tests/fixtures/realms')

/** A new folder with all of these Realms, which goes when the command ends. Each of `more` gets a ground of its own. */
export function practiceRealms(more = []) {
  const folder = mkdtempSync(join(tmpdir(), 'peerrealms-test-'))
  process.on('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
  for (const from of new Set([examplesDir, realmsDir(), fixtures])) cpSync(from, folder, { recursive: true })
  for (const name of more) cpSync(join(fixtures, 'practice.json'), join(folder, `practice-${name}.json`))
  return folder
}
