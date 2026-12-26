/** A realm hosted by this browser tab. Friends connect straight to it. It closes when the last player has left. */
import { createUserIdentity, exportUserIdentity, importUserIdentity, type UserIdentity } from '@trystero-p2p/nostr'
import { Host } from '../../core/peerrealms_core.js'
import { HostRunner } from './host-runner.ts'
import { type Hello, type Link, pair } from './link.ts'
import { listenP2p, type Network, parseP2p } from './p2p.ts'

/** Timers in hidden tabs are throttled to 1 Hz; worker timers are not. */
function steadyTimer(fn: () => void) {
  const w = new Worker(
    URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),8)'], { type: 'text/javascript' })),
  )
  w.onmessage = fn
  return () => w.terminate()
}

async function identity(): Promise<UserIdentity> {
  try {
    const saved = localStorage.getItem('host-identity')
    if (saved) return await importUserIdentity(saved)
  } catch {
    /* it is broken, or this browser stores nothing: make a new one */
  }
  const id = await createUserIdentity()
  try {
    localStorage.setItem('host-identity', exportUserIdentity(id))
  } catch {
    /* then the address is another one next time */
  }
  return id
}

/** Whether this browser is the host of the realm at this address. */
export async function isOurs(address: string) {
  const host = parseP2p(address)?.host
  return !!host && !!globalThis.crypto?.subtle && host === (await identity()).userId
}

export class TabHost {
  runner: HostRunner
  address = ''
  room: string
  private stop: () => void
  private door?: ReturnType<typeof listenP2p>
  /** The tab closes, perhaps with something just built. */
  private leaving = () => this.runner.save()
  private onClose: () => void

  /** `onClose` is called once everything has been saved. */
  constructor(room: string, json: string, onSave: (json: string) => void, onClose = () => {}) {
    this.room = room
    this.onClose = onClose
    this.runner = new HostRunner(new Host(json))
    this.runner.onSave = onSave
    this.runner.onCount = players => players || this.close()
    this.stop = steadyTimer(() => this.runner.tick())
    addEventListener('pagehide', this.leaving)
  }

  /**
   * The host's own seat in their realm. Without a key, so that what they build is part of the realm, as if it had
   * been in the file from the start: only whoever runs the realm can remove it.
   */
  sit(hello: Hello): Link {
    const [mine, theirs] = pair()
    queueMicrotask(() => this.runner.attach(theirs, hello, '', true))
    return mine
  }

  /** Lets friends in. Gives the address for them. */
  async open(net: Network) {
    this.door ??= this.listen(net)
    try {
      this.address = (await this.door).address
    } catch (e) {
      this.door = undefined
      throw e
    }
    return this.address
  }

  private async listen(net: Network) {
    if (!globalThis.crypto?.subtle)
      throw new Error('Friends can only come to a realm of yours if you open this page with https, or on localhost')
    return listenP2p(this.room, await identity(), (link, hello, id) => this.runner.attach(link, hello, id), net)
  }

  close() {
    removeEventListener('pagehide', this.leaving)
    this.stop()
    this.runner.close()
    this.onClose()
    this.door?.then(d => d.close()).catch(() => {})
  }
}
