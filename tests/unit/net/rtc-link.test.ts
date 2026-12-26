import { createSocket } from 'node:dgram'
import dns from 'node:dns'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RTCPeerConnection as NodeConnection } from '../../../host/lib/webrtc.mjs'
import type { Link } from '../../../web/src/net/link.ts'
import { rtcLink } from '../../../web/src/net/rtc-link.ts'
import { Connection } from '../../helpers/connection.ts'
import '../../helpers/offline.mjs'
import { soon } from '../../helpers/soon.ts'

const cleanUp: (() => unknown)[] = []
afterEach(async () => {
  for (const undo of cleanUp.splice(0)) await undo()
})

/** Real WebRTC, but only over this computer's own loopback address. */
function connection(iceServers: RTCIceServer[] = []) {
  const pc = new NodeConnection({
    iceServers,
    iceInterfaceAddresses: { udp4: '127.0.0.1' },
    iceUseIpv6: false,
    iceGatheringCompletion: 'blocking',
  })
  cleanUp.push(() => pc.close())
  return pc as unknown as RTCPeerConnection
}

/** A visitor and a host with a direct connection. `most` is how much long text the visitor accepts. */
async function connect(most = 1_000_000) {
  const [here, there] = [connection(), connection()]
  const fail = (no: (e: Error) => void) => () => no(new Error('no connection'))
  const visitor = new Promise<Link>((ok, no) => void rtcLink(here, most, ok, fail(no)))
  const host = new Promise<Link>((ok, no) => void rtcLink(there, 0, ok, fail(no)))
  await here.setLocalDescription(await here.createOffer())
  await there.setRemoteDescription(here.localDescription!)
  await there.setLocalDescription(await there.createAnswer())
  await here.setRemoteDescription(there.localDescription!)
  return { visitor: await visitor, host: await host }
}

/** Writes down all that reaches one end, in order. */
function record(link: Link) {
  const seen: unknown[] = []
  link.onText = text => seen.push(text)
  link.onFast = bytes => seen.push([...bytes])
  link.onClose = why => seen.push(`(${why})`)
  return seen
}

test('text and movement each arrive on their own side, in both directions', async () => {
  const { visitor, host } = await connect()
  const [atVisitor, atHost] = [record(visitor), record(host)]
  visitor.sendText('{"from":"visitor"}')
  host.sendText('{"from":"host"}')
  await soon(() => expect([atVisitor.length, atHost.length]).toEqual([1, 1]))
  visitor.sendFast(new Uint8Array([1, 2]))
  host.sendFast(new Uint8Array([3, 4]))
  await soon(() => expect([atVisitor.length, atHost.length]).toEqual([2, 2]))
  expect(atVisitor).toEqual(['{"from":"host"}', [3, 4]])
  expect(atHost).toEqual(['{"from":"visitor"}', [1, 2]])
})

test('whoever stays hears that the other side has left', async () => {
  const { visitor, host } = await connect()
  const seen = record(host)
  visitor.close()
  await soon(() => expect(seen).toEqual(['(The other side left)']))
})

test('a realm too big for one message arrives whole, and in its place among the others', async () => {
  const { visitor, host } = await connect()
  const seen = record(visitor)
  // Signs may say anything: here each character takes four bytes, or is a line break.
  const big = JSON.stringify({ t: 'welcome', signs: '🏰\n'.repeat(20_000) }).replaceAll('\\n', '\n')
  host.sendText('{"t":"before"}')
  host.sendText(big)
  host.sendText('{"t":"after"}')
  await soon(() => expect(seen).toHaveLength(3))
  expect(seen[0]).toBe('{"t":"before"}')
  expect(seen[1] === big).toBe(true)
  expect(seen[2]).toBe('{"t":"after"}')
})

test('two long texts, one right after the other, arrive as two', async () => {
  const { visitor, host } = await connect()
  const seen = record(visitor)
  const texts = ['one', 'two'].map(text => JSON.stringify({ text: text.repeat(10_000) }))
  for (const text of texts) host.sendText(text)
  await soon(() => expect(seen).toHaveLength(2))
  expect(seen.map((text, i) => text === texts[i])).toEqual([true, true])
})

test('a host that never stops sending is cut off', async () => {
  const { visitor, host } = await connect(100_000)
  const seen = record(visitor)
  host.sendText('{' + 'x'.repeat(150_000))
  await soon(() => expect(seen).toEqual(['(The other side sent too much)']))
})

test('a visitor has no business sending long texts at all', async () => {
  const { visitor, host } = await connect()
  const seen = record(host)
  visitor.sendText('{' + 'x'.repeat(20_000))
  await soon(() => expect(seen).toEqual(['(The other side sent too much)']))
})

test('leaving is noticed by the other side', async () => {
  const { visitor, host } = await connect()
  const seen = record(host)
  visitor.close()
  await soon(() => expect(seen).toHaveLength(1))
  // Nothing thrown either: the realm may still be sending when it happens.
  host.sendText('{"t":"late"}')
  host.sendFast(new Uint8Array([1]))
})

/** One end of a connection without a network. */
function standIn() {
  const pc = new Connection()
  let link!: Link
  rtcLink(
    pc as unknown as RTCPeerConnection,
    0,
    l => {
      link = l
    },
    () => {},
  )
  pc.open()
  return { pc, link, seen: record(link), main: pc.channels.main, fast: pc.channels.fast }
}

test('whoever takes nothing in is let go before what waits for them fills the memory of the host', () => {
  const { link, seen, main } = standIn()
  // The largest realm there can be, for a slow phone. That is no reason to give up on it.
  link.sendText('{' + 'x'.repeat(5_000_000))
  for (let i = 0; i < 100; i++) link.sendText('{"t":"chat"}')
  expect(seen).toEqual([])
  for (let i = 0; i < 100_000; i++) link.sendText('{"t":"chat","text":"' + 'x'.repeat(200))
  expect(seen).toEqual(['(The other side takes nothing in)'])
  expect(main.bufferedAmount).toBeLessThan(11_000_000)
})

test('a browser that refuses to send ends this connection, and does not disturb the others with an error', () => {
  const { link, seen, main } = standIn()
  main.send = () => {
    throw new DOMException('send queue is full', 'OperationError')
  }
  link.sendText('{"t":"chat"}')
  link.sendText('{"t":"chat"}')
  expect(seen).toEqual(['(Connection lost)'])
})

test('when the network is backed up, movement is dropped but text never is', () => {
  const { link, main, fast } = standIn()
  for (let i = 0; i < 1000; i++) {
    link.sendFast(new Uint8Array(1000))
    link.sendText('{"t":"chat"}')
  }
  expect(fast.bufferedAmount).toBeLessThan(100_000)
  expect(main.sent).toHaveLength(1000)
  // It gets through again, and people see where you are now.
  fast.bufferedAmount = 0
  link.sendFast(new Uint8Array([1]))
  expect(fast.sent.at(-1)).toEqual(new Uint8Array([1]))
})

test('movement that is lost on the way is not sent again, and holds up nothing. Text always arrives', () => {
  const { main, fast } = standIn()
  expect(fast.options).toMatchObject({ ordered: false, maxRetransmits: 0 })
  // Without any limit to how often, or for how long, it is sent again.
  expect(main.options).toEqual({ negotiated: true, id: 0, ordered: true })
})

describe('a connection that is interrupted', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    cleanUp.push(() => vi.useRealTimers())
  })

  test('goes on when it is back in time, as when a phone changes from Wi-Fi to 5G', () => {
    const { pc, seen } = standIn()
    pc.becomes('disconnected')
    vi.advanceTimersByTime(7_000)
    pc.becomes('connected')
    vi.advanceTimersByTime(60_000)
    expect(seen).toEqual([])
  })

  test('is given up after 8 seconds', () => {
    const { pc, seen } = standIn()
    pc.becomes('disconnected')
    vi.advanceTimersByTime(7_900)
    expect(seen).toEqual([])
    vi.advanceTimersByTime(200)
    expect(seen).toEqual(['(Connection lost)'])
  })

  test('is given up at once when there is no way back', () => {
    const { pc, seen } = standIn()
    pc.becomes('failed')
    expect(seen).toEqual(['(Connection lost)'])
  })
})

test('in Node, a STUN server that does not answer holds nobody up', async () => {
  const silent = createSocket('udp4').bind(0, '127.0.0.1')
  cleanUp.push(() => silent.close())
  await once(silent, 'listening')
  // The clock stands still, so the wait for this server never ends. The offer is there all the same.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  cleanUp.push(() => vi.useRealTimers())
  const pc = new NodeConnection({ iceServers: [{ urls: `stun:127.0.0.1:${silent.address().port}` }] })
  cleanUp.push(() => pc.close())
  pc.createDataChannel('main')
  const offered = pc.setLocalDescription(await pc.createOffer()).then(() => 'offered')
  expect(await Promise.race([offered, pause(20_000, 'still waiting')])).toBe('offered')
})

test('in Node, only the STUN servers on the list are asked, and none when it is empty', async () => {
  const lookup = vi.spyOn(dns.promises, 'lookup')
  cleanUp.push(() => lookup.mockRestore())
  for (const iceServers of [[], [{ urls: 'stun:stun.example' }]]) {
    const pc = connection(iceServers)
    pc.createDataChannel('main')
    await pc.setLocalDescription(await pc.createOffer())
  }
  expect(lookup.mock.calls.map(([name]) => name)).toEqual(['stun.example'])
})
