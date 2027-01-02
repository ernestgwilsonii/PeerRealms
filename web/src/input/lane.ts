/**
 * Help with driving, for whoever has one hand for everything: the car holds its lane, and it stops before something in its
 * way. It adds to what the driver does and never overrules them: whoever turns the wheel leads. See cruise.ts.
 */
import { laneOf, pitchOf } from '../shared/city-plan.ts'
import { clamp } from './axes.ts'
import { AGAIN, AGAINST, type Aid, GAP, LEADS, NEAR } from './cruise.ts'
import { REST } from './drive.ts'
import type { Edge } from './intents.ts'
import {
  comesBack,
  ENDS,
  isBefore,
  isBeside,
  LIGHTS,
  lineBeside,
  meets,
  type Past,
  parked,
  roomBeside,
  TURNS,
} from './past.ts'
import { clear, isCrossing, lock, NOSE, type Ride, roomFor, SIDE, type Street, sees, streetFor } from './ride.ts'

const { PI, abs, max, min, sign, sin } = Math

const STEP = 1 / 60
/** Slower than this there is no lane to hold, in metres per second. */
const FROM = 2
/** A car that comes out of its place beside a street, up to so far away, turns into the lane from so near, in metres. */
const [BESIDE, INTO] = [8, 5]
/**
 * Whoever cannot let go of an arrow quickly has turned the car towards the houses. Up to this angle, in radians, and so far
 * beside the street, in metres, it comes back. But not so near before a crossing, nor so near behind it: there they turn off.
 * The angle is smaller than the one at which a corner ends (`DONE` in guide.ts), or the car would come back after that.
 */
const [STRAYS, KERBS, BEFORE, BEHIND] = [(74 / 180) * PI, 3, 16, 9]
/** Turned farther than this from its street, in radians, it is no faster than that. So it needs less room. */
const [SHARP, SLOWLY] = [0.5, 6]
/** Whoever has steered goes on that way, for so many seconds. There they want to be. */
const SOON = 0.4
/**
 * In the lane for the other direction a car only passes something, so it comes back by itself. For that there has to be room:
 * so far behind it, before it up to what drives there as well, and up to what stays there, that far and for so many seconds.
 */
const [PAST, GOES, STAYS, LOOKS] = [7, 14, 20, 2]
/** What it wanted to pass may still be ahead, but no farther than this, in metres. */
const PASSES = 60
/** It looks for that room once in so many steps. */
const OFTEN = 10
/** So near to the middle of its lane it is in there, in metres. */
const WITHIN = 0.5
/** Backwards it needs so much room behind it, and before it. */
const [BACK, FORTH] = [14, 3]
/** And because it is slow, it turns away from its street more: by so much for each metre, and at most, in radians. */
const [EACH, MOST] = [0.25, 0.5]
/** It can drive straight back onto its line when nothing stands between for so many metres behind its middle. */
const ASTERN = 5
/**
 * An arrow is like the lever for the lights that blink: see alone.ts. Until it is let go of, the car goes over to that side
 * a little, in metres, so that whoever has pressed it sees that.
 */
const LEANS = 0.8
/** Held for longer than the first of these, in steps, the left one means the lane on that side, and after the other both steer. */
const [OVER, FREE] = [60, 240]
/** Where an arrow steers at once, one that is pressed for no longer than this, in steps, has not chosen a lane. */
const SHORT = 18
/** And whoever has steered with one only so many steps ago is still at it. */
const STILL = 90
/** At the end of the last street the car waits so far before the middle of the crossing, until somebody says where to go. */
const WAITS = 8
/** Behind what is about to drive away there may be something that stays, up to so much farther, in metres. */
const ALSO = 0.5
/**
 * Before what stays there the car leaves so many metres, and then it can turn away from it at once. To drive back first takes
 * longer, and nobody can do that with others right behind them.
 */
const AMPLE = TURNS + 0.5
/** It turns away from its street by so much for each metre to its line, and at most, in radians. The others are for a way past. */
const [GENTLY, SHARPLY] = [
  [0.12, 0.3],
  [0.3, 1],
] as const
/** Whoever has turned by this much before something, in radians, wants to get past it. */
const AWAY = 0.15
/** Backwards it turns to the line of its way past something that is farther beside it than this, in metres. */
const FAR = 1
/** So far it gets beyond its way past something before it has turned back, in metres. */
const SLIPS = 1
/**
 * As long as that is right before its nose the wheel stays turned all the way, up to this angle to the street, in radians. It
 * turns a little farther by itself, and at `STRAYS` it would no longer know on which street it is.
 */
const ACROSS = 1.2
/** And it is no faster than that. */
const CREEPS = 2
/** Whoever has been in no street for so many steps has driven away from what they were on their way past. */
const GONE = 180

interface Driven {
  own: number
  goes: boolean
  backs: boolean
  reverses?: boolean
  bends?: boolean
  turns?: boolean
  aside?: -1 | 0 | 1
  homes?: boolean
}

export class Lane {
  /** The street on which it was last. */
  private id = ''
  /** 1 is the lane for this direction, and -1 the one beside it. */
  private side: 1 | -1 = 1
  /** How far it has gone in that one, in metres, and whether there was something beside it. */
  private gone = 0
  private beside = false
  private steps = 0
  /** So many steps it has been in no street. */
  private lost = 0
  /** On its way past something it holds this line, and not the one of its lane. */
  round?: Past
  /** So many steps it waits at most until nobody comes on that line. */
  yields = 0
  /** The driver has turned the wheel, at most so far, and the lane is the one that they have chosen. */
  private led = 0
  /** The last arrow, for how many steps it was held, and whether it only says where to go. */
  private arrow = { way: 0, steps: 0, held: false, asks: false }
  /** Steps since they have steered with an arrow. */
  private rests = STILL
  /** The wheel comes back from a short press. */
  private flicks = false
  /** The side of an arrow that was just pressed, or 0 when that is taken back. Whoever takes note of it puts it back. */
  wish?: 0 | 1 | -1
  /** The car stops here because it is the end of the last street. */
  ends = false
  /** It is on the side of the street for the other direction. */
  over = false
  /** The side on which no street leads away from this one. */
  outside: Street['outside'] = 0

  /** What a press of an arrow does would be undone at once by whoever holds the lane, so it means something else. */
  edge({ id, down, device, cancelled }: Edge) {
    if (device !== 'touch' || (id !== 'steerLeft' && id !== 'steerRight')) return
    const { arrow } = this
    const way = id === 'steerLeft' ? -1 : 1
    if (down) {
      this.arrow = { way, steps: 0, held: true, asks: false }
      if (this.rests >= STILL) this.wish = way
    } else if (arrow.way === way && arrow.held) {
      arrow.held = false
      // The next step has not seen it yet.
      if (cancelled && this.wish === way) this.wish = undefined
      else if (arrow.asks) {
        if (cancelled) this.wish = 0
      } else if (arrow.steps >= SHORT) this.rests = 0
      else {
        this.led = 0
        this.flicks = true
      }
    }
  }

  /** The arrow that is held only says where to go. True when that was the way back into the lane for this direction. */
  asks() {
    const { arrow } = this
    arrow.asks = true
    const back = arrow.way > this.side
    if (back) this.side = 1
    return back
  }

  /** It is on its way past something, and nobody comes the other way there. */
  get passes() {
    return !!this.round && !this.yields
  }

  /**
   * Past what stands in the lane, on that side. False when there is no room for that. But when none is to be seen, a car that
   * is on its way past it stays on that: right beside the thing there is often no other one. `stays`: it takes no other line
   * as long as the one on which it is stays free.
   */
  goesRound(side: -1 | 1, street: Street, ride: Ride, stays = false) {
    const { round } = this
    const line = lineBeside(side, street, ride, stays ? round?.line : undefined)
    if (line === undefined && round && street.id === this.id && clear(round.line, street, ride, 0, GOES, true)) {
      this.led = 0
      return round.side === side
    }
    // Whoever says it twice does not have to wait any longer for that, and nobody waits in the middle of the street, but for
    // those who come from behind.
    if (this.over && !(line !== undefined && comesBack(line, street, ride))) this.yields = 0
    else if (!this.yields || round?.side !== side) this.yields = 2 * LIGHTS
    this.round = line === undefined ? undefined : { side, line }
    // It may have stood there from the beginning, and never held a lane yet. And whoever has steered before says this now.
    this.id = street.id
    this.led = 0
    this.forgets()
    return !!this.round
  }

  /**
   * For as long as nobody drives. So whoever goes on after Stop, after a list or from a place at the kerb looks once more
   * whether somebody comes. On the right of something nobody has to, unless that way leads back over the own lane. And once
   * the nose is over the middle of the street those who come wait for this car, so it must not wait for them as well.
   */
  looks(ride: Ride) {
    const { round } = this
    const street = this.street(ride)
    if (!street) return
    const before = street.right - sin(street.turned) * NOSE > 0 && round?.side !== 1
    if (before || (round && comesBack(round.line, street, ride))) this.yields = 2 * LIGHTS
  }

  /** One of the two lanes, and no longer past something. */
  private goes(side: 1 | -1) {
    this.side = side
    this.round = undefined
  }

  /**
   * Once for each step. `own` is how far the driver turns the wheel, and `goes` that somebody has said where to go on.
   * `backs`: the car goes back, and `reverses`: it does not only roll that way for a moment longer. `bends`:
   * the corner that they have asked for is near, or the car is going round it, or it `turns` round. `aside`: it drives back to
   * get past something on that side, and `homes`: straight back onto its line.
   */
  step(ride: Ride, driven: Driven): Aid {
    const { own, goes, backs, reverses = backs, aside = 0, homes = false } = driven
    const bends = !!(driven.bends || driven.turns)
    const { arrow } = this
    if (arrow.held) arrow.steps = bends ? 0 : arrow.steps + 1
    this.rests++
    const street = this.street(ride)
    this.lost = street ? 0 : this.lost + 1
    if (this.lost > GONE) this.goes(1)
    const asks = this.asked(street)
    const leads = abs(own) >= LEADS
    this.flicks &&= leads
    if (leads && !this.flicks && abs(own) > abs(this.led)) this.led = own
    // To the side of those who come the other way it goes only when nobody is near, and from the kerb into its lane as well.
    // Until then it makes its room. After one round of the lights those who are still far away have to stop for it, and
    // after two it goes anyhow.
    const waited = 2 * LIGHTS - this.yields
    if (street && !backs && this.yields % OFTEN === 0 && this.vanished(street, ride)) this.goes(1)
    const into = street && parked(street, ride) ? laneOf(ride.city!) * (driven.turns ? -1 : 1) : undefined
    const line = this.round?.line ?? into
    if (street && line !== undefined && this.yields && !backs && meets(line, street, ride, waited)) this.yields--
    else if (!backs) this.yields = 0
    const { passes } = this
    const yields = this.yields > 0 && !backs
    let [room, leaves] = [yields ? 0 : roomFor(ride, backs), passes ? NEAR : GAP]
    if (street && !this.round && !backs && !bends) {
      const still = roomFor(ride, false, true, AMPLE + sees(ride.speed))
      if (still - AMPLE < room - GAP) [room, leaves] = [still, AMPLE]
    }
    // Where the last street ends, somebody has to say which way to go on. So it does until the car has left that crossing.
    // Past something it may go on to the middle of it, and there it is no longer on that way.
    const waits = street && street.last > -ride.city!.road / 2 && !leads && !goes && !backs
    const there = waits && street.last <= ENDS
    if (there) this.goes(1)
    const end = waits ? max(0, street.last - (this.round ? ENDS : WAITS)) : Number.POSITIVE_INFINITY
    // Where something stands right there as well, it is still the corner that gets it on. But that needs room to turn.
    this.ends = end < room - leaves + AGAIN || (!!there && room >= TURNS)
    if (this.ends) [room, leaves] = [end, 0]
    this.outside = street?.outside ?? 0
    // Whoever gets past something meets them there as well, but nobody who stands in the lane for this direction.
    this.over = !!street && street.right < (this.round ? SIDE / 3 : -SIDE / 2)
    // Only a car that stands before something needs to know that.
    const stands = room <= leaves + AGAIN && abs(ride.speed) <= REST && !this.yields
    const near = leaves + ALSO
    const stays = this.ends || (stands && roomFor(ride, backs, true, near + NOSE) < near)
    let steer = 0
    let most = street && (this.round || abs(street.turned) > SHARP) ? SLOWLY : Number.POSITIVE_INFINITY
    if (!leads && street && backs)
      steer = homes
        ? this.keeps(street, ride)
        : aside
          ? this.swings(street, ride, aside)
          : reverses
            ? this.returns(street, ride)
            : 0
    else if (!leads && (passes || ride.speed > FROM))
      steer = street ? this.holds(street, ride, bends) : this.enters(ride)
    if (this.round && !leads && street) {
      const { side } = this.round
      if (!backs && isBefore(this.round, street, ride)) [steer, most] = [turns(street, side), CREEPS]
      // Backwards the wheel turns the nose the other way.
      else if ((backs ? -steer : steer) * side < 0 && isBeside(ride, side)) steer = 0
    }
    return { steer, room, leaves, most, stays, yields, asks }
  }

  /**
   * To which side a car gets on that stands before something although its own lane is free. So it is beside that, or askew, or
   * it `turns` off to a side. Nothing when something stands in the lane as well.
   */
  home(street: Street, ride: Ride, turns?: -1 | 1): -1 | 1 | undefined {
    const lane = laneOf(ride.city!)
    if (!clear(lane, street, ride, 0, STAYS, true)) return
    return turns ?? (street.right - sin(street.turned) * (NOSE + AMPLE) > lane ? -1 : 1)
  }

  /** Whether nobody stands in the lane for this direction but somebody who only waits for this car. */
  awaits(street: Street, ride: Ride) {
    const lane = laneOf(ride.city!)
    return !clear(lane, street, ride, 0, STAYS, true) && clear(lane, street, ride, 0, STAYS, 'then')
  }

  /** Whether nothing stands between the car and its line behind it, so that it can drive straight back onto that. */
  opens(street: Street, ride: Ride) {
    return clear((street.right + this.line(ride)) / 2, street, ride, ASTERN, 0)
  }

  /** Whether the car is on its line, drives along that, and stands in nobody's way in a crossing. */
  isThere(street: Street, ride: Ride) {
    return within(this.line(ride), street) && !isCrossing(street, ride, NOSE)
  }

  /** Its way past something, or else one of the two lanes, in metres to the right of the middle of the street. */
  private line(ride: Ride) {
    return this.round?.line ?? this.side * laneOf(ride.city!)
  }

  /** Whether what it waits to get past is no longer there, as when somebody has driven it away. */
  private vanished(street: Street, ride: Ride) {
    // Anywhere else it is on that way already, and its nose may point past the thing.
    if (!this.yields || !within(laneOf(ride.city!), street)) return false
    return clear(laneOf(ride.city!), street, ride, 0, STAYS, true)
  }

  /** Whether the arrow that is held only says where to go. Held for longer, it means more than the next crossing. */
  private asked(street?: Street) {
    const { arrow } = this
    if (!arrow.asks) return false
    if (!street || arrow.steps > FREE) {
      arrow.asks = false
      this.wish = 0
      return false
    }
    const over = arrow.held && arrow.way < 0 && arrow.steps > OVER && !this.round
    if (over) this.side = -1
    // It has not got there, so that was only a slow press.
    if (!arrow.held && street.right > 0) this.side = 1
    // In the other lane it has got what it wanted.
    if (over && street.right < 0) this.wish = 0
    if (!arrow.held) arrow.asks = false
    return true
  }

  /**
   * The one on which it is. That is still so for a car that is a little beside it, or turned away by up to 74 degrees. On its
   * way past something in a crossing it has not turned into the other street by that.
   */
  street({ heading, ...ride }: Ride) {
    const here = streetFor({ heading, ...ride })
    if (here && (!this.round || here.id === this.id)) return here
    for (const quarter of [0, PI / 2, -PI / 2]) {
      const street = streetFor({ ...ride, heading: heading + quarter }, KERBS)
      if (street?.id !== this.id) continue
      const turned = street.turned - quarter
      const { next } = street
      // On its way past something it has not turned for the crossing.
      const turns = !this.round && (next <= BEFORE || next >= pitchOf(ride.city!) - BEHIND)
      if (abs(turned) < STRAYS && !turns) return { ...street, turned }
    }
    return here
  }

  /** Whoever says nothing goes to the right: that lane is the nearer one. */
  private enters({ heading, ...ride }: Ride) {
    const street = streetFor({ ...ride, heading: heading - PI / 2 }, BESIDE)
    if (!street) return 0
    const off = street.right - laneOf(ride.city!)
    return off < INTO && off > -INTO ? back(off, street.turned + PI / 2, ride.speed) : 0
  }

  private holds(street: Street, ride: Ride, bends: boolean) {
    const { arrow } = this
    const { id, right, turned } = street
    const { speed, city } = ride
    // On another street, or the other way along it, it is the lane for this direction. Otherwise the one where they go.
    if (id !== this.id) this.goes(1)
    else if (this.led) this.chosen(street, ride)
    this.id = id
    this.led = 0
    if (this.side > 0 && !this.round) this.forgets()
    else if (!arrow.held && !bends && this.passed(street, ride)) this.goes(1)
    if (this.round) return back(right - this.round.line, turned, speed, SHARPLY)
    const leans = arrow.asks ? arrow.way * LEANS : 0
    return back(right - this.side * laneOf(city!) - leans, turned, speed)
  }

  /**
   * They have turned the wheel, and let go of it now. Before something they want to get past it where the car is by then. If
   * that says nothing, they are still on the same way past it, unless they have turned the wheel far to the other side.
   */
  private chosen(street: Street, ride: Ride) {
    const { right, turned } = street
    const { led, round } = this
    const lane = laneOf(ride.city!)
    // In a place at the kerb the thing stands beside the free lane, and there is only one way past it.
    if (round && parked(street, ride)) return
    const there = right - sin(turned) * ride.speed * SOON
    this.goes(there < 0 ? -1 : 1)
    if (clear(lane, street, ride, 0, STAYS, true)) return
    const off = there - lane
    if (abs(off) > WITHIN) this.goesRound(off < 0 ? -1 : 1, street, ride)
    else if (abs(turned) > AWAY) this.goesRound(turned > 0 ? -1 : 1, street, ride)
    else if (round && led * round.side > -AGAINST) this.goesRound(round.side, street, ride)
  }

  /** Whether the car is past what was in its own lane, there is room for it now, and it would not stop at once before anything. */
  private passed(street: Street, ride: Ride) {
    this.gone += ride.speed * STEP
    if (this.steps++ % OFTEN) return false
    // In a crossing its nose may still point so far to the side that it would take the other street for its own after that.
    const here = streetFor(ride)
    if (here && here.id !== street.id) return false
    const { right } = street
    const lane = laneOf(ride.city!)
    const free = clear(lane, street, ride, PAST, GOES) && this.nothing(lane, street, ride)
    this.beside ||= !free
    // Whoever comes from the kerb is in there by now.
    if (!free || !(this.beside || this.gone > PASSES || within(lane, street) || this.idles(lane, street, ride)))
      return false
    // Nothing else may stand before it where it is now, for as long as it needs to get over to its lane, nor on the way there.
    const by = lane - right
    const most = abs(by) / GENTLY[1] + NOSE + AMPLE
    if (clear(right, street, ride, 0, most, true) && crosses(by, street, ride))
      return roomFor(ride, false, true, AMPLE + NOSE) > AMPLE + AGAIN
    // Is that on this way as well? Then the lane is the way past it.
    if (!clear(this.round?.line ?? -lane, street, ride, 0, most, true))
      this.round = { side: by < 0 ? -1 : 1, line: lane }
    return false
  }

  /** Whether nothing stays on that line from behind the car to where it can be soon. */
  private nothing(line: number, street: Street, ride: Ride) {
    return clear(line, street, ride, PAST, STAYS + LOOKS * ride.speed, true)
  }

  /** Whether the car has no reason to be beside its lane. */
  private idles(lane: number, street: Street, ride: Ride) {
    const { round } = this
    // The driver has steered over there: to get past something that is still ahead, unless somebody comes towards them.
    if (!round) return clear(lane, street, ride, 0, PASSES) || meets(-lane, street, ride)
    // What it got past may have stood beside its lane. Whether that is behind it by now, `crosses` says.
    return abs(round.line - lane) > WITHIN
  }

  /**
   * Whether nothing stands right before the car, nor where it needs room to turn to its way past. `more`: so many metres. To
   * one along the kerb it needs more of it, or it gets onto the pavement, where lamps and trees are.
   */
  ample(ride: Ride, street: Street | undefined, more: number) {
    const { round } = this
    const kerb = street && round ? max(0, abs(round.line) + SIDE + SLIPS - ride.city!.road / 2) : 0
    const least = TURNS + more + kerb
    if (street && round && roomBeside(round, street, ride, least) < least) return false
    return roomFor(ride, false, false, least + NOSE) >= least
  }

  /**
   * Backwards its nose turns to the side to which it wants to go. But first it goes straight back from what is beside it, and
   * where it is on its line already it stays there: turned any farther it would only get stuck again.
   */
  private swings(street: Street, ride: Ride, side: number) {
    const { round } = this
    if (round && (round.line - street.right) * side < FAR) {
      // Where it could go into its own lane only its nose points to that thing, as at a corner. Then it has to turn more.
      const lane = laneOf(ride.city!)
      const free = this.steps++ % OFTEN === 0 && clear(lane, street, ride, BACK, STAYS, true)
      if (free && crosses(lane - street.right, street, ride)) this.goes(1)
      return this.keeps(street, ride)
    }
    const beside = round ? roomBeside(round, street, ride) : TURNS
    // Turned away to the other side it would touch that with its nose as it straightens up.
    if (beside < NEAR && street.turned * side > 0) return 0
    return beside < TURNS ? straight(street.turned, ride.speed) : turns(street, -side)
  }

  /**
   * Backwards the car stays in its lane too, or goes there as soon as there is room. So it lets others pass. What it was on
   * its way past may still stand beside it, and until then it holds that line.
   */
  private returns(street: Street, ride: Ride) {
    const { id } = street
    if (this.led || id !== this.id) this.goes(this.over ? -1 : 1)
    this.id = id
    this.led = 0
    const beside = this.round || this.side < 0
    if (beside && this.steps++ % OFTEN === 0 && clear(laneOf(ride.city!), street, ride, BACK, FORTH)) this.goes(1)
    return this.keeps(street, ride)
  }

  /** The wheel backwards, for the line on which the car is. */
  private keeps({ right, turned }: Street, ride: Ride) {
    const off = right - this.line(ride)
    return straight(turned + clamp(off * EACH, -MOST, MOST), ride.speed)
  }

  private forgets() {
    this.gone = this.steps = 0
    this.beside = false
  }

  /** No arrow is held any more, or about to do anything. The car stays on its way past something, as after Stop. */
  letGo() {
    // Whoever still had the arrow under their thumb has not got over to the other lane.
    if (this.arrow.asks && !this.over) this.side = 1
    this.flicks = false
    this.wish = undefined
    this.arrow = { way: 0, steps: 0, held: false, asks: false }
    this.rests = STILL
  }

  clear() {
    this.letGo()
    this.id = ''
    this.goes(1)
    this.yields = 0
    this.forgets()
    this.led = 0
    this.ends = this.over = false
    this.outside = 0
  }
}

/** The wheel all the way to this side, until the car stands well across its street. */
const turns = ({ turned }: Street, side: number) => (abs(turned) < ACROSS ? side : 0)

/** Whether nothing stands in the way of a car that goes over to a line so far to its right, and for the first metres nobody. */
function crosses(by: number, { turned }: Street, ride: Ride) {
  const long = abs(by) / sin(GENTLY[1]) - NOSE
  const there = { ...ride, heading: ride.heading - turned - sign(by) * GENTLY[1] }
  const near = min(long, GOES)
  return roomFor(there, false, false, near) > near && roomFor(there, false, true, long) > long
}

/** Whether the car is on that line, and straight. */
const within = (line: number, { right, turned }: Street) => abs(right - line) < WITHIN && abs(turned) < AWAY

/** The wheel backwards, for whoever has turned so far to the left from where the nose has to point. */
const straight = (turned: number, speed: number) => clamp((-turned * 2.2) / lock(speed), -1, 1)

/** The wheel, for whoever is `off` metres to the right of a line and has turned from it to the left. */
export const back = (off: number, turned: number, speed: number, [each, most]: readonly [number, number] = GENTLY) =>
  clamp(((turned - clamp(off * each, -most, most)) * 2.2) / lock(speed), -1, 1)
