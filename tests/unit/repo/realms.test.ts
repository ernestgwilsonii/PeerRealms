/** The Realms, models and characters that come with the project. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { changes, mistakes } from '../../../cli/lib/realm-check.mjs'
import { root } from '../../helpers/core.ts'

const inside = (folder: string) => readdirSync(join(root, folder)).flatMap(file => /^(.*)\.json$/.exec(file)?.[1] ?? [])
const ids = inside('realms')
/** Those that only the tests have, and `npm start -- --practice`. */
const ofTests = inside('tests/fixtures/realms')
const text = (id: string) =>
  readFileSync(join(root, ofTests.includes(id) ? 'tests/fixtures/realms' : 'realms', `${id}.json`), 'utf8')
const shipped = (file: string) => existsSync(join(root, 'web/public', file))

const known = { hasRealm: (id: string) => [...ids, ...ofTests].includes(id), hasModel: shipped }

describe.each([...ids, ...ofTests])('the realm %s', id => {
  it('is accepted by the core as it is', () => expect(changes(text(id))).toEqual([]))

  it('has only PeerGates and models that lead to something, and nothing buried or hanging in the air', () =>
    expect(mistakes(text(id), known)).toEqual([]))
})

it('every character has a body, a picture and a set of moves', () => {
  const people = JSON.parse(readFileSync(join(root, 'web/public/people/people.json'), 'utf8'))
  expect(people.length).toBeGreaterThan(0)
  const needed = people.flatMap((p: any) => [`${p.id}.glb`, `${p.id}.webp`, `${p.moves}.glb`])
  expect(needed.filter((file: string) => !shipped(`people/${file}`))).toEqual([])
})

// Only here: on your own computer, and in your own copy of the project, these realms are yours to change.
const here = process.env.GITHUB_REPOSITORY === 'ernestgwilsonii/PeerRealms'
it.runIf(here)('the example realms are what tools/make-realms.mjs makes', { timeout: 60_000 }, () => {
  const folder = mkdtempSync(join(tmpdir(), 'peerrealms-made-'))
  try {
    execFileSync(process.execPath, ['tools/make-realms.mjs', folder], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    const made = readdirSync(folder)
    expect(made).toContain('meadow.json')
    const other = made.filter(file => readFileSync(join(folder, file), 'utf8') !== text(file.replace('.json', '')))
    expect(other, 'Undo what was built in these realms with "node tools/make-realms.mjs", or change that.').toEqual([])
  } finally {
    rmSync(folder, { recursive: true })
  }
})
