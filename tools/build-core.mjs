/** Rust to WASM for the browser: node tools/build-core.mjs [--fast]. `--fast` skips the size optimisation. */
import { execFileSync } from 'node:child_process'
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { coreFingerprint, coreRecord } from './core-fingerprint.mjs'
import { writeCoreLicences } from './core-licences.mjs'

const root = resolve(import.meta.dirname, '..')
const fast = process.argv.includes('--fast')
const profile = fast ? 'wasm-dev' : 'wasm'
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo')
const env = {
  ...process.env,
  PATH: join(cargoHome, 'bin') + delimiter + process.env.PATH,
  // Error messages inside the core name source files; keep this computer's folders out of them.
  CARGO_ENCODED_RUSTFLAGS: [`--remap-path-prefix=${cargoHome}=cargo`, `--remap-path-prefix=${root}=peerrealms`].join(
    '\x1f',
  ),
}
/** Runs a program. When it fails, it has said itself what is wrong. */
function run(cmd, args) {
  try {
    execFileSync(cmd, args, { cwd: root, stdio: 'inherit', env })
  } catch {
    process.exit(1)
  }
}

// It has to be the version that the core is linked with. Better to know before the long part.
const bindgen = /^wasm-bindgen = "=(.*)"/m.exec(readFileSync(join(root, 'crates/core/Cargo.toml'), 'utf8'))[1]
try {
  const said = execFileSync('wasm-bindgen', ['--version'], { env, encoding: 'utf8', stdio: 'pipe' })
  if (said.trim() !== `wasm-bindgen ${bindgen}`) throw new Error(said)
} catch {
  console.error(
    `This needs wasm-bindgen ${bindgen}. Install it with:\n  cargo install wasm-bindgen-cli --version ${bindgen} --locked`,
  )
  process.exit(1)
}

const target = 'wasm32-unknown-unknown'
run('cargo', ['build', '-p', 'peerrealms-core', '--target', target, '--profile', profile, '--target-dir', 'target'])
const built = `target/${target}/${profile}/peerrealms_core.wasm`
run('wasm-bindgen', [built, '--target', 'web', '--out-dir', 'web/core'])
const wasm = join(root, 'web/core/peerrealms_core_bg.wasm')
if (!fast) {
  console.log('Making it smaller and faster, which can take some minutes')
  run(process.execPath, [join(root, 'node_modules/binaryen/bin/wasm-opt'), wasm, '-O3', '-o', `${wasm}.opt`])
  renameSync(`${wasm}.opt`, wasm)
  writeCoreLicences(env)
}
writeFileSync(coreRecord, `${JSON.stringify({ source: coreFingerprint(), optimised: !fast }, null, 2)}\n`)
console.log(`core ready: ${(statSync(wasm).size / 1024).toFixed(0)} KB`)
