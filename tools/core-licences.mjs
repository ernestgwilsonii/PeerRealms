/**
 * The compiled core contains other people's libraries. Their licences ask that
 * their notices travel with it: this collects them into web/core/LICENSES.txt.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const target = 'wasm32-unknown-unknown'

/** Every library linked into the core, without build-time tools such as macros. */
function linked(env) {
  const args = ['metadata', '--format-version', '1', '--locked', '--filter-platform', target]
  const meta = JSON.parse(execFileSync('cargo', args, { cwd: root, env, maxBuffer: 1 << 28, encoding: 'utf8' }))
  const packages = new Map(meta.packages.map(p => [p.id, p]))
  const nodes = new Map(meta.resolve.nodes.map(n => [n.id, n]))
  const isMacro = p => p.targets.some(t => t.kind.includes('proc-macro'))
  const found = new Map()
  const visit = id => {
    const p = packages.get(id)
    if (found.has(id) || isMacro(p)) return
    found.set(id, p)
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some(k => k.kind === null)) visit(d.pkg)
  }
  visit(meta.packages.find(p => p.name === 'peerrealms-core').id)
  return [...found.values()].filter(p => p.source).sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * The licence texts a library ships. Where it offers a choice that includes MIT, the MIT text is enough, but not
 * where it asks for more, as in "(MIT OR Apache-2.0) AND Unicode-3.0".
 */
export function notices(p) {
  const dir = dirname(p.manifest_path)
  const files = readdirSync(dir).filter(
    f => /^(licen[cs]e|copying|notice|copyright)/i.test(f) && !/\.(toml|rs)$/i.test(f),
  )
  const mit = files.filter(f => /mit/i.test(f))
  const enough = /\bMIT\b/.test(p.license ?? '') && !/\bAND\b/.test(p.license) && mit.length
  const wanted = enough ? [...mit, ...files.filter(f => /notice/i.test(f))] : files
  return wanted.map(f => readFileSync(join(dir, f), 'utf8').replaceAll('\r\n', '\n').trim())
}

export function writeCoreLicences(env = process.env) {
  const users = new Map()
  const without = []
  for (const p of linked(env)) {
    const texts = notices(p)
    if (!texts.length) without.push(p)
    for (const t of texts) users.set(t, [...(users.get(t) ?? []), p])
  }
  const name = p => `${p.name} ${p.version} (${p.license}) ${p.repository ?? ''}`.trim()
  const line = '='.repeat(80)
  const out = [
    'peerrealms_core_bg.wasm is built from the MIT licensed source in crates/core. It',
    'contains the standard library of Rust (MIT OR Apache-2.0) and the libraries below.',
    'Written by tools/core-licences.mjs.',
    ...(without.length
      ? [
          '',
          'These ship no licence text of their own; the Apache-2.0 text is further down:',
          ...without.map(p => `  ${name(p)}`),
        ]
      : []),
    ...[...users].flatMap(([text, by]) => ['', line, ...by.map(name), line, '', text]),
  ]
  writeFileSync(join(root, 'web/core/LICENSES.txt'), `${out.join('\n')}\n`)
  return { libraries: [...new Set([...users.values()].flat())].length, without: without.map(p => p.name) }
}

if (process.argv[1] === import.meta.filename) console.log(writeCoreLicences())
