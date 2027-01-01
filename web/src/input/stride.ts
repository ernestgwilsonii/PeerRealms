/**
 * On foot with a single hand. One stick walks and turns, or four arrows do, and what they have begun can go on by itself,
 * so that the same thumb is free for something else. Two hands use nothing of this: for them see `auto` in controls.ts.
 */
import type { ActionId } from './actions.ts'
import { clamp, Lately, type Point, soft } from './axes.ts'
import type { Edge } from './intents.ts'
import { TILT, TURN } from './look.ts'
import type { Body } from './stance.ts'

/** Radians per second with the stick pushed aside, or an arrow held. Slower than for two hands, or you miss every door. */
const [TURNS, TILTS] = [2.2, 1.3]
/** At a full turn you walk slower by this part. */
const SLOWER = 0.4
/** What the first press of the upper arrow begins with, as a part of walking. The next one walks, and then you run. */
const STROLL = 0.6
/** You run while you turn no more than this. To begin with, it has to be less. */
const [BENDS, STRAIGHT] = [0.35, 0.2]
/** Pulled back this far, the stick stops whoever walks by themselves. Farther with a push to the side: a thumb that only
 * turns goes down a little with it. */
const PULLED = (x: number) => 0.45 + 0.35 * Math.abs(x)
/** One press of an arrow turns or tilts you by this, in radians, and takes so long, in seconds. */
const [QUARTER, TENTH] = [Math.PI / 12, Math.PI / 18]
const TAKES = 0.2
/** Whoever aims turns by this part of it only, or nobody who presses arrows would hit anything. */
const FINE = 1 / 6
/** Held for longer than this it goes on, in seconds. It begins slowly, and after so many more it is as fast as it gets. */
const [HELD, GROWS, SLOWLY] = [0.25, 0.75, 0.25]
/** The shortest step backwards, in steps of the simulation. */
const LEAST = 15
/** For so many of them, whoever has let go of the stick still jumps the way they went, or goes on at their pace. */
const SOON = 120
/** For so many of them a jump waits until you are off the ground. */
const PATIENCE = 30

/** How far a push means to turn, and how far it means to walk. No thumb goes straight up or straight to the side. */
export const aside = ({ x, y }: Point) => clamp(soft(x, 0.18 * Math.abs(y)) * 1.2, -1, 1)
export const ahead = ({ x, y }: Point) => clamp(soft(y, 0.12 + 0.35 * Math.abs(x)) * 1.6, -1, 1)

/** What the arrows do that turn and tilt. */
const ways: Partial<Record<ActionId, Point>> = {
  turnLeft: { x: -1, y: 0 },
  turnRight: { x: 1, y: 0 },
  lookUp: { x: 0, y: 1 },
  lookDown: { x: 0, y: -1 },
}

export interface Pushed extends Point {
  /** All the way. */
  rim: boolean
}

export class Stride {
  /** You go on by yourself: 1 is slowly, 2 is walking, and 3 is running. */
  going: 0 | 1 | 2 | 3 = 0
  /** The stick or the arrows tilt the view, instead of walking. */
  looks = false
  /** They aim with what is in their hands. */
  aims = false
  /** So far the view still has to go, in radians, to the right and up. */
  private owed: Point = { x: 0, y: 0 }
  /** The arrow that is held, and for how long. */
  private arrow?: { id: ActionId; since: number }
  /** Steps that you go backwards at least, and whether the arrow for it is still held. */
  private backs = 0
  private backing = false
  /** The pull that has stopped you must not walk you backwards. */
  private stopped = false
  private straight = true
  /** How you went last. */
  private last = { walk: 0, runs: false }
  private lately = new Lately()
  private leap = 0
  private flies = false

  /** An arrow, or a jump. */
  edge({ id, down, device }: Edge) {
    if (device === 'keys' || device === 'mouse') return
    if (id === 'jump' && down && !this.going && this.lately.ago < SOON) this.leap = PATIENCE
    if (device !== 'touch') return
    const way = ways[id]
    if (way && down) {
      this.arrow = { id, since: 0 }
      const part = this.aims ? FINE : 1
      this.owes(way.x * QUARTER * part, way.y * TENTH * part)
    } else if (id === this.arrow?.id) this.arrow = undefined
    else if (id === 'forward' && down) {
      this.going = Math.min(this.going + 1, 3) as 1 | 2 | 3
      this.backs = 0
      this.backing = false
    } else if (id === 'back') {
      this.backing = down && !this.going
      if (this.backing) this.backs = LEAST
      if (down) this.stop()
    }
  }

  /** Go, and Stop. Whoever has just run runs on. */
  flip() {
    if (this.going) this.stop()
    else this.going = this.last.runs && this.lately.ago < SOON ? 3 : 2
  }

  stop() {
    this.going = 0
    this.lately.forget()
  }

  /** Turn so far, in radians, in a moment. */
  owes(right: number, up = 0) {
    this.owed = { x: this.owed.x + right, y: this.owed.y + up }
  }

  /**
   * How the view turns in the next picture: `stick` as a stick would do it, `by` in radians. `tilts`: up and down mean
   * the view, and nobody walks by them. `calm`: at once, and nothing glides.
   */
  view(dt: number, push: Point, tilts: boolean, calm = false): { stick: Point; by: Point } {
    const { owed, arrow } = this
    const pay = (left: number, step: number) => {
      const most = calm ? Math.abs(left) : (Math.max(Math.abs(left), step) * dt) / TAKES
      return clamp(left, -most, most)
    }
    const by = { x: pay(owed.x, QUARTER), y: pay(owed.y, TENTH) }
    this.owed = { x: owed.x - by.x, y: owed.y - by.y }
    if (arrow) arrow.since += dt
    const held = arrow && arrow.since > HELD
    const way = held ? ways[arrow.id]! : { x: aside(push), y: tilts ? ahead(push) : 0 }
    const part = held ? clamp((arrow.since - HELD) / GROWS, SLOWLY, 1) : 1
    return { stick: { x: (way.x * part * TURNS) / TURN, y: (way.y * part * TILTS) / TILT }, by }
  }

  /** What the simulation is told in this step: how fast to go ahead, from -1 to 1, and whether to run. */
  step(push: Pushed, body: Body, tilts: boolean) {
    const { arrow, lately } = this
    const turns = arrow && arrow.since > HELD ? Math.abs(ways[arrow.id]!.x) : Math.abs(aside(push))
    const own = tilts ? 0 : ahead(push)
    if (own >= 0) this.stopped = false
    if (this.going && !tilts) {
      if (-push.y > PULLED(push.x)) {
        this.stop()
        this.stopped = true
      } else if (push.rim && own > 0 && turns < STRAIGHT) this.going = 3
    }
    this.straight = turns < (this.straight ? BENDS : STRAIGHT)
    this.flying(body)
    let walk = this.going === 1 ? STROLL : this.going ? 1 : this.stopped ? 0 : own
    let runs = this.going === 3 || (push.rim && own > 0)
    if (this.backing || this.backs > 0) {
      this.backs--
      walk = -1
    } else if (walk > 0) {
      if (lately.see(walk + +runs)) this.last = { walk, runs }
    } else {
      lately.ago++
      if (this.leap && !walk) ({ walk, runs } = this.last)
    }
    return { walk: walk * (1 - SLOWER * turns), runs: runs && this.straight }
  }

  /** A jump just after letting go lasts until you land, or until it is clear that there is none. */
  private flying({ ground, swims }: Body) {
    if (!this.leap) return
    if (swims || (this.flies && ground)) this.leap = 0
    else if (!ground) this.flies = true
    else this.leap--
    this.flies &&= this.leap > 0
  }

  /** Nothing goes on any more, and the stick walks again. */
  clear() {
    this.stop()
    this.looks = false
    this.owed = { x: 0, y: 0 }
    this.arrow = undefined
    this.backs = this.leap = 0
    this.backing = this.stopped = this.flies = false
  }
}
