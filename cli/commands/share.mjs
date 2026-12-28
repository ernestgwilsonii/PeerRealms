import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { build, hasRust } from '../lib/build.mjs'
import { showQr } from '../lib/phones.mjs'
import { serverPort } from '../lib/ports.mjs'
import { Problem } from '../lib/problem.mjs'
import { needProgram, start } from '../lib/run.mjs'
import { needPort, startServer } from '../lib/server.mjs'

export const usage = 'npm run realms -- share [--port n]'
export const about = 'the same, on a temporary public https link with a QR code'
export const takes = {
  get port() {
    return serverPort()
  },
}

export default async function share({ port }) {
  if (!hasRust()) throw new Problem('A public link leads to the central server, and that needs Rust: https://rustup.rs')
  const cloudflared = needProgram('cloudflared')
  await needPort(port, free => `To start on another port: npm run realms -- share --port ${free}`)
  build()
  await startServer({ port, proxy: true })

  // Empty settings keep this apart from any tunnel already set up on this computer.
  const folder = join(homedir(), '.peerrealms')
  const settings = join(folder, 'quick-tunnel.yml')
  mkdirSync(folder, { recursive: true })
  writeFileSync(settings, '')
  let said = ''
  let link
  const tunnel = start(
    cloudflared,
    ['tunnel', '--config', settings, '--no-autoupdate', '--url', `http://127.0.0.1:${port}`],
    { stdio: ['ignore', 'pipe', 'pipe'], ended: () => console.error(`The tunnel closed.\n${said}`) },
  )
  const read = text => {
    said = (said + text).slice(-4000)
    if (link) return
    // cloudflared asks for a link at api.trycloudflare.com, and names that address when it gets none.
    link = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(said)?.[0]
    if (!link) return
    console.log(`\nAnyone with this link can join until you press Ctrl+C:\n\n  ${link}\n`)
    void showQr(link)
  }
  tunnel.stdout.on('data', read)
  tunnel.stderr.on('data', read)
}
