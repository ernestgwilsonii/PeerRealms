import { once } from 'node:events'
import { createServer, type Server } from 'node:net'
import { afterEach, expect, test, vi } from 'vitest'
import { type WebSocket, WebSocketServer } from 'ws'
import type { Hello } from '../../../web/src/net/link.ts'
import { connectWs } from '../../../web/src/net/ws.ts'
import { soon } from '../../helpers/soon.ts'

const hello: Hello = { name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', key: 'my key' }

const cleanUp: (() => unknown)[] = []
afterEach(async () => {
  for (const undo of cleanUp.splice(0).reverse()) await undo()
})

const addressOf = (server: WebSocketServer | Server) => {
  const at = server.address() as { port: number }
  return `ws://127.0.0.1:${at.port}`
}

/** A real server on a free port. `visitor` is the first connection it gets, with all it has said. */
async function serve() {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  cleanUp.push(() => {
    for (const client of server.clients) client.terminate()
    return new Promise(done => server.close(done))
  })
  await once(server, 'listening')
  const heard: unknown[] = []
  const visitor = new Promise<WebSocket>(done => {
    server.once('connection', socket => {
      socket.on('message', (data: Buffer, isBinary) => heard.push(isBinary ? [...data] : String(data)))
      done(socket)
    })
  })
  return { url: addressOf(server), visitor, heard }
}

test('the hello goes first, before anything the game says', async () => {
  const { url, heard } = await serve()
  const link = await connectWs(url, hello)
  link.sendText('{"t":"chat","text":"hi"}')
  await soon(() => expect(heard).toHaveLength(2))
  expect(JSON.parse(heard[0] as string)).toEqual(hello)
  expect(heard[1]).toBe('{"t":"chat","text":"hi"}')
})

test('text and movement each arrive on their own side, in both directions', async () => {
  const { url, visitor, heard } = await serve()
  const link = await connectWs(url, hello)
  const texts: string[] = []
  const fast: unknown[] = []
  link.onText = text => texts.push(text)
  link.onFast = bytes => fast.push(bytes)

  link.sendFast(new Uint8Array([1, 2, 3]))
  link.sendText('text from the visitor')
  const socket = await visitor
  socket.send('text from the server')
  socket.send(new Uint8Array([4, 5, 6]))

  await soon(() => expect([heard.length, texts.length, fast.length]).toEqual([3, 1, 1]))
  expect(heard.slice(1)).toEqual([[1, 2, 3], 'text from the visitor'])
  expect(texts).toEqual(['text from the server'])
  expect(fast).toEqual([new Uint8Array([4, 5, 6])])
})

test('when the network is backed up, movement is dropped but text never is', async () => {
  const { url, heard } = await serve()
  const link = await connectWs(url, hello)
  link.sendText('x'.repeat(1_000_000))
  link.sendFast(new Uint8Array([1]))
  link.sendText('still here')
  await soon(() => expect(heard).toContain('still here'))
  expect(heard).not.toContainEqual([1])
  await soon(() => {
    link.sendFast(new Uint8Array([2]))
    expect(heard).toContainEqual([2])
  })
})

test('leaving is noticed by the server', async () => {
  const { url, visitor } = await serve()
  const link = await connectWs(url, hello)
  const gone = once(await visitor, 'close')
  link.close()
  await gone
})

test('when the server closes the connection, the game is told', async () => {
  const { url, visitor } = await serve()
  const link = await connectWs(url, hello)
  const closed = new Promise(done => {
    link.onClose = done
  })
  const socket = await visitor
  socket.close()
  expect(await closed).toBe('The server closed the connection')
  // Nothing thrown either: the game may still be sending when it happens.
  link.sendText('too late')
  link.sendFast(new Uint8Array([1]))
})

test('no server at that address: it says so', async () => {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = addressOf(server)
  await new Promise(done => server.close(done))
  await expect(connectWs(url, hello)).rejects.toThrow('There is no such realm, or its server cannot be reached')
})

test('no server, in a Node.js that reports an error and nothing more', async () => {
  class OldSocket {
    onerror?: () => void
    constructor() {
      setTimeout(() => this.onerror?.())
    }
    close() {
      this.onerror?.()
    }
  }
  vi.stubGlobal('WebSocket', OldSocket)
  cleanUp.push(() => vi.unstubAllGlobals())
  await expect(connectWs('ws://127.0.0.1:1', hello)).rejects.toThrow('its server cannot be reached')
})

test('once you are in, a visit may last as long as you like', async () => {
  const { url, heard } = await serve()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  cleanUp.push(() => vi.useRealTimers())
  const link = await connectWs(url, hello)
  vi.advanceTimersByTime(3_600_000)
  link.sendText('still here')
  await soon(() => expect(heard).toContain('still here'))
})

test('a server that never answers is given up after 8 seconds', async () => {
  const server = createServer().listen(0, '127.0.0.1')
  const reached = once(server, 'connection')
  await once(server, 'listening')
  cleanUp.push(() => server.close())
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  cleanUp.push(() => vi.useRealTimers())

  let failed = ''
  const attempt = connectWs(addressOf(server), hello).catch(e => {
    failed = e.message
  })
  const [socket] = await reached
  const hungUp = once(socket.resume(), 'close')
  await vi.advanceTimersByTimeAsync(7_900)
  expect(failed).toBe('')
  await vi.advanceTimersByTimeAsync(200)
  await attempt
  expect(failed).toBe('The server did not answer')
  await hungUp
})
