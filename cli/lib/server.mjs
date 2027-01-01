/** The central server, and the ports that programs listen on. */
import { once } from 'node:events'
import { get } from 'node:http'
import { connect, createServer } from 'node:net'
import { text } from 'node:stream/consumers'
import { setTimeout as sleep } from 'node:timers/promises'
import { serverFile } from './build.mjs'
import { CHOOSE, isForPages, isPort } from './ports.mjs'
import { Problem } from './problem.mjs'
import { realmsDir } from './realm-files.mjs'
import { start } from './run.mjs'

/** Why nobody can listen on a port, as an error code. Undefined when it is free. */
async function obstacle(port, host) {
  // Windows lets two programs listen on one port, so first see whether somebody already answers there.
  const caller = connect({ port, host: 'localhost' })
  const answered = await once(caller, 'connect', { signal: AbortSignal.timeout(1000) }).catch(() => {})
  caller.destroy()
  if (answered) return 'EADDRINUSE'
  const listener = createServer().listen(port, host)
  try {
    await once(listener, 'listening')
  } catch (e) {
    return e.code
  }
  await new Promise(closed => listener.close(closed))
}

/** Whether PeerRealms itself answers on a port. Only its page has exactly this title. */
async function isPeerRealms(port) {
  try {
    // Not with fetch: Node on Windows can crash when a program ends soon after it.
    const [reply] = await once(get({ port, signal: AbortSignal.timeout(1000) }), 'response')
    return (await text(reply)).includes('<title>PeerRealms</title>')
  } catch {
    return false
  }
}

/** The next port after this one that somebody can have. Undefined when there is none nearby. */
async function freeAfter(port, host) {
  for (let next = port + 1; next < port + 10; next++) if (isForPages(next) && !(await obstacle(next, host))) return next
}

/** What to do about a port that is taken: `command` with another one, whose number comes last. */
export const another = command => free =>
  free
    ? `To start on another port: ${command} ${free}`
    : `The next ones cannot be used either. Choose one yourself: ${command} n`

/** The same where two would overwrite each other's Realm files, if it is PeerRealms itself that has the port. */
export const orStop = command => (free, ours) =>
  ours
    ? `Stop that one with Ctrl+C. Or run both, each with Realm files of its own (see docs/server.md): ${command} ${free ?? 'n'}`
    : another(command)(free)

/**
 * Makes sure of a port before anything is built or started. `advise` says what to do when it is taken. It gets the next
 * one that is free, if there is one nearby, and whether PeerRealms itself has this one. But nothing goes to another port
 * by itself: links, QR codes and PeerGates would lead to the old one.
 */
export async function needPort(typed, advise, host = '127.0.0.1') {
  const port = Number(typed)
  if (!isPort(port)) throw new Problem(`${typed} is not a port. ${CHOOSE}`)
  if (!isForPages(port)) throw new Problem(`Browsers refuse port ${port}. Choose another one.`)
  const why = await obstacle(port, host)
  if (!why) return
  const ours = why === 'EADDRINUSE' && (await isPeerRealms(port))
  const advice = advise(await freeAfter(port, host), ours)
  if (ours) throw new Problem(`PeerRealms is already running on port ${port}: http://localhost:${port}/\n${advice}`)
  if (why === 'EADDRINUSE') throw new Problem(`Port ${port} is taken by another program. ${advice}`)
  const rights = why === 'EACCES' && port < 1024 ? ' Those below 1024 need special rights.' : ''
  throw new Problem(`Port ${port} cannot be used on this computer (${why}).${rights} ${advice}`)
}

/** Waits until a page answers at one of its addresses. */
export async function waitFor(urls, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    const replies = await Promise.all(urls.map(url => fetch(url).catch(() => {})))
    if (replies.some(reply => reply?.ok)) return
  }
  throw new Problem(`${urls[0]} does not answer.`)
}

/** Runs the central server beside this command. With `proxy`, others reach it through a program on this computer. */
export async function startServer({
  port,
  bind = '127.0.0.1',
  proxy = false,
  realms = realmsDir(),
  program = serverFile,
}) {
  const options = ['--bind', bind, '--port', String(port), '--realms', realms, ...(proxy ? ['--proxy'] : [])]
  const server = start(program, options)
  await waitFor([`http://127.0.0.1:${port}/api/realms`])
  return server
}
