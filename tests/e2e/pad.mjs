/**
 * A gamepad that the test plays, for computers that have none. A page can only ask how the sticks and buttons are at
 * the moment, and here the answers are ours. How a real one feels, and what a browser makes of it, only a real one says.
 */
import { setTimeout as wait } from 'node:timers/promises'

/** Buttons by their place, in the order in which browsers count those of a gamepad that they know. */
export const A = 0
export const [B, X, Y, LB, RB, LT, RT, VIEW, MENU, L3, R3, UP, DOWN, LEFT, RIGHT] = Array.from(
  { length: 15 },
  (_, i) => i + 1,
)
const usual = Array.from({ length: 16 }, (_, i) => i)
const xbox = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'

export class Pad {
  constructor(player, buttons, axes) {
    this.player = player
    this.page = player.page
    this.buttons = buttons
    this.axes = axes
  }

  /**
   * `buttons` says which of its own numbers each button has, and `axes` the same for the sticks, each with a sign: that
   * is how a gamepad is that the browser does not know, and which has no `mapping` therefore.
   */
  static async plug(
    player,
    { id = xbox, mapping = 'standard', buttons = usual, axes = usual.slice(0, 4), at = [] } = {},
  ) {
    const pad = new Pad(player, buttons, axes)
    await pad.page.evaluate(
      ({ id, mapping, at }) => {
        const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }))
        const axes = [0, 0, 0, 0].map((v, i) => at[i] ?? v)
        globalThis.pad = { index: 0, id, mapping, connected: true, axes, buttons }
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [globalThis.pad] })
      },
      { id, mapping, at },
    )
    await wait(200)
    return pad
  }

  async unplug() {
    await this.page.evaluate(() => {
      globalThis.pad = null
    })
    await wait(200)
  }

  /**
   * The page asks once for each picture. So what is changed here stays until it has asked, however slow the computer is.
   */
  seen() {
    return this.page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }

  /** The left stick is 0, the right one 1. To the right and down. */
  async stick(which, right, down) {
    const at = [right, down].map((v, i) => {
      const axis = this.axes[which * 2 + i]
      return [Math.abs(axis), axis < 0 ? -v : v]
    })
    await this.page.evaluate(at => {
      // As in a browser: another list whenever something has changed, and never the same one with other numbers in it.
      const now = new Map(at)
      globalThis.pad.axes = globalThis.pad.axes.map((v, i) => now.get(i) ?? v)
    }, at)
    await this.seen()
  }

  async down(button, value = 1) {
    await this.page.evaluate(
      ([i, value]) => {
        globalThis.pad.buttons[i] = { pressed: value > 0, value }
      },
      [this.buttons[button], value],
    )
    await this.seen()
  }

  up(button) {
    return this.down(button, 0)
  }

  async press(button, ms = 90) {
    await this.down(button)
    await wait(ms)
    await this.up(button)
    await wait(ms)
  }

  /** Goes with the cross to something in a window. */
  goTo(what) {
    const cross = { up: UP, down: DOWN, left: LEFT, right: RIGHT }
    return this.player.goesTo(what, way => this.press(cross[way], 0))
  }

  /** Goes there and chooses it. */
  async choose(what) {
    await this.goTo(what)
    await this.press(A)
  }
}
