/** Ducking: bends a body that a clip has just posed, and leaves its feet where the clip put them. */
import * as THREE from 'three/webgpu'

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

// Seen from the body, x is its left, y is up and z is ahead. A bone of an arm or a leg points along its own x, and its
// elbow or knee turns around z. A bone of the back does so too, and bends around z.
const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)
/** An arm that hangs straight down. */
const DOWN = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(Y.clone().negate(), Z.clone().negate(), X),
)

const way = new THREE.Vector3()
const x = new THREE.Vector3()
const y = new THREE.Vector3()
const z = new THREE.Vector3()
const basis = new THREE.Matrix4()
const turn = new THREE.Quaternion()
const goal = new THREE.Quaternion()

/**
 * Bends a leg so that it reaches from the hip to the ankle. `axis` is the one that its knee turns around, so that the
 * knee goes on pointing the same way. Writes how the thigh is turned then, and returns how far the knee is bent.
 */
export function bendLeg(
  hip: THREE.Vector3,
  ankle: THREE.Vector3,
  axis: THREE.Vector3,
  thigh: number,
  calf: number,
  out: THREE.Quaternion,
) {
  way.subVectors(ankle, hip)
  const far = THREE.MathUtils.clamp(way.length(), Math.abs(thigh - calf) + 0.01, thigh + calf - 1e-4)
  way.normalize()
  z.copy(axis).addScaledVector(way, -axis.dot(way)).normalize()
  y.crossVectors(z, way)
  const cos = (thigh * thigh + far * far - calf * calf) / (2 * thigh * far)
  x.copy(way)
    .multiplyScalar(cos)
    .addScaledVector(y, Math.sqrt(1 - cos * cos))
  y.crossVectors(z, x)
  out.setFromRotationMatrix(basis.makeBasis(x, y, z))
  return Math.PI - Math.acos((thigh * thigh + calf * calf - far * far) / (2 * thigh * calf))
}

/** Where a bone is and how it is turned, seen from the body. */
class Place {
  at = new THREE.Vector3()
  turn = new THREE.Quaternion()

  /** Goes on to a bone that hangs from the one here. */
  on(bone: THREE.Object3D, from: Place = this) {
    way.copy(bone.position).applyQuaternion(from.turn)
    this.at.addVectors(from.at, way)
    this.turn.multiplyQuaternions(from.turn, bone.quaternion)
    return this
  }
}
const body = new Place()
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
  /** Every bone that ducking turns, and how the clip has it. */
  private turned: { bone: THREE.Object3D; clip: THREE.Quaternion }[] = []
  private spine: THREE.Object3D[]
  private legs: Limb[]
  private arms: Limb[]
  /** Whether this body has all the bones. If not, it stays upright. */
  private whole: boolean
  private bent = false
  private hipsAt = new THREE.Vector3()
  private look = new THREE.Quaternion()

  constructor(person: THREE.Object3D) {
    const find = (name: string) => {
      const bone = person.getObjectByName(`Bip01${name}`)!
      this.turned.push({ bone, clip: new THREE.Quaternion() })
      return bone
    }
    const limb = (s: string, ...names: string[]): Limb => ({
      bones: names.map(n => find(`_${s}_${n}`)),
      side: s === 'L' ? 1 : -1,
      clip: new Place(),
      axis: new THREE.Vector3(),
    })
    this.spine = ['', '_Pelvis', '_Spine', '_Spine1', '_Spine2', '_Neck', '_Head'].map(find)
    this.legs = ['L', 'R'].map(s => limb(s, 'Thigh', 'Calf', 'Foot'))
    this.arms = ['L', 'R'].map(s => limb(s, 'Clavicle', 'UpperArm', 'Forearm', 'Hand'))
    this.whole = this.turned.every(t => t.bone)
  }

  /** Gives the clip its bones back. It writes only what has changed since its last step, so do this before each one. */
  undo() {
    if (!this.bent) return
    this.bent = false
    for (const { bone, clip } of this.turned) bone.quaternion.copy(clip)
    this.spine[0].position.copy(this.hipsAt)
  }

  /** `k` is how far down somebody is, from 0 to 1, and `go` how much of that is walking. */
  bend(k: number, go: number) {
    if (!this.whole) return
    const [hips, pelvis, low, mid, high, neck, head] = this.spine
    const now = poseAt(go)
    for (const { bone, clip } of this.turned) clip.copy(bone.quaternion)
    this.hipsAt.copy(hips.position)
    this.bent = true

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
      const bend = bendLeg(limb.on(bones[0], trunk).at, clip.at, axis, bones[1].position.x, bones[2].position.x, goal)
      bones[0].quaternion.copy(trunk.turn).invert().multiply(goal)
      bones[1].quaternion.setFromAxisAngle(Z, -bend)
      bones[2].quaternion.copy(goal.multiply(bones[1].quaternion)).invert().multiply(clip.turn)
    }
    trunk.on(mid).on(high).on(neck)
    for (const { bones, clip, side } of this.arms) {
      // The arms hang from the neck here, but the shoulders stay with the chest.
      bones[0].quaternion.premultiply(turn.setFromAxisAngle(Z, now.neck * k))
      goal.setFromAxisAngle(Y, -side * now.inwards)
      goal.multiply(turn.setFromAxisAngle(Z, side * now.out))
      goal.multiply(turn.setFromAxisAngle(X, -now.ahead)).multiply(DOWN)
      clip.turn.slerp(goal, now.calm * k)
      bones[1].quaternion.copy(limb.on(bones[0], trunk).turn).invert().multiply(clip.turn)
      bones[2].quaternion.slerp(turn.setFromAxisAngle(Z, -now.elbows), now.calm * k)
      bones[3].quaternion.premultiply(turn.setFromAxisAngle(X, side * now.hands * k))
    }
    head.quaternion.copy(trunk.turn).invert().multiply(this.look)
  }
}
