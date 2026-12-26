/**
 * Peer-to-peer mode. No server of ours is involved:
 *
 *  1. DOOR   Visitor and host find each other through public Nostr relays
 *            (Trystero). The host's address contains its public key, and
 *            Trystero proves that key, so nobody can impersonate a realm.
 *  2. ROOM   Over that verified door they agree on a private, direct WebRTC
 *            connection with one reliable and one fast channel.
 *  3.        The visitor leaves the door. Players connect only to the host,
 *            never to each other, so phones stay cool.
 */
import { joinRoom as joinNostr, getRelaySockets as nostrSockets, type UserIdentity } from '@trystero-p2p/nostr'
import { joinRoom as joinRelay, getRelaySockets as relaySockets } from '@trystero-p2p/ws-relay'
import { isRealmName } from '../shared/realm-name.ts'
import type { Hello, Link } from './link.ts'
import { rtcLink } from './rtc-link.ts'

export interface Network {
  /** Everyone who should be able to visit each other shares this. */
  appId: string
  /**
   * A page that everybody can open, with these same settings. Invite links lead there when your own page is only on
   * this computer. Empty = there is none.
   */
  page: string
  /** Own signalling relays (ws-relay). Empty = public Nostr relays. */
  relays: string[]
  iceServers: RTCIceServer[]
}

export const defaultNetwork: Network = {
  appId: 'peerrealms/v1',
  page: '',
  relays: [],
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }],
}

/** Whether hosts and visitors can find each other just now. Ask only once a realm is open. */
export const hasRelay = (net: Network) =>
  Object.values((net.relays.length ? relaySockets : nostrSockets)()).some(s => s.readyState === WebSocket.OPEN)

/** The same, but gives the relays a moment to answer. */
export async function findsRelay(net: Network, ms = 4000) {
  for (const end = Date.now() + ms; !hasRelay(net) && Date.now() < end; ) await new Promise(r => setTimeout(r, 100))
  return hasRelay(net)
}

type Rtc = typeof RTCPeerConnection
type Signal = { v?: string; hello?: Hello; sdp?: { type: string; sdp: string }; ice?: unknown }

const PROTOCOL = '1'
const BLOCKED = 'Found the realm, but the networks blocked a direct connection'
const IGNORED = 'Found the realm, but its host did not answer. It may be very busy, or run another version'

/** The room is the realm's short name, and the host its host's public user id. Null when it is no such address. */
export function parseP2p(address: string) {
  const m = /^p2p:([^~]*)~([A-Za-z0-9]{22})$/.exec(address)
  return m && isRealmName(m[1]) ? { room: m[1], host: m[2] } : null
}

export const p2pAddress = (room: string, userId: string) => `p2p:${room}~${userId}`

/** A link that opens a realm on a page. Relays named in it take the place of the page's own. */
export function linkTo(page: string, address: string, relays: string[]) {
  const link = new URL(page)
  for (const relay of relays) link.searchParams.append('relay', relay)
  link.hash = address
  return link.href
}

/** The relays that such a link names. */
export const relaysIn = (link: string) => new URL(link).searchParams.getAll('relay').filter(Boolean)

/** A link to a realm on the page that everybody can open. Empty without such a page, or if it cannot find the realm. */
export async function publicLink(net: Network, address: string) {
  let page: URL
  try {
    page = new URL(net.page)
  } catch {
    return ''
  }
  // Peer-to-peer needs https, and from such a page browsers let nobody reach a ws relay on another computer.
  const relays = net.relays.filter(relay => relay.startsWith('wss:'))
  if (page.protocol !== 'https:' || (net.relays.length && !relays.length)) return ''
  if (/\/[^/.]+$/.test(page.pathname)) page.pathname += '/'
  // Whoever chooses an appId of their own easily forgets that the page has another one. If it cannot be asked, trust it.
  if (net.appId !== defaultNetwork.appId) {
    const theirs = await fetch(new URL('network.json', page), { signal: AbortSignal.timeout(4000) })
      // Whatever answers something else is not that page, such as "404 Not found".
      .then(
        reply => reply.json().catch(() => undefined),
        () => net,
      )
    if (theirs?.appId !== net.appId) return ''
  }
  return linkTo(page.href, address, relays)
}

/** Browsers and hosts skip a line that they do not know. */
const VISITOR = 'a=peerrealms-visitor\r\n'

/**
 * Trystero would connect everybody at the door to everybody else. So visitors mark what they send there, and refuse
 * what another visitor sent. `onHost` is called when the host has answered.
 */
const visiting = (Rtc: Rtc, onHost: () => void) =>
  class extends Rtc {
    get localDescription() {
      const own = super.localDescription
      return own && ({ type: own.type, sdp: own.sdp + VISITOR } as RTCSessionDescription)
    }
    async setRemoteDescription(other: RTCSessionDescriptionInit) {
      if (other.sdp?.includes(VISITOR)) throw new Error('Only another visitor')
      onHost()
      return super.setRemoteDescription(other)
    }
  }

/** Goes to the door of a realm: to open it when `identity` is given, the host's own, and otherwise to knock. */
function door(net: Network, room: string, host: string, rtc?: Rtc, identity?: UserIdentity) {
  const join = (net.relays.length ? joinRelay : joinNostr) as typeof joinNostr
  return join(
    {
      appId: net.appId,
      rtcConfig: { iceServers: net.iceServers },
      relayConfig: { warnOnRelayFailure: false, ...(net.relays.length ? { urls: net.relays } : {}) },
      rtcPolyfill: rtc,
      ...(identity && { identity, passive: true }),
    },
    `${room}.${host}`,
  )
}

const plain = (d: { type: string; sdp?: string }) => ({ type: d.type, sdp: d.sdp ?? '' })

/** As much as the core accepts. The fullest realm there can be has 5 million characters. */
const MOST_TEXT = 8_000_000
/** The addresses that are open right here. */
const hosting = new Set<string>()
/** Who waits for each visit that is still connecting. */
const waiting = new Map<string, { resolve: (link: Link) => void; reject: (e: Error) => void }>()

/** Visit a realm by address. Resolves once the direct connection is open. */
export function connectP2p(
  address: string,
  hello: Hello,
  net = defaultNetwork,
  timeoutMs = 25_000,
  rtc?: Rtc,
): Promise<Link> {
  const to = parseP2p(address)
  if (!to) return Promise.reject(new Error('That is not a realm address'))
  if (!globalThis.crypto?.subtle) {
    return Promise.reject(new Error('Peer-to-peer realms need an https page (or localhost)'))
  }
  if (hosting.has(address)) {
    return Promise.reject(new Error('This tab hosts that realm. Open the address in another tab, or on another device'))
  }
  return new Promise((resolve, reject) => {
    // There can be only one visit to a realm at a time. Asking again takes over the one under way.
    const before = waiting.get(address)
    if (before) {
      waiting.set(address, { resolve, reject })
      return before.reject(new Error('Another visit to this realm took over'))
    }
    let met = false
    const onHost = () => {
      met = true
    }
    const room = door(net, to.room, to.host, visiting(rtc ?? RTCPeerConnection, onHost))
    waiting.set(address, { resolve, reject })
    const signal = room.makeAction<any>('signal')
    let finished = false
    let pc: RTCPeerConnection | undefined
    const finish = (err?: string, link?: Link) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      room.leave().catch(() => {})
      const visitor = waiting.get(address)!
      waiting.delete(address)
      if (link) return visitor.resolve(link)
      try {
        pc?.close()
      } catch {
        /* already closed */
      }
      visitor.reject(new Error(err))
    }
    const timer = setTimeout(() => {
      // Our offer went over a direct connection, the one at the door. So the networks allow it.
      const ignored = pc && !pc.remoteDescription
      finish(ignored ? IGNORED : met ? BLOCKED : 'That realm is not online')
    }, timeoutMs)
    room.onPeerJoin(async ({ peerId, userId }) => {
      if (userId !== to.host || pc || finished) return
      const send = (s: Signal) => signal.send(s, { target: peerId }).catch(() => {})
      pc = new (rtc ?? RTCPeerConnection)({ iceServers: net.iceServers })
      const early: any[] = []
      rtcLink(
        pc,
        MOST_TEXT,
        link => finish(undefined, link),
        () => finish(BLOCKED),
      )
      pc.onicecandidate = e => e.candidate && send({ ice: JSON.parse(JSON.stringify(e.candidate)) })
      signal.onMessage(async (s: Signal, from) => {
        if (from.userId !== to.host || !pc) return
        if (s.sdp) {
          await pc.setRemoteDescription(s.sdp as RTCSessionDescriptionInit)
          for (const c of early.splice(0)) await pc.addIceCandidate(c).catch(() => {})
        } else if (s.ice) {
          pc.remoteDescription ? await pc.addIceCandidate(s.ice as any).catch(() => {}) : early.push(s.ice)
        }
      })
      await pc.setLocalDescription(await pc.createOffer())
      send({ v: PROTOCOL, hello, sdp: plain(pc.localDescription!) })
    })
  })
}

/**
 * Open a realm to the network. `onVisitor` gets each new player with a user id
 * proven by their key.
 */
export async function listenP2p(
  room: string,
  identity: UserIdentity,
  onVisitor: (link: Link, hello: Hello, userId: string) => void,
  net = defaultNetwork,
  rtc?: Rtc,
) {
  const host = identity.userId
  const address = p2pAddress(room, host)
  const d = door(net, room, host, rtc, identity)
  hosting.add(address)
  const signal = d.makeAction<any>('signal')
  /** On their way in: found the door, but no direct connection yet. */
  const arriving = new Map<string, { pc: RTCPeerConnection; early: any[]; end: (why: string) => void }>()
  signal.onMessage(async (s: Signal, { peerId, userId }) => {
    const known = arriving.get(peerId)
    if (s.ice && known) {
      known.pc.remoteDescription
        ? await known.pc.addIceCandidate(s.ice as any).catch(() => {})
        : known.early.push(s.ice)
    } else if (s.sdp && s.hello && s.v === PROTOCOL && arriving.size < 50) {
      known?.end('tries again') // The first try did not get through, or nobody would ask twice.
      const hello = s.hello
      const pc = new (rtc ?? RTCPeerConnection)({ iceServers: net.iceServers })
      const early: any[] = []
      const forget = () => {
        clearTimeout(slow)
        arriving.delete(peerId)
      }
      const end = rtcLink(
        pc,
        0,
        link => {
          forget()
          onVisitor(link, hello, userId)
        },
        forget,
      )
      const slow = setTimeout(() => end('timed out'), 30_000)
      arriving.set(peerId, { pc, early, end })
      const send = (m: Signal) => signal.send(m, { target: peerId }).catch(() => {})
      pc.onicecandidate = e => e.candidate && send({ ice: JSON.parse(JSON.stringify(e.candidate)) })
      try {
        await pc.setRemoteDescription(s.sdp as RTCSessionDescriptionInit)
        await pc.setLocalDescription(await pc.createAnswer())
        send({ sdp: plain(pc.localDescription!) })
        for (const c of early.splice(0)) await pc.addIceCandidate(c).catch(() => {})
      } catch {
        end('bad offer')
      }
    }
  })
  await d.ready
  return {
    address,
    close() {
      hosting.delete(address)
      // Nobody should arrive in a realm that has just closed.
      for (const visitor of arriving.values()) visitor.end('closed')
      return d.leave()
    },
  }
}
