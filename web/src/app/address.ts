/** Realm addresses as text: reading what people type, and working out what "realm:x" means where you are. */
import { clean_address } from '../../core/peerrealms_core.js'
import { p2pAddress, parseP2p } from '../net/p2p.ts'
import { isRealmName } from '../shared/realm-name.ts'

/** Where the server of a site has its realms. */
export const serverOf = ({ protocol, host }: Pick<URL, 'protocol' | 'host'>) =>
  `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/ws/`

/** The address of a realm on a server, written as browsers do. Undefined when it is anything else. */
export function onServer(address: string) {
  try {
    const url = new URL(address)
    return /^wss?:$/.test(url.protocol) ? url : undefined
  } catch {
    return undefined
  }
}

/** Reads an address, "#address" or a whole invite link. Empty when it holds no address. */
export function parseAddress(text: string) {
  const raw = text.trim()
  try {
    if (!/^https?:/.test(raw)) return clean_address(decodeURIComponent(raw.replace(/^#/, '')))
    const link = new URL(raw)
    const address = clean_address(decodeURIComponent(link.hash.slice(1)))
    // "realm:x" in a link to another site is on the server of that site.
    return link.host === location.host ? address : absolute(address, serverOf(link))
  } catch {
    return '' // a stray %, or half a link
  }
}

/** "realm:x" means another realm with the same host as the one you are in. */
export function absolute(address: string, from: string) {
  if (!address.startsWith('realm:')) return address
  const name = address.slice(6)
  const p2p = parseP2p(from)
  if (p2p) return p2pAddress(name, p2p.host)
  if (/^wss?:/.test(from)) return from.replace(/[^/]*$/, () => name)
  return address
}

/** The x of "realm:x" or "mine:x". Undefined when it is something else, or no name for a realm. */
export function localName(address: string) {
  const name = /^(?:realm|mine):(.*)$/.exec(address)?.[1]
  return name && isRealmName(name) ? name : undefined
}
