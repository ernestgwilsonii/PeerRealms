/**
 * Test players: node host/bots.mjs <address> [count] [seconds]
 * Address is ws://…/ws/<realm> or p2p:<realm>~<key>. Prints a health report
 * and exits non-zero if anything is wrong, so it doubles as a load test.
 */
import { fork } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { connectP2p } from '../web/src/net/p2p.ts'
import { connectWs } from '../web/src/net/ws.ts'
import { healthy, play } from './lib/bot.mjs'
import { loadNetwork } from './lib/network.mjs'
import { RTCPeerConnection } from './lib/webrtc.mjs'

// `only` is for ourselves: the number of the one bot that this process plays. See apart().
const [address = '', count = '1', seconds = '10', only] = process.argv.slice(2)
if (!address || !(+count > 0) || !(+seconds > 0)) {
  console.error('Usage: node host/bots.mjs <address> [count] [seconds]')
  process.exit(1)
}
const p2p = address.startsWith('p2p:')
const looks = JSON.parse(readFileSync(new URL('../web/public/people/people.json', import.meta.url), 'utf8'))

async function bot(n) {
  const hello = {
    name: `Bot ${n}`,
    color: '#ff8844',
    look: looks[n % looks.length].id,
    key: `bot-${n}-${Math.random()}`,
  }
  const start = performance.now()
  const link = p2p
    ? await connectP2p(address, hello, loadNetwork(), 40_000, RTCPeerConnection)
    : await connectWs(address, hello)
  const joinMs = Math.round(performance.now() - start)
  return { joinMs, ...(await play(link, n, +seconds)) }
}

/** A peer-to-peer identity belongs to one process, so each such bot gets its own. */
const apart = n =>
  new Promise((ok, no) => {
    const child = fork(import.meta.filename, [address, '1', seconds, String(n)], { stdio: 'ignore' })
    let answer
    child.on('message', m => {
      answer = m
    })
    child.on('exit', () => (answer?.report ? ok(answer.report) : no(new Error(answer?.error ?? 'bot crashed'))))
  })

if (only) {
  // Without the one who counts, there is nobody left to play for.
  process.on('disconnect', () => process.exit(1))
  const answer = await bot(+only).then(
    report => ({ report }),
    e => ({ error: e.message }),
  )
  process.send(answer, () => setTimeout(() => process.exit(0), 300))
} else {
  const results = await Promise.allSettled(Array.from({ length: +count }, (_, i) => (p2p ? apart : bot)(i + 1)))
  let bad = 0
  for (const result of results) {
    const played = result.status === 'fulfilled'
    const ok = played && healthy(result.value, +seconds)
    if (!ok) bad++
    console.log(ok ? 'ok  ' : 'FAIL', played ? JSON.stringify(result.value) : result.reason.message)
  }
  console.log(bad ? `${bad} of ${count} bots had problems` : `all ${count} bots healthy`)
  setTimeout(() => process.exit(bad ? 1 : 0), 300)
}
