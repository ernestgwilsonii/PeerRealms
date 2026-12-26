import { copyFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { buildServer, hasRust, lastChange, refreshCore, serverFile } from '../lib/build.mjs'
import { end, env, openBrowser, root, startNode, windows } from '../lib/run.mjs'
import { needPort, startServer, waitFor } from '../lib/server.mjs'

export const usage = 'npm run dev -- [--lan] [--no-open]'
export const about = 'play and edit; everything reloads by itself'
export const takes = { lan: false, open: true }

const page = 'http://localhost:7780/'
/** What the rules and the central server are compiled from. */
const rustParts = ['crates', 'Cargo.toml', 'Cargo.lock'].map(part => join(root, part))

export default async function dev({ lan, open }) {
  const rust = hasRust()
  const advice = 'Is PeerRealms still running in another window?'
  await needPort(7780, advice, 'localhost')
  if (rust) await needPort(7777, advice)
  const last = lastChange(rustParts)
  refreshCore(true)
  if (rust) {
    buildServer()
    // Phones on your Wi-Fi come in through Vite.
    const start = () => startServer({ port: 7777, proxy: lan, program: copyOfServer() })
    void watchRust(await start(), start, last)
  } else console.log('No Rust here, so no central server: Realms run inside the browser tab.')
  startNode('node_modules/vite/bin/vite.js', lan ? ['--host'] : [], {
    env: rust ? env : { ...env, PEERREALMS_NO_SERVER: '1' },
  })
  // Vite may listen on ::1 only. Node.js leaves that out of "localhost" in most containers.
  await waitFor([page, 'http://[::1]:7780/'])
  if (open) openBrowser(page)
  console.log(`\nEdit anything: TypeScript and Realm files update at once${rust ? ', Rust when it is compiled' : ''}.`)
  console.log('Ctrl+C stops.\n')
}

let copies = 0
/** While a program runs, Windows does not let cargo put a new one in its place. So the server runs from a copy. */
function copyOfServer() {
  const copy = join(root, 'target', `dev-server-${copies++ % 2}${windows ? '.exe' : ''}`)
  copyFileSync(serverFile, copy)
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
