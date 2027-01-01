import { copyFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { buildServer, hasRust, lastChange, refreshCore, serverFile } from '../lib/build.mjs'
import { isForPages, ports, serverPort } from '../lib/ports.mjs'
import { Problem } from '../lib/problem.mjs'
import { end, env, openBrowser, root, startNode, windows } from '../lib/run.mjs'
import { needPort, startServer, waitFor } from '../lib/server.mjs'

export const usage = 'npm run dev -- [--lan] [--port n] [--no-open]'
export const about = 'play and edit; everything reloads by itself'
/** So far the page stands above the central server, wherever that is. */
const ABOVE = ports.page - ports.server
export const takes = { lan: false, open: true, port: () => serverPort() + ABOVE }

/** What the rules and the central server are compiled from. */
const rustParts = ['crates', 'Cargo.toml', 'Cargo.lock'].map(part => join(root, part))

export default async function dev({ lan, open, port }) {
  const page = `http://localhost:${port}/`
  const behind = port - ABOVE
  if (!isForPages(port) || !isForPages(behind))
    throw new Problem(
      `This takes port ${port} for the page and ${behind} for its server, and one of them cannot be used. Choose another.`,
    )
  const rust = hasRust()
  // Clear of both ports of this one, and of those that are kept for more servers.
  const apart = isForPages(port + 2 * ABOVE) ? port + 2 * ABOVE : port - 2 * ABOVE
  const again = `npm run dev -- ${lan ? '--lan ' : ''}--port ${apart}`
  // Vite and the copies of the server below allow only one in each folder.
  const advise = () => `Stop that one, or, if it does not run in this folder, start on another port: ${again}`
  await needPort(port, advise, 'localhost')
  if (rust) await needPort(behind, advise)
  const last = lastChange(rustParts)
  refreshCore(true)
  if (rust) {
    buildServer()
    // Phones on your Wi-Fi come in through Vite.
    const start = () => startServer({ port: behind, proxy: lan, program: copyOfServer() })
    void watchRust(await start(), start, last)
  } else console.log('No Rust here, so no central server: Realms run inside the browser tab.')
  startNode('node_modules/vite/bin/vite.js', ['--port', String(port), ...(lan ? ['--host'] : [])], {
    env: rust ? { ...env, PEERREALMS_SERVER: `http://127.0.0.1:${behind}` } : env,
  })
  // Vite may listen on ::1 only. Node.js leaves that out of "localhost" in most containers.
  await waitFor([page, `http://[::1]:${port}/`])
  if (open) openBrowser(page)
  console.log(`\nEdit anything: TypeScript and Realm files update at once${rust ? ', Rust when it is compiled' : ''}.`)
  console.log('Ctrl+C stops.\n')
}

let copies = 0
/** While a program runs, Windows does not let cargo put a new one in its place. So the server runs from a copy. */
function copyOfServer() {
  const copy = join(root, 'target', `dev-server-${copies++ % 2}${windows ? '.exe' : ''}`)
  try {
    copyFileSync(serverFile, copy)
  } catch (e) {
    // What Windows and Linux say when the program there runs.
    if (!['EBUSY', 'ETXTBSY'].includes(e.code)) throw e
    throw new Problem('"npm run dev" runs in this folder already, and there can be only one. Stop that one first.')
  }
  return copy
}

/** Compiles the Rust code when it changes, for the page and for the central server, and starts that again. */
async function watchRust(server, start, last) {
  const made = () => statSync(serverFile).mtimeMs
  for (;;) {
    await sleep(700)
    try {
      const now = lastChange(rustParts)
      if (now === last) continue
      last = now
      const before = made()
      buildServer()
      // The page notices the new core and reloads. It also comes back by itself when the server was gone.
      refreshCore(true)
      if (made() === before) continue
      await end(server)
      server = await start()
      console.log('The new rules are running.')
    } catch (e) {
      console.error(`${e.message} The old rules stay.`)
    }
  }
}
