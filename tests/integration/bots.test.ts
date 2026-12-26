/** Test players as a developer uses them: they walk about in a realm and report whether all is well. */
import { once } from 'node:events'
import { afterEach, beforeEach, expect, onTestFinished, test } from 'vitest'
import { WebSocketServer } from 'ws'
import { HostRunner } from '../../web/src/net/host-runner.ts'
import type { Link } from '../../web/src/net/link.ts'
import { core } from '../helpers/core.ts'
import { start } from '../helpers/processes.ts'

let server: WebSocketServer
let address: string
beforeEach(async () => {
  server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await once(server, 'listening')
  address = `ws://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterEach(() => {
  for (const client of server.clients) client.terminate()
  server.close()
})

/** A small central server: one realm, and whoever connects is in it. */
function serve(realm: object) {
  const runner = new HostRunner(new core.Host(JSON.stringify(realm)))
  const clock = setInterval(() => runner.tick(), 4)
  onTestFinished(() => clearInterval(clock))
  server.on('connection', socket => {
    const link: Link = {
      sendText: text => socket.send(text),
      sendFast: bytes => socket.send(bytes),
      close: () => socket.close(),
      onText() {},
      onFast() {},
      onClose() {},
    }
    socket.once('message', hello => {
      runner.attach(link, JSON.parse(String(hello)), String(hello))
      socket.on('message', (data: Buffer, isBinary) =>
        isBinary ? link.onFast(new Uint8Array(data)) : link.onText(String(data)),
      )
      socket.on('close', () => link.onClose('left'))
    })
  })
  return runner
}

function bots(...args: string[]) {
  const script = start('host/bots.mjs', args)
  onTestFinished(script.stop)
  return script
}

test('all is well: each player says so, and so does the exit code', async () => {
  serve({ name: 'Here', terrain: { height: 0 } })
  const players = bots(address, '3', '2')
  expect(await players.ended, players.said).toBe(0)
  expect(players.said.match(/^ok .*"realm":"Here"/gm)).toHaveLength(3)
  expect(players.said).toContain('all 3 bots healthy')
})

test('a realm that has no room for everybody is a problem', async () => {
  serve({ name: 'Here', terrain: { height: 0 }, rules: { max_players: 1 } })
  const players = bots(address, '2', '2')
  expect(await players.ended).toBe(1)
  expect(players.said).toContain('1 of 2 bots had problems')
})

test('nobody there is a problem', async () => {
  server.close()
  const players = bots(address, '1', '2')
  expect(await players.ended).toBe(1)
  expect(players.said).toMatch(/^FAIL There is no such realm, or its server cannot be reached$/m)
})

test('typed wrongly, it says how to use it', async () => {
  const mistakes = [[], [address, 'many'], [address, '1', '0']].map(args => bots(...args))
  for (const players of mistakes) {
    expect(await players.ended).toBe(1)
    expect(players.said).toContain('Usage: node host/bots.mjs <address> [count] [seconds]')
  }
})
