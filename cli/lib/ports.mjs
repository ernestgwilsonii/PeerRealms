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

/** Browsers open no page at these, because other programs talk there. The list is from the Fetch standard. */
const refused = new Set(
  `1 7 9 11 13 15 17 19 20 21 22 23 25 37 42 43 53 69 77 79 87 95 101 102 103 104 109 110 111 113 115 117 119 123 135 137
  139 143 161 179 389 427 465 512 513 514 515 526 530 531 532 540 548 554 556 563 587 601 636 989 990 993 995 1719 1720
  1723 2049 3659 4045 4190 5060 5061 6000 6566 6665 6666 6667 6668 6669 6679 6697 10080`
    .split(/\s+/)
    .map(Number),
)
/** Whether a page can stand there. */
export const isForPages = port => isPort(port) && !refused.has(port)

/** Where the central server listens if nobody types a port: at PEERREALMS_PORT, or else at the usual one. */
export function serverPort(env = process.env) {
  // In Command Prompt, "set PEERREALMS_PORT=8000 && npm start" leaves a space behind the number.
  const wish = env.PEERREALMS_PORT?.trim()
  if (!wish) return ports.server
  if (!isPort(Number(wish))) throw new Problem(`PEERREALMS_PORT is "${wish}", which is not a port. ${CHOOSE}`)
  return Number(wish)
}
