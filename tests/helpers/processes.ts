/** Runs this project's own scripts as real processes. */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { root } from './core.ts'

const first = ['offline.mjs', 'stoppable.mjs'].flatMap(file => ['--import', new URL(file, import.meta.url).href])

/**
 * Starts a script, such as "host/host.mjs", without internet. Whoever starts one also stops it, whatever
 * happens in between.
 */
export function start(script: string, args: string[] = [], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [...first, join(root, script), ...args], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  let said = ''
  const hear = (data: Buffer) => {
    said += data
  }
  child.stdout!.on('data', hear)
  child.stderr!.on('data', hear)
  const ended = new Promise<number | null>(done => child.on('close', done))
  return {
    /** Everything it has printed so far. */
    get said() {
      return said
    },
    /** Its exit code, once it has ended. Null when it was stopped from outside. */
    ended,
    /** The first message it sends us. */
    message: () =>
      new Promise<any>((resolve, reject) => {
        const fail = (why: string) => reject(new Error(`${script} ${why}. It said:\n${said}`))
        const late = setTimeout(fail, 30_000, 'sent no message')
        child.once('message', resolve)
        ended.then(code => fail(`ended with code ${code}`)).finally(() => clearTimeout(late))
      }),
    /** Asks it to stop, and insists after a while. On a busy computer Node alone needs seconds to end. */
    async stop() {
      child.send('stop', () => {}) // no matter if it has ended already
      const insist = setTimeout(() => child.kill('SIGKILL'), 10_000)
      await ended
      clearTimeout(insist)
    },
  }
}
