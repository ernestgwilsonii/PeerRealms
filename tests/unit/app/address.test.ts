import { beforeEach, describe, expect, test, vi } from 'vitest'
import { absolute, localName, onServer, parseAddress } from '../../../web/src/app/address.ts'
import '../../helpers/core.ts'

const KEY = 'AbCdEfGhIjKlMnOpQrStUv'
const garden = `p2p:garden~${KEY}`
beforeEach(() => vi.stubGlobal('location', new URL('http://localhost:15153/')))

describe('what people type or paste', () => {
  test.each(['realm:neon', garden, 'wss://example.org/ws/plaza', 'ws://192.168.1.20:15150/ws/plaza'])(
    '%s is an address already',
    address => {
      expect(parseAddress(address)).toBe(address)
    },
  )

  test.each([
    ['an invite link', `https://ann.github.io/PeerRealms/#${garden}`, garden],
    ['a link to this site', 'http://localhost:15153/?quality=low#realm:meadow', 'realm:meadow'],
    ["a link to a friend's server", 'https://ann.example/#realm:meadow', 'wss://ann.example/ws/meadow'],
    ['a link to a server on your Wi-Fi', 'http://192.168.1.20:15150/#realm:x', 'ws://192.168.1.20:15150/ws/x'],
    ['the end of a link', '#realm:meadow', 'realm:meadow'],
    ['spaces and a line break around it', `  ${garden}\n`, garden],
    ['a link that a chat app has encoded', `https://example.org/#p2p%3Agarden%7E${KEY}`, garden],
  ])('%s holds an address', (_, typed, address) => {
    expect(parseAddress(typed)).toBe(address)
  })

  test.each([
    ['nothing', ''],
    ['a lone #', '#'],
    ['a plain web page', 'https://example.org'],
    ['words', 'the realm next door'],
    ['a stray percent sign', '100%'],
    ['one address with another behind it', 'wss://example.org/ws/plaza#realm:neon'],
    ['a script', 'javascript:alert(1)'],
    ['a script behind a link', 'https://example.org/#javascript:alert(1)'],
    ['a link that is cut short', 'https://#realm:meadow'],
    ['HTML', 'realm:<img src=x onerror=alert(1)>'],
    ['a realm in your own browser, which no link may open', 'mine:diary'],
  ])('%s is no address', (_, typed) => {
    expect(parseAddress(typed)).toBe('')
  })
})

describe('"realm:neon" on a sign in another realm', () => {
  test.each([
    ["on somebody's computer", garden, `p2p:neon~${KEY}`],
    ['on a server', 'wss://example.org/ws/plaza', 'wss://example.org/ws/neon'],
    ['on a server in a folder', 'wss://example.org:8443/games/ws/plaza', 'wss://example.org:8443/games/ws/neon'],
    ['of this site', 'realm:meadow', 'realm:neon'],
    ['made in this browser', 'mine:diary', 'realm:neon'],
  ])('%s leads to a neighbour with the same host', (_, from, address) => {
    expect(absolute('realm:neon', from)).toBe(address)
  })

  test.each([garden, 'wss://example.org/ws/plaza'])('a whole address stays as it is: %s', address => {
    for (const from of ['wss://far.example/ws/x', `p2p:x~${KEY}`, 'realm:x'])
      expect(absolute(address, from)).toBe(address)
  })
})

describe('an address on a server', () => {
  test.each([
    ['wss://far.example/ws/garden', 'far.example', 'wss://far.example/ws/garden'],
    ['wss://FAR.example:443/ws/garden', 'far.example', 'wss://far.example/ws/garden'],
    ['ws://192.168.1.20:15150/ws/garden', '192.168.1.20:15150', 'ws://192.168.1.20:15150/ws/garden'],
  ])('%s is on %s', (address, host, href) => expect(onServer(address)).toMatchObject({ host, href }))

  test.each([garden, 'realm:meadow', 'mine:meadow', 'https://far.example/ws/garden', 'wss://', 'garden', ''])(
    '"%s" is no such address',
    address => expect(onServer(address)).toBeUndefined(),
  )
})

describe('the name in "realm:x" and "mine:x"', () => {
  test.each(['realm:neon', 'mine:neon'])('%s has one', address => {
    expect(localName(address)).toBe('neon')
  })

  // It becomes part of a file name and of a server address.
  test.each([
    'realm:../secrets',
    'realm:a/b',
    'realm:',
    'realm:Neon',
    'realm:index',
    `realm:${'x'.repeat(41)}`,
    'neon',
    'my realm:neon',
    garden,
  ])('%s has none', address => {
    expect(localName(address)).toBeUndefined()
  })
})
