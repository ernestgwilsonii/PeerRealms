/** Other people's work may only travel with its notice. */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { notices } from '../../../tools/core-licences.mjs'
import { creditsText } from '../../../tools/credits.mjs'

const root = join(import.meta.dirname, '../../..')
const credits = readFileSync(join(root, 'CREDITS.md'), 'utf8')
const shipped = (folder: string) => readdirSync(join(root, 'web/public', folder)).map(f => parse(f).name)

test.each(shipped('models'))('the model %s is credited', name => {
  expect(credits).toContain(`\`${name}\``)
})

/** Bumps and roughness come with the picture they belong to. */
const surfaces = new Set(shipped('textures').map(name => name.replace(/_[nr]$/, '').replace(/^tree_.*/, 'tree_*')))
test.each([...surfaces])('the surface %s is credited', name => {
  expect(credits).toContain(`\`${name}\``)
})

/** The people of Rocketbox share one entry with their moves. Everybody else needs one by name. */
const rocketbox = /^((Female|Male)_Adult_\d\d|women|men|people)$/
test.each([...new Set(shipped('people'))])('the character %s is credited', name => {
  expect(credits).toContain(rocketbox.test(name) ? '`people`' : `\`${name}\``)
})

test('every link to a licence in the credits leads to a file', () => {
  const links = [...credits.matchAll(/\]\((?!https:)([^)]+)\)/g)].map(m => m[1])
  expect(links).toContain('LICENSES/Microsoft-Rocketbox.txt')
  for (const link of links) expect(readFileSync(join(root, link), 'utf8'), link).not.toBe('')
})

test('the page carries the notices of everything in it', () => {
  const text = creditsText([{ name: 'some-package', version: '1.2.3', identifier: 'MIT', text: 'Copyright Somebody' }])
  expect(text).toContain(credits.trim())
  expect(text).toContain('Copyright (c) 2026 Ernest G. Wilson II')
  for (const f of readdirSync(join(root, 'LICENSES')))
    expect(text).toContain(
      readFileSync(join(root, 'LICENSES', f), 'utf8')
        .replaceAll('\r\n', '\n')
        .trim(),
    )
  expect(text).toMatch(/some-package 1\.2\.3 \(MIT\)\n=+\n\nCopyright Somebody/)
  // Few web hosts say how a text file is written. Browsers then go by this mark, and names keep their accents.
  expect(text[0]).toBe('\uFEFF')
})

test('every library that the compiled core names is credited, also one that ships no licence text', () => {
  // It names the places where it can fail, as in "registry/src/index.crates.io/rapier3d-0.36.1/src/lib.rs".
  const core = readFileSync(join(root, 'web/core/peerrealms_core_bg.wasm'), 'latin1')
  const places = core.matchAll(/registry[\\/]src[\\/][^\\/]+[\\/]([\w-]+)-(\d+\.\d+\.\d+[^\\/]*)[\\/]/g)
  const libraries = new Set([...places].map(([, name, version]) => `${name} ${version} (`))
  expect([...libraries]).toContainEqual(expect.stringMatching(/^rapier3d /))
  const text = creditsText()
  for (const library of libraries) expect(text).toContain(library)
})

/** The licence texts that travel with the core for a library under `license` that ships these files. */
function texts(license: string, files: string[]) {
  const library = mkdtempSync(join(tmpdir(), 'peerrealms-library-'))
  onTestFinished(() => rmSync(library, { recursive: true }))
  for (const file of files) writeFileSync(join(library, file), `text of ${file}`)
  return notices({ license, manifest_path: join(library, 'Cargo.toml') })
}

test('of a library that offers a choice the MIT licence is enough, but one that it asks for besides comes along', () => {
  const files = ['LICENSE-APACHE', 'LICENSE-MIT', 'LICENSE-UNICODE']
  expect(texts('MIT OR Apache-2.0', files)).toEqual(['text of LICENSE-MIT'])
  expect(texts('(MIT OR Apache-2.0) AND Unicode-3.0', files)).toContain('text of LICENSE-UNICODE')
})

test('a licence comes along although its file does not say which one it is', () => {
  expect(texts('MIT', ['LICENSE'])).toEqual(['text of LICENSE'])
})
