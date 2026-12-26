/** A visitor without a screen: the real client rules at one end of a link. */
import type { Link } from '../../web/src/net/link.ts'
import { core } from './core.ts'

export class Visitor {
  link: Link
  /** Everything the realm has said, oldest first. */
  heard: any[] = []
  snapshots: Uint8Array[] = []
  /** Why the connection ended. Empty while it is open. */
  closed = ''
  private client?: InstanceType<typeof core.Client>

  constructor(link: Link) {
    this.link = link
    link.onText = text => {
      const message = JSON.parse(text)
      this.heard.push(message)
      if (message.t === 'welcome') this.client = new core.Client(JSON.stringify(message.realm))
    }
    link.onFast = bytes => {
      this.snapshots.push(bytes)
      this.client?.on_snapshot(bytes, performance.now())
    }
    link.onClose = why => {
      this.closed = why
    }
  }

  /** The first message of this kind, such as "welcome". */
  told(kind: string) {
    return this.heard.find(m => m.t === kind)
  }

  say(message: object) {
    this.link.sendText(JSON.stringify(message))
  }

  /** One step forward. Until the first one, a visitor is not in the realm yet: unseen, and unable to build. */
  walk() {
    const packet = this.client?.step(0, -1, 0, 0)
    if (packet?.length) this.link.sendFast(packet)
  }

  /** Puts up a sign, a few steps from where people arrive. */
  build(text: string) {
    const [x, y, z] = this.told('welcome').realm.spawn
    this.say({ t: 'place', obj: { kind: 'sign', pos: [x, y + 1, z - 6], text } })
  }
}
