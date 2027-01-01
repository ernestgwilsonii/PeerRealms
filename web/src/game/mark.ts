/** Shows on the ground where somebody goes who has tapped a place, or where their car turns off. */
import * as THREE from 'three/webgpu'
import type { Guide } from '../input/guide.ts'
import type { Session } from './session.ts'

/** So far above the ground, in metres, or the two would flicker through each other. */
const ABOVE = 0.06
/** From its tail to its tip, the arrow at a crossing is so long. */
const LONG = 5

export class Mark {
  private ring?: THREE.Mesh
  private arrow?: THREE.Mesh

  /** For each picture, `t` in seconds. `wide` is the radius of the ring, in metres: a car needs more room than feet. */
  show(
    { scene, client }: Pick<Session, 'scene' | 'client'>,
    { goal, turning }: Pick<Guide, 'goal' | 'turning'>,
    wide: number,
    t: number,
  ) {
    const beats = 1 + 0.08 * Math.sin(t * 5)
    // Nobody can be on their way to the sky, only towards it.
    if (goal && !goal.far) {
      this.ring ??= lying(new THREE.RingGeometry(0.72, 1, 48))
      put(this.ring, scene, goal.x, goal.y, goal.z)
      this.ring.scale.setScalar(wide * beats)
    } else this.ring?.removeFromParent()
    if (!turning) return void this.arrow?.removeFromParent()
    const { middle, way, side } = turning
    this.arrow ??= lying(new THREE.ShapeGeometry(pointer()))
    put(this.arrow, scene, middle.x, client.height_at(middle.x, middle.z), middle.z)
    // As it lies there it points to -Z, and it turns to the left.
    this.arrow.rotation.y = Math.atan2(side * way.z, -side * way.x)
    this.arrow.scale.setScalar(LONG * beats)
  }
}

function put(mark: THREE.Mesh, scene: THREE.Scene, x: number, y: number, z: number) {
  if (mark.parent !== scene) scene.add(mark)
  mark.position.set(x, y + ABOVE, z)
}

/** An arrow of length 1 that points up, with its middle at 0, 0. */
function pointer() {
  const half = [
    [0, 0.5],
    [0.36, 0.08],
    [0.13, 0.08],
    [0.13, -0.5],
  ]
  const all = [
    ...half,
    ...half
      .slice(1)
      .reverse()
      .map(([x, y]) => [-x, y]),
  ]
  return new THREE.Shape(all.map(([x, y]) => new THREE.Vector2(x, y)))
}

/** It is always the same yellow, also at night and in the fog, and nothing in the realm looks like that. */
function lying(shape: THREE.BufferGeometry) {
  const look = new THREE.MeshBasicNodeMaterial({
    color: 0xffd23f,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    fog: false,
  })
  const mark = new THREE.Mesh(shape.rotateX(-Math.PI / 2), look)
  mark.renderOrder = 9
  return mark
}
