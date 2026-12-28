/**
 * Two servers at two ports, with a PeerGate from one to the other. And a web server with https in front of one, as on the
 * internet: visitors come to a name, and the page goes on from there without a port, also with its WebSocket.
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:https'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join as path } from 'node:path'
import { createInterface } from 'node:readline'
import { createSelfSignedCertificate } from 'werift'
import { serverFile } from '../../../cli/lib/build.mjs'
import { root } from '../../../cli/lib/run.mjs'

/** One more server, at any free port, with a folder of its own. It answers under any name, as behind a web server. */
class Server {
  folder = mkdtempSync(path(tmpdir(), 'peerrealms-server-'))

  /** Opens Realms, given as { name: file }, and returns its port. */
  async open(realms) {
    for (const [name, file] of Object.entries(realms))
      writeFileSync(path(this.folder, `${name}.json`), JSON.stringify(file))
    // The port comes the way in which a service would get it.
    const env = { ...process.env, PEERREALMS_PORT: '0' }
    const options = ['--proxy', '--realms', this.folder]
    this.program = spawn(serverFile, options, { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] })
    const [line] = await once(createInterface(this.program.stdout), 'line', { signal: AbortSignal.timeout(20_000) })
    return Number(/:(\d+)$/.exec(line)[1])
  }

  async close() {
    if (this.program?.exitCode === null) {
      this.program.kill()
      await once(this.program, 'exit')
    }
    rmSync(this.folder, { recursive: true, force: true, maxRetries: 5 })
  }
}

/** What nginx or Caddy do: https outside, and behind it everything goes to this port, WebSockets as well. */
async function httpsBefore(port) {
  // SHA-256 with ECDSA. Nobody vouches for it, which the browser of the visitor is told not to mind.
  const { certPem: cert, keyPem: key } = await createSelfSignedCertificate({ hash: 4, signature: 3 })
  const front = createServer({ cert, key }, (question, reply) => {
    const { method, url, headers } = question
    const behind = request({ host: '127.0.0.1', port, method, path: url, headers }, answer => {
      reply.writeHead(answer.statusCode, answer.headers)
      answer.pipe(reply)
    })
    behind.on('error', () => reply.destroy())
    question.pipe(behind)
  })
  front.on('upgrade', ({ url, rawHeaders }, visitor, first) => {
    const behind = connect(port, '127.0.0.1')
    const lines = rawHeaders.map((text, i) => (i % 2 ? `${text}\r\n` : `${text}: `)).join('')
    behind.write(`GET ${url} HTTP/1.1\r\n${lines}\r\n`)
    behind.write(first)
    behind.pipe(visitor).pipe(behind)
    for (const end of [behind, visitor]) end.on('error', () => [behind, visitor].map(e => e.destroy()))
  })
  front.listen(0, '127.0.0.1')
  await once(front, 'listening')
  return front
}

export default async function servers({ site, check, join }) {
  const other = new Server()
  let front
  try {
    const { host } = new URL(site)
    const port = await other.open({
      harbour: {
        name: 'Far Harbour',
        terrain: { biome: 'meadow', height: 0 },
        spawn: [0, 1, 6],
        objects: [{ kind: 'peergate', pos: [0, 0, -6], text: 'To the meadow', to: `ws://${host}/ws/meadow` }],
      },
    })
    const harbour = `ws://localhost:${port}/ws/harbour`
    const nell = await join('Nell', harbour)
    check(
      'a page of one server enters a Realm on another one, at its own port',
      await nell.arrives('Far Harbour'),
      harbour,
    )
    const through = await nell.walksThrough('To the meadow', 'Meadow Crossroads')
    check('a PeerGate leads from there to the first server', through, (await nell.look()).address)
    const back = await nell.page.evaluate(() => peerrealms.session.objects.gates.get('back')?.thing.to)
    check('where one leads back, with the port in it', back === harbour, back)

    front = await httpsBefore(port)
    const leads = { 'realms.example.org:443': `127.0.0.1:${front.address().port}` }
    const nils = await join('Nils', '', { viewport: { width: 960, height: 540 }, ignoreHTTPSErrors: true, leads })
    const calls = []
    nils.page.on('websocket', call => calls.push(call.url()))
    await nils.goes('https://realms.example.org/', 'realm:harbour')
    check('a visitor comes in with https, by the name of the site alone', await nils.arrives('Far Harbour'))
    const own = calls.filter(call => call.includes('/ws/'))
    check(
      'and the page speaks to it encrypted as well, without a port',
      own.length > 0 && own.every(call => call === 'wss://realms.example.org/ws/harbour'),
      own,
    )
    const list = await nils.page.evaluate(() => fetch('/api/realms').then(reply => reply.json()))
    check('it finds the list of Realms there', list.length === 1 && list[0].address === 'realm:harbour', list)
    const olga = await join('Olga', harbour)
    await olga.arrives('Far Harbour')
    const met = await nils.sees(() => peerrealms.session.players.size === 2)
    check('and meets those who came to the port itself', met)
  } finally {
    front?.close()
    front?.closeAllConnections()
    await other.close()
  }
}
