/**
 * People who have a single hand for everything: one finger on the glass, which gets about with the stick, with arrows or
 * by tapping a place, or one half of a gamepad. They do all that people with two hands do, see everything.mjs. Whoever
 * needs a second finger for something fails at it here.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { actions } from '../../web/src/input/actions.ts'
import { reach } from '../../web/src/input/halves.ts'
import { Fingers, phone } from './fingers.mjs'
import { Buttons, Thumbs } from './hands.mjs'

/** The only one there is. */
export const THUMB = 1
/** For so long nothing hears a tap, because it has only just come under the thumb: a window, or the game behind it. */
export const REST = 420
/** Whoever taps the same place again sooner than this means the same: Go, and not the Stop that is there by now. */
const TWICE = 550
/** Playwright's relative of Safari has a finger that taps, and none that stays or moves. */
export const onlyTaps = process.env.ENGINE === 'webkit'

export class OneFinger extends Fingers {
  /** Where they tapped last, and when. */
  last = { at: [0, 0], time: 0 }

  async put(id, at) {
    if (this.down.size) throw new Error('that takes a second finger')
    await super.put(id, at)
  }

  async tap(what) {
    const at = await this.middle(what)
    const { last } = this
    if (Math.hypot(at[0] - last.at[0], at[1] - last.at[1]) < 20)
      await wait(Math.max(0, last.time + TWICE - performance.now()))
    await this.tapAt(at)
    this.last = { at, time: performance.now() }
  }
}

class Taps extends OneFinger {
  async tapAt(at) {
    const [x, y] = at
    await this.page.touchscreen.tap(x, y)
    await wait(120)
  }

  async put() {
    throw new Error('this browser has no finger that stays')
  }
}

export async function oneFinger(player) {
  return onlyTaps ? new Taps(player) : new OneFinger(player, await player.page.context().newCDPSession(player.page))
}

/** Runs in the page: whether a thumb can touch it now. The button More brings what is cut off. */
const inSight = e => {
  if (e.closest('.cut')) return false
  const box = e.closest('.lines, .body')
  if (!box) return true
  const [r, q] = [e.getBoundingClientRect(), box.getBoundingClientRect()]
  return r.top >= q.top - 1 && r.bottom <= q.bottom + 1
}

/** These are switched on by one press and off by the next. */
const switches = ['duck', 'fire', 'aim', 'boost', 'sprint']
const steers = id => /^steer/.test(id)

/** One finger on the glass. This one has the stick, and the classes below get about in other ways. */
export class OneStick extends Thumbs {
  moves = 'stick'
  side = 'right'
  single = true

  async begins() {
    const { player, moves, side } = this
    this.fingers = await oneFinger(player)
    await player.page.evaluate(
      ({ moves, hand }) => {
        const { preferences } = peerrealms.controls
        // One press of Fire goes on firing, or the finger would not be free for anything else in a fight.
        preferences.change({ hands: 'one', one: { ...preferences.now.one, moves, hand, fire: 'toggle' } })
      },
      { moves, hand: side },
    )
    await wait(200)
  }

  /** Nobody steps to the side with one hand, for example. */
  cannot(id) {
    const { moves } = this
    const { thumb } = actions[id]
    // A handbrake that is let go of at once does nothing.
    return (
      (typeof thumb === 'object' ? (thumb[moves] ?? thumb.arrows) : thumb) === '' || (onlyTaps && id === 'handbrake')
    )
  }

  canHold(id) {
    return !onlyTaps && !switches.includes(id)
  }

  /** The stick has the pedals as well. */
  pushes(id) {
    return super.pushes(id) || id === 'gas' || id === 'brake'
  }

  pushOf(id) {
    return { gas: [0, 0.95], brake: [0, -0.95] }[id] ?? super.pushOf(id)
  }

  /** Wherever the stick does something else, they drag to look around. */
  drags(id, context) {
    return /^look[UD]/.test(id) || (/^turn[LR]/.test(id) && context !== 'foot' && context !== 'build')
  }

  state() {
    return this.page.evaluate(() => {
      const { alone, intents, layout, fires } = peerrealms.controls
      const { context } = intents
      const goes = context === 'driver' ? alone.cruise.rolls : alone.walks
      return { context, goes, fires, looks: alone.stride.looks, lane: layout.lane }
    })
  }

  /** The middle of the realm, where nothing lies on it. */
  async view() {
    const { lane } = await this.state()
    return [lane.x + lane.w / 2, lane.y + lane.h / 2]
  }

  async start(id) {
    const { fingers } = this
    if (this.pushes(id)) {
      const [right, up] = this.pushOf(id)
      if (!this.drags(id, (await this.state()).context)) return fingers.push(THUMB, right, up)
      await fingers.put(THUMB, await this.view())
      return fingers.drag(THUMB, right * 60, -up * 60, 100)
    }
    if (!this.canHold(id)) return super.does(id)
    const button = this.page.locator(this.button(id))
    if (id === 'handbrake' && !(await button.isVisible())) {
      // It is there as long as the car drives. Before that you find Back in its place.
      await this.press('go')
      await this.player.sees(() => peerrealms.session.driving.speed > 3)
    }
    await fingers.put(THUMB, await fingers.middle(this.button(id)))
  }

  async stop(id) {
    if (this.fingers.down.size) await this.fingers.lift(THUMB)
    else if (id === 'fire' && (await this.state()).fires) await this.press(id)
  }

  /** The pieces and colours are in one list, and nothing leads from one piece to the next. */
  async does(id) {
    if (id === 'nextPiece' || id === 'previousPiece') {
      await this.press('pieces')
      return this.chooses('#sheet .lines button[aria-pressed="false"]')
    }
    await super.does(id)
    if (id === 'fire') await this.stop(id)
  }

  walksOn() {
    return this.does('auto')
  }

  /** Until they stand, or their car does. */
  async stopsWalking() {
    const stop = '#pads button:has-text("Stop")'
    for (let i = 0; i < 9 && (await this.state()).goes; i++) {
      // A car that brakes already can stand before the finger is there, and then this button says Go.
      if (!(await this.page.locator(stop).isVisible())) await wait(100)
      else await this.fingers.tap(stop).catch(() => {})
      await this.player.sees(() => !peerrealms.controls.alone.cruise.rolls, undefined, 6000)
    }
  }

  parks() {
    return this.stopsWalking()
  }

  async chooses(what) {
    const { page, fingers } = this
    const there = page.locator(what).first()
    await wait(REST)
    for (let i = 0; i < 40 && !(await there.evaluate(inSight)); i++) {
      await fingers.tap(`${what.split(' ')[0]} .more`)
      await wait(REST)
    }
    await fingers.tap(what)
    await wait(REST)
  }

  async back() {
    await wait(REST)
    const buttons = [
      '#dialog[open] button:text("Close")',
      '#settings[open] header button',
      '#sheet[open] header button',
      '#resume',
    ]
    const { page, fingers } = this
    const closes = await Promise.all(buttons.map(button => page.locator(button).first().isVisible()))
    if (closes.includes(true)) await fingers.tap(buttons[closes.indexOf(true)])
    else await fingers.tapAt(await this.view())
    await wait(REST)
  }
}

/** Nothing but taps. Nobody has to hold or drag anything. */
export class OneArrows extends OneStick {
  moves = 'arrows'
  side = 'left'

  async start(id) {
    const times = { slow: 1, forward: 2, sprint: 3 }[id]
    if (times) return void (await this.steps(times))
    if (!this.pushes(id)) return super.start(id)
    const { context, looks } = await this.state()
    if (this.drags(id, context) && context !== 'passenger' && !looks) await this.press('look')
    await this.press(id)
  }

  /** Each press of the upper arrow is faster: slowly, walking, running. */
  async steps(times) {
    const at = await this.fingers.middle(this.button('forward'))
    for (let i = 0; i < times; i++) await this.fingers.tapAt(at)
  }

  async stop(id) {
    if ((await this.state()).looks) await this.press('look')
    else if (['slow', 'forward', 'sprint'].includes(id)) await this.stopsWalking()
    else await super.stop(id)
  }

  async press(id) {
    if (id === 'auto') {
      await this.steps(2)
      return true
    }
    // In a car the upper arrow sets off and goes on, and the lower one goes back when it stands.
    return super.press({ go: 'gas', reverse: 'brake' }[id] ?? id)
  }

  /** Slowly, or they would be past it before they have pressed Stop. */
  async goes(x, z, near) {
    const { player } = this
    await player.faces(x, z)
    await this.start('slow')
    for (let i = 0; i < 800 && (await player.faces(x, z)) > near + 0.4; i++) await wait(15)
    await this.stopsWalking()
    await player.stands()
    await this.arrived(x, z, near)
  }
}

/** Taps the places where they want to be, and drags to look around. */
export class OneTap extends OneStick {
  moves = 'tap'
  rims = false

  cannot(id) {
    return super.cannot(id) || (onlyTaps && this.drags(id))
  }

  /** Sprint is in the list of all actions. */
  pushes(id) {
    return id !== 'sprint' && super.pushes(id)
  }

  drags(id) {
    return /^(look|turn)[LRUD]/.test(id)
  }

  /** Taps this place on the ground. They have to look towards it. */
  async tapsOn(x, z) {
    const at = await this.page.evaluate(
      ([x, z]) => {
        const { camera, session } = peerrealms
        camera.updateMatrixWorld()
        const p = session.position.clone()
        p.set(x, p.y - 0.85, z).project(camera)
        return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight]
      },
      [x, z],
    )
    await this.fingers.tapAt(at)
  }

  /** So many metres ahead of them, or of their car, and so many to the right of that. */
  async tapsAhead(far, right = 0) {
    const [x, z] = await this.page.evaluate(
      ([far, right]) => {
        const { controls, session } = peerrealms
        const heading = session.driving?.heading ?? controls.yaw
        controls.yaw = heading
        controls.pitch = -0.45
        const [sin, cos] = [Math.sin(heading), Math.cos(heading)]
        const { x, z } = session.position
        return [x - sin * far + cos * right, z - cos * far - sin * right]
      },
      [far, right],
    )
    // The camera comes after it.
    await wait(250)
    await this.tapsOn(x, z)
  }

  async start(id) {
    if (id === 'forward' || id === 'gas') return this.tapsAhead(14)
    // An upright phone shows no more than this of what is beside them.
    if (steers(id)) return this.tapsAhead(14, id === 'steerLeft' ? -3 : 3)
    if (id === 'brake') return void (await this.press((await this.state()).goes ? 'go' : 'reverse'))
    return super.start(id)
  }

  async stop(id) {
    if (id === 'forward') return this.stopsWalking()
    if (steers(id) || id === 'gas' || id === 'brake') return
    return super.stop(id)
  }

  /** They stop there by themselves. */
  async goes(x, z, near) {
    const { player } = this
    const far = await player.faces(x, z)
    await this.page.evaluate(
      pitch => {
        peerrealms.controls.pitch = pitch
      },
      far > 8 ? -0.35 : -0.6,
    )
    await wait(300)
    await this.tapsOn(x, z)
    await player.sees(() => !peerrealms.controls.alone.guide.goal, undefined, 12_000)
    await player.stands()
    await this.arrived(x, z, near)
  }
}

/**
 * One half of a gamepad that is paired with a phone. The forefinger has the trigger and the button above it, and the
 * thumb has the stick and all the rest. Each of them does one thing at a time.
 */
export class LeftHalf extends Buttons {
  static screen = phone(844, 390)
  half = 'left'
  rims = true
  single = true
  /** What each of the two is doing. */
  busy = new Map()

  async begins() {
    await this.page.evaluate(half => peerrealms.controls.preferences.change({ half }), this.half)
    await super.begins()
  }

  get trigger() {
    return reach[this.half][0]
  }

  get bumper() {
    return reach[this.half][1]
  }

  cannot(id) {
    return actions[id].thumb === ''
  }

  canHold(id) {
    return id === 'fire' || !switches.includes(id)
  }

  pushes(id) {
    return super.pushes(id) || id === 'gas' || id === 'brake'
  }

  pushOf(id) {
    return { gas: [0, 1], brake: [0, -1], sprint: [0, 1] }[id] ?? super.pushOf(id)
  }

  /** The button that does it now, as the game says. */
  button(id) {
    return this.page.evaluate(
      ([id, all]) => {
        const { bindings, intents } = peerrealms.controls
        return all.find(button => bindings.button(button, intents.context, intents.can) === id)
      },
      /** @type {const} */ ([id, [...reach[this.half]]]),
    )
  }

  finger(button) {
    return button === this.trigger || button === this.bumper ? 'forefinger' : 'thumb'
  }

  takes(finger, id) {
    if (this.busy.has(finger)) throw new Error(`their ${finger} still does ${this.busy.get(finger).id}`)
    this.busy.set(finger, id)
  }

  async press(id) {
    const button = await this.button(id)
    if (button === undefined) return false
    const finger = this.finger(button)
    this.takes(finger, { id })
    await this.pad.press(button, 0)
    this.busy.delete(finger)
    return true
  }

  async start(id) {
    if (this.pushes(id)) {
      const context = await this.page.evaluate(() => peerrealms.controls.intents.context)
      const looks = /^look[UD]/.test(id) || (/^turn[LR]/.test(id) && context === 'driver')
      if (looks && context !== 'passenger') await this.does('look')
      this.takes('thumb', { id, looks })
      const [right, up] = this.pushOf(id)
      return this.pad.stick(this.stick, right, -up)
    }
    const button = await this.button(id)
    if (button === undefined || !this.canHold(id)) return this.does(id)
    this.takes(this.finger(button), { id, button })
    await this.pad.down(button)
  }

  async stop(id) {
    for (const [finger, now] of this.busy) {
      if (now.id !== id) continue
      if (now.button === undefined) await this.pad.stick(this.stick, 0, 0)
      else await this.pad.up(now.button)
      this.busy.delete(finger)
      if (now.looks && (await this.page.evaluate(() => peerrealms.controls.alone.stride.looks))) await this.does('look')
    }
  }

  get stick() {
    return this.half === 'left' ? 0 : 1
  }

  walksOn() {
    return this.does('auto')
  }

  async stopsWalking() {
    const goes = () =>
      this.page.evaluate(() => {
        const { alone, intents } = peerrealms.controls
        return intents.context === 'driver' ? alone.cruise.rolls : alone.walks
      })
    for (let i = 0; i < 3 && (await goes()); i++) {
      if (!(await this.press('go'))) await this.press('auto')
      await this.player.sees(() => !peerrealms.controls.alone.cruise.rolls, undefined, 6000)
    }
  }

  parks() {
    return this.stopsWalking()
  }

  async lists() {
    await this.press('more')
  }

  /** The stick goes through lists and windows, and the trigger chooses. */
  async chooses(what) {
    for (const { id } of [...this.busy.values()]) await this.stop(id)
    const ways = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
    await this.player.goesTo(what, async way => {
      await this.pad.stick(this.stick, ...ways[way])
      await this.pad.stick(this.stick, 0, 0)
    })
    await this.pad.press(this.trigger)
  }

  back() {
    return this.pad.press(this.bumper, 0)
  }
}

export class RightHalf extends LeftHalf {
  half = 'right'
}
