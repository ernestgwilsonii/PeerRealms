/**
 * Three ways to play, each with nothing else: with thumbs, with the keyboard, with a gamepad. All of them can do the
 * same things here, so one story can be played with each. Which key or button does what comes from the game's own list.
 * Those who have a single hand are in one-hand.mjs.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { actions } from '../../web/src/input/actions.ts'
import { Fingers, phone } from './fingers.mjs'
import { B, Pad } from './pad.mjs'

const [STICK, LOOK] = [1, 2]

/** What is no press but a push: to the right, and forwards or up. */
const pushes = {
  forward: [0, 0.9],
  back: [0, -0.9],
  left: [-0.9, 0],
  right: [0.9, 0],
  slow: [0, 0.3],
  sprint: [0, 1],
  steerLeft: [-0.9, 0],
  steerRight: [0.9, 0],
  turnLeft: [-0.9, 0],
  turnRight: [0.9, 0],
  lookUp: [0, 0.9],
  lookDown: [0, -0.9],
}
export const isPush = id => id in pushes
const looks = id => /^(turn|look)[LRUD]/.test(id)

/** What all of them can do as soon as they can press, choose and push. */
class Hands {
  /** How `join` opens the page for them. */
  static screen = undefined
  /** They sprint at the rim of a stick. */
  rims = false
  /** They have one hand for everything. */
  single = false

  constructor(player) {
    this.player = player
    this.page = player.page
  }

  /** What there is to do before they can play. */
  async begins() {}

  /** What nobody needs who plays like this. */
  cannot(id) {
    return actions[id].needs === 'alone'
  }

  /** Whether it is done with a stick or by dragging, and not with a key or a button. */
  pushes(id) {
    return isPush(id)
  }

  pushOf(id) {
    return pushes[id]
  }

  /** Whether they keep it pressed. For others one press switches it on, and the next one off. */
  canHold(_id) {
    return true
  }

  /** Walks for as long as it takes to do something else meanwhile. */
  walksOn() {
    return this.start('forward')
  }

  stopsWalking() {
    return this.stop('forward')
  }

  /** Their car stands again, if it is one that goes on by itself. */
  async parks() {}

  /** Does something once. False when there is neither a key nor a button for it. */
  async press(_id) {
    return false
  }

  /** Goes to something in a window and presses it. */
  async chooses(_what) {}

  /** Pushes that way or holds what does it, until `stop`. */
  async start(_id) {}
  async stop(_id) {}

  /** Closes what lies on top. */
  async back() {}

  /** What the open list is about. */
  title() {
    return this.page.locator('#sheet h2').innerText()
  }

  /** Opens the list of everything that has no key or button of its own. */
  async lists() {
    await this.press('more')
  }

  /** Does something once: at once where there is a key or a button for it, and otherwise out of the list. */
  async does(id) {
    if (await this.press(id)) return
    await this.lists()
    await this.chooses(`#sheet .lines button[data-id="${id}"]`)
  }

  /** Walks to this place, while the test turns the view towards it. */
  async goes(x, z, near) {
    const { player } = this
    await player.faces(x, z)
    await this.start('forward')
    for (let i = 0; i < 400 && (await player.faces(x, z)) > near; i++) await wait(15)
    await this.stop('forward')
    await player.stands()
    await this.arrived(x, z, near)
  }

  async arrived(x, z, near) {
    const { place } = await this.player.look()
    if (Math.hypot(place[0] - x, place[2] - z) > near + 1) throw new Error(`they are at ${place}, not at ${x}, ${z}`)
  }
}

export class Thumbs extends Hands {
  static screen = phone(390, 844)
  rims = true

  /** Which finger holds which button. */
  holds = new Map()

  async begins() {
    this.fingers = await Fingers.of(this.player)
  }

  button(id) {
    return `#pads button[data-do="${id}"]`
  }

  async press(id) {
    if (!(await this.page.locator(this.button(id)).isVisible())) return false
    await this.fingers.tap(this.button(id))
    return true
  }

  chooses(what) {
    return this.fingers.tap(what)
  }

  async start(id) {
    const { fingers, holds } = this
    if (!isPush(id)) {
      const finger = LOOK + 1 + holds.size
      holds.set(id, finger)
      return fingers.put(finger, await fingers.middle(this.button(id)))
    }
    const [right, up] = pushes[id]
    if (!looks(id)) return fingers.push(STICK, right, up)
    await fingers.put(LOOK, [290, 330])
    await fingers.drag(LOOK, right * 60, -up * 60, 100)
  }

  stop(id) {
    const finger = isPush(id) ? (looks(id) ? LOOK : STICK) : this.holds.get(id)
    this.holds.delete(id)
    return this.fingers.lift(finger)
  }

  /** The button that closes what lies on top. The chat closes when they touch the game. */
  async back() {
    const buttons = [
      '#dialog[open] button:text("Close")',
      '#settings[open] header button',
      '#sheet[open] header button',
    ]
    for (const button of [...buttons, '#resume'])
      if (await this.page.locator(button).first().isVisible()) return this.fingers.tap(button)
    await this.fingers.put(LOOK, [290, 330])
    await wait(60)
    await this.fingers.lift(LOOK)
  }
}

export class Keys extends Hands {
  key(id) {
    return actions[id].keys?.[0]
  }

  async press(id) {
    const key = this.key(id)
    if (key) await this.page.keyboard.press(key, { delay: 60 })
    return !!key
  }

  /** The arrows lead through a list, and Tab through a window, as in every other page. */
  async chooses(what) {
    const { keyboard } = this.page
    if (what.startsWith('#sheet'))
      await this.player.goesTo(what, way => keyboard.press(`Arrow${way[0].toUpperCase()}${way.slice(1)}`))
    else await this.tabs(what)
    await keyboard.press('Enter')
    await wait(50)
  }

  async tabs(what) {
    const there = this.page.locator(what).first()
    for (let i = 0; i < 80; i++) {
      if (await there.evaluate(e => e === document.activeElement)) return
      await this.page.keyboard.press('Tab')
    }
    throw new Error(`Tab does not lead to ${what}`)
  }

  /** Slowly and fast are keys that change how you walk. */
  held(id) {
    return [this.key(id), ...(id === 'slow' || id === 'sprint' ? [this.key('forward')] : [])]
  }

  async start(id) {
    for (const key of this.held(id)) await this.page.keyboard.down(key)
  }

  async stop(id) {
    for (const key of this.held(id)) await this.page.keyboard.up(key)
  }

  back() {
    return this.page.keyboard.press('Escape')
  }
}

export class Buttons extends Hands {
  async begins() {
    this.pad = await Pad.plug(this.player)
  }

  async press(id) {
    const button = actions[id].pad?.[0]
    if (button === undefined) return false
    await this.pad.press(button, 0)
    return true
  }

  /** Where you carry things, its button shows these. Then it is at the end of another list. */
  async lists() {
    await super.lists()
    if ((await this.title()) === 'Actions') return
    await this.back()
    await this.press('choose')
    await this.chooses('#sheet .lines button[data-id=more]')
  }

  chooses(what) {
    return this.pad.choose(what)
  }

  async start(id) {
    if (!isPush(id)) return this.pad.down(actions[id].pad[0])
    const [right, up] = pushes[id]
    await this.pad.stick(looks(id) ? 1 : 0, right, -up)
    if (id === 'sprint') await this.press(id)
  }

  stop(id) {
    return isPush(id) ? this.pad.stick(looks(id) ? 1 : 0, 0, 0) : this.pad.up(actions[id].pad[0])
  }

  back() {
    return this.pad.press(B, 0)
  }
}
