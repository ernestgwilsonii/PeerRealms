/**
 * The compiled core in web/core is kept in git, so people without Rust can run
 * everything. This says which source it was built from: `build-core.mjs` writes
 * it down, and a unit test fails when the source has moved on.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const record = join(root, 'web/core/build.json')

/** The packages a Cargo.lock holds for this one, itself included: name, version and checksum of each. */
export function lockedPackages(lock, name) {
  const packages = lock.replaceAll('\r\n', '\n').split('[[package]]\n').slice(1)
  const read = (text, key) => new RegExp(`^${key} = "(.*)"`, 'm').exec(text)?.[1] ?? ''
  const found = new Map()
  // A dependency is "name", or "name version" when the file has more than one of them.
  const visit = wanted => {
    const [name, version] = wanted.split(' ')
    for (const text of packages) {
      if (found.has(text) || read(text, 'name') !== name || (version && read(text, 'version') !== version)) continue
      found.set(text, `${name} ${read(text, 'version')} ${read(text, 'checksum')}`)
      const needs = /^dependencies = \[(.*?)\]/ms.exec(text)?.[1] ?? ''
      for (const [, dependency] of needs.matchAll(/"(.*?)"/g)) visit(dependency)
    }
  }
  visit(name)
  return [...found.values()].sort()
}

/** A hash of everything that decides what the compiled core does. Tests and the server do not. */
export function coreFingerprint() {
  const src = readdirSync(join(root, 'crates/core/src'), { recursive: true })
    .map(f => `crates/core/src/${String(f).replaceAll('\\', '/')}`)
    .filter(f => f.endsWith('.rs') && !f.includes('/tests'))
  const hash = createHash('sha256')
  for (const f of [...src.sort(), 'crates/core/Cargo.toml', 'Cargo.toml']) {
    hash.update(`${f}\n`).update(readFileSync(join(root, f), 'utf8').replaceAll('\r\n', '\n'))
  }
  // Another version of the physics engine is another physics.
  hash.update(lockedPackages(readFileSync(join(root, 'Cargo.lock'), 'utf8'), 'peerrealms-core').join('\n'))
  return hash.digest('hex')
}

/** What `build-core.mjs` last built, or undefined. */
export const builtCore = () => (existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : undefined)

export const coreRecord = record
