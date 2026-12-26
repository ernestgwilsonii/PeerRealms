/** What is said at the door of a realm, before visitor and host have a connection of their own. */
import type { UserIdentity } from '@trystero-p2p/nostr'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { Hello, Link } from '../../../web/src/net/link.ts'
import { connectP2p, defaultNetwork, listenP2p, p2pAddress } from '../../../web/src/net/p2p.ts'
import { Connection } from '../../helpers/connection.ts'

/** Somebody at the door, which has checked that the user id is their own. */
type Person = { peerId: string; userId: string }

/** A door without a network: the test says who comes, and what they say. */
const door = {
  /** All that was said to others there. */
  said: [] as object[],
  meet: async (_who: Person) => {},
  hear: async (_message: object, _from: Person) => {},
}
vi.mock('@trystero-p2p/ws-relay', () => ({
  getRelaySockets: () => ({}),
  joinRoom: ({ rtcPolyfill: Rtc }: { rtcPolyfill: typeof Connection }) => ({
    ready: Promise.resolve(),
    leave: async () => {},
    onPeerJoin(meet: typeof door.meet) {
      door.meet = async who => {
        // What people say at the door goes over a connection too, so they have one before they meet.
        await new Rtc().setRemoteDescription({ type: 'answer', sdp: '' })
        await meet(who)
      }
    },
    makeAction: () => ({
      async send(message: object, { target }: { target: string }) {
        door.said.push({ to: target, ...message })
      },
      onMessage(hear: typeof door.hear) {
        door.hear = hear
      },
    }),
  }),
}))

/** Every connection that was made, oldest first. For a visitor, the last one is their own to the host. */
let made: Connection[]
beforeEach(() => {
  made = []
  door.said = []
})
const rtc = class extends Connection {
  constructor() {
    super()
    made.push(this)
  }
} as unknown as typeof RTCPeerConnection

const net = { ...defaultNetwork, relays: ['ws://relay.example'], iceServers: [] }
const hello: Hello = { name: 'Ann', color: '#ff8800', key: '' }
const host: Person = { peerId: 'host', userId: 'AbCdEfGhIjKlMnOpQrSt09' }
const stranger: Person = { peerId: 'stranger', userId: 'ZzCdEfGhIjKlMnOpQrSt09' }

describe('a visitor', () => {
  let realms = 0
  /** Each time at another realm: a visit that a failed test leaves unfinished would take this one over. */
  const knock = () => connectP2p(p2pAddress(`realm-${realms++}`, host.userId), hello, net, 25_000, rtc)

  test('talks only to whoever has proven to be the host, and believes nobody else', async () => {
    const visit = knock()
    await door.meet(stranger)
    expect(door.said).toEqual([])
    await door.meet(host)
    expect(door.said).toMatchObject([{ to: 'host', hello, sdp: { type: 'offer' } }])

    const own = made.at(-1)!
    await door.hear({ ice: 'to the stranger' }, stranger)
    await door.hear({ sdp: { type: 'answer', sdp: 'of the stranger' } }, stranger)
    expect(own.remoteDescription).toBeUndefined()
    await door.hear({ sdp: { type: 'answer', sdp: 'of the host' } }, host)
    expect(own.remoteDescription).toEqual({ type: 'answer', sdp: 'of the host' })
    expect(own.ways).toEqual([])
    own.open()
    await visit
  })

  test('remembers the ways to the host that arrive before its answer', async () => {
    const visit = knock()
    await door.meet(host)
    await door.hear({ ice: 'first' }, host)
    await door.hear({ sdp: { type: 'answer', sdp: '' } }, host)
    await door.hear({ ice: 'second' }, host)
    const own = made.at(-1)!
    expect(own.ways).toEqual(['first', 'second'])
    own.open()
    await visit
  })

  test.each([
    ['its host did not answer', 'takes no notice, such as one with another version', []],
    ['the networks blocked a direct connection', 'answers, and nothing gets through', [{ type: 'answer', sdp: '' }]],
  ])('is told that %s when the host %s', async (why, _, answers) => {
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const visit = knock()
    await door.meet(host)
    for (const sdp of answers) await door.hear({ sdp }, host)
    vi.advanceTimersByTime(25_000)
    await expect(visit).rejects.toThrow(`Found the realm, but ${why}`)
  })
})

describe('a host', () => {
  const offer = { v: '1', hello, sdp: { type: 'offer', sdp: '' } }
  const [ann, bob] = ['ann', 'bob'].map(peerId => ({ ...stranger, peerId }))

  /** Everybody who came in. */
  let arrived: Link[]
  beforeEach(async () => {
    arrived = []
    const identity = { userId: host.userId } as UserIdentity
    const home = await listenP2p('meadow', identity, link => arrived.push(link), net, rtc)
    return home.close
  })

  test('answers visitors who speak the same version, and no others', async () => {
    for (const v of ['0', '2', undefined]) await door.hear({ ...offer, v }, ann)
    expect(door.said).toEqual([])
    await door.hear(offer, ann)
    expect(door.said).toMatchObject([{ to: 'ann', sdp: { type: 'answer' } }])
  })

  test('remembers the ways to a visitor that arrive while it is still reading the offer', async () => {
    await Promise.all([door.hear(offer, ann), door.hear({ ice: 'first' }, ann)])
    await door.hear({ ice: 'second' }, ann)
    expect(made[0].ways).toEqual(['first', 'second'])
  })

  test('has at most fifty people on their way in, so that a crowd cannot bring it down', async () => {
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const crowd = Array.from({ length: 60 }, (_, i) => ({ ...stranger, peerId: `${i}` }))
    for (const person of crowd) await door.hear(offer, person)
    expect(made).toHaveLength(50)
    // One of them is in, and leaves room for the next.
    made[0].open()
    expect(arrived).toHaveLength(1)
    await door.hear(offer, crowd[50])
    expect(made).toHaveLength(51)
    // And so do those who never got through.
    vi.advanceTimersByTime(31_000)
    for (const person of crowd) await door.hear(offer, person)
    expect(made).toHaveLength(101)
  })

  test('gives up on a visitor who does not get through within 30 seconds, and only on that one', async () => {
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    await door.hear(offer, ann)
    await door.hear(offer, bob)
    made[0].open()
    vi.advanceTimersByTime(29_000)
    expect(made.map(connection => connection.closed)).toEqual([false, false])
    vi.advanceTimersByTime(2_000)
    expect(made.map(connection => connection.closed)).toEqual([false, true])
  })

  test('lets a visitor who did not get through try again at once', async () => {
    await door.hear(offer, ann)
    await door.hear(offer, ann)
    expect(made.map(connection => connection.closed)).toEqual([true, false])
    made[1].open()
    expect(arrived).toHaveLength(1)
  })

  test('hangs up on a visitor who sends more than fits into one message', async () => {
    await door.hear(offer, ann)
    made[0].open()
    made[0].channels.main.onmessage({ data: '+the first of many pieces' })
    expect(made[0].closed).toBe(true)
  })
})
