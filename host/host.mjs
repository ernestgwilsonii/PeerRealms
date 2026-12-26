/**
 * Headless peer-to-peer host: keeps your realms open to the network from
 * this computer. Needs no port forwarding, account or server.
 *
 *   node host/host.mjs <realm> [more realms]
 */
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { hasRelay } from '../web/src/net/p2p.ts'
import { isRealmName } from '../web/src/shared/realm-name.ts'
import { loadIdentity } from './lib/identity.mjs'
import { loadNetwork, watchRelays } from './lib/network.mjs'
import { openRealm } from './lib/open-realm.mjs'
import { Problem } from './lib/problem.mjs'

const dir = resolve(process.env.PEERREALMS_DIR ?? join(import.meta.dirname, '../realms'))
const names = new Set(process.argv.slice(2).map(name => name.replace(/\.json$/, '')))
if (!names.size) names.add('meadow')

const open = []
let watch
try {
  const files = readdirSync(dir).filter(file => file.endsWith('.json'))
  const known = files.map(file => file.slice(0, -'.json'.length)).filter(isRealmName)
  for (const name of names)
    if (!known.includes(name))
      throw new Problem(`No realm called "${name}" in ${dir}. These are there: ${known.sort().join(', ')}`)
  const network = loadNetwork()
  const me = await loadIdentity()
  // All at once: each may have to wait for a page that is slow.
  open.push(...(await Promise.all([...names].map(name => openRealm(join(dir, `${name}.json`), me, network)))))
  watch = watchRelays(() => hasRelay(network), console.log)
} catch (e) {
  console.error(e instanceof Problem ? e.message : e)
  process.exit(1)
}
process.send?.({ address: open[0].address, addresses: open.map(o => o.address) })
console.log(
  open[0].link
    ? '\nAnyone can visit by opening a link. To lead a PeerGate to a realm, give it the address.'
    : '\nAnyone can visit by pasting an address into "Visit a friend\'s realm", or by building a PeerGate to it.',
)

/** Says goodbye to everyone first. Then nothing is left to do, and the process ends by itself. */
function stop() {
  clearInterval(watch)
  for (const realm of open) realm.close().catch(() => {})
  // Only in case something hangs. Ending like this in the middle of things can crash Node on Windows.
  setTimeout(() => process.exit(), 1500).unref()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
