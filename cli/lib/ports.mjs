/** Which program listens where. The numbers are in `ports.json` and nowhere else, also for the server written in Rust. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Problem } from './problem.mjs'
import { root } from './run.mjs'

/**
 * `server`: the central server, which hands out the page as well. `others`: the first and the last port that are kept
 * for more of them on one computer. `page`: the page that reloads as you save. `relay`: a relay of your own, where peers
 * find each other. `tests`: the browser tests.
 */
export const ports = JSON.parse(readFileSync(join(root, 'ports.json'), 'utf8'))

export const isPort = port => Number.isInteger(port) && port >= 1 && port <= 65535
export const CHOOSE = 'Choose a number from 1 to 65535.'

/** Where the central server listens if nobody types a port: at PEERREALMS_PORT, or else at the usual one. */
export function serverPort(env = process.env) {
  // In Command Prompt, "set PEERREALMS_PORT=8000 && npm start" leaves a space behind the number.
  const wish = env.PEERREALMS_PORT?.trim()
  if (!wish) return ports.server
  if (!isPort(Number(wish))) throw new Problem(`PEERREALMS_PORT is "${wish}", which is not a port. ${CHOOSE}`)
  return Number(wish)
}
