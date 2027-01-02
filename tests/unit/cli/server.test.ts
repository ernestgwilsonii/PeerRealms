import { EventEmitter, once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { another, needPort, orStop, waitFor } from '../../../cli/lib/server.mjs'
import { root } from '../../helpers/core.ts'

const system = vi.hoisted(() => ({
  /** Which ports a program may have. Undefined on this computer, as it is. */
  lets: undefined as ((port: number) => boolean) | undefined,
}))
vi.mock(import('node:net'), async original => {
  const real = await original()
  const say = (who: EventEmitter, what: string, why?: object) => void queueMicrotask(() => who.emit(what, why))
  const connect = (to: { port: number }) => {
    if (!system.lets) return real.connect(to)
    const caller = Object.assign(new EventEmitter(), { destroy() {} })
    say(caller, 'error', new Error('nobody is there'))
    return caller
  }
  const createServer = () => {
    if (!system.lets) return real.createServer()
    const listener = Object.assign(new EventEmitter(), {
      listen(port: number) {
        if (system.lets?.(port)) say(listener, 'listening')
        else say(listener, 'error', Object.assign(new Error('refused'), { code: 'EACCES' }))
        return listener
      },
      close: (done: () => void) => done(),
    })
    return listener
  }
  return { ...real, connect, createServer } as never
})
afterEach(() => {
  system.lets = undefined
})

const advice = () => 'Try another.'
const unused = () => 'Unused advice.'
const start = 'npm start -- --port'

const server = createServer()
afterEach(async () => {
  if (server.listening) await new Promise(closed => server.close(closed))
})
async function listen(host: string, port = 0) {
  server.listen(port, host)
  await once(server, 'listening')
  return (server.address() as AddressInfo).port
}

describe('a port', () => {
  /** What the other program does with a question. */
  let answer: (reply: ServerResponse) => void
  const hear = (_: unknown, reply: ServerResponse) => answer(reply)
  beforeEach(() => {
    answer = reply => reply.end()
    server.on('request', hear)
  })
  afterEach(() => server.off('request', hear))

  it('that is free stays free', async () => {
    const port = await listen('127.0.0.1')
    await new Promise(closed => server.close(closed))
    await needPort(port, unused)
    expect(await listen('127.0.0.1', port)).toBe(port)
  })

  /** Takes a port and the next one. Now and then another program has that, and gives it back a moment later. */
  async function listenTwice() {
    const port = await listen('127.0.0.1')
    const neighbour = createServer().listen(port + 1, '127.0.0.1')
    const ours = await once(neighbour, 'listening').catch(() => undefined)
    if (ours) return { port, neighbour }
    await new Promise(closed => server.close(closed))
    return listenTwice()
  }

  it('that is taken comes with one that is free, and nothing moves there by itself', async () => {
    const { port, neighbour } = await listenTwice()
    const advise = vi.fn(orStop(start))
    await expect(needPort(port, advise)).rejects.toThrow(
      `Port ${port} is taken by another program. To start on another`,
    )
    neighbour.close()
    const [free, ours] = advise.mock.calls[0]
    expect(ours).toBe(false)
    expect(free).toBeGreaterThan(port + 1)
    expect(another(start)(free)).toBe(`To start on another port: npm start -- --port ${free}`)
    await needPort(free, unused)
  })

  it('that nobody may have without special rights says so, and names none that would not do either', async () => {
    system.lets = () => false
    const none = 'The next ones cannot be used either. Choose one yourself: npm start -- --port n'
    await expect(needPort(80, another(start))).rejects.toThrow(
      `Port 80 cannot be used on this computer (EACCES). Those below 1024 need special rights. ${none}`,
    )
    await expect(needPort(65_535, another(start))).rejects.toThrow(
      `Port 65535 cannot be used on this computer (EACCES). ${none}`,
    )
  })

  it('that browsers refuse is refused at once, and never named in place of another', async () => {
    await expect(needPort(6666, unused)).rejects.toThrow('Browsers refuse port 6666. Choose another one.')
    system.lets = port => port !== 6664
    await expect(needPort(6664, another(start))).rejects.toThrow(/To start on another port: .* 6670$/)
  })

  // On Windows two programs can listen on one port, if one of them asks for this computer only.
  it.each([
    ['127.0.0.1', '127.0.0.1'],
    ['127.0.0.1', '0.0.0.0'],
    ['0.0.0.0', '127.0.0.1'],
    ['0.0.0.0', '0.0.0.0'],
  ])('that somebody has on %s cannot be used on %s', async (theirs, ours) => {
    const port = await listen(theirs)
    await expect(needPort(port, advice, ours)).rejects.toThrow(`Port ${port} is taken by another program. Try another.`)
  })

  it('that PeerRealms itself has is reported as such, with its address', async () => {
    answer = reply => reply.end(readFileSync(join(root, 'web/index.html')))
    const port = await listen('127.0.0.1')
    await expect(needPort(port, advice)).rejects.toThrow(
      `PeerRealms is already running on port ${port}: http://localhost:${port}/\nTry another.`,
    )
  })

  it('that PeerRealms itself has is no reason to let a second server loose on the same Realm files', async () => {
    const advise = vi.fn(orStop(start))
    answer = reply => reply.end(readFileSync(join(root, 'web/index.html')))
    const port = await listen('127.0.0.1')
    await expect(needPort(port, advise)).rejects.toThrow(
      'Stop that one with Ctrl+C. Or run both, each with Realm files',
    )
    expect(advise.mock.calls[0][1]).toBe(true)
    answer = reply => reply.end()
    await expect(needPort(port, advise)).rejects.toThrow('is taken by another program. To start on another port: npm')
    expect(orStop(start)(undefined, true)).toMatch(/npm start -- --port n$/)
  })

  it.each([
    ['shows another page', reply => reply.end('<title>PeerRealms, a review</title>')],
    ['breaks off', reply => reply.destroy()],
    ['never answers', () => {}],
    ['never comes to an end', reply => reply.write('<title>PeerRealms</title>')],
  ] satisfies [string, typeof answer][])('that %s is not mistaken for PeerRealms', async (_, does) => {
    answer = does
    const port = await listen('127.0.0.1')
    await expect(needPort(port, advice)).rejects.toThrow(`Port ${port} is taken by another program.`)
    server.closeAllConnections()
  })

  it.each([0, -1, 65536, 80.5])('cannot be %s', async port => {
    await expect(needPort(port, unused)).rejects.toThrow(`${port} is not a port`)
  })
})

describe('waiting for a page', () => {
  const nobody = 'http://127.0.0.1:1/'
  let asked = 0
  const answer = (_: unknown, reply: ServerResponse) => {
    reply.statusCode = ++asked < 3 ? 503 : 200
    reply.end()
  }
  beforeEach(() => {
    asked = 0
    server.on('request', answer)
  })
  afterEach(() => server.off('request', answer))

  it('goes on until it is really there', async () => {
    await waitFor([`http://127.0.0.1:${await listen('127.0.0.1')}/`])
    expect(asked).toBe(3)
  })

  it('is over when it answers at one of its addresses', async () => {
    await waitFor([nobody, `http://127.0.0.1:${await listen('127.0.0.1')}/`], 5000)
    expect(asked).toBe(3)
  })

  it('gives up in the end, and says which page it was', async () => {
    await expect(waitFor([nobody], 200)).rejects.toThrow(`${nobody} does not answer`)
  })
})
