/** The Realms, models and characters that come with the project. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from '../../helpers/core.ts'
import { changes } from '../shared/changes.ts'

const ids = readdirSync(join(root, 'realms')).flatMap(file => /^(.*)\.json$/.exec(file)?.[1] ?? [])
const text = (id: string) => readFileSync(join(root, 'realms', `${id}.json`), 'utf8')
const shipped = (file: string) => existsSync(join(root, 'web/public', file))

describe.each(ids)('the realm %s', id => {
  const each = (kind: string): any[] => (JSON.parse(text(id)).objects ?? []).filter((o: any) => o.kind === kind)

  it('is accepted by the core as it is', () => expect(changes(text(id))).toEqual([]))

  it('has PeerGates only to realms that are here too', () => {
    const names = each('peergate').flatMap(gate => /^realm:(.*)/.exec(gate.to)?.[1] ?? [])
    expect(names.filter(name => !ids.includes(name))).toEqual([])
  })

  it('uses only models that are here too', () => {
    const models = each('model').map(o => o.url)
    expect(models.filter(url => url.startsWith('models/') && !shipped(url))).toEqual([])
  })
})

it('a value that the core would change is noticed', () => {
  const objects = [{ kind: 'box', color: 'red', rot: [0, 0, 0] }, { kind: 'castle' }]
  const file = { name: 'x'.repeat(41), sky: { time: 25 }, terrain: { size: 100.1 }, objects }
  expect(changes(JSON.stringify(file))).toEqual([
    `name: ${'x'.repeat(41)} is read as ${'x'.repeat(40)}`,
    'sky.time: 25 is read as 24',
    'objects.0.color: red is read as nothing',
    'objects.1.kind: castle is read as nothing',
  ])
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
