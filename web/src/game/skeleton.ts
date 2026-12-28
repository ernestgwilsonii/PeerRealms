/** What crouching and holding something have in common: the bones of a body, and how to bend them after a clip has. */
import * as THREE from 'three/webgpu'

// Seen from the body, x is its left, y is up and z is ahead. A bone of an arm or a leg points along its own x, and its
// elbow or knee turns around z. A bone of the back does so too, and bends around z.
export const X = new THREE.Vector3(1, 0, 0)
export const Y = new THREE.Vector3(0, 1, 0)
export const Z = new THREE.Vector3(0, 0, 1)

const way = new THREE.Vector3()
const x = new THREE.Vector3()
const y = new THREE.Vector3()
const z = new THREE.Vector3()
const basis = new THREE.Matrix4()

/**
 * Bends an arm or a leg so that it reaches from the hip to the ankle. `axis` is the one that its knee turns around, so
 * that the knee goes on pointing the same way. Writes how the thigh is turned then, and returns how far the knee is
 * bent.
 */
export function bendLimb(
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
export class Place {
  at = new THREE.Vector3()
  turn = new THREE.Quaternion()

  copy({ at, turn }: Readonly<Place>) {
    this.at.copy(at)
    this.turn.copy(turn)
    return this
  }

  /** Goes on to a bone that hangs from the one here. */
  on(bone: THREE.Object3D, from: Place = this) {
    way.copy(bone.position).applyQuaternion(from.turn)
    this.at.addVectors(from.at, way)
    this.turn.multiplyQuaternions(from.turn, bone.quaternion)
    return this
  }
}
/** Where the first bone hangs. */
export const body: Readonly<Place> = new Place()

/** The bones that we turn, and how the clip has them. */
export class Kept {
  private all: { bone: THREE.Object3D; clip: THREE.Quaternion }[] = []
  private person: THREE.Object3D
  private changed = false

  constructor(person: THREE.Object3D) {
    this.person = person
  }

  bone(name: string) {
    const bone = this.person.getObjectByName(`Bip01${name}`)!
    this.all.push({ bone, clip: new THREE.Quaternion() })
    return bone
  }

  /** Whether this body has all of them. */
  get whole() {
    return this.all.every(({ bone }) => bone)
  }

  /** Call it before you turn them. */
  keep() {
    for (const { bone, clip } of this.all) clip.copy(bone.quaternion)
    this.changed = true
  }

  /**
   * Gives the clip its bones back, and says whether there was anything to give. It writes only what has changed since
   * its last step, so do this before each one.
   */
  undo() {
    if (!this.changed) return false
    this.changed = false
    for (const { bone, clip } of this.all) bone.quaternion.copy(clip)
    return true
  }
}
