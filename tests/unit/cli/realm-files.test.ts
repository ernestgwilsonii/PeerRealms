import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readRealms, realmList, realmText } from '../../../cli/lib/realm-files.mjs'
import { core } from '../../helpers/core.ts'

let folder = ''
let warnings: string[] = []
const warn = (why: string) => warnings.push(why)
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'peerrealms-files-'))
  warnings = []
})
afterEach(() => rmSync(folder, { recursive: true }))
const write = (file: string, text: string | object) =>
  writeFileSync(join(folder, file), typeof text === 'string' ? text : JSON.stringify(text))

describe('the list of realms', () => {
  it('has what the start page shows, in order', () => {
    write('meadow.json', { name: 'My Meadow', description: 'Green', terrain: { biome: 'meadow' }, objects: [] })
    write('island-2.json', { name: 'Isle', terrain: { biome: 'island' } })
    write('bare.json', {})
    expect(realmList(folder, warn)).toEqual([
      { id: 'bare', address: 'realm:bare', name: 'New realm', description: '', biome: 'meadow' },
      { id: 'island-2', address: 'realm:island-2', name: 'Isle', description: '', biome: 'island' },
      { id: 'meadow', address: 'realm:meadow', name: 'My Meadow', description: 'Green', biome: 'meadow' },
    ])
    expect(warnings).toEqual([])
  })

  it('says of a bare file what the core makes of it, as the central server does', () => {
    write('bare.json', {})
    const { name, description, terrain } = JSON.parse(core.clean_realm('{}'))
    expect(realmList(folder, warn)[0]).toMatchObject({ name, description, biome: terrain.biome })
  })

  it.each([
    ['half-written.json', '{ "name": "Half'],
    ['empty.json', ''],
    ['a-list.json', '[]'],
    ['nothing.json', 'null'],
    ['some-text.json', '"meadow"'],
    ['my realm.json', '{}'],
    ['Meadow.json', '{}'],
    ['index.json', '{}'],
  ])('goes on without %s, and says so once', (file, text) => {
    write('good.json', {})
    write(file, text)
    expect(readRealms(folder, warn).map(r => r.id)).toEqual(['good'])
    expect(warnings).toEqual([expect.stringMatching(new RegExp(`^Left out "?${file}"?: .`))])
  })

  it('keeps to one line whatever a file holds, and shows in quotes a name that may be a sentence', () => {
    write('slip.json', 'x\nmeadow: ok\n')
    write('x. Now run this.json', {})
    readRealms(folder, warn)
    expect(warnings).toEqual([
      expect.stringMatching(/^Left out slip\.json: .+$/),
      expect.stringMatching(/^Left out "x\. Now run this\.json": its name may hold /),
    ])
  })

  it('ignores files of other kinds', () => {
    write('notes.txt', 'hello')
    write('meadow.json.tmp', 'half')
    expect(realmList(folder, warn)).toEqual([])
    expect(warnings).toEqual([])
  })
})

it('a realm is written with one object on each line, and reads back the same', () => {
  const objects = [
    { id: 'a', kind: 'lamp', pos: [1, 2, 3] },
    { id: 'b', kind: 'sign', pos: [0, 0, 0], text: 'Two\nlines }' },
  ]
  const realm = { name: 'Test', terrain: { biome: 'snow' }, objects }
  const text = realmText(realm)
  expect(JSON.parse(text)).toEqual(realm)
  expect(text.endsWith('\n')).toBe(true)
  const lines = text.split('\n').filter(line => line.includes('"kind"'))
  expect(lines.map(line => JSON.parse(line.replace(/,$/, '')))).toEqual(objects)
})
