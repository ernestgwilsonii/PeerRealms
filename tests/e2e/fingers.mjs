/**
 * Fingers on the glass of a browser that plays a phone. They take the way of real ones through the browser, so it may
 * scroll, zoom, take a finger for itself, or leave a click out. Only a real phone can say the last word about that.
 */
import { setTimeout as wait } from 'node:timers/promises'

/** For `join`: a screen of this size that fingers touch. */
export const phone = (width, height) => ({ viewport: { width, height }, isMobile: true, hasTouch: true })

export class Fingers {
  /** Which are down, and where. */
  down = new Map()

  /** `browser` is a line to the browser itself, which knows more than a page does. */
  constructor(player, browser = undefined) {
    this.player = player
    this.page = player.page
    this.browser = browser
  }

  static async of(player) {
    return new Fingers(player, await player.page.context().newCDPSession(player.page))
  }

  send(type, points) {
    const touchPoints = [...points].map(([id, [x, y]]) => ({ id, x, y }))
    return this.browser.send('Input.dispatchTouchEvent', { type, touchPoints })
  }

  async put(id, at) {
    this.down.set(id, at)
    await this.send('touchStart', this.down)
  }

  async move(id, to) {
    this.down.set(id, to)
    await this.send('touchMove', this.down)
  }

  /** Moves on by so many points, in small steps. */
  async drag(id, dx, dy, ms = 200) {
    const [x, y] = this.down.get(id)
    const steps = Math.max(1, Math.round(ms / 25))
    for (let i = 1; i <= steps; i++) {
      await this.move(id, [x + (dx * i) / steps, y + (dy * i) / steps])
      await wait(ms / steps)
    }
  }

  /** Lifts this one, and leaves the others where they are. */
  async lift(...ids) {
    for (const id of ids) {
      const at = this.down.get(id)
      this.down.delete(id)
      await this.send('touchEnd', [[id, at]])
    }
  }

  /** The phone takes all of them away, as it does for a call. */
  async lose() {
    this.down.clear()
    await this.send('touchCancel', [])
  }

  /** Two fingers on either side of this place move from one distance to it to another. */
  async pinch([x, y], from, to) {
    const steps = 12
    for (let i = 0; i <= steps; i++) {
      const far = from + ((to - from) * i) / steps
      for (const [id, side] of [
        [5, -far],
        [6, far],
      ])
        await (i ? this.move(id, [x + side, y]) : this.put(id, [x + side, y]))
      await wait(25)
    }
    await this.lift(5, 6)
    await wait(300)
  }

  /** The middle of something on the page. In a window, it is brought into sight first. */
  async middle(what) {
    const there = this.page.locator(what).first()
    await there.scrollIntoViewIfNeeded({ timeout: 3000 })
    const box = await there.boundingBox({ timeout: 3000 })
    if (!box) throw new Error(`${what} is not on the screen`)
    return [box.x + box.width / 2, box.y + box.height / 2]
  }

  /** Touches something, as briefly as people do. With other fingers down, the browser sends no click for it. */
  async tap(what, id = 9) {
    await this.tapAt(await this.middle(what), id)
  }

  async tapAt(at, id = 9) {
    await this.put(id, at)
    await wait(90)
    await this.lift(id)
    await wait(120)
  }

  /** Where a thumb goes that pushes the stick so far, from -1 to 1: to the right, and forward. */
  async stick(right = 0, forward = 0) {
    const { rest, radius } = await this.page.evaluate(() => peerrealms.controls.layout)
    return [rest.x + right * radius, rest.y - forward * radius]
  }

  /** Puts a thumb on the stick and pushes. */
  async push(id, right, forward) {
    if (!this.down.has(id)) await this.put(id, await this.stick())
    await this.move(id, await this.stick(right, forward))
  }

  /** Walks to this place with the stick, while the test turns the view towards it. */
  async walk(x, z, near = 0.4, id = 1) {
    const { player } = this
    await player.faces(x, z)
    const [middle, half, full] = [await this.stick(), await this.stick(0, 0.5), await this.stick(0, 1)]
    await this.put(id, middle)
    for (let i = 0; i < 400; i++) {
      const far = await player.faces(x, z)
      if (far < near) break
      await this.move(id, far > 3 ? full : half)
      await wait(25)
    }
    await this.lift(id)
    await wait(200)
  }

  /** Holds the phone like this: how big its screen is, and how much of each side is covered. */
  async hold(width, height, covered = {}) {
    await this.page.setViewportSize({ width, height })
    await this.browser.send('Emulation.setSafeAreaInsetsOverride', { insets: covered })
    await wait(300)
  }
}
