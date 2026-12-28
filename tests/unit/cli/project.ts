/** A copy of the project in a temporary folder, to run commands in: what somebody has after `git clone`. */
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { coreFingerprint } from '../../../tools/core-fingerprint.mjs'
import { root } from '../../helpers/core.ts'

const parts = [
  'CREDITS.md',
  'Cargo.lock',
  'Cargo.toml',
  'LICENSE',
  'LICENSES',
  'cli',
  'crates/core',
  'host',
  'package-lock.json',
  'package.json',
  'ports.json',
  'realms',
  'tools',
  'vite.config.ts',
  'web/core',
  'web/index.html',
  'web/public/network.json',
  'web/src',
]

export class Project {
  /** The real path: a short or linked one looks like another folder to Vite. */
  folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'peerrealms-cli-')))
  private packages = join(this.folder, 'node_modules')

  constructor() {
    for (const part of parts) cpSync(join(root, part), join(this.folder, part), { recursive: true })
    // Its compiled core fits its rules, also while you change those and have not compiled them yet.
    this.write('web/core/build.json', JSON.stringify({ source: coreFingerprint(), optimised: true }))
  }

  /** What `npm install` does, in no time. */
  install() {
    symlinkSync(join(root, 'node_modules'), this.packages, 'junction')
  }

  /** A web client that never needs to be built again, so that no test waits for Vite. */
  pretendBuilt(page: string) {
    this.write('web/dist/index.html', page)
    const later = new Date(Date.now() + 1e9)
    utimesSync(join(this.folder, 'web/dist/index.html'), later, later)
  }

  write(file: string, text: string) {
    mkdirSync(dirname(join(this.folder, file)), { recursive: true })
    writeFileSync(join(this.folder, file), text)
  }

  read(file: string) {
    return readFileSync(join(this.folder, file), 'utf8')
  }

  /** Runs a command to its end. It finds no other programs, so no Rust either. */
  run(args: string[], env = {}) {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['cli/realms.mjs', ...args], {
      ...this.options(env),
      encoding: 'utf8',
    })
    return { code: status, out: stdout, error: stderr }
  }

  /** Runs a command that does not end by itself, and calls `then` once it has said `ready`. */
  async during(args: string[], ready: string, then: (said: string) => Promise<void>, env = {}) {
    const child = spawn(process.execPath, ['cli/realms.mjs', ...args], this.options(env))
    const closed = once(child, 'close')
    let said = ''
    child.stdout.on('data', text => (said += text))
    child.stderr.on('data', text => (said += text))
    try {
      while (!said.includes(ready)) {
        const ended = await Promise.race([once(child.stdout, 'data').then(() => false), closed.then(() => true)])
        if (ended) throw new Error(`It ended without saying "${ready}":\n${said}`)
      }
      await then(said)
    } finally {
      child.kill()
      await closed
    }
  }

  remove() {
    // The link first and by itself, so that nothing can follow it into the real packages.
    if (existsSync(this.packages)) unlinkSync(this.packages)
    rmSync(this.folder, { recursive: true, maxRetries: 5 })
  }

  private options(more = {}) {
    const nowhere = join(this.folder, 'nowhere')
    // npm sets INIT_CWD, also for these tests. It would point at the real project.
    const mine = { INIT_CWD: undefined, PATH: nowhere, CARGO_HOME: nowhere, PEERREALMS_PORT: undefined }
    const env = { ...process.env, ...mine, ...more }
    // A command that should have ended, but runs on, fails its test instead of holding up all the others.
    return { cwd: this.folder, env, timeout: 40_000 }
  }
}
