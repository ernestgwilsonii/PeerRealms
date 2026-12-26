/** Where hosts and visitors find each other. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultNetwork } from '../../web/src/net/p2p.ts'
import { Problem } from './problem.mjs'

const usual = join(import.meta.dirname, '../../web/public/network.json')

/** Tells whoever hosts when nobody can find their realms, and when that is over. */
export function watchRelays(online, say) {
  let before = true
  return setInterval(() => {
    const now = online()
    if (before && !now) say('No relay can be reached, so nobody new can find your realms. Is this computer online?')
    if (!before && now) say('A relay answers again. Your realms can be found.')
    before = now
  }, 5000)
}

/** The settings of the web page, so that its players can visit. PEERREALMS_RELAY replaces the relays. */
export function loadNetwork(file = usual) {
  let settings
  try {
    settings = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Problem(`Cannot use the network settings in ${file}: ${e.message}`)
  }
  const network = { ...defaultNetwork, ...settings }
  if (process.env.PEERREALMS_RELAY) network.relays = [process.env.PEERREALMS_RELAY]
  return network
}
