/**
 * The places where the controls are tried, by the browser tests and by people: a practice ground with a marked floor, a
 * PeerGate, a low ceiling and cars, one of them shut in, and an armoury. With them come copies of all other Realms,
 * because what people build is saved, and here nobody wants to keep it.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { realmsDir } from './realm-files.mjs'
import { root } from './run.mjs'

const fixtures = join(root, 'tests/fixtures')

/** A new folder, which goes when the command ends. */
function forNow() {
  const folder = mkdtempSync(join(tmpdir(), 'peerrealms-test-'))
  process.on('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
  return folder
}

/** The folder with all of these Realms. Each of `more` gets a practice ground of its own. */
export function practiceRealms(more = []) {
  const folder = forNow()
  for (const from of [realmsDir, join(fixtures, 'realms')]) cpSync(from, folder, { recursive: true })
  for (const name of more) cpSync(join(fixtures, 'realms/practice.json'), join(folder, `practice-${name}.json`))
  return folder
}

/**
 * The folder with a copy of the built page that has weapons, doors and a bag in the Realm "Armoury". No Realm has them
 * yet, and nothing of this gets into the page for players.
 */
export function practicePage(built = join(root, 'web/dist')) {
  const folder = forNow()
  cpSync(built, folder, { recursive: true })
  mkdirSync(join(folder, 'practice'))
  for (const name of ['armoury', 'armed']) {
    const code = stripTypeScriptTypes(readFileSync(join(fixtures, `${name}.ts`), 'utf8'))
    writeFileSync(join(folder, 'practice', `${name}.js`), code.replace(/(from '\.\/\w+)\.ts'/g, "$1.js'"))
  }
  const page = readFileSync(join(folder, 'index.html'), 'utf8')
  const arms = "import { arm } from './practice/armed.js'\nsetInterval(() => arm(peerrealms), 100)"
  writeFileSync(
    join(folder, 'index.html'),
    page.replace('</body>', `<script type="module">\n${arms}\n</script>\n</body>`),
  )
  return folder
}
