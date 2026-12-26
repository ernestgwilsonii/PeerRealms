import { createUserIdentity } from '@trystero-p2p/nostr'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { RTCPeerConnection as NodeConnection } from '../../../host/lib/webrtc.mjs'
import type { Link } from '../../../web/src/net/link.ts'
import {
  connectP2p,
  defaultNetwork,
  findsRelay,
  listenP2p,
  type Network,
  p2pAddress,
  parseP2p,
  publicLink,
} from '../../../web/src/net/p2p.ts'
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

describe('a link for everybody', () => {
  const address = p2pAddress('meadow', someone)
  const link = (settings: object) =>
    publicLink({ ...defaultNetwork, page: 'https://worlds.example/play/', ...settings }, address)
  /** What the network.json of that page says. */
  let theirs: unknown
  const ask = vi.fn(async () => Response.json(theirs))
  beforeEach(() => {
    ask.mockClear()
    vi.stubGlobal('fetch', ask)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test.each([
    ['https://worlds.example/play/', 'https://worlds.example/play/'],
    ['https://worlds.example/play', 'https://worlds.example/play/'],
    ['https://worlds.example', 'https://worlds.example/'],
    ['https://worlds.example/play/index.html', 'https://worlds.example/play/index.html'],
  ])('leads to the realm on %s', async (page, there) => {
    expect(await link({ page })).toBe(`${there}#${address}`)
    // Nearly everybody has the same page and appId. No need to tell that page who hosts.
    expect(ask).not.toHaveBeenCalled()
  })

  test.each([
    ['there is no such page', ''],
    ['the settings name something else', 'worlds.example/play/'],
    ['the settings do not even name a text', null],
    ['the page has no https, which peer-to-peer needs', 'http://worlds.example/play/'],
  ])('is left out when %s', async (_, page) => {
    expect(await link({ page })).toBe('')
  })

  test('names the relays where the host waits, as far as a page with https may use them', async () => {
    const [one, two] = ['wss://one.example', 'wss://two.example/relay?key=a&b']
    const { hash, searchParams } = new URL(await link({ relays: [one, 'ws://192.168.1.5:7790', two] }))
    expect(searchParams.getAll('relay')).toEqual([one, two])
    expect(hash).toBe(`#${address}`)
    expect(await link({ relays: ['ws://192.168.1.5:7790'] })).toBe('')
  })

  test.each([
    ['is left out when that page has another appId', { appId: 'peerrealms/v1' }, false],
    ['is left out when that page leaves its appId as it was', {}, false],
    ['is left out when that page has no settings to speak of', null, false],
    ['is there when that page has the same appId', { appId: 'ours' }, true],
  ])('of a copy with an appId of its own %s', async (_, settings, works) => {
    theirs = settings
    expect(await link({ appId: 'ours', page: 'https://worlds.example/play' })).toBe(
      works ? `https://worlds.example/play/#${address}` : '',
    )
    expect(String(ask.mock.calls.at(-1)?.at(0))).toBe('https://worlds.example/play/network.json')
  })

  test.each([404, 200])(
    'of a copy with an appId of its own is left out when another page answers: %i',
    async status => {
      ask.mockResolvedValueOnce(new Response('<!doctype html>', { status }))
      expect(await link({ appId: 'ours' })).toBe('')
    },
  )

  test('of a copy with an appId of its own is there when that page cannot be asked', async () => {
    ask.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await link({ appId: 'ours' })).toBe(`https://worlds.example/play/#${address}`)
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
