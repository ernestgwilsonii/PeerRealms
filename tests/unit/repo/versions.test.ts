/** Some versions are written down in several places. They have to agree. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { root } from '../../helpers/core.ts'

const read = (file: string) => readFileSync(join(root, file), 'utf8')
const node = JSON.parse(read('package.json')).engines.node.replace('>=', '')
const rust = /^rust-version = "(.*)"/m.exec(read('Cargo.toml'))![1]
const bindgen = /^wasm-bindgen = "=(.*)"/m.exec(read('crates/core/Cargo.toml'))![1]
const ci = '.github/workflows/ci.yml'

it('CI tries the oldest Node.js and the oldest Rust that the project promises', () => {
  expect(read(ci)).toContain(`node: "${node}"`)
  expect(read(ci)).toContain(`cargo +${rust} check`)
})

it.each([
  ['Node.js', /Node\.js[^\d\n]*(\d+\.\d+)/g, node, ['README.md', 'CONTRIBUTING.md']],
  ['Rust', /Rust[^\d\n]*(\d+\.\d+)/g, rust, ['README.md', 'CONTRIBUTING.md']],
  ['wasm-bindgen', /wasm-bindgen-cli --version (\S+)/g, bindgen, [ci, 'CONTRIBUTING.md']],
])('the version of %s is the same everywhere', (_, pattern, version, files) => {
  for (const file of files) {
    const named = [...read(file).matchAll(pattern)].map(m => m[1])
    expect([file, ...new Set(named)]).toEqual([file, version])
  }
})
