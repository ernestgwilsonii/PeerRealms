import type { Hello, Link } from './link.ts'

/** Central-server mode. Works everywhere, including plain http on your LAN. */
export function connectWs(url: string, hello: Hello, timeoutMs = 8000): Promise<Link> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.binaryType = 'arraybuffer'
    const timer = setTimeout(() => fail('The server did not answer'), timeoutMs)
    let open = false
    const fail = (why: string) => {
      clearTimeout(timer)
      // Before closing: in Node that calls onclose at once, with a reason of its own.
      reject(new Error(why))
      ws.onerror = null
      ws.close()
    }
    const unreachable = () => fail('There is no such realm, or its server cannot be reached')
    const link: Link = {
      sendText: t => ws.readyState === 1 && ws.send(t),
      // If the network is backed up, newer inputs supersede these anyway.
      sendFast: b => ws.readyState === 1 && ws.bufferedAmount < 20_000 && ws.send(b as Uint8Array<ArrayBuffer>),
      close: () => ws.close(),
      onText() {},
      onFast() {},
      onClose() {},
    }
    ws.onopen = () => {
      open = true
      clearTimeout(timer)
      ws.send(JSON.stringify(hello))
      resolve(link)
    }
    ws.onmessage = e => (typeof e.data === 'string' ? link.onText(e.data) : link.onFast(new Uint8Array(e.data)))
    ws.onclose = () => (open ? link.onClose('The server closed the connection') : unreachable())
    // Node before 22.24 says no more than this when nobody answers.
    ws.onerror = () => open || unreachable()
  })
}
