/** Your own signalling relay, for offline/LAN networks: node host/relay.mjs [port] */
// First of all, because what is imported after it may already look at a setting.
import '../cli/lib/settings.mjs'
import { createWsRelayServer } from '@trystero-p2p/ws-relay/server'
import { ports } from '../cli/lib/ports.mjs'

const relay = createWsRelayServer({
  port: Number(process.argv[2] ?? ports.relay),
  host: process.env.BIND || '0.0.0.0',
})
await relay.ready
const { port } = /** @type {import('node:net').AddressInfo} */ (relay.address())
console.log(`signalling relay on ws://localhost:${port}
A page that is online needs a wss:// address: put a web server that adds https in front of port ${port}.`)
