/** Building what has changed, and only that. */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { builtCore, coreFingerprint } from '../../tools/core-fingerprint.mjs'
import { Problem } from './problem.mjs'
import { env, root, run, runNode, windows } from './run.mjs'

const target = join(root, 'target')
export const serverFile = join(target, 'release', windows ? 'peerrealms-server.exe' : 'peerrealms-server')

/** The version of Rust on this computer, as in "1.90". Undefined when there is none. */
function rustVersion() {
  try {
    const said = execFileSync('cargo', ['--version'], { cwd: root, env, encoding: 'utf8', stdio: 'pipe' })
    return /\d+\.\d+/.exec(said)?.[0]
  } catch {}
}

/** Whether version `here` will do where `oldest` is needed. Both look like "1.90". */
export const isEnough = (here, oldest) => here.localeCompare(oldest, 'en', { numeric: true }) >= 0

let rust
/**
 * Rust is optional. Without it there is no central server, and the compiled core stays as it came. One that
 * is too old counts as none, and is told so once.
 */
export function hasRust() {
  if (rust !== undefined) return rust
  const oldest = /^rust-version = "(.*)"/m.exec(readFileSync(join(root, 'Cargo.toml'), 'utf8'))[1]
  const here = rustVersion()
  rust = !!here && isEnough(here, oldest)
  if (here && !rust) console.warn(`Rust ${here} is too old and is not used. "rustup update" brings ${oldest} or newer.`)
  return rust
}

/** Whether the compiled core will do: made from this source and, unless `fast` is good enough, optimised. */
export const coreIsCurrent = (built, source, fast = false) => built?.source === source && (fast || built.optimised)

/** Compiles the core if its source has changed. File times cannot tell: a git clone makes them all alike. */
export function refreshCore(fast = false) {
  const built = builtCore()
  const source = coreFingerprint()
  if (coreIsCurrent(built, source, fast)) return
  if (hasRust()) buildCore(fast)
  else if (built?.source !== source)
    console.warn('The rules in crates/core have changed, but compiling them needs Rust: https://rustup.rs')
}

/** Rust makes programs for this computer. To compile for browsers it needs one more part, once. */
export function needTarget(target = 'wasm32-unknown-unknown') {
  const find = ['--print', 'target-libdir', '--target', target]
  if (existsSync(execFileSync('rustc', find, { cwd: root, env, encoding: 'utf8' }).trim())) return
  throw new Problem(`Rust cannot compile for browsers yet. Add that with: rustup target add ${target}`)
}

export function buildCore(fast = false) {
  if (!hasRust()) throw new Problem('Compiling the core needs Rust: https://rustup.rs')
  needTarget()
  runNode('tools/build-core.mjs', fast ? ['--fast'] : [])
}

/** Cargo knows what has changed, and is done at once when nothing has. */
export const buildServer = () => run('cargo', ['build', '--release', '-p', 'peerrealms-server', '--target-dir', target])

/** When one of these files and folders last changed. Only its folder shows that a file was deleted. */
export function lastChange(sources) {
  const inside = s => (statSync(s).isDirectory() ? readdirSync(s, { recursive: true }).map(f => join(s, f)) : [])
  return Math.max(...sources.flatMap(s => [s, ...inside(s)]).map(f => statSync(f).mtimeMs))
}

/** Whether any of these files and folders is newer than `made`. */
export const isOutdated = (made, sources) => !existsSync(made) || lastChange(sources) > statSync(made).mtimeMs

/** What the built page is made from. */
const clientParts = [
  'web/index.html',
  'web/src',
  'web/core',
  'web/public',
  'realms',
  'vite.config.ts',
  'cli/lib/realm-files.mjs',
  'tools/credits.mjs',
  'CREDITS.md',
  'LICENSE',
  'LICENSES',
  'package-lock.json',
]

function buildClient() {
  const sources = clientParts.map(part => join(root, part))
  if (!isOutdated(join(root, 'web/dist/index.html'), sources)) return
  console.log('Building the web client')
  runNode('node_modules/vite/bin/vite.js', ['build', '--logLevel', 'warn'])
}

/** Builds everything that this computer can. */
export function build() {
  refreshCore()
  if (hasRust()) buildServer()
  buildClient()
}
