/**
 * Somebody who plays in a real browser of their own, as if at another computer.
 * The page offers `peerrealms` to look inside it, see the end of web/src/main.ts.
 */
import { setTimeout as wait } from 'node:timers/promises'
import * as playwright from 'playwright'
import { engineOf, hearErrors, optionsFor } from '../../tools/browser.mjs'

/** Metres between two places, seen from above. */
export const apart = ([x, , z], [u, , v]) => Math.hypot(x - u, z - v)

/** Runs in the page, before all of its own code: it gets exactly so many pictures a second, whatever the screen does. */
function pictures(rate) {
  const waiting = new Map()
  let id = 0
  let next = performance.now()
  globalThis.requestAnimationFrame = draw => {
    waiting.set(++id, draw)
    return id
  }
  globalThis.cancelAnimationFrame = id => waiting.delete(id)
  // Timers in a browser are 4 ms late at times, so the last bit is waited for in small tasks that let all others go first.
  const look = () => {
    const now = performance.now()
    if (now >= next) {
      // Who is too late for one waits for the next, as with a real screen.
      while (next <= now) next += 1000 / rate
      const draws = [...waiting.values()]
      waiting.clear()
      for (const draw of draws) draw(now)
    }
    if (next - performance.now() > 5) setTimeout(look, 1)
    else scheduler.postTask(look, { priority: 'background' })
  }
  look()
}

/** Every message to and from the central server takes so many milliseconds longer. None overtakes another. */
const slowly = (context, delay) =>
  context.routeWebSocket(/\/ws\//, page => {
    const server = page.connectToServer()
    page.onMessage(message => void setTimeout(() => server.send(message), delay))
    server.onMessage(message => void setTimeout(() => page.send(message), delay))
  })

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
   * quick. For a picture to show, ask the site for more, with `?quality=medium` at its end.
   *
   * Beside what Playwright knows, `screen` can say how many pictures a second it shows (`rate`), how long messages are on
   * their way (`delay`), and where names lead in Chromium (`leads`), such as { 'example.org:443': '127.0.0.1:8443' }.
   */
  static async open(site, name, address, screen = { viewport: { width: 960, height: 540 } }) {
    const engine = engineOf(playwright)
    const options = optionsFor(engine)
    if ('leads' in screen) {
      const rules = Object.entries(screen.leads).map(([name, place]) => `MAP ${name} ${place}`)
      options.args = [...(options.args ?? []), `--host-resolver-rules=${rules}`]
    }
    const browser = await engine.launch(options)
    const context = await browser.newContext(screen)
    await context.addInitScript(name => localStorage.setItem('name', name), name)
    // Not one of the browser's own: a screen that shows so many pictures a second.
    if ('rate' in screen) await context.addInitScript(pictures, screen.rate)
    if ('delay' in screen) await slowly(context, screen.delay)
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

  /** Turns the view towards a place, and says how many metres away that is. */
  faces(x, z) {
    return this.page.evaluate(
      ([x, z]) => {
        const { controls, session } = peerrealms
        const [dx, dz] = [x - session.position.x, z - session.position.z]
        controls.yaw = Math.atan2(-dx, -dz)
        return Math.hypot(dx, dz)
      },
      [x, z],
    )
  }

  /** Back to the start, looking that way, until they stand there, however long the host takes to answer. */
  async respawns(yaw = 0) {
    await this.say({ t: 'respawn' })
    await this.page.evaluate(yaw => peerrealms.controls.reborn(yaw), yaw)
    await wait(400)
    await this.sees(() => {
      const { position, realm } = peerrealms.session
      return Math.hypot(position.x - realm.spawn[0], position.z - realm.spawn[2]) < 3
    })
    await this.stands()
  }

  /** What is on their screen now, to find out why a story has stopped. */
  shows() {
    return this.page.evaluate(() => {
      const { session, controls } = globalThis.peerrealms ?? {}
      const words = where =>
        [...document.querySelectorAll(where)].filter(e => e.checkVisibility()).map(e => e.textContent.trim())
      return {
        realm: session?.realm?.name,
        place: session?.position.toArray(),
        context: controls?.intents.context,
        window: words('dialog[open] h2'),
        buttons: words('#pads button, dialog[open] button'),
        hint: words('#hint'),
      }
    })
  }

  /** Waits until they do not move any more. A small correction by the host is shown as a glide. */
  async stands() {
    const place = () => this.page.evaluate(() => peerrealms.session.position.toArray())
    let last = await place()
    for (let i = 0; i < 40; i++) {
      await wait(80)
      const now = await place()
      if (Math.hypot(...now.map((v, axis) => v - last[axis])) < 0.001) return
      last = now
    }
  }

  /**
   * How fast they are over the next so many steps of the simulation, in metres per second. Its steps are the clock: how
   * many pictures a busy computer manages meanwhile changes nothing.
   */
  pace(steps = 60) {
    return this.page.evaluate(async steps => {
      const { controls, session } = peerrealms
      const picture = () => new Promise(requestAnimationFrame)
      const now = () => ({ x: session.position.x, z: session.position.z, step: controls.told.step })
      await picture()
      const from = now()
      const patience = performance.now() + 10_000
      while (controls.told.step < from.step + steps && performance.now() < patience) await picture()
      const to = now()
      return (Math.hypot(to.x - from.x, to.z - from.z) / Math.max(1, to.step - from.step)) * 60
    }, steps)
  }

  /**
   * Goes from one thing to the next in a window, as somebody does who sees where the ring is. `press` takes one step:
   * 'up', 'down', 'left' or 'right'.
   */
  async goesTo(what, press) {
    const there = this.page.locator(what).first()
    for (let i = 0; i < 80; i++) {
      const way = await there.evaluate(e => {
        const now = document.activeElement
        if (now === e) return ''
        const [a, b] = [now.getBoundingClientRect(), e.getBoundingClientRect()]
        if (b.top >= a.bottom - 4) return 'down'
        if (b.bottom <= a.top + 4) return 'up'
        return b.left > a.left ? 'right' : 'left'
      })
      if (!way) return
      await press(way)
    }
    throw new Error(`nothing leads to ${what}`)
  }

  /** From which side they see the PeerGate of the practice ground, and how far it is beside the middle of the view. */
  gate() {
    return this.page.evaluate(() => {
      const { controls, session } = peerrealms
      const gate = session.objects.gates.get('gate').group.position
      const way = Math.atan2(session.position.x - gate.x, session.position.z - gate.z)
      return { way, off: Math.atan2(Math.sin(way - controls.yaw), Math.cos(way - controls.yaw)) }
    })
  }

  /** Whether this button or line, by its id, comes to say exactly that where you can see it. */
  says(id, text) {
    const seen = ([id, text]) => {
      const e = document.getElementById(id)
      return e.checkVisibility() && e.textContent.trim() === text
    }
    return this.sees(seen, [id, text], 4000)
  }

  /** Whether the page tells them something with these words in it. What has gone again does not count. */
  hears(words) {
    const told = words => {
      const hint = document.getElementById('hint')
      return hint.classList.contains('on') && hint.textContent.includes(words)
    }
    return this.sees(told, words, 4000)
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

  /** How much of a picture is not as it was, from 0 to 1. Both come from `page.screenshot`. */
  changed(before, after) {
    return this.page.evaluate(
      async files => {
        const [a, b] = await Promise.all(
          files.map(async file => {
            const bytes = Uint8Array.from(atob(file), c => c.charCodeAt(0))
            const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
            const paper = new OffscreenCanvas(image.width, image.height).getContext('2d')
            paper.drawImage(image, 0, 0)
            return paper.getImageData(0, 0, image.width, image.height).data
          }),
        )
        let changed = 0
        for (let i = 0; i < a.length; i += 4) {
          const by = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
          if (by > 90) changed++
        }
        return (4 * changed) / a.length
      },
      [before, after].map(file => file.toString('base64')),
    )
  }

  /** Real keys, on the real keyboard path. */
  async hold(keys, ms) {
    for (const key of keys) await this.page.keyboard.down(key)
    await this.pace(Math.round((ms * 60) / 1000))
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
