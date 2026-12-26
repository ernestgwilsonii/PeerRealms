/** A network of our own, inside the test: one signalling relay, and nothing on the internet. */
import { createWsRelayServer } from '@trystero-p2p/ws-relay/server'
import { defaultNetwork, type Network } from '../../web/src/net/p2p.ts'

export async function ownNetwork() {
  const relay = createWsRelayServer({ port: 0, host: '127.0.0.1' })
  await relay.ready
  const { port } = relay.address() as { port: number }
  const net: Network = { ...defaultNetwork, relays: [`ws://127.0.0.1:${port}`], iceServers: [] }
  return { net, close: () => relay.close() }
}
