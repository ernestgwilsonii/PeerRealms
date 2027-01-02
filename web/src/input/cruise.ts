/**
 * A car for a single hand. It keeps the speed that it has, so that the thumb only has to steer, it slows down for a bend
 * by itself, and one press stops it. The numbers come from thousands of rounds that a model of four different thumbs has
 * driven in the real simulation: see "With one hand" in docs/architecture.md.
 */
import { clamp, Lately, type Point, shorter, soft } from './axes.ts'
import { type Pedals, REST } from './drive.ts'
import type { Edge } from './intents.ts'

/** All speeds are in metres per second. Go sets off with the first one, and a light push gets no faster than the other. */
export const [GENTLY, CALM] = [3, 9]
/** What each further press of the upper arrow goes on to. The last one is as fast as a car can be without Boost. */
const PACES = [14, 19, 24]
const [FASTEST, BOOSTED] = [24, 34]
/** Backwards: by itself, and at most, with the stick pulled. */
const [BACK, BACKWARDS] = [2, 4]
/** No faster than this with the wheel turned all the way, and than the other when it stays there. */
const [BEND, CIRCLE] = [6, 5]
/** Whoever lets go of the stick more slowly than this wants to stand. */
export const CRAWLS = 2.5
/** By so much a car that has set off by itself gets faster in each step. */
const GROWS = 2 / 60
/** Pushed farther ahead than this, the stick means more than a calm pace. */
const EASY = 0.7
/** Enough gas to stay as fast as it is. With less it rolls out. */
const HOLDS = 0.06
/** One press of an arrow turns the wheel for so many steps at least. Afterwards it needs so many to come back. */
const [LEAST, RETURNS] = [8, 9]
/** For so many steps after the thumb has left the stick, the handbrake goes on round the same bend. */
const SOON = 36
/** Whoever turns the wheel this far leads, and nothing helps them any more. */
export const LEADS = 0.3
/**
 * And this far to the other side it ends half a turn, or the way past something. A thumb that only rests on the stick, and
 * trembles, turns it less.
 */
export const AGAINST = 0.6
/** For something in the way it brakes like this, in metres per second and second. */
const SOFTLY = 8
/** It leaves so many metres before that. */
export const GAP = 1.2
/** Whoever pushes may creep on, to this distance, and so may a car that is just turning away from it. */
export const NEAR = 0.3
/**
 * After so many steps in which the engine pulls and it has got no farther than this, in metres, it gives up. Its speed says
 * nothing about that: at a wall the simulation still gives up to 0.9 metres per second, again and again.
 */
const [TRIES, FARTHER] = [90, 0.3]
/**
 * So near to where it has to stop, in metres, the car is there. It only goes on when there is so much more room: on uneven
 * ground it does not always see the same, and would never say that it cannot go on.
 */
export const [THERE, AGAIN] = [0.01, 0.1]
/** After so many steps of standing before something, somebody may wonder why it does not go. */
export const WONDERS = 90
/** What could go away by itself has not done so in so many steps, and that is longer than any red light. */
export const LONG = 20 * 60
/** What is left of half a turn when it ends, in radians. The wheel needs a moment to come back. */
const NEARLY = 0.3

/** The fastest that a push straight ahead means. */
const pace = (y: number) => CALM + (FASTEST - CALM) * clamp((y - EASY) / (1 - EASY), 0, 1)

/** Who helps with driving, or drives for somebody who only taps: see lane.ts and guide.ts. */
export interface Aid {
  /** Turns the wheel, unless the driver leads. */
  steer: number
  /** It goes no faster than this. */
  most: number
  /** From the end of the car to what is in its way, in metres, and how many of them the car leaves. */
  room: number
  leaves?: number
  /** That will not go away by itself. */
  stays?: boolean
  /** The car only lets others drive past, and goes on by itself after that. */
  yields?: boolean
  /** The arrow that somebody holds only says where to go, and does not turn the wheel. */
  asks?: boolean
}
export const NOBODY: Aid = { steer: 0, most: Number.POSITIVE_INFINITY, room: Number.POSITIVE_INFINITY }

export interface Now {
  /** The only stick. */
  push: Point
  /** Those of the car. The speed is below 0 when it rolls backwards. */
  speed: number
  heading: number
  x: number
  z: number
  /** A brake that somebody holds, from 0 to 1. */
  brake: number
  handbrake: boolean
  /** It goes on as fast as it is when the stick is let go of. */
  keeps: boolean
  /** How fast it goes when somebody only says Go. */
  calm?: number
  aid?: Aid
}

export class Cruise {
  /** The speed that it keeps by itself. Below 0 it goes backwards, and 0 is none. */
  keep = 0
  boosts = false
  /** They want to get out, so it stops first. */
  leaves = false
  /** Whether the engine pulls, for its sound. */
  pulls = false
  /** For so many steps it has been standing only because something is in the way. */
  waits = 0
  /** It has pushed against something that the help has not seen, or that nobody wanted help with, and has given up. */
  blocked?: 'ahead' | 'behind'
  /** How far the driver turns the wheel, and whether they push the car on. */
  own = 0
  pushes = false
  private speed = 0
  private heading = 0
  private calm = CALM
  /** It has set off by itself, and is no faster than this yet. */
  private yet = FASTEST
  private stops = false
  /** What it means that the stick is pulled. It is decided when that begins, and stays until it is let go of. */
  private pull?: 'brakes' | 'backs'
  /** The arrow for steering, the steps that it has left at least, and where the wheel is. */
  private arrow = { id: '', way: 0, held: false, left: 0 }
  private wheel = 0
  private bend = 0
  private lately = new Lately()
  /** Steps with the wheel turned all the way, and those in which the engine has pulled since the car was here. */
  private locked = 0
  private tried = 0
  private here = { x: 0, z: 0 }
  /** What is left of half a turn, in radians, and to which side it goes. */
  private rounds = 0
  way: -1 | 1 = -1
  /** What it waits for will not go away by itself, or it only lets others drive past. */
  private stays = false
  private yields = false
  /** Whether it went backwards in the last step. */
  private behind = false

  /** It goes, or is about to. */
  get rolls() {
    return this.keep !== 0 || Math.abs(this.speed) > REST
  }

  /** Somebody drives it back, or it does so by itself. */
  get reverses() {
    return this.keep < 0 || this.pull === 'backs'
  }

  /** It goes backwards, or would. It may also only roll that way for a moment longer. */
  get backs() {
    return this.reverses || this.speed < -REST
  }

  /** It is about to turn round, or doing it. */
  get turns() {
    return this.rounds > 0
  }

  turnsTo(side: number) {
    return this.turns && side === this.way
  }

  /** It stands before something that will not go away by itself. */
  get halts() {
    return this.stays && this.waits > 0
  }

  /** Waiting any longer would be of no use. */
  get stuck() {
    return !this.yields && this.waits >= (this.stays ? WONDERS : LONG)
  }

  edge({ id, down, device }: Edge) {
    if (device === 'keys' || device === 'mouse') return
    if (id === 'boost' && down) this.boost()
    if (device !== 'touch') return
    if (id === 'steerLeft' || id === 'steerRight') {
      if (down) this.arrow = { id, way: id === 'steerLeft' ? -1 : 1, held: true, left: LEAST }
      else if (id === this.arrow.id) this.arrow.held = false
    } else if (id === 'gas' && down) this.go()
    else if (id === 'brake' && down) {
      // Where it would only stand for ever, the arrow says so and means the way back.
      if (this.rolls && !this.stuck) this.stop()
      else this.back()
    }
  }

  /** Go, and Stop. */
  flip() {
    if (this.rolls) this.stop()
    else this.go()
  }

  /** The next pace. From a standstill it is a calm one. A car that is turning round does that first. */
  go() {
    const { rounds } = this
    const now = Math.max(this.keep, this.speed)
    this.sets([this.calm, ...PACES].find(v => v > now + 1) ?? FASTEST)
    this.rounds = rounds
  }

  /** Slowly backwards, until somebody stops it. */
  back() {
    this.sets(-BACK)
    this.boosts = false
  }

  /** Half a turn. In a lane on the right there is more room to the left, which is -1. Whoever stands askew needs more, or less. */
  round(way: -1 | 1 = -1, by = Math.PI) {
    if (this.keep <= 0) this.sets(this.calm)
    this.waits = 0
    this.rounds = by
    this.way = way
  }

  /** There is no room for the rest of half a turn. So it goes on with that the other way: backwards, or ahead again. */
  shunt() {
    const { rounds } = this
    this.sets(this.keep > 0 ? -BACK : this.calm)
    this.rounds = rounds
  }

  /** What it was waiting for is no longer in question, nor is half a turn. */
  goesOn() {
    this.rounds = this.waits = 0
  }

  private sets(keep: number) {
    this.keep = keep
    this.yet = Math.max(GENTLY, this.speed)
    // What it was waiting for is on the other side of the car now, or no longer in question.
    this.tried = this.rounds = this.waits = 0
    this.stops = this.leaves = false
    this.blocked = undefined
  }

  /** What is left of half a turn goes on with the next Go. */
  stop() {
    this.keep = this.waits = 0
    this.stops = true
    this.boosts = this.leaves = false
    this.blocked = undefined
  }

  /** They want to get out, or have changed their mind. */
  leave() {
    const leaves = !this.leaves
    this.stop()
    this.leaves = leaves
  }

  private boost() {
    this.boosts = !this.boosts
    if (this.boosts && this.keep <= 0) this.go()
    this.stops = this.leaves = false
  }

  /** What the pedals and the wheel do in this step. */
  step(now: Now): Pedals & Required<Pick<Pedals, 'gear'>> {
    const { push, speed, brake, handbrake, keeps, aid = NOBODY } = now
    this.speed = speed
    this.calm = now.calm ?? CALM
    const own = this.steers(push, handbrake, aid.asks)
    // A thumb that trembles, or that only means to steer, must not brake a little again and again.
    const slack = push.y < 0 ? 0.4 + 0.3 * Math.abs(push.x) : 0.12 + 0.5 * Math.abs(push.x)
    const pedal = brake ? -brake : soft(push.y, slack)
    if (pedal >= 0) this.pull = undefined
    // Whoever steers to the side to which it turns round anyway only helps with that.
    const round = this.turning(now.heading, pedal < 0 || (Math.abs(own) >= AGAINST && own * this.way < 0))
    this.own = own
    this.pushes = pedal > 0
    const top = this.boosts ? BOOSTED : FASTEST
    // The narrower the bend, the slower.
    const bend = top - (top - (this.locked > 60 ? CIRCLE : BEND)) * clamp((Math.abs(own) - 0.35) / 0.65, 0, 1)
    const free = this.free(aid.room, aid.leaves ?? GAP, Math.abs(speed))
    const most = Math.min(round ? CIRCLE : bend, aid.most, free)
    let [gas, stop] = [0, 0]
    // However light the push is, it is one.
    if (pedal > 0) gas = Math.min(Math.max(pedal, HOLDS), this.pushed(Math.min(most, pace(push.y)), keeps))
    else if (pedal < 0) [gas, stop] = this.pulled(-pedal, brake > 0, keeps, free)
    else if (this.keep > 0 && this.keep < CRAWLS) this.ends()
    // It has stopped the car, or as good as that. Otherwise the car takes up its speed again.
    if (handbrake && Math.abs(speed) < CRAWLS) this.ends()
    this.yet = Math.min(this.yet + GROWS, FASTEST)
    if (this.stops) {
      this.stops = Math.abs(speed) > REST
      stop = +this.stops
    }
    if (this.keep && pedal >= 0) gas = Math.max(gas, this.to(Math.min(this.boosts ? most : this.goal, most)))
    if (Math.abs(speed) > free + 0.3) [gas, stop] = [0, Math.max(stop, clamp((Math.abs(speed) - free) / 2, 0.25, 1))]
    if (handbrake) gas = 0
    const wants = this.keep || pedal > 0 || this.pull === 'backs'
    const { backs } = this
    // On the other side of the car it is another thing. And in this step the help has still looked at the one from before.
    const other = backs !== this.behind
    this.behind = backs
    this.waits = !other && wants && !free && Math.abs(speed) <= REST ? this.waits + 1 : 0
    this.stays = !!aid.stays
    this.yields = !!aid.yields
    const far = Math.hypot(now.x - this.here.x, now.z - this.here.z) > FARTHER
    if (far) this.blocked = undefined
    if (wants && gas > 0) this.tried++
    const gives = !far && this.tried > TRIES
    if (gives) {
      this.blocked = backs ? 'behind' : 'ahead'
      this.rounds = 0
      this.ends()
    }
    if (far || gives) this.here = { x: now.x, z: now.z }
    if (far || gives || !wants) this.tried = 0
    this.pulls = gas > 0 || (this.keep !== 0 && !stop && !handbrake && !this.waits)
    // Backwards the wheel turns the nose the other way.
    const steer = round
      ? backs
        ? -this.way
        : this.way
      : handbrake
        ? own
        : clamp(own + aid.steer * Math.max(0, 1 - Math.abs(own) / LEADS), -1, 1)
    const gear = this.reverses ? 'R' : 'D'
    return { gas, brake: stop, steer, handbrake, boost: this.boosts, speed, gear }
  }

  /** It does not go on by itself, and so not with Boost either. */
  private ends() {
    this.keep = 0
    this.boosts = false
  }

  /** As fast as it goes by itself at the moment, whichever way. */
  private get goal() {
    return Math.min(Math.abs(this.keep), this.yet)
  }

  /** As much gas as it takes to get to this speed, and to stay there. */
  private to(v: number) {
    const now = this.reverses ? -this.speed : this.speed
    return v > now ? clamp((v - now) * 0.6, HOLDS, 1) : 0
  }

  /** The fastest from which it still stops in time, so many metres before what is in the way. */
  private free(room: number, leaves: number, v: number) {
    const left = room - leaves - v / 10
    const goes = left > (this.waits ? AGAIN : THERE)
    return Math.max(goes ? Math.sqrt(2 * SOFTLY * left) : 0, this.pushes && room > NEAR ? 1 : 0)
  }

  /** The stick is pushed ahead, for this speed. */
  private pushed(goal: number, keeps: boolean) {
    this.stops = this.leaves = false
    this.yet = FASTEST
    // It may have gone back for half a turn, and then it goes on with that.
    if (this.keep < 0 && this.rounds) this.go()
    else if (this.keep < 0) this.keep = 0
    if ((keeps || this.keep) && !this.boosts) this.keep = clamp(this.speed, this.keep, FASTEST)
    // One push is enough for that, also while the car lets others drive past.
    if (keeps && this.yields) this.keep = Math.max(this.keep, this.calm)
    return this.to(goal)
  }

  /**
   * The stick is pulled, or a brake pressed: gas and brake. A brake first ends whatever goes on by itself. The stick
   * drives a car back at once that stands before something in its way.
   */
  private pulled(by: number, brakes: boolean, keeps: boolean, free: number): [gas: number, brake: number] {
    this.boosts = false
    const goes = brakes ? this.rolls : this.speed > REST || (this.keep > 0 && !this.waits)
    this.pull ??= goes ? 'brakes' : 'backs'
    if (this.pull === 'brakes') {
      // From now on it keeps the speed to which it has slowed down.
      this.keep = this.speed > CRAWLS && (keeps || this.keep > 0) ? Math.min(this.speed, this.keep || this.speed) : 0
      return [0, by]
    }
    this.keep = 0
    this.stops = this.leaves = false
    return [Math.min(by, this.to(Math.min(BACKWARDS, free))), 0]
  }

  private steers({ x, y }: Point, handbrake: boolean, asks = false) {
    const { arrow, lately } = this
    if (asks) arrow.left = 0
    const pressed = !asks && (arrow.held || arrow.left > 0)
    if (pressed) {
      arrow.left--
      this.wheel = arrow.way
    } else this.wheel -= clamp(this.wheel, -1 / RETURNS, 1 / RETURNS)
    const steer = this.wheel || clamp(soft(x, 0.18 * Math.abs(y)) * 1.35, -1, 1)
    this.locked = Math.abs(steer) > 0.9 ? this.locked + 1 : 0
    // The thumb cannot be on both. So the bend in which the car was goes on.
    if (handbrake) return steer || (lately.ago < SOON ? this.bend : 0)
    if (!steer) lately.ago++
    else if (lately.see(Math.abs(steer))) this.bend = steer
    return steer
  }

  /** Half a turn goes on until it is done, or until somebody does something else. Either way the car then goes ahead. */
  private turning(heading: number, ends: boolean) {
    // To the left it gets more.
    const by = -this.way * shorter(heading - this.heading)
    this.heading = heading
    if (!this.rounds) return false
    this.rounds = ends || this.rounds < by + NEARLY ? 0 : this.rounds - by
    if (!this.rounds && this.keep < 0) this.sets(this.calm)
    return this.rounds > 0
  }

  /** Nothing goes on by itself any more, and the car rolls out. Half a turn goes on as it does after Stop. */
  clear() {
    this.keep = this.speed = this.wheel = this.waits = this.tried = 0
    this.arrow = { id: '', way: 0, held: false, left: 0 }
    this.boosts = this.leaves = this.stops = this.stays = this.yields = this.pulls = this.pushes = false
    this.pull = this.blocked = undefined
    this.lately.forget()
  }
}
