/** The style of the Rust code, and the tests of the rules and the server: npm run test:rust */
import { spawnSync } from 'node:child_process'
import { env, root } from '../cli/lib/run.mjs'

const commands = [
  'fmt --all --check',
  'clippy --workspace --all-targets -- -D warnings',
  // Nothing else compiles `wasm.rs`: only browsers use it.
  'clippy -p peerrealms-core --target wasm32-unknown-unknown -- -D warnings',
  'test --workspace',
]
for (const command of commands) {
  const { status, error } = spawnSync('cargo', command.split(' '), { cwd: root, env, stdio: 'inherit' })
  if (error) console.error('Testing the Rust code needs Rust: https://rustup.rs')
  if (status !== 0) process.exit(status ?? 1)
}
