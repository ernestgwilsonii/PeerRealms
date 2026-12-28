import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { needPort, waitFor } from '../../../cli/lib/server.mjs'
import { root } from '../../helpers/core.ts'

const another = () => 'Try another.'
const unused = () => 'Unused advice.'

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

  it('that is taken comes with one that is free, and nothing moves there by itself', async () => {
    const port = await listen('127.0.0.1')
    const neighbour = createServer().listen(port + 1, '127.0.0.1')
    // Now and then another program has that one already, and then it is just as taken.
    await once(neighbour, 'listening').catch(() => {})
    let free = 0
    const advise = (next: number) => {
      free = next
      return 'Try another.'
    }
    await expect(needPort(port, advise)).rejects.toThrow('Try another.')
    neighbour.close()
    expect(free).toBeGreaterThan(port + 1)
    await needPort(free, unused)
  })

  // On Windows two programs can listen on one port, if one of them asks for this computer only.
  it.each([
    ['127.0.0.1', '127.0.0.1'],
    ['127.0.0.1', '0.0.0.0'],
    ['0.0.0.0', '127.0.0.1'],
    ['0.0.0.0', '0.0.0.0'],
  ])('that somebody has on %s cannot be used on %s', async (theirs, ours) => {
    const port = await listen(theirs)
    await expect(needPort(port, another, ours)).rejects.toThrow(
      `Port ${port} is taken by another program. Try another.`,
    )
  })

  it('that PeerRealms itself has is reported as such, with its address', async () => {
    answer = reply => reply.end(readFileSync(join(root, 'web/index.html')))
    const port = await listen('127.0.0.1')
    await expect(needPort(port, another)).rejects.toThrow(
      `PeerRealms is already running on port ${port}: http://localhost:${port}/\nTry another.`,
    )
  })

  it.each([
    ['shows another page', reply => reply.end('<title>PeerRealms, a review</title>')],
    ['breaks off', reply => reply.destroy()],
    ['never answers', () => {}],
    ['never comes to an end', reply => reply.write('<title>PeerRealms</title>')],
  ] satisfies [string, typeof answer][])('that %s is not mistaken for PeerRealms', async (_, does) => {
    answer = does
    const port = await listen('127.0.0.1')
    await expect(needPort(port, another)).rejects.toThrow(`Port ${port} is taken by another program.`)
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
