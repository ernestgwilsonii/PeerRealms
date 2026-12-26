/** One WebRTC connection as a Link: a reliable channel for text, and a fast one for movement. */
import type { Link } from './link.ts'

/**
 * How long one message may be: 64 KB in Node, 256 KB in most browsers. A big realm is far more, so long
 * texts go in pieces, "+" before each and "=" before the last. Our own messages all start with "{".
 */
const LONG = 16_000 // characters, of up to 4 bytes each
const pieces = new RegExp(`.{1,${LONG}}`, 'gsu')
/** This many bytes may wait for a slow phone. More than the largest realm: then the other side takes nothing in. */
const FULL = 10_000_000

/**
 * Adds our two channels to a connection that is about to be made. `most` is how much text the other
 * side may send in pieces: enough for a realm when you visit, none when you host. Returns a way to end it.
 */
export function rtcLink(pc: RTCPeerConnection, most: number, onReady: (l: Link) => void, onFail: () => void) {
  const main = pc.createDataChannel('main', { negotiated: true, id: 0, ordered: true })
  const fast = pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 })
  main.binaryType = 'arraybuffer'
  fast.binaryType = 'arraybuffer'
  let ready = false
  let done = false
  let lost: ReturnType<typeof setTimeout> | undefined
  const end = (why: string) => {
    if (done) return
    done = true
    clearTimeout(lost)
    try {
      pc.close()
    } catch {
      /* already closed */
    }
    ready ? link.onClose(why) : onFail()
  }
  const send = (text: string) => {
    try {
      main.send(text)
    } catch {
      end('Connection lost') // Whatever comes next would make no sense without this.
    }
  }
  const link: Link = {
    sendText(t) {
      if (done || main.readyState !== 'open') return
      if (main.bufferedAmount > FULL) return end('The other side takes nothing in')
      if (t.length <= LONG) return send(t)
      const all = t.match(pieces)!
      const last = all.pop()
      for (const piece of all) send('+' + piece)
      send('=' + last)
    },
    sendFast: b =>
      fast.readyState === 'open' && fast.bufferedAmount < 60_000 && fast.send(b as Uint8Array<ArrayBuffer>),
    close: () => end('closed'),
    onText() {},
    onFast() {},
    onClose() {},
  }
  const check = () => {
    if (!ready && main.readyState === 'open' && fast.readyState === 'open') {
      ready = true
      onReady(link)
    }
  }
  main.onopen = check
  fast.onopen = check
  let begun = ''
  main.onmessage = ({ data }) => {
    if (typeof data !== 'string') return
    if (data[0] !== '+' && data[0] !== '=') return link.onText(data)
    begun += data.slice(1)
    if (begun.length > most) return end('The other side sent too much')
    if (data[0] === '+') return
    const whole = begun
    begun = ''
    link.onText(whole)
  }
  fast.onmessage = e => typeof e.data !== 'string' && link.onFast(new Uint8Array(e.data))
  main.onclose = () => end('The other side left')
  pc.onconnectionstatechange = () => {
    clearTimeout(lost)
    if (pc.connectionState === 'failed') end('Connection lost')
    // Phones drop out briefly when switching Wi-Fi/5G; give them a moment.
    if (pc.connectionState === 'disconnected') lost = setTimeout(() => end('Connection lost'), 8000)
  }
  return end
}
