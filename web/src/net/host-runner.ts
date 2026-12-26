/** Runs a realm's rules (the Rust `Host`) for any mix of connections. */
import type { Host } from '../../core/peerrealms_core.js'
import type { Hello, Link } from './link.ts'

const STEP = 1000 / 60

/** A hello comes from a stranger: anything but text counts as left out, and nobody needs more than this. */
const short = (field: unknown) => (typeof field === 'string' ? field.slice(0, 100) : '')

export class HostRunner {
  links = new Map<number, Link>()
  host: Host
  onSave: (json: string) => void = () => {}
  onCount: (n: number) => void = () => {}
  private next = performance.now()
  private saveAt = 0

  constructor(host: Host) {
    this.host = host
  }

  /** `key` is who they are: a verified user id for peer-to-peer visitors. */
  attach(link: Link, hello: Hello, key: string, admin = false) {
    const id = this.host.join(key, short(hello.name), short(hello.color), short(hello.look), admin)
    if (!id) {
      link.sendText('{"t":"bye","text":"This realm is full"}')
      setTimeout(() => link.close(), 500)
      return
    }
    this.links.set(id, link)
    link.onText = t => {
      if (t.startsWith('{"t":"ping"')) link.sendText(t.slice(0, 200).replace('ping', 'pong'))
      else this.host.on_message(id, t)
    }
    link.onFast = b => this.host.on_input(id, b)
    link.onClose = () => {
      if (!this.links.delete(id)) return
      this.host.leave(id)
      // An empty realm may not be ticked again, so do not wait to save.
      if (!this.links.size) this.save()
      this.onCount(this.links.size)
    }
    this.flush()
    this.onCount(this.links.size)
  }

  /** Call often; runs however many 60 Hz steps are due. */
  tick(now = performance.now()) {
    if (now - this.next > 500) this.next = now - STEP // the computer slept
    while (this.next <= now) {
      this.next += STEP
      const due = this.host.step()
      this.flush()
      if (due) for (const [id, l] of this.links) l.sendFast(this.host.snapshot(id))
    }
    // Counted from the first change, or nothing would be saved while people go on building.
    if (this.host.take_dirty() && !this.saveAt) this.saveAt = now + 1500
    if (this.saveAt && now > this.saveAt) this.save()
  }

  /** Saves now, if anything was built since the last time. */
  save() {
    const changed = this.host.take_dirty() || this.saveAt > 0
    this.saveAt = 0
    if (changed) this.onSave(this.host.save_json())
  }

  private flush() {
    const out = this.host.drain()
    for (let i = 0; i < out.length; i += 2) {
      const to = Number(out[i])
      if (to) this.links.get(to)?.sendText(out[i + 1])
      else for (const l of this.links.values()) l.sendText(out[i + 1])
    }
  }

  /** Tells everyone the realm is closing (or changing), gives them a moment to hear it, and hangs up. */
  async close(reason: 'reload' | 'bye' = 'bye') {
    // Before a reload the file was edited by hand, and that version wins.
    if (reason === 'bye') this.save()
    const links = [...this.links.values()]
    this.links.clear()
    for (const l of links) l.sendText(JSON.stringify({ t: reason, text: 'The host closed this realm' }))
    if (links.length) await new Promise(r => setTimeout(r, 200))
    for (const l of links) l.close()
  }
}
