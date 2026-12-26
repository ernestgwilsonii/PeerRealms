import { createUserIdentity } from '@trystero-p2p/nostr'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { RTCPeerConnection as NodeConnection } from '../../../host/lib/webrtc.mjs'
import type { Link } from '../../../web/src/net/link.ts'
import { connectP2p, findsRelay, listenP2p, type Network, p2pAddress, parseP2p } from '../../../web/src/net/p2p.ts'
import { ownNetwork } from '../../helpers/network.ts'

const someone = 'AbCdEfGhIjKlMnOpQrSt09'
const hello = { name: 'Ann', color: '#ff8800', key: '' }
const rtc = NodeConnection as unknown as typeof RTCPeerConnection

describe('addresses', () => {
  test('an address leads back to the realm and the host it was made for', () => {
    for (const room of ['meadow', 'my-realm-2', '0', 'a'.repeat(40)]) {
      expect(parseP2p(p2pAddress(room, someone))).toEqual({ room, host: someone })
    }
  })

  test.each([
    ['capitals in the name', `p2p:Meadow~${someone}`],
    ['no name', `p2p:~${someone}`],
    ['a name that is too long', `p2p:${'a'.repeat(41)}~${someone}`],
    ['a path instead of a name', `p2p:../secrets~${someone}`],
    ['a path with a percent sign', `p2p:%2e%2e~${someone}`],
    ['a key that is too short', `p2p:meadow~${someone.slice(1)}`],
    ['a key that is too long', `p2p:meadow~${someone}x`],
    ['other signs in the key', `p2p:meadow~${someone.slice(1)}/`],
    ['no key', 'p2p:meadow'],
    ['a space in front', ` p2p:meadow~${someone}`],
    ['a space behind', `p2p:meadow~${someone} `],
    ['a line break behind', `p2p:meadow~${someone}\n`],
    ['a space inside', `p2p:mea dow~${someone}`],
    ['another kind of address', 'wss://example.com/ws/meadow'],
    ['nothing at all', ''],
  ])('not an address: %s', (_, text) => {
    expect(parseP2p(text)).toBeNull()
  })
})

describe('visiting', () => {
  // Nobody is home here.
  let net: Network
  beforeAll(async () => {
    const network = await ownNetwork()
    net = network.net
    return network.close
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** What a visit has come to by now, without waiting for the network. */
  const atOnce = (visit: Promise<Link>) =>
    Promise.race([visit.catch(e => e.message), new Promise(done => setImmediate(done, 'still trying'))])

  test('a bad address is refused at once', async () => {
    expect(await atOnce(connectP2p('p2p:meadow', hello, net, 300, rtc))).toBe('That is not a realm address')
  })

  test('a page without https is refused at once, with the reason', async () => {
    vi.stubGlobal('crypto', {})
    const visit = connectP2p(p2pAddress('meadow', someone), hello, net, 300, rtc)
    expect(await atOnce(visit)).toBe('Peer-to-peer realms need an https page (or localhost)')
  })

  test('a realm that nobody hosts is reported as not online', async () => {
    const visit = connectP2p(p2pAddress('meadow', someone), hello, net, 300, rtc)
    await expect(visit).rejects.toThrow('That realm is not online')
  })

  test('whether hosts and visitors can find each other is known soon after a realm has opened', async () => {
    const door = await listenP2p('meadow', await createUserIdentity(), () => {}, net, rtc)
    expect(await findsRelay(net)).toBe(true)
    await door.close()
  })

  test('a realm that this very tab hosts is refused at once, until it closes', async () => {
    const door = await listenP2p('meadow', await createUserIdentity(), () => {}, net, rtc)
    expect(await atOnce(connectP2p(door.address, hello, net, 300, rtc))).toMatch('This tab hosts that realm')
    await door.close()
    await expect(connectP2p(door.address, hello, net, 300, rtc)).rejects.toThrow('That realm is not online')
  })

  test('visiting a realm twice at the same time: the second visit takes over', async () => {
    const address = p2pAddress('meadow', someone)
    const first = connectP2p(address, hello, net, 300, rtc)
    const second = connectP2p(address, hello, net, 300, rtc)
    expect(await atOnce(first)).toBe('Another visit to this realm took over')
    await expect(second).rejects.toThrow('That realm is not online')
    // And nothing is left behind that would stop the next one.
    await expect(connectP2p(address, hello, net, 300, rtc)).rejects.toThrow('That realm is not online')
  })
})
