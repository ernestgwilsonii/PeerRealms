/** Where the programs listen. `ports.json` says it once, for the commands, the page, the server and the documents. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ports, serverPort } from '../../../cli/lib/ports.mjs'
import { Problem } from '../../../cli/lib/problem.mjs'
import { root } from '../../helpers/core.ts'

const [first, last] = ports.others
const all = [ports.server, first, last, ports.page, ports.relay, ports.tests]

describe('the ports', () => {
  it('are the ones that people have written down', () => {
    expect([ports.server, first, last]).toEqual([15150, 15151, 15159])
  })

  it('leave room beside the server for more of them, which nothing else takes', () => {
    expect(new Set(all).size).toBe(all.length)
    expect(first).toBe(ports.server + 1)
    for (const port of [ports.page, ports.relay, ports.tests]) expect(port >= first && port <= last).toBe(false)
  })

  it('need no special rights, and are none that a system hands out by itself or a browser refuses', () => {
    // Linux hands out 32768 to 60999, Windows and macOS 49152 to 65535.
    for (const port of all) expect(port > 1023 && port < 32768).toBe(true)
    // From the list of bad ports in the Fetch standard, those above 1023.
    const refused = [1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6679, 6697, 10080]
    for (const port of all) expect(refused.includes(port) || (port >= 6665 && port <= 6669)).toBe(false)
  })
})

describe('the port of the server', () => {
  it('is the usual one unless PEERREALMS_PORT names another', () => {
    expect(serverPort({})).toBe(ports.server)
    expect(serverPort({ PEERREALMS_PORT: '8000' })).toBe(8000)
  })

  it('bears the space that Command Prompt leaves behind it, and an empty one is none', () => {
    expect(serverPort({ PEERREALMS_PORT: '8000 ' })).toBe(8000)
    for (const nothing of ['', ' ']) expect(serverPort({ PEERREALMS_PORT: nothing })).toBe(ports.server)
  })

  it.each(['eighty', '0', '-1', '80.5', '65536', '80 81'])('is never %s, and the message names the setting', wish => {
    const asked = () => serverPort({ PEERREALMS_PORT: wish })
    expect(asked).toThrow(Problem)
    expect(asked).toThrow(`PEERREALMS_PORT is "${wish}", which is not a port. Choose a number from 1 to 65535.`)
  })
})

describe('what is written elsewhere', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(file => file && existsSync(join(root, file)))
  /** Line by line, up to where a Rust file has its own tests: tests may say what they expect. */
  const lines = (which: RegExp) =>
    files
      .filter(file => which.test(file) && !file.includes('/tests/'))
      .flatMap(file =>
        readFileSync(join(root, file), 'utf8')
          .split('#[cfg(test)]')[0]
          .split('\n')
          .map((text, i) => ({ at: `${file}:${i + 1}`, text })),
      )

  it('no program has a port of its own: it asks the list', () => {
    const programs =
      /^(cli|host|tools|web\/src|crates\/\w+\/src|\.claude\/skills\/.*\/scripts)\/|^(vite|vitest)\.config/
    const own = new RegExp(`\\b(${all.join('|')})\\b|(localhost|127\\.0\\.0\\.1|::1\\]):\\d`)
    const found = lines(programs).filter(({ text }) => own.test(text))
    expect(lines(programs).length).toBeGreaterThan(10_000)
    expect(found.map(({ at, text }) => `${at} ${text.trim()}`)).toEqual([])
  })

  it('the documents name only ports from the list, so none is left from another time', () => {
    const between = Array.from({ length: last - first + 1 }, (_, i) => first + i)
    // A second copy of the project beside the first one moves both of its ports, and a second relay is the next one.
    const more = [ports.page + 20, ports.server + 20, ports.relay + 1]
    const known = new Set([...all, ...between, ...more])
    const named =
      /(?:localhost|127\.0\.0\.1|\d+\.\d+\.\d+\.\d+|::1\]):(\d+)|--port[ =](\d+)|PEERREALMS_PORT ?= ?'?(\d+)/g
    const documents = lines(/\.md$|^\.env\.example$/)
    const seen = documents.flatMap(({ at, text }) =>
      [...text.matchAll(named)].map(m => ({ at, port: +(m[1] ?? m[2] ?? m[3]) })),
    )
    expect(seen.length).toBeGreaterThan(30)
    expect(seen.filter(({ port }) => !known.has(port))).toEqual([])
  })

  it('the table of all ports has them all', () => {
    const table = readFileSync(join(root, 'docs/server.md'), 'utf8')
    const rows = [...table.matchAll(/^\| (\d+)(?: to (\d+))? +\|/gm)].map(([, from, to]) => (to ? [+from, +to] : +from))
    expect(rows).toEqual([ports.server, ports.others, ports.page, ports.relay, ports.tests, 443])
  })
})
