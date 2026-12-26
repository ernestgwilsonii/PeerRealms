/**
 * Somebody who plays in a real browser of their own, as if at another computer.
 * The page offers `peerrealms` to look inside it, see the end of web/src/main.ts.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import { chromiumOptions, hearErrors } from '../../tools/browser.mjs'

/** Metres between two places, seen from above. */
export const apart = ([x, , z], [u, , v]) => Math.hypot(x - u, z - v)

export class Player {
  constructor(name, browser, page) {
    this.name = name
    this.browser = browser
    this.page = page
    /** What went wrong on the page. */
    this.errors = hearErrors(page)
  }

  /**
   * `address` is the realm to go to. Without one they stay on the start page. Everything is drawn plainly, which is
   * quick. For a picture to show, ask the site for more: http://localhost:7777/?quality=medium
   */
  static async open(site, name, address, screen = { viewport: { width: 960, height: 540 } }) {
    const browser = await chromium.launch(chromiumOptions())
    const context = await browser.newContext(screen)
    await context.addInitScript(name => localStorage.setItem('name', name), name)
    const player = new Player(name, browser, await context.newPage())
    await player.goes(site, address)
    return player
  }

  /** The same person in another tab of their browser. */
  async opensTab(address) {
    const tab = new Player(this.name, this.browser, await this.page.context().newPage())
    await tab.goes(this.page.url(), address)
    return tab
  }

  async goes(site, address = '') {
    const link = new URL(site)
    if (!link.searchParams.has('quality')) link.searchParams.set('quality', 'low')
    if (process.env.PEERREALMS_RELAY) link.searchParams.set('relay', process.env.PEERREALMS_RELAY)
    link.hash = address
    await this.page.goto(link.href)
  }

  /** Whether something becomes true on the page before the time is up. */
  sees(what, detail, timeout = 8000) {
    return this.page.waitForFunction(what, detail, { timeout }).then(
      () => true,
      () => false,
    )
  }

  /** Whether they get into this realm, so far that they see it and move in it. */
  arrives(realm) {
    const inside = name => {
      const session = globalThis.peerrealms?.session
      const covered = document.getElementById('fade').classList.contains('on')
      return session?.realm?.name === name && !covered && session.snapshots > 5
    }
    return this.sees(inside, realm, 45_000)
  }

  /** Where they are, and what is there. */
  look() {
    return this.page.evaluate(() => {
      const { address, players, objects, position } = peerrealms.session
      const place = position.toArray().map(v => +v.toFixed(2))
      return { address, players: players.size, things: objects.things.size, place }
    })
  }

  /** Sends a message to the host, as the page does. */
  say(message) {
    return this.page.evaluate(message => peerrealms.session.send(message), message)
  }

  turn(yaw) {
    return this.page.evaluate(yaw => {
      peerrealms.controls.yaw = yaw
    }, yaw)
  }

  /**
   * Sees from this place, [x, y, z], towards another, wherever they stand themselves, and without buttons and words.
   * Call it again to move the camera. They are in the picture too, unless `peerrealms.controls.zoom` is 0.
   */
  films(from, to) {
    return this.page.evaluate(
      ([from, to]) => {
        document.getElementById('hud').style.visibility = 'hidden'
        const { builder, camera } = peerrealms
        const { update } = Object.getPrototypeOf(builder)
        // For every picture the camera goes behind the player first. This is the last step before it is drawn.
        builder.update = (...all) => {
          update.apply(builder, all)
          camera.position.fromArray(from)
          camera.lookAt(to[0], to[1], to[2])
        }
      },
      [from, to],
    )
  }

  /** Real keys, on the real keyboard path. */
  async hold(keys, ms) {
    for (const key of keys) await this.page.keyboard.down(key)
    await wait(ms)
    for (const key of keys) await this.page.keyboard.up(key)
  }

  /** Says something, with the key that opens the chat. */
  async types(key, line) {
    await this.page.keyboard.press(key)
    await this.page.keyboard.type(line)
    await this.page.keyboard.press('Enter')
  }

  /**
   * Walks into a PeerGate, named by the words above it or by its id, and on until they are in the realm behind
   * it. The page itself decides when they have crossed.
   */
  async walksThrough(gate, realm) {
    await this.page.evaluate(gate => {
      const { controls } = peerrealms
      globalThis.aim = setInterval(() => {
        const { objects, position } = peerrealms.session
        const there = [...(objects?.gates.values() ?? [])].find(g => g.thing.id === gate || g.title === gate)
        if (!there) return
        const way = there.group.position.clone().sub(position)
        controls.yaw = Math.atan2(-way.x, -way.z)
      }, 16)
    }, gate)
    await this.page.keyboard.down('KeyW')
    const arrived = await this.arrives(realm)
    await this.page.evaluate(() => clearInterval(globalThis.aim))
    await this.page.keyboard.up('KeyW')
    return arrived
  }

  /**
   * Walks up to one of the realm's cars and gets in: behind the wheel, or beside whoever is there. Says whether they
   * sit in a car now. They give up after 5 seconds, when it is far away or something is in between.
   */
  async getsIn(car = 0) {
    const distance = () =>
      this.page.evaluate(car => {
        const { controls, session } = peerrealms
        const there = [...session.objects.cars.values()][car].group.position
        controls.yaw = Math.atan2(session.position.x - there.x, session.position.z - there.z)
        return there.distanceTo(session.position)
      }, car)
    await this.page.keyboard.down('KeyW')
    for (let i = 0; i < 100 && (await distance()) > 3; i++) await wait(50)
    await this.page.keyboard.up('KeyW')
    await wait(300)
    await this.use()
    return (await this.seat()) >= 0
  }

  /** Gets into the car next to them, or out of the one they are in. */
  async use() {
    await this.page.keyboard.press('KeyE')
    await wait(600)
  }

  /** 0 behind the wheel, 1 and more for passengers, -1 on foot. */
  seat() {
    return this.page.evaluate(() => peerrealms.session.driving?.seat ?? -1)
  }
}
