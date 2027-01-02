/**
 * One hand does everything. This puts its parts together: stride.ts walks, cruise.ts drives, lane.ts helps with that and
 * past.ts gets the car past things, and guide.ts finds the way for whoever only taps. What they give is the same as what two
 * hands give, so the simulation and the host never know the difference.
 */
import { laneOf, pitchOf } from '../shared/city-plan.ts'
import { type Point, shorter } from './axes.ts'
import { type Aid, CALM, CRAWLS, Cruise, NEAR, NOBODY, type Now, WONDERS } from './cruise.ts'
import { REST } from './drive.ts'
import { Guide, late, type Spot } from './guide.ts'
import type { Edge } from './intents.ts'
import { Lane } from './lane.ts'
import { lineBeside, parked, stands } from './past.ts'
import { isCrossing, NOSE, type Place, type Ride, roomFor, type Street, streetFor } from './ride.ts'
import type { OneHand } from './settings.ts'
import type { Body } from './stance.ts'
import { type Pushed, Stride } from './stride.ts'

/** Arrows turn the wheel all the way at once. Where nobody holds the lane for them, they need more time. */
const SLOWER = 7
/**
 * What is nearer to the middle of the picture than the first part of its width means straight on. Where something stands in
 * the way it is only the second one: on a phone that is held sideways the free road is right beside that.
 */
const [MIDDLE, BESIDE] = [0.15, 0.04]
/** A car that gets no farther than this, in metres, between something before it and something behind it, has no room. */
const ROOM = 2.5
/**
 * So often it drives back and tries again to get past something. Where there was no room behind it for that, it has to have
 * moved or turned by so much since, in metres and radians. For somebody who waits for it in a crossing it always has to.
 */
const [TRIES, GAINS, TURNED] = [8, 0.1, 0.04]
/**
 * And no farther back than this. With somebody before it also not so near to the kerb: so far beyond the middle of the lane on
 * that side, when that is so much more than where it began.
 */
const [FARTHEST, KERB, DRIFTS] = [10, 1.2, 0.3]
/** For whoever waits for it in a crossing it drives back when there is as much room behind it. */
const LETS = 3
/** For so many steps there has to be ample room before it. */
const FREE = 6
/** When it tries again it leaves no more than this to what is before it and behind it. */
const SNUG = 0.15
/** So far it goes back in the middle of half a turn, in metres, and turned this far from its street, in radians, it is in that. */
const [SHUNTS, BEGUN] = [2.5, 0.15]
/** And turned this far it does not only stand in a queue. */
const ASKEW = 0.4
/** So far to the side it looks along the bend on the way round, in radians. */
const ALONG = 0.2
/** Where it has no room it may touch things, but no faster than this. Nobody who sits in there should feel more than this. */
const [GENTLY, SOFTLY] = [2, 0.5]
/** From farther back it looks so far for the thing once more, in metres. */
const LOOKS = 15
/** The stick: no farther from its middle than this somebody has let go of it, and pulled by the other one they want to go back. */
const [LOOSE, PULLED] = [0.2, 0.4]
/** So far to the side it means that side, and moved by so much they steer again. */
const [ASIDE, MOVED] = [0.3, 0.3]
/**
 * What the car does by itself, as half a turn or on its way back from something, ends only with the stick this far to the
 * other side, or pulled this far. A thumb that rests on it, and trembles, does less, or it is there only for a moment. So
 * that has to last for so many steps.
 */
const [FIRMLY, PULLS, LASTS] = [0.45, 0.6, 8]
/** Whoever has steered until the car stood, and for so many steps after that, means that side as well. */
const HELD = 30
/** Somebody who waits for this car as well has so many steps to make room, before one press should get it past them. */
const MEETS = 5 * 60
const STILL: Point = { x: 0, y: 0 }

const { PI, abs, hypot, max, min, sign } = Math

type Stood = Pick<Ride, 'x' | 'z' | 'heading'>
/** Whether it stands in any other way than when it tried that the last time. Where it is narrow, it may only have turned. */
const gains = (now: Stood, before?: Stood) =>
  !before || hypot(now.x - before.x, now.z - before.z) > GAINS || abs(shorter(now.heading - before.heading)) > TURNED

/** Whether there is no way past it on either side. */
const isClosed = (street: Street, ride: Ride) =>
  lineBeside(-1, street, ride) === undefined && lineBeside(1, street, ride) === undefined

/** Whether what is in its way is somebody, on foot or at the wheel, however long they have been there. */
const isSomebody = (ride: Ride, backs: boolean) =>
  roomFor(ride, backs, false, LOOKS) < roomFor(ride, backs, 'empty', LOOKS)
/** Whether somebody stands before it who waits for it. */
const isMet = (ride: Ride) => roomFor(ride, false, true, LOOKS) < roomFor(ride, false, 'then', LOOKS)
/** Whether it has a place at the kerb. In a crossing there is none, however far to the right the car is there. */
const isAtKerb = (street: Street, ride: Ride) => parked(street, ride) && !isCrossing(street, ride)

export class Alone {
  readonly stride = new Stride()
  readonly cruise = new Cruise()
  readonly lane = new Lane()
  readonly guide = new Guide()
  /** There is no room before the car nor behind it. Until it is away from there it may touch things, or it never would be. */
  tight = false
  /** So it is even after everything that it could try by itself. From then on arrows and the stick steer. */
  private vain = false
  /** On which side the car goes past something as soon as it has made the room to turn the wheel. 0 is nowhere. */
  aside: -1 | 0 | 1 = 0
  /** The car stands before something in a street, and one press to a side gets it past that. */
  offers = false
  /** What it waits for most likely goes away by itself before long, so nobody has to do anything about that. */
  clears = false
  /** So many steps somebody has stood before it who waits for it. */
  private met = 0
  /**
   * There is no room to get past something, on the side where somebody wanted that, or nowhere in the street. Whoever tells
   * them so puts it back.
   */
  shut?: 'side' | 'street'
  /** There is none on any side, for as long as the car stands before it. */
  closed = false
  /** So often it has tried that again by itself, where it was then, and whether there was not enough room behind it. */
  private tries = 0
  private narrow = false
  private tried?: Stood
  /** For so many steps there has been ample room before it while it drove back. */
  private ample = 0
  /** The same for half a turn, which may take several goes, and whether it is on its way back for that. */
  private turned?: Stood
  private shunted = false
  /** And whether it has begun in a street, so that it gets across that. */
  private across = false
  /** From here it has driven back. */
  private from = { x: 0, z: 0, right: 0 }
  /** The car is on its way to a place. */
  private sent = false
  /** They have driven back because something is in the way. A tap on a place then leads there, in a street as well. */
  private past = false
  /** Where the car has stood before something, and whether that was behind it. */
  private stood?: Place & { backs: boolean }
  /** Whether the car did not go ahead when the stick was let go of, whether it has said a side since, and where it was then. */
  private lever = { stands: true, says: false, x: 0 }
  /** For so many steps it has been far enough away to end something. */
  private firm = 0
  /** It drives straight back onto its line and out of a crossing, and goes on from there. */
  private homes = false
  /** Somebody who waited for it stood before it when it began to get past that. */
  private faces = false
  /** It has made room for somebody, and they have not driven on. */
  private creeps = false

  edge(edge: Edge) {
    this.stride.edge(edge)
    this.cruise.edge(edge)
    this.lane.edge(edge)
  }

  /** You go on by yourself, or to a place. */
  get walks() {
    return this.stride.going > 0 || !!this.guide.goal
  }

  /** Go and Stop on foot. */
  flip() {
    if (this.guide.goal) this.guide.clear()
    else this.stride.flip()
  }

  /** It stands before something, or waits there until nobody comes the other way. A press means the same then. */
  private get halts() {
    return this.cruise.halts || this.lane.yields > 0
  }

  /** It drives back by itself, to get past something or into its own lane. For a moment after that it still rolls back. */
  get makes() {
    return !!this.aside || this.homes
  }

  /** It turns round to that side, and has begun with that already or waits for others. So nobody says anything new by it. */
  private hurries(side: number, { turned }: Street) {
    return this.cruise.turnsTo(side) && (abs(turned) > BEGUN || this.lane.yields > 0)
  }

  /** It has nearly turned round, and looks along its street the other way. From then on a side means the next crossing again. */
  private nearly({ turned }: Street) {
    return this.cruise.turns && turned * this.cruise.way > BEGUN
  }

  /** The other side takes half a turn back until then. After Stop the car stays where it is. */
  private takesBack(side: number, street: Street) {
    const { cruise } = this
    if (!cruise.turnsTo(-side) || this.nearly(street)) return false
    cruise.goesOn()
    if (cruise.keep < 0) cruise.go()
    return true
  }

  /**
   * It makes its room to get past something on that side, or it drives past that already, which is still before it. Nobody says
   * anything new by that either. Its nose may point past the thing long before it is there.
   */
  private knows(side: number, blocked: boolean, street: Street, ride: Ride) {
    const { lane, cruise, makes } = this
    if (!side || side !== lane.round?.side) return false
    const straight = { ...ride, heading: ride.heading - street.turned }
    return makes || (cruise.keep > 0 && !cruise.waits && (blocked || stands(straight, street)))
  }

  /** It is on its way back out of a crossing. So whoever says a side means that one. */
  private leaves(street: Street, ride: Ride) {
    return this.homes && isCrossing(street, ride, NOSE)
  }

  /** Something stands before the car. But what its nose points to on the way round is nothing to get past. */
  private stands(ride: Ride, street: Street) {
    return !this.nearly(street) && stands(ride, street, this.halts)
  }

  /**
   * Go and Stop at the wheel. After Go a tap means a side of the street again, and no longer a place. The way past something
   * goes on.
   */
  roll() {
    const { cruise } = this
    this.past &&= cruise.rolls
    cruise.flip()
  }

  /** Back, on the screen. Whoever presses that no longer wants to go to a place that the car cannot reach. */
  back() {
    this.guide.clear()
    this.sent = false
    this.past = true
    this.homes = false
    this.aside = 0
    this.cruise.back()
  }

  /**
   * Half a turn, to the side with more room. It may have been on its way past something, and that is over. Whoever says it
   * twice still means this one.
   */
  round(ride: Ride) {
    if (this.cruise.turns) {
      // A list has stopped the car, or they have done that.
      if (!this.cruise.keep) this.cruise.go()
      return
    }
    const street = this.lane.street(ride)
    const way = street && street.right < 0 ? 1 : -1
    this.guide.clear()
    this.lane.clear()
    // From a place at the kerb it gets across both lanes. Anywhere else it waits for nobody.
    this.lane.looks(ride)
    this.anew()
    this.homes = false
    this.aside = 0
    this.sent = this.past = false
    this.across = !!street
    this.cruise.round(way, PI + way * (street?.turned ?? 0))
  }

  /**
   * Somebody has tapped the picture, `x` from its middle, as a part of its width. On a street that is the side on which to
   * get past what stands there, or to turn off at the next crossing. Everywhere else it is a place to go to. So it is for
   * whoever has gone back, unless the thing is still near and they tap beside the middle.
   */
  tap(spot: Spot, x: number, now?: Ride) {
    const { guide, cruise, stride, lane } = this
    const ride = now && this.sits(now)
    const street = ride && lane.street(ride)
    const here = !!street && this.leaves(street, ride)
    const blocked = !!street && !here && this.stands(ride, street)
    const side = abs(x) < (blocked ? BESIDE : MIDDLE) ? 0 : x < 0 ? -1 : 1
    // On its way round it is across the street for a moment, with a house before it. Nobody wants to go in there.
    if (cruise.turns && (street ? this.hurries(side, street) : this.across)) {
      if (cruise.keep <= 0) cruise.go()
      return
    }
    if (street && !here && this.knows(side, blocked, street, ride)) return
    const back = !!street && this.takesBack(side, street)
    if (blocked && side) {
      this.passes(side, ride, street)
      return
    }
    if (back) return
    // They want it to go on, so they hear once more why it does not.
    if (blocked) cruise.waits = 0
    if (street && (spot.far || !this.past)) {
      guide.turn(side, ride, street, here)
      // It was on its way to a place, and has not arrived. So it does not stop.
      this.sent = this.past = false
    } else if (ride && guide.reached(spot, ride)) {
      guide.clear()
      this.sent = false
      if (cruise.rolls) cruise.stop()
      return
    } else guide.go(spot)
    if (!ride) stride.stop()
    // While it makes room for somebody it does that first.
    else if (cruise.keep <= 0 && !this.homes) cruise.go()
  }

  /** On foot, once for each step: like a stick, seen from where you look, and whether to run. */
  walk(push: Pushed, body: Body, tilts: boolean, at: Place, yaw: number) {
    const { stride, guide } = this
    const { walk, runs } = stride.step(push, body, tilts)
    // Whoever does something themselves wants that.
    if (walk) guide.clear()
    return guide.walk(at, yaw) ?? { x: 0, y: walk, runs }
  }

  /** At the wheel, once for each step: what the pedals do. */
  drive(
    now: Omit<Now, 'x' | 'z' | 'speed' | 'heading' | 'calm' | 'aid'>,
    as: Ride,
    { moves, helps }: Pick<OneHand, 'moves' | 'helps'>,
  ) {
    const { cruise, lane, guide } = this
    const ride = this.sits(as)
    const chase = this.chase(ride)
    this.offers = this.clears = false
    let aid: Aid = chase ?? NOBODY
    let { push } = now
    // Whoever only taps cannot stay on a street without help.
    const guides = helps || (moves === 'tap' && !!ride.city)
    if (guides) {
      push = this.levers(now, ride)
      this.signals(ride)
      this.makesRoom(ride)
      if (!this.aside && !lane.round) guide.goesOn(ride, lane.street(ride))
      // While the car makes its room so light a push is none, or it would only stand there after that.
      if (this.makes && cruise.keep < 0 && push.y > 0) push = STILL
      this.shunts(ride)
      if (!cruise.keep && !cruise.pushes) lane.looks(ride)
      const { own, pushes, turns, backs } = cruise
      const corner = guide.corner(ride)
      const goes = pushes || turns || !!chase || !!guide.turning
      // Whoever has gone somewhere by a tap has steered there, too: it is their lane now.
      const { bends } = guide
      const { reverses } = cruise
      const help = lane.step(ride, {
        own: chase ? 1 : own,
        goes,
        backs,
        reverses,
        bends,
        turns,
        aside: this.aside,
        homes: this.homes,
      })
      // On its way back out of a crossing the wheel is not for the corner.
      const { steer, most } = chase ?? (this.homes ? help : { ...help, ...corner })
      const near = this.aside || lane.passes || turns
      aid = { ...help, steer, most, leaves: near ? (this.tries ? SNUG : NEAR) : help.leaves }
      if (!backs && (turns || corner)) this.along(aid, ride, !turns)
      if (!helps || this.tight) aid = { ...aid, room: NOBODY.room, stays: false }
      if (this.tight) aid.most = min(aid.most, GENTLY)
      if (this.tight && isSomebody(ride, backs)) aid.most = min(aid.most, max(SOFTLY, roomFor(ride, backs)))
    } else lane.clear()
    const { x, z, speed, heading, city } = ride
    const calm = moves === 'arrows' && !(helps && city) ? SLOWER : CALM
    const pedals = cruise.step({ ...now, push, x, z, speed, heading, calm, aid })
    this.squeezed(ride)
    if (guides) this.sees(ride)
    return pedals
  }

  /**
   * Whoever drives out of a place at the kerb waits for everybody who sits in the cars beside that, however long they have
   * stood there. So until the car is out of it nobody in a lane counts as somebody who stays.
   */
  private sits(ride: Ride): Ride {
    const street = this.lane.street(ride)
    if (!street || !isAtKerb(street, ride)) return ride
    const far: Ride['far'] = (from, way, most, stays) =>
      ride.far(from, way, most, stays && stays !== 'empty' ? 'parked' : stays)
    return { ...ride, far }
  }

  /** Whether it stands before something that one press gets it past, or that there is no way past. That is what the page says. */
  private sees(ride: Ride) {
    const { cruise } = this
    const street = (cruise.waits > 0 || this.closed) && !this.tight && this.lane.street(ride)
    const before = !!street && stands(ride, street, true)
    this.offers = before && cruise.halts
    this.met = this.offers && isMet(ride) ? this.met + 1 : 0
    // Whoever wants to get out of a place at the kerb can do nothing about those who drive there.
    this.clears = this.met ? this.met < MEETS : !!street && !cruise.halts && isAtKerb(street, ride)
    this.closed &&= before
    // Somebody may have taken away one of several things.
    if (this.closed && street && cruise.waits % 60 === 0) this.closed = isClosed(street, ride)
  }

  /** As if its nose pointed a little along the bend that it drives, which is half a turn or a corner. */
  private bends(ride: Ride): Ride {
    const { cruise, guide } = this
    const side = cruise.turns ? cruise.way : (guide.turning?.side ?? 0)
    return { ...ride, heading: ride.heading - side * ALONG }
  }

  /**
   * On the way round its nose does not go where it points. So the car looks a little along the bend as well. At a corner that is
   * only for somebody who drives on in a moment. What stays there it can often get round, and would only stop before it.
   */
  private along(aid: Aid, ride: Ride, somebody: boolean) {
    const bend = this.bends(ride)
    const room = roomFor(bend)
    if (room >= aid.room || (somebody && !isSomebody(bend, false))) return
    // Whoever has not driven on by then will not do so at all.
    if (somebody && this.creeps) {
      aid.most = min(aid.most, max(SOFTLY, room))
      return
    }
    aid.room = room
    aid.stays ||= roomFor(bend, false, true) < room + GAINS
  }

  /** Finds out whether something stands each way that will not go away by itself, and the car has hardly moved between them. */
  private squeezed(ride: Ride) {
    const { cruise, stood } = this
    const { x, z } = ride
    if (stood && hypot(x - stood.x, z - stood.z) > ROOM) {
      this.stood = undefined
      this.tight = this.vain = false
    }
    // In the first step it still tries to get past that.
    if (!cruise.halts || cruise.waits !== 2 || this.aside || cruise.turns) return
    const { backs } = cruise
    // Whoever only drives back and on in a queue does not want to touch anybody. Turned far, it may have no other way out.
    const street = streetFor(ride)
    if (isSomebody(ride, backs) && !(street && abs(street.turned) > ASKEW)) return
    this.tight ||= !!this.stood && this.stood.backs !== backs
    this.stood ??= { x, z, backs }
  }

  /**
   * Past what stands in the way, on this side. Where there is no room for that, the car stays where it is. Whoever says it
   * once more begins anew with that.
   */
  private passes(side: -1 | 1, ride: Ride, street: Street, tries = 0) {
    const { cruise } = this
    if (!tries) {
      this.anew()
      this.faces = isMet(ride)
    }
    this.tries = tries
    if (!this.finds(side, ride, street)) return false
    this.putsOff()
    this.homes = false
    this.aside = side
    this.from = { x: ride.x, z: ride.z, right: street.right }
    cruise.goesOn()
    if (!this.lane.ample(ride, street, tries)) cruise.back()
    else if (cruise.keep < CRAWLS) cruise.go()
    return true
  }

  /** It gets out of somebody's way or past something now, and no longer to a place. A corner comes after that. */
  private putsOff() {
    this.guide.waits()
    this.sent = this.past = false
  }

  /** Somebody has said where to go, and nothing has been tried for that yet. */
  private anew() {
    this.tries = 0
    this.stood = this.tried = this.turned = undefined
    this.tight = this.narrow = this.vain = this.creeps = false
  }

  private finds(side: -1 | 1, ride: Ride, street: Street, stays = false) {
    this.shut = undefined
    this.closed = false
    if (this.lane.goesRound(side, street, ride, stays)) return true
    this.closed = !this.lane.round && isClosed(street, ride)
    this.shut = this.closed ? 'street' : 'side'
    return false
  }

  /** Right before something nobody can turn the wheel far enough. So the car drives back a little first, as far as it can. */
  private makesRoom(ride: Ride) {
    const { cruise, guide, lane, tried } = this
    const street = lane.street(ride)
    this.comesHome(ride, street)
    const again = cruise.halts && !cruise.pushes && !cruise.backs && !cruise.turns && !this.tight
    // That was at another place.
    if (tried && (again || this.creeps) && hypot(ride.x - tried.x, ride.z - tried.z) > FARTHEST) this.anew()
    if (again && street && this.lets(ride, street)) return
    if (again && street && stands(ride, street, true)) {
      // Whoever drives off from a place at the kerb can only mean this side, and whoever stands beside their own lane that one.
      const turns = guide.bends ? guide.turning?.side : undefined
      const side = lane.round?.side ?? (parked(street, ride) ? -1 : lane.home(street, ride, turns))
      // One go is not always enough, and for each one more it goes farther back. Where there is no room for that and it gets
      // nowhere, it has to touch something.
      if (side && this.narrow && !gains(ride, tried)) {
        this.tight = this.vain = true
        this.stood = { x: ride.x, z: ride.z, backs: false }
      } else if (side) {
        this.tried = { x: ride.x, z: ride.z, heading: ride.heading }
        if (!lane.round) this.faces = isMet(ride)
        if (!this.tries && this.faces) this.goesHome(ride, street)
        if (!this.homes && this.tries < TRIES) this.passes(side, ride, street, this.tries + 1)
      }
    }
    // Whoever says Go after that means all of it once more.
    if (!cruise.keep) {
      this.aside = this.tries = 0
      this.tried = undefined
      this.creeps = false
    }
    if (!this.aside) return
    const { x, z, right } = this.from
    const far = hypot(ride.x - x, ride.z - z) > FARTHEST
    // With its nose to one side it gets nearer to the kerb on the other one, and more so each time when somebody comes after it.
    const [off, was] = [(street?.right ?? 0) * -this.aside, right * -this.aside]
    const near = this.faces && !!street && off > laneOf(ride.city!) + KERB && off > was + DRIFTS
    // Between two things the way may look free for a moment while it turns past them. It is not ample before that lasts.
    this.ample = cruise.keep < 0 && lane.ample(ride, street, this.tries) ? this.ample + 1 : 0
    if (cruise.keep < 0 && (cruise.waits || far || near || this.ample >= FREE)) {
      this.narrow = cruise.waits > 0
      cruise.go()
    }
    if (cruise.backs) return
    // From there it may see that it cannot get past that after all. If it stands beside it already, it goes on as it was. And
    // whoever has lost the way past it on the way back looks for that once more.
    if (street && (!lane.round || roomFor(ride, false, true, LOOKS) <= LOOKS))
      this.finds(this.aside, ride, street, true)
    this.aside = 0
  }

  /**
   * In a crossing two of them often wait for each other, as when both turn off to the left. Then it drives straight back out
   * of that, and goes on after those, round the corner that somebody has asked for. Whoever stands there and does not drive
   * on will not do so for a second go either. In the other lane it is only for somebody who waits in its own one, unless it
   * turns off from there. For all the others it has to get in there.
   */
  private lets(ride: Ride, street: Street) {
    if (!isCrossing(street, ride, NOSE) || this.guide.goal || !(isMet(ride) || isMet(this.bends(ride)))) return false
    if (street.right < 0 && !this.guide.turning && !this.lane.awaits(street, ride)) return false
    this.creeps ||= !gains(ride, this.tried)
    if (this.tries >= TRIES || this.creeps || roomFor(ride, true, false, LETS) < LETS) return false
    this.tries++
    this.tried = { x: ride.x, z: ride.z, heading: ride.heading }
    this.homes = true
    this.cruise.back()
    return true
  }

  /**
   * Somebody stands before it in the other lane, beside a row of cars in its own, and as soon as it drives back they come after
   * it. With its nose to the side it would get no farther than that each time, and be turned more and more. So it drives
   * straight back onto the line that leads past them, or as far as there is room.
   */
  private goesHome(ride: Ride, street: Street) {
    // Where its own lane is free, one short go to that side is enough.
    if (this.lane.home(street, ride) || !this.lane.opens(street, ride)) return
    this.putsOff()
    this.homes = true
    this.tries = 1
    this.cruise.back()
  }

  /** As soon as it is there it goes on, and also where it gets no farther, or where the last street ends. */
  private comesHome(ride: Ride, street?: Street) {
    const { cruise } = this
    if (!this.homes) return
    const ends = cruise.keep >= 0
    if (!ends && street && !cruise.waits && !this.lane.isThere(street, ride)) return
    this.homes = false
    if (!ends) return cruise.go()
    // Somebody has made it go on before that. So it may do the same once more.
    this.tries--
    this.tried = undefined
  }

  /**
   * Half a turn does not always fit into the street at one go. Then the car goes back a little and on again, as anybody would,
   * for as long as it gets any farther with that. Whoever drives there may also go away by themselves, so it waits a moment.
   */
  private shunts(ride: Ride) {
    const { cruise } = this
    // Somebody may have stopped it in the middle of that. With Go it goes on.
    if (!cruise.turns || !cruise.keep) return
    // Somebody has made it go on before it was far enough back. So it may have to do that once more.
    if (this.shunted && cruise.keep > 0) this.turned = undefined
    const { turned } = this
    if (cruise.keep > 0) {
      // At the kerb it waits until nobody comes.
      if (this.lane.yields || (!cruise.halts && cruise.waits < WONDERS / 2)) return
      if (gains(ride, turned)) {
        this.turned = { x: ride.x, z: ride.z, heading: ride.heading }
        cruise.shunt()
      } else if (cruise.halts) {
        // At last it may touch what is around it. If that is of no use either, the car ends it itself.
        this.tight = this.vain = true
        this.stood = { x: ride.x, z: ride.z, backs: false }
      }
    } else if (cruise.waits || !turned || hypot(ride.x - turned.x, ride.z - turned.z) > SHUNTS) cruise.shunt()
    this.shunted = cruise.keep < 0
  }

  /**
   * An arrow to the side is like a tap beside the middle: the car gets past something on that side, or it turns off at the
   * next crossing, however long the thumb needs for that. The other arrow takes it back, and half a turn as well. In a place
   * at the kerb the left one is like Go. In a crossing, when it is too late to turn off there, and where the car can neither
   * go on nor back, whoever presses an arrow steers.
   */
  private signals(ride: Ride) {
    const { lane, guide, cruise } = this
    const side = lane.wish
    lane.wish = undefined
    const street = side !== undefined && !this.vain && lane.street(ride)
    if (!street) return
    const { turning } = guide
    if (!side) return guide.turn(0, ride, street)
    if (this.hurries(side, street)) return
    const here = this.leaves(street, ride)
    const blocked = !here && this.stands(ride, street)
    if (!here && this.knows(side, blocked, street, ride)) {
      lane.asks()
      return
    }
    const leaves = !blocked && side < 0 && cruise.keep <= 0 && isAtKerb(street, ride)
    if (this.takesBack(side, street) || blocked || leaves) {
      lane.asks()
      if (blocked) this.passes(side, ride, street)
      else if (leaves) cruise.go()
      return
    }
    if (!here && ((cruise.backs && !this.homes) || (!turning && !guide.just && !this.asks(side, ride, street)))) return
    const back = lane.asks()
    // The other arrow takes a corner back.
    if (turning || !(back || guide.just)) guide.turn(turning && turning.side !== side ? 0 : side, ride, street, here)
  }

  /**
   * So is the stick while the car stands before something: one push to a side is enough, however long the thumb stays there.
   * At the kerb every push means the side on which the street is, and is like Go when nothing stands before the car. This
   * gives what is left of it for steering.
   */
  private levers({ push: { x, y: by }, keeps }: Pick<Now, 'push' | 'keeps'>, ride: Ride): Point {
    const { cruise, lane, lever, makes } = this
    this.firm = abs(x) > FIRMLY || by < -PULLS ? this.firm + 1 : 0
    if (this.firm && this.firm < LASTS && (makes || cruise.turns)) return STILL
    const itself = !!cruise.keep && (makes || cruise.turns || !!lane.round)
    const y = itself && by < 0 && by > -PULLS ? 0 : by
    const push = { x, y }
    if (hypot(x, y) < LOOSE || y < -PULLED) {
      // Where the car only drives while somebody pushes, it rolls out.
      if (lever.says && !keeps) cruise.keep = 0
      this.lever = { stands: ride.speed <= REST, says: false, x: 0 }
      return push
    }
    if (lever.says) {
      const there = !this.aside && !lane.round
      if (!there || (abs(x) >= ASIDE && abs(x - lever.x) <= MOVED)) return STILL
      lever.says = false
      // From here on it drives as they push again.
      if (!keeps) cruise.keep = 0
      return push
    }
    const aside = abs(x) > max(makes || cruise.turns ? FIRMLY : ASIDE, abs(y) / 2) ? sign(x) : 0
    // The car still makes its room. Whoever pushes ahead by then wants to get past that thing from where it is.
    if (makes && !aside) {
      if (y > FIRMLY) {
        if (cruise.keep <= 0) cruise.go()
        this.lever = { stands: false, says: true, x }
      }
      return STILL
    }
    lever.stands ||= cruise.waits > HELD
    const street = lever.stands && !this.vain && lane.street(ride)
    if (!street) return push
    const kerb = isAtKerb(street, ride)
    const side = kerb ? -1 : aside
    // It does that already, so there is only the push that ends it.
    if (this.hurries(side, street)) return push
    const blocked = this.stands(ride, street)
    let says = this.knows(side, blocked, street, ride)
    if (!says && !blocked) {
      if (!kerb) return push
      if (cruise.keep <= 0) cruise.go()
      says = true
    } else if (!says) {
      if (!side) return push
      says = this.passes(side < 0 ? -1 : 1, ride, street)
    }
    this.lever = { stands: false, says, x }
    return says ? STILL : push
  }

  private asks(side: -1 | 1, ride: Ride, { next, last }: Street) {
    const city = ride.city!
    // At the last crossing it is never too late, because the car waits there.
    return next > last - 1 || (next > late(ride.speed, side, city) && next < pitchOf(city) - city.road / 2)
  }

  /** The way to the place, as long as nobody drives or stops the car themselves. */
  private chase(ride: Ride) {
    const { cruise, guide } = this
    if (guide.goal && (cruise.pushes || !cruise.keep)) guide.clear()
    const chase = guide.chase(ride, cruise.halts)
    // It is there. Whoever has stopped it before that may want to get out, and is not told to stop once more. In a street
    // it was only to get past something, so it goes on.
    if (!chase && this.sent && !cruise.pushes && cruise.keep) {
      if (!this.past || !streetFor(ride)) cruise.stop()
      this.past = false
    }
    this.sent = !!chase
    // Half a turn goes back and ahead as it needs to. The place comes after that.
    if (chase && !cruise.turns && chase.backs !== cruise.keep < 0) {
      if (chase.backs) cruise.back()
      else cruise.go()
    }
    return chase
  }

  /**
   * Nothing goes on by itself any more, as when a list opens. But whoever drives on after that is still on the same way past
   * something, as after Stop: the car stands right beside it.
   */
  halt() {
    this.stride.clear()
    this.cruise.clear()
    this.lane.letGo()
    this.guide.clear()
    this.sent = this.past = this.offers = this.homes = false
    this.aside = 0
    this.shut = undefined
    this.lever = { stands: true, says: false, x: 0 }
  }

  /** The same for somebody who is somewhere else now, or has something else in their hands. */
  clear() {
    this.halt()
    this.cruise.goesOn()
    this.lane.clear()
    this.anew()
    this.closed = false
  }
}
