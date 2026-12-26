/** A test player: walks around at random and measures how well the connection does. */
import { Client } from './core.mjs'

const STEP = 1000 / 60

/** Plays bot number `n` at one end of a link. Leaves after so many seconds, and tells how it went. */
export async function play(link, n, seconds) {
  const report = { snapshots: 0, realm: '', others: 0, moved: 0, corrections: 0, rtt: 0, gap: 0, closed: '' }
  let client
  let last = 0
  link.onClose = why => {
    report.closed = why
  }
  link.onText = text => {
    const m = JSON.parse(text)
    if (m.t === 'welcome') {
      client = new Client(JSON.stringify(m.realm))
      report.realm = m.realm.name
    }
    if (m.t === 'pong') report.rtt = Math.round(performance.now() - m.at)
  }
  link.onFast = bytes => {
    const now = performance.now()
    if (last) report.gap = Math.round(Math.max(report.gap, now - last))
    last = now
    if (client?.on_snapshot(bytes, now)) report.snapshots++
  }

  let start
  /** Notes how far it has come, and the most players it has seen at once. */
  const look = () => {
    const [spawned, x, , z, , others] = client?.view(performance.now(), 1) ?? []
    if (!spawned) return
    start ??= [x, z]
    report.moved = Math.max(report.moved, +Math.hypot(x - start[0], z - start[1]).toFixed(1))
    report.others = Math.max(report.others, others)
  }

  let yaw = n * 1.7
  let next = performance.now()
  let steps = 0
  const walk = setInterval(() => {
    // On a slow computer it goes on from now. Making up for more than this would only take more time.
    if (!client || performance.now() - next > 250) next = performance.now()
    while (client && next <= performance.now()) {
      next += STEP
      if (++steps % 90 === 0) yaw += 1 + Math.random()
      // Running, with a jump now and then.
      const packet = client.step(0, -1, yaw, steps % 200 === 0 ? 3 : 2)
      if (packet.length) link.sendFast(packet)
    }
    if (!start) look()
  }, 4)
  const second = setInterval(() => {
    link.sendText(JSON.stringify({ t: 'ping', at: performance.now() }))
    look()
  }, 1000)

  await new Promise(done => setTimeout(done, seconds * 1000))
  clearInterval(walk)
  clearInterval(second)
  look()
  report.corrections = client?.corrections() ?? 0
  link.onClose = () => {}
  link.close()
  return report
}

/** Let in, kept up to date, able to walk, and never thrown out. */
export const healthy = (report, seconds) => report.snapshots > seconds * 14 && report.moved > 1 && !report.closed
