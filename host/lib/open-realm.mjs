/** One hosted realm, kept in step with its file in both directions. */
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { HostRunner } from '../../web/src/net/host-runner.ts'
import { listenP2p, publicLink } from '../../web/src/net/p2p.ts'
import { Host } from './core.mjs'
import { Problem } from './problem.mjs'
import { RTCPeerConnection } from './webrtc.mjs'

/** Tells one version of a file from another. Undefined while it is not there, or another program is just replacing it. */
function version(file) {
  try {
    return statSync(file).mtimeMs
  } catch {
    return undefined
  }
}

/**
 * Runs the realm in `file`: saves what people build, and brings everyone along when the file is edited.
 * `say` gets the news, for the person who hosts it.
 */
export function runRealm(file, say) {
  /** The version that is running, and the last one we looked at. They differ while the file has a mistake in it. */
  let running = version(file)
  let seen = running
  let unsaved

  const load = () => {
    const runner = new HostRunner(new Host(readFileSync(file, 'utf8')))
    runner.onSave = save
    runner.onCount = n => say(`${n} connected`)
    return runner
  }

  function save(json) {
    const now = version(file)
    // Edited by hand since we read it. That version wins, even before its mistakes are mended.
    if (now && now !== running) return
    try {
      // First beside it, then in its place: nobody ever finds half a file.
      writeFileSync(`${file}.tmp`, json)
      renameSync(`${file}.tmp`, file)
      running = seen = version(file)
      if (unsaved) say('saved after all')
      unsaved = undefined
    } catch (e) {
      if (!unsaved) say(`could not save, will keep trying: ${e.message}`)
      unsaved = json
    }
  }

  function reload(now) {
    seen = now
    try {
      const next = load()
      runner.close('reload')
      runner = next
      running = now
      unsaved = undefined
      say('file changed, reloaded')
    } catch (e) {
      say(`keeping the old version, and saving nothing, until the file is mended: ${e.message}`)
    }
  }

  let runner
  try {
    runner = load()
  } catch (e) {
    throw new Problem(`${file} is not a realm: ${e.message}`)
  }
  const play = setInterval(() => runner.links.size && runner.tick(), 4)
  const watch = setInterval(() => {
    const now = version(file)
    if (now && now !== seen) reload(now)
    else if (unsaved) save(unsaved)
  }, 500)

  return {
    attach: (link, hello, key) => runner.attach(link, hello, key),
    close() {
      clearInterval(play)
      clearInterval(watch)
      return runner.close()
    },
  }
}

/** Runs a realm and opens it to the network, as this computer's `identity`. */
export async function openRealm(file, identity, network) {
  const name = basename(file, '.json')
  const say = text => console.log(`[${name}] ${text}`)
  const realm = runRealm(file, say)
  const door = await listenP2p(name, identity, realm.attach, network, RTCPeerConnection)
  say(`open at  ${door.address}`)
  const link = await publicLink(network, door.address)
  if (link) say(`link     ${link}`)
  return {
    address: door.address,
    link,
    close: () => Promise.all([realm.close(), door.close()]),
  }
}
