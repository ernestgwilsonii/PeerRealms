import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { builtCore, coreFingerprint, lockedPackages } from '../../../tools/core-fingerprint.mjs'
import { root } from '../../helpers/core.ts'

it('the compiled core comes from the Rust code next to it', () => {
  const advice = 'Run "npm run build:core" and commit web/core together with your change in crates/core.'
  expect(builtCore()?.source, advice).toBe(coreFingerprint())
})

it.runIf(process.env.CI)('the compiled core is the optimised one', () => {
  expect(builtCore()?.optimised, 'Run "npm run build:core": it was last compiled with --fast.').toBe(true)
})

it('another version of the physics engine counts as another core, another version of the web server does not', () => {
  const lock = readFileSync(join(root, 'Cargo.lock'), 'utf8')
  const core = (text: string) => lockedPackages(text, 'peerrealms-core')
  const update = (name: string) => {
    const text = lock.replace(new RegExp(`(name = "${name}"\\r?\\nversion = ")[^"]+`), '$199.0.0')
    expect(text, `${name} is not in Cargo.lock`).not.toBe(lock)
    return text
  }
  expect(core(lock).map(line => line.split(' ')[0])).toEqual(expect.arrayContaining(['peerrealms-core', 'rapier3d']))
  for (const name of ['rapier3d', 'parry3d', 'glamx', 'serde_json']) expect(core(update(name))).not.toEqual(core(lock))
  for (const name of ['axum', 'tokio']) expect(core(update(name))).toEqual(core(lock))
})

it('finds what a package needs in either way that Cargo.lock names it', () => {
  const lock = [
    ['app', '1.0.0', '"tool"', '"part 2.0.0"'],
    ['part', '1.0.0'],
    ['part', '2.0.0', '"tool"'],
    ['tool', '0.3.0'],
    ['other', '1.0.0', '"part 1.0.0"'],
  ]
    .map(([name, version, ...needs]) => {
      const list = needs.length ? `dependencies = [\n ${needs.join(',\n ')},\n]\n` : ''
      return `[[package]]\nname = "${name}"\nversion = "${version}"\nchecksum = "${name}${version}"\n${list}`
    })
    .join('\n')
  const found = ['app 1.0.0 app1.0.0', 'part 2.0.0 part2.0.0', 'tool 0.3.0 tool0.3.0']
  expect(lockedPackages(lock, 'app')).toEqual(found)
  expect(lockedPackages(lock.replaceAll('\n', '\r\n'), 'app')).toEqual(found)
})
