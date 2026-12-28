/** Crouching: bends a body that a clip has just posed, and leaves its feet where the clip put them. */
import * as THREE from 'three/webgpu'
import { bendLimb, body, Kept, Place, X, Y, Z } from './skeleton.ts'

/** Lengths are in centimetres, as in the files, and angles in radians. */
const still = {
  /** How high the hips are, and the head where it sits on the neck. How far the trunk leans follows from that. */
  hips: 41,
  head: 90,
  /** How far the hips go back, so that the weight stays over the feet. */
  back: 20,
  /** How much less the pelvis leans than the trunk. */
  tuck: 0.4,
  /** How far the back bends in each of two places, and how far the neck bends up again. */
  curl: 0.12,
  neck: 0.35,
  /** The arms: how far they are ahead, out and turned in, how far the elbows bend and the hands turn. */
  ahead: 0.2,
  out: 0.08,
  inwards: 0.4,
  elbows: 1,
  hands: 0.4,
  /** How much of the way there the arms go. The rest is what the clip does with them. */
  calm: 0.8,
}
const moving: typeof still = {
  hips: 54,
  head: 90,
  back: 14,
  tuck: 0.4,
  curl: 0.12,
  neck: 0.45,
  ahead: -0.35,
  out: 0.25,
  inwards: 0.5,
  elbows: 1.6,
  hands: 0.4,
  calm: 0.65,
}
const between = { ...still }
const parts = Object.keys(still) as (keyof typeof still)[]
/** The pose for somebody who has got this far from standing (0) to walking (1). Hardly ever in between. */
function poseAt(go: number) {
  if (go === 0) return still
  if (go === 1) return moving
  for (const p of parts) between[p] = THREE.MathUtils.lerp(still[p], moving[p], go)
  return between
}

/** An arm that hangs straight down. */
const DOWN = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(Y.clone().negate(), Z.clone().negate(), X),
)

const turn = new THREE.Quaternion()
const goal = new THREE.Quaternion()
const trunk = new Place()
const limb = new Place()

interface Limb {
  /** From the trunk outwards. */
  bones: THREE.Object3D[]
  /** 1 on the left, -1 on the right */
  side: number
  /** Where the clip has the ankle and how it turns the foot, or how it turns the upper arm. */
  clip: Place
  /** What the clip turns the knee around. */
  axis: THREE.Vector3
}

export class Crouch {
  private kept: Kept
  private spine: THREE.Object3D[]
  private legs: Limb[]
  private arms: Limb[]
  /** Whether this body has all the bones. If not, it stays upright. */
  private whole: boolean
  private hipsAt = new THREE.Vector3()
  private look = new THREE.Quaternion()

  constructor(person: THREE.Object3D) {
    const kept = new Kept(person)
    this.kept = kept
    const limb = (s: string, ...names: string[]): Limb => ({
      bones: names.map(n => kept.bone(`_${s}_${n}`)),
      side: s === 'L' ? 1 : -1,
      clip: new Place(),
      axis: new THREE.Vector3(),
    })
    this.spine = ['', '_Pelvis', '_Spine', '_Spine1', '_Spine2', '_Neck', '_Head'].map(n => kept.bone(n))
    this.legs = ['L', 'R'].map(s => limb(s, 'Thigh', 'Calf', 'Foot'))
    this.arms = ['L', 'R'].map(s => limb(s, 'Clavicle', 'UpperArm', 'Forearm', 'Hand'))
    this.whole = kept.whole
  }

  /** Gives the clip its bones back. Do this before each of its steps. */
  undo() {
    if (this.kept.undo()) this.spine[0].position.copy(this.hipsAt)
  }

  /**
   * `k` is how far down somebody is, from 0 to 1, and `go` how much of that is walking. `busy` is how much the clip needs
   * the arms for itself, because somebody waves, for example.
   */
  bend(k: number, go: number, busy = 0) {
    if (!this.whole) return
    const [hips, pelvis, low, mid, high, neck, head] = this.spine
    const now = poseAt(go)
    this.kept.keep()
    this.hipsAt.copy(hips.position)

    // What the clip does with the feet, the knees, the arms and the head.
    trunk.on(hips, body).on(pelvis).on(low)
    for (const { bones, clip, axis } of this.legs) {
      limb.on(bones[0], trunk)
      axis.copy(Z).applyQuaternion(limb.turn)
      clip.on(bones[1], limb).on(bones[2])
    }
    trunk.on(mid).on(high).on(neck)
    for (const { bones, clip } of this.arms) clip.on(bones[0], trunk).on(bones[1])
    this.look.copy(trunk.on(head).turn)
    const height = THREE.MathUtils.lerp(trunk.at.y, now.head, k)

    // Bend the back, then lean it as far as the head has to come down, and hang the hips below that.
    pelvis.quaternion.multiply(turn.setFromAxisAngle(Z, -now.tuck * k))
    low.quaternion.premultiply(turn.setFromAxisAngle(Z, now.tuck * k))
    mid.quaternion.multiply(turn.setFromAxisAngle(Z, now.curl * k))
    high.quaternion.multiply(turn)
    neck.quaternion.multiply(turn.setFromAxisAngle(Z, -now.neck * k))
    trunk.on(hips, body).on(pelvis).on(low).on(mid).on(high).on(neck).on(head)
    const up = trunk.at.y - hips.position.y
    const ahead = trunk.at.z - hips.position.z
    const upright = Math.min(1, (now.head - now.hips) / Math.hypot(up, ahead))
    const lean = k * (Math.acos(upright) - Math.atan2(ahead, up))
    hips.quaternion.premultiply(turn.setFromAxisAngle(X, lean))
    hips.position.y = height - up * Math.cos(lean) + ahead * Math.sin(lean)
    hips.position.z -= now.back * k

    trunk.on(hips, body).on(pelvis).on(low)
    for (const { bones, clip, axis } of this.legs) {
      const bend = bendLimb(limb.on(bones[0], trunk).at, clip.at, axis, bones[1].position.x, bones[2].position.x, goal)
      bones[0].quaternion.copy(trunk.turn).invert().multiply(goal)
      bones[1].quaternion.setFromAxisAngle(Z, -bend)
      bones[2].quaternion.copy(goal.multiply(bones[1].quaternion)).invert().multiply(clip.turn)
    }
    trunk.on(mid).on(high).on(neck)
    const ours = k * (1 - busy)
    for (const { bones, clip, side } of this.arms) {
      // The arms hang from the neck here, but the shoulders stay with the chest.
      bones[0].quaternion.premultiply(turn.setFromAxisAngle(Z, now.neck * k))
      goal.setFromAxisAngle(Y, -side * now.inwards)
      goal.multiply(turn.setFromAxisAngle(Z, side * now.out))
      goal.multiply(turn.setFromAxisAngle(X, -now.ahead)).multiply(DOWN)
      clip.turn.slerp(goal, now.calm * ours)
      bones[1].quaternion.copy(limb.on(bones[0], trunk).turn).invert().multiply(clip.turn)
      bones[2].quaternion.slerp(turn.setFromAxisAngle(Z, -now.elbows), now.calm * ours)
      bones[3].quaternion.premultiply(turn.setFromAxisAngle(X, side * now.hands * ours))
    }
    head.quaternion.copy(trunk.turn).invert().multiply(this.look)
  }
}
