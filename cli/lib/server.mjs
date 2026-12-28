/** The central server, and the ports that programs listen on. */
import { once } from 'node:events'
import { get } from 'node:http'
import { connect, createServer } from 'node:net'
import { text } from 'node:stream/consumers'
import { setTimeout as sleep } from 'node:timers/promises'
import { serverFile } from './build.mjs'
import { CHOOSE, isPort } from './ports.mjs'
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

/** The next port after this one that nobody has. If there is none nearby, simply the next one. */
async function freeAfter(port, host) {
  for (let next = port + 1; next < port + 10 && isPort(next); next++) if (!(await obstacle(next, host))) return next
  return port + 1
}

/**
 * Makes sure of a port before anything is built or started. `advise` says what to do when it is taken, and gets the next
 * one that is free. But nothing goes there by itself: links, QR codes and PeerGates would lead to the old one.
 */
export async function needPort(typed, advise, host = '127.0.0.1') {
  const port = Number(typed)
  if (!isPort(port)) throw new Problem(`${typed} is not a port. ${CHOOSE}`)
  const why = await obstacle(port, host)
  if (!why) return
  const advice = advise(await freeAfter(port, host))
  if (why === 'EADDRINUSE' && (await isPeerRealms(port)))
    throw new Problem(`PeerRealms is already running on port ${port}: http://localhost:${port}/\n${advice}`)
  if (why === 'EADDRINUSE') throw new Problem(`Port ${port} is taken by another program. ${advice}`)
  throw new Problem(`Port ${port} cannot be used on this computer (${why}). ${advice}`)
}

/** Waits until a page answers at one of its addresses. */
export async function waitFor(urls, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
    const replies = await Promise.all(urls.map(url => fetch(url).catch(() => {})))
    if (replies.some(reply => reply?.ok)) return
  }
  throw new Problem(`${urls[0]} does not answer.`)
}

/**
 * Runs the central server beside this command. With `proxy`, others reach it through a program on this computer.
 * PEERREALMS_DIR can name another folder with Realm files, seen from the folder of the project.
 */
export async function startServer({
  port,
  bind = '127.0.0.1',
  proxy = false,
  realms = process.env.PEERREALMS_DIR || realmsDir,
  program = serverFile,
}) {
  const options = ['--bind', bind, '--port', String(port), '--realms', realms, ...(proxy ? ['--proxy'] : [])]
  const server = start(program, options)
  await waitFor([`http://127.0.0.1:${port}/api/realms`])
  return server
}
