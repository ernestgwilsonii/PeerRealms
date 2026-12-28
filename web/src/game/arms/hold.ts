/** Holding something: the chest turns to where it points, the hands reach for it, and the fingers close around it. */
import * as THREE from 'three/webgpu'
import { bendLimb, body, Kept, Place, X, Y, Z } from '../skeleton.ts'
import type { ArmId } from './models.ts'

type Spot = THREE.Vector3Tuple

/** What somebody does with the thing in their hands. All of it goes from 0 to 1. */
export interface Holding {
  what: ArmId
  /** From ready before the chest to aimed at eye height. */
  up: number
  /** How far the string of the bow is drawn. */
  draw: number
  /** How far loading has got. */
  load: number
  /** How much it still jumps from the last shot. */
  kick: number
  /** You see it through your own eyes. */
  own: number
}

/** How something is held. Lengths are in centimetres, angles in radians. */
interface Way {
  /** Where its handle is, from between the eyes, for an arm of 50: to the left, up and ahead. */
  at: Spot
  /** Where it points other than where you look: up, to the left, and rolled to the left. */
  turn: Spot
  /** How far the chest is turned to the left of where you look. */
  chest: number
  /** How much of it follows when you look up or down. */
  follows: number
}
/** A hand, seen from the thing: what it closes around, and where its knuckles and its palm point. */
interface Hand {
  at: Spot
  ahead: Spot
  palm: Spot
  /** From the wrist to what it holds: along the hand, and how far in front of the palm. */
  grasp: [number, number]
  /** How far its elbow is lifted to the outside while the arm goes straight ahead, in radians. At 0 it hangs down. */
  elbow: number
}
/** One that holds on to it. */
interface Fist extends Hand {
  /** How far the fingers are bent in their three joints, and the first finger on its own. */
  curl: Spot
  first?: Spot
}
/** Loading, from 0 to 1. The hand that does not lead goes for something, puts it in, and comes back. */
interface Loading {
  way: Way
  /** Where that hand is, and when: so far up and ahead of its place. Between two of them it is on its way. */
  stops: [when: number, hand: Hand | 'hip', up?: number, ahead?: number][]
  /** From when to when it has in it what goes in there. */
  brings: [from: number, to: number, there: Hand]
  /** From when to when the slide or the bolt goes back. */
  racks?: [number, number]
}
interface How {
  ready: Way
  aimed: Way
  /** With the string drawn. */
  drawn?: Way
  /** Which hand has it. The other one follows where that one is. */
  leads: 'R' | 'L'
  R?: Fist
  L?: Fist
  loading?: Loading
  /** How far a shot throws it back, and up. */
  jump: [number, number]
}

const FIST: Spot = [0.95, 1.3, 0.8]
/** The first finger is on the trigger. */
const TRIGGER: Spot = [0.55, 0.95, 0.5]
const THUMB: Spot = [0.1, 0.5, 0.5]
/** Around something that it brings. */
const LOOSE: Spot = [0.6, 0.9, 0.5]

/** Around the hand that has the pistol. */
const around: Fist = {
  at: [1.6, -1.6, 1],
  ahead: [-0.5, -0.2, 0.85],
  palm: [-0.85, 0, -0.5],
  grasp: [7.6, 3],
  elbow: 0.6,
  curl: FIST,
}
/** Under the magazine of the pistol, on its slide, under the magazine of the rifle, and on the string of the bow. */
const under: Hand = { at: [0, -7.5, -3], ahead: [-0.8, 0.1, 0.6], palm: [0, 1, 0.2], grasp: [8.5, 2.4], elbow: 0.5 }
const above: Hand = { at: [0, 8.4, -3.5], ahead: [-0.85, 0, 0.5], palm: [0, -1, 0], grasp: [8.5, 2.2], elbow: 1.4 }
const below: Hand = { ...under, at: [0, -7, 11.5] }
/** Beside the pistol with the thumb up. A hand turns over there on its way from below to above. */
const past: Hand = { ...around, at: [7.6, -0.6, -3] }
const nock: Fist = {
  at: [0, 6.5, -18.7],
  ahead: [0.4, 0, 0.9],
  palm: [0.8, -0.6, 0],
  grasp: [10.4, 1.8],
  elbow: 1.05,
  curl: [0.5, 1.3, 0.7],
}
/** On the side of the keg, with an open hand. */
const beside: Fist = {
  at: [17, -8, 2],
  ahead: [-0.5, -0.1, 0.9],
  palm: [-1, 0.15, -0.4],
  grasp: [9, 1.5],
  elbow: 0.77,
  curl: [0.35, 0.45, 0.3],
}
/** At the hip, seen from the body. */
const hip: Hand = { at: [19, 1, 5], ahead: [-0.1, -0.9, 0.45], palm: [-1, 0, 0], grasp: [8, 2], elbow: 0.75 }
const other = ([left, ...rest]: Spot): Spot => [-left, ...rest]
/** The same for the other hand. */
const mirror = <T extends Hand>(hand: T): T => {
  return { ...hand, at: other(hand.at), ahead: other(hand.ahead), palm: other(hand.palm) }
}
const HIPS = { L: hip, R: mirror(hip) }
/** A bow that is ready, also while the next arrow comes to it. */
const LOW: Way = { at: [6, -35, 36], turn: [-0.2, 0.3, -0.5], chest: -0.3, follows: 0.4 }
/** Nobody aims a keg. */
const HUGGED: Way = { at: [0, -43, 33], turn: [0, 0, 0], chest: 0, follows: 0 }

const how: Record<ArmId, How> = {
  pistol: {
    ready: { at: [-17, -25.6, 20.6], turn: [0.5, 0.45, 0], chest: 0.1, follows: 0.4 },
    aimed: { at: [-10, -13.6, 34.6], turn: [0, 0, 0], chest: 0.12, follows: 1 },
    leads: 'R',
    R: {
      at: [0, 0, 0],
      ahead: [0, -0.2, 1],
      palm: [1, 0, 0],
      grasp: [7.6, 3],
      elbow: 0.65,
      curl: FIST,
      first: TRIGGER,
    },
    L: around,
    loading: {
      way: { at: [-11, -20, 24], turn: [0.55, 0.3, -0.4], chest: 0.05, follows: 0.4 },
      stops: [
        [0.13, under],
        [0.19, under, -9, -2.6],
        [0.38, 'hip'],
        [0.57, under, -9, -2.6],
        [0.62, under],
        [0.68, past],
        [0.74, above],
        [0.85, above, 0, -3.5],
      ],
      brings: [0.13, 0.62, under],
      racks: [0.74, 0.86],
    },
    jump: [3.5, 0.16],
  },
  rifle: {
    ready: { at: [-17, -37.6, 14.6], turn: [0.7, 0.25, 0], chest: -0.25, follows: 0.4 },
    aimed: { at: [-8, -17.6, 23.6], turn: [0, 0, 0], chest: -0.7, follows: 1 },
    leads: 'R',
    R: {
      at: [0, 0, 0],
      ahead: [0, -0.3, 1],
      palm: [1, 0, 0],
      grasp: [7.6, 3],
      elbow: 0.85,
      curl: FIST,
      first: TRIGGER,
    },
    L: {
      at: [0, 2.8, 25],
      ahead: [-0.55, 0.25, 0.8],
      palm: [-0.35, 0.9, -0.25],
      grasp: [7.6, 3],
      elbow: 0.27,
      curl: [0.7, 1, 0.6],
    },
    loading: {
      way: { at: [-15, -31, 16], turn: [0.5, 0.35, -0.4], chest: -0.2, follows: 0.4 },
      stops: [
        [0.15, below],
        [0.23, below, -10],
        [0.43, 'hip'],
        [0.63, below, -10],
        [0.7, below],
      ],
      brings: [0.15, 0.7, below],
      racks: [0.76, 0.88],
    },
    jump: [2.2, 0.03],
  },
  bow: {
    ready: LOW,
    aimed: { at: [-4, -14, 45], turn: [0, 0, -0.35], chest: -0.35, follows: 1 },
    drawn: { at: [-6, -14, 60], turn: [0, 0, -0.35], chest: -1.25, follows: 1 },
    leads: 'L',
    L: { at: [0, 0, 0], ahead: [-0.4, 0, 0.9], palm: [-1, 0, 0], grasp: [7.6, 3], elbow: 0.65, curl: FIST },
    R: nock,
    loading: {
      way: LOW,
      stops: [
        [0.4, 'hip'],
        [0.8, nock, 0, -4],
      ],
      brings: [0.4, 1, nock],
    },
    jump: [0, 0],
  },
  lamp: {
    ready: { at: [-23, -42.6, 15.6], turn: [0, 0, 0], chest: 0, follows: 0 },
    // Held up, so that you see it through your own eyes.
    aimed: { at: [-29, -15, 40], turn: [0, 0, 0], chest: 0, follows: 0 },
    leads: 'R',
    R: {
      at: [0, -0.6, 0],
      ahead: [0, -0.5, 0.87],
      palm: [0, -0.87, -0.5],
      grasp: [8, 2.6],
      elbow: 0.45,
      curl: FIST,
    },
    jump: [0, 0],
  },
  barrel: { ready: HUGGED, aimed: HUGGED, leads: 'R', R: mirror(beside), L: beside, jump: [0, 0] },
}
/** Where the eyes are, from where the head sits on the neck: up and ahead, in centimetres. */
const EYES = [7.5, 8]
/** Through your own eyes, what you aim is so much nearer to the middle of the picture than it is for the others. */
const NEARER = 0.65
/** How far the string of the bow goes back, in centimetres. */
export const DRAWN = 43
/** For this length of an arm, the numbers above are right. */
const ARM = 50
/** So far the moves have a hand turned, towards its little finger. Its skin is not wrung then. */
const REST = 1.4
/** How far the elbow is lifted behind a drawn string: as high as the arrow. */
const BEHIND = 1.9
/** Seen from the body, the hips have other axes. This turns them back. */
const UPRIGHT = new THREE.Quaternion(0.5, 0.5, 0.5, 0.5)
/** Loading begins and ends in so much of its time. */
const EDGE = 0.12

const between = (a: number, b: number, k: number) => a + (b - a) * k
const by = new THREE.Quaternion()
const lean = new THREE.Quaternion()
const back = new THREE.Quaternion()
const goal = new THREE.Quaternion()
const aim = new THREE.Quaternion()
/** To which side they look, but not how far up. */
const facing = new THREE.Quaternion()
const swing = new THREE.Quaternion()
const axis = new THREE.Vector3()
const spot = new THREE.Vector3()
const way = new THREE.Vector3()
const basis = new THREE.Matrix4()
const [ahead, palm, thumb] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
const [trunk, limb, joint, hips] = [new Place(), new Place(), new Place(), new Place()]
/** Where a hand has to be, and two others on the way there. */
const [hand, from, to] = [new Place(), new Place(), new Place()]
/** How far the elbow of that hand is lifted. */
let elbow = 0

/** Turns a bone as seen from the body. `from` is where it hangs. */
function turnBy(bone: THREE.Object3D, from: Place, turn: THREE.Quaternion) {
  back.copy(from.turn).invert()
  bone.quaternion.premultiply(from.turn).premultiply(turn).premultiply(back)
}

/** How a hand is turned that holds something so, seen from that thing. */
function handTurn(hand: Hand, out: THREE.Quaternion) {
  ahead.fromArray(hand.ahead).normalize()
  palm
    .fromArray(hand.palm)
    .addScaledVector(ahead, -ahead.dot(spot.fromArray(hand.palm)))
    .normalize()
  return out.setFromRotationMatrix(basis.makeBasis(ahead, palm, thumb.crossVectors(ahead, palm)))
}

/**
 * Writes where a hand is that holds a thing so, and returns how far its elbow is lifted. `side` is 1 for the left one
 * and -1 for the right one. `y` and `z` are how far up and ahead it is from its place there.
 */
function grip(hand: Hand, side: number, thing: Readonly<Place>, out: Place, y = 0, z = 0) {
  handTurn(hand, out.turn).premultiply(thing.turn)
  out.at.set(hand.at[0], hand.at[1] + y, hand.at[2] + z)
  out.at.applyQuaternion(thing.turn).add(thing.at)
  out.at.sub(inside(hand, side).applyQuaternion(out.turn))
  return hand.elbow
}
/** From the wrist to the middle of what a hand closes around, seen from that hand. */
const inside = ({ grasp }: Hand, side: number) => spot.set(grasp[0], grasp[1], side * 1.2)

/** Where somebody holds something right now. */
const held: Way = { at: [0, 0, 0], turn: [0, 0, 0], chest: 0, follows: 0 }
/** Holds it so much of the way from one to the other. */
function mix(a: Way, b: Way, k: number) {
  for (let i = 0; i < 3; i++) {
    held.at[i] = between(a.at[i], b.at[i], k)
    held.turn[i] = between(a.turn[i], b.turn[i], k)
  }
  held.chest = between(a.chest, b.chest, k)
  held.follows = between(a.follows, b.follows, k)
}

/** How an arm turns that went straight ahead from `joint` and now goes there. */
function swingTo(there: THREE.Vector3) {
  way.subVectors(there, joint.at).normalize()
  return swing.setFromUnitVectors(spot.copy(Z).applyQuaternion(facing), way).multiply(facing)
}

interface Limb {
  /** From the collar bone to the hand. */
  bones: THREE.Object3D[]
  /** The joints of each finger, the thumb first. */
  fingers: THREE.Object3D[][]
  /** 1 on the left, -1 on the right */
  side: number
}

export class Hold {
  /** Where the thing is and how it is turned, in centimetres, seen from the body. */
  readonly place = new Place()
  /** What is being loaded: how far it is from its place in the thing, and how far the slide or the bolt is back. */
  readonly off = new THREE.Vector3()
  racked = 0
  /** Where the eyes are. */
  readonly eyes = new THREE.Vector3()
  /** How far the chest is turned to the left of where they look, in radians. */
  chest = 0
  private kept: Kept
  private spine: THREE.Object3D[]
  private arms: Record<'R' | 'L', Limb>
  private whole: boolean
  private look = new THREE.Quaternion()

  constructor(person: THREE.Object3D) {
    const kept = new Kept(person)
    this.kept = kept
    const arm = (s: 'R' | 'L'): Limb => ({
      bones: ['Clavicle', 'UpperArm', 'Forearm', 'Hand'].map(n => kept.bone(`_${s}_${n}`)),
      fingers: [0, 1, 2, 3, 4].map(f => ['', 1, 2].map(j => kept.bone(`_${s}_Finger${f}${j}`))),
      side: s === 'L' ? 1 : -1,
    })
    this.spine = ['', '_Pelvis', '_Spine', '_Spine1', '_Spine2', '_Neck', '_Head'].map(n => kept.bone(n))
    this.arms = { R: arm('R'), L: arm('L') }
    this.whole = kept.whole
  }

  get head() {
    return this.spine[6]
  }

  /** Gives the clip its bones back. Do this before each of its steps. */
  undo() {
    this.kept.undo()
  }

  /**
   * `k` is how much of this there is, from 0 to 1. `aside` is how far you look to the left of where your hips point, and
   * `pitch` how far up.
   */
  pose(k: number, now: Holding, aside: number, pitch: number) {
    if (!this.whole) return
    const [root, pelvis, low, mid, high, neck, head] = this.spine
    const { ready, aimed, drawn, leads, jump, loading } = how[now.what]
    const busy = loading ? THREE.MathUtils.smoothstep(Math.min(now.load, 1 - now.load), 0, EDGE) : 0
    mix(ready, aimed, now.up)
    if (drawn) mix(held, drawn, now.draw)
    if (loading) mix(held, loading.way, busy)
    this.chest = held.chest * k
    this.kept.keep()

    // The chest turns, and leans a little with the look. The head goes on looking ahead. The legs hang from the lowest
    // bone of the back, so that one stays as it is, and the feet do too.
    trunk.on(root, body).on(pelvis).on(low)
    this.look.copy(limb.on(mid, trunk).on(high).on(neck).on(head).turn)
    by.setFromAxisAngle(Y, (aside * k + this.chest) / 2)
    lean.setFromAxisAngle(spot.set(Math.cos(aside), 0, -Math.sin(aside)), (-pitch * k) / 6)
    by.premultiply(lean)
    turnBy(mid, trunk, by)
    turnBy(high, trunk.on(mid), by)
    trunk.on(high).on(neck)
    this.look.premultiply(by.setFromAxisAngle(X, -pitch * 0.8 * k)).premultiply(lean.setFromAxisAngle(Y, aside * k))
    head.quaternion.copy(trunk.turn).invert().multiply(this.look)
    this.eyes.set(0, EYES[0], EYES[1]).applyQuaternion(lean).add(limb.on(head, trunk).at)

    // Where the thing would be. Whoever looks up or down moves it around their eyes.
    const { place, arms } = this
    const size = (arms.R.bones[2].position.x + arms.R.bones[3].position.x) / ARM
    const follows = Math.max(now.own, held.follows)
    aim.copy(facing.setFromAxisAngle(Y, aside)).multiply(by.setFromAxisAngle(X, -pitch * follows))
    const [up, left, roll] = held.turn
    place.turn.copy(aim).multiply(by.setFromAxisAngle(Y, left))
    place.turn.multiply(by.setFromAxisAngle(X, -up - jump[1] * now.kick)).multiply(by.setFromAxisAngle(Z, roll))
    place.at.fromArray(held.at).multiplyScalar(size)
    place.at.z -= jump[0] * now.kick
    place.at.applyQuaternion(aim)
    place.at.add(this.eyes)
    this.eyes.add(spot.set(aimed.at[0] * NEARER * now.up * now.own * (1 - busy), 0, 0).applyQuaternion(lean))

    const fist = how[now.what][leads]!
    const arm = arms[leads]
    elbow = grip(fist, arm.side, place, hand)
    this.reach(arm, fist, k, 0)
    this.follow(arm, fist)
    const second = how[now.what][leads === 'R' ? 'L' : 'R']
    if (!second) return
    const free = arms[leads === 'R' ? 'L' : 'R']
    elbow = between(grip(second, free.side, place, hand, 0, -now.draw * DRAWN), BEHIND, now.draw)
    this.off.set(0, 0, 0)
    this.racked = 0
    if (loading && now.load) this.load(loading, now.load, free.side)
    this.reach(free, second, k, busy)
  }

  /** Moves the hand that loads, and what it has in it. `hand` and `elbow` are where they would be otherwise. */
  private load({ stops, brings: [takes, puts, there], racks }: Loading, t: number, side: number) {
    let next = 0
    while (next < stops.length && stops[next][0] <= t) next++
    const s = THREE.MathUtils.smoothstep(t, stops[next - 1]?.[0] ?? 0, stops[next]?.[0] ?? 1)
    elbow = between(this.stop(stops[next - 1], side, from), this.stop(stops[next], side, to), s)
    hand.at.lerpVectors(from.at, to.at, s)
    hand.turn.slerpQuaternions(from.turn, to.turn, s)
    // What it brings goes with the inside of the hand, and not with the wrist.
    if (t > takes && t < puts)
      this.off
        .copy(inside(there, side))
        .applyQuaternion(hand.turn)
        .add(hand.at)
        .sub(this.place.at)
        .applyQuaternion(back.copy(this.place.turn).invert())
        .sub(spot.fromArray(there.at))
    if (racks && t > racks[0] && t < racks[1]) this.racked = Math.min(1, (t - racks[0]) / (racks[1] - racks[0]) / 0.9)
  }

  /** The same as `grip` for such a stop. Without one the hand is where it holds the thing. */
  private stop(stop: Loading['stops'][number] | undefined, side: number, out: Place) {
    if (!stop) {
      out.copy(hand)
      return elbow
    }
    const [, there, y, z] = stop
    if (there !== 'hip') return grip(there, side, this.place, out, y, z)
    hips.on(this.spine[0], body).turn.multiply(UPRIGHT)
    return grip(side > 0 ? HIPS.L : HIPS.R, side, hips, out)
  }

  /** Bends an arm so that its hand is at `hand`. `loose` is how far the fingers are open for something else. */
  private reach({ bones, fingers, side }: Limb, fist: Fist, k: number, loose: number) {
    const [collar, upper, fore, end] = bones
    limb.on(collar, trunk)
    joint.on(upper, limb)
    if (k < 1) {
      // On its way the hand comes from where the move has it, and so does the elbow.
      from.on(fore, joint).on(end)
      axis.copy(Z).applyQuaternion(joint.turn).applyQuaternion(swingTo(from.at).invert())
      elbow = between(Math.atan2(axis.y * side, axis.x), elbow, k)
      hand.at.lerp(from.at, 1 - k)
      hand.turn.slerp(from.turn, 1 - k)
    }
    // The elbow turns with the arm. One that always goes to the same side jumps when the arm points there too.
    axis.set(Math.cos(elbow), Math.sin(elbow) * side, 0).applyQuaternion(swingTo(hand.at))
    const bend = bendLimb(joint.at, hand.at, axis, fore.position.x, end.position.x, goal)
    upper.quaternion.copy(limb.turn).invert().multiply(goal)
    fore.quaternion.setFromAxisAngle(Z, -bend)
    // The forearm takes on half of what the hand is turned more than in a move, or the wrist would be wrung.
    goal.multiply(fore.quaternion)
    lean.copy(goal).invert().multiply(hand.turn)
    const wrung = 2 * Math.atan2(lean.x, lean.w) + side * REST
    lean.setFromAxisAngle(X, ((THREE.MathUtils.euclideanModulo(wrung + Math.PI, Math.PI * 2) - Math.PI) * k) / 2)
    fore.quaternion.multiply(lean)
    end.quaternion.copy(goal.multiply(lean)).invert().multiply(hand.turn)
    for (let f = 0; f < 5; f++) {
      const curl = f === 0 ? THUMB : (f === 1 && fist.first) || fist.curl
      for (let j = 0; j < 3; j++) {
        const bent = between(curl[j], LOOSE[j] * (f ? 1 : 0.5), loose) * k
        fingers[f][j].quaternion.multiply(lean.setFromAxisAngle(Z, bent))
      }
    }
  }

  /** The thing is where the hand is that has it, also while that is still on its way. */
  private follow({ bones, side }: Limb, fist: Fist) {
    const { place } = this
    limb.on(bones[0], trunk).on(bones[1]).on(bones[2]).on(bones[3])
    place.turn.copy(limb.turn).multiply(handTurn(fist, by).invert())
    place.at.copy(inside(fist, side)).applyQuaternion(limb.turn).add(limb.at)
    place.at.sub(spot.fromArray(fist.at).applyQuaternion(place.turn))
  }
}
