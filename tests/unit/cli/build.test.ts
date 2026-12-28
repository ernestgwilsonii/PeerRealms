import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { coreIsCurrent, hasRust, isEnough, isOutdated, needTarget } from '../../../cli/lib/build.mjs'
import { Project } from './project.ts'

describe('the compiled core', () => {
  const optimised = { source: 'abc', optimised: true }
  const quick = { source: 'abc', optimised: false }

  it.each([
    ['was never compiled', undefined, false, false],
    ['comes from other source code', { ...optimised, source: 'old' }, false, false],
    ['is up to date', optimised, true, true],
    ['was compiled quickly, which is good enough while you develop but not to publish', quick, false, true],
  ])('that %s', (_, built, toPublish, toDevelop) => {
    expect(coreIsCurrent(built, 'abc')).toBe(toPublish)
    expect(coreIsCurrent(built, 'abc', true)).toBe(toDevelop)
  })
})

describe('the built page', () => {
  let folder = ''
  const at = (file: string) => join(folder, file)
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'peerrealms-build-'))
    mkdirSync(at('src/deep'), { recursive: true })
    for (const file of ['src/deep/a.ts', 'settings.ts', 'page.html']) writeFileSync(at(file), '')
  })
  afterAll(() => rmSync(folder, { recursive: true }))

  const date = (file: string, seconds: number) => utimesSync(at(file), seconds, seconds)
  const outdated = (newer?: string) => {
    for (const source of ['src/deep/a.ts', 'src/deep', 'src', 'settings.ts']) date(source, 1000)
    date('page.html', 2000)
    if (newer) date(newer, 3000)
    return isOutdated(at('page.html'), [at('src'), at('settings.ts')])
  }

  it('is kept while nothing has changed', () => expect(outdated()).toBe(false))

  it.each([
    ['a file deep in a folder changes', 'src/deep/a.ts'],
    ['a file is added or deleted, which only its folder shows', 'src/deep'],
    ['a single file changes', 'settings.ts'],
  ])('is built again when %s', (_, newer) => expect(outdated(newer)).toBe(true))

  it('is built when there is none', () => expect(isOutdated(at('missing.html'), [at('src')])).toBe(true))
})

describe('"npm run build", after somebody has changed a Realm', () => {
  // The real command and the real Vite, in a copy of the project. That takes about half a second.
  let project: Project
  let done: ReturnType<Project['run']>
  beforeAll(() => {
    project = new Project()
    project.install()
    project.write('web/dist/index.html', 'An old page')
    const meadow = 'realms/meadow.json'
    project.write(meadow, project.read(meadow).replace('Meadow Crossroads', 'New Meadow'))
    // A minute later. Without this, both would be written at the same moment.
    const later = new Date(Date.now() + 60_000)
    utimesSync(join(project.folder, meadow), later, later)
    done = project.run(['build'])
  })
  afterAll(() => project.remove())

  it('makes the page again, with that Realm', () => {
    expect(done).toMatchObject({ code: 0, error: '', out: expect.stringContaining('Building the web client') })
    expect(project.read('web/dist/realms/meadow.json')).toContain('New Meadow')
  })

  it('makes a page that works at any address, also below a path as on GitHub Pages', () => {
    const named = [...project.read('web/dist/index.html').matchAll(/ (?:src|href)="([^":]+)"/g)].map(m => m[1])
    expect(named).toContainEqual(expect.stringMatching(/\.js$/))
    for (const site of ['http://localhost:15150/', 'https://ann.github.io/PeerRealms/'])
      for (const address of named) {
        const file = new URL(address, site).href.replace(site, '')
        expect(existsSync(join(project.folder, 'web/dist', file)), file).toBe(true)
      }
  })
})

it.each([
  ['1.90', true],
  ['1.100', true],
  ['2.0', true],
  ['1.89', false],
  ['1.9', false],
  ['0.99', false],
])('Rust %s will do where 1.90 is needed: %s', (here, enough) => expect(isEnough(here, '1.90')).toBe(enough))

it.runIf(hasRust())('says how to add what Rust needs to compile for browsers', () => {
  // Rust knows this old processor, and nobody has the part for it: there is none.
  const rare = 'thumbv4t-none-eabi'
  expect(() => needTarget(rare)).toThrow(
    `Rust cannot compile for browsers yet. Add that with: rustup target add ${rare}`,
  )
})
