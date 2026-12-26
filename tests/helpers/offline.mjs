/**
 * Whoever loads this finds no other computer by name, as if there were no internet. Every script that a test starts
 * loads it first. Otherwise each host would ask the public STUN servers in web/public/network.json for help.
 */
import dns from 'node:dns'
import { syncBuiltinESMExports } from 'node:module'
import { isIP } from 'node:net'

const { lookup, promises } = dns
const lookupSoon = promises.lookup
const unknown = name => Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' })

dns.lookup = (name, ...rest) => (isIP(name) ? lookup(name, ...rest) : rest.at(-1)(unknown(name)))
promises.lookup = async (name, options) => {
  if (!isIP(name)) throw unknown(name)
  return lookupSoon(name, options)
}
syncBuiltinESMExports()
