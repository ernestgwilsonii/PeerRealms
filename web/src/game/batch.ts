/** Every copy of one shape in one material, drawn with a single call. */
import * as THREE from 'three/webgpu'
import { drop } from './drop.ts'
import { SHADOW_REACH, shadowOfFirst } from './shadows.ts'

export interface Item {
  id: string
  matrix: THREE.Matrix4
  color: THREE.Color
  hidden?: boolean
}

const nowhere = new THREE.Matrix4().makeScale(0, 0, 0)

/** So few things are always drawn. */
const FEW = 24
/** After so many metres it looks again at which are near. */
const LOOK_AGAIN = 10

/**
 * Room for so many copies, and for some more to come. three.js writes the size into the shader, and to make another
 * shader takes long enough to see, so there are few sizes, and people can build a while before they need the next one.
 */
export const roomFor = (copies: number) => 2 ** Math.ceil(Math.log2(Math.max(64, copies * 1.3)))

export class Batch {
  items: Item[] = []
  /** Which item each drawn copy is. */
  shown: Item[] = []
  mesh?: THREE.InstancedMesh
  /** Something changed: hand the copies to the graphics card again. */
  dirty = true
  private parent: THREE.Group
  private geometry: THREE.BufferGeometry
  private material: THREE.Material
  private shadow: boolean
  /** Small things further off than this are not drawn. */
  private reach: number
  /** How many copies each thing has of this shape. */
  private each: number
  private seen = new THREE.Vector3(1e9, 0, 0)
  /** How many of the shown ones are near enough for their shadow to be seen. */
  private near = 0

  constructor(
    parent: THREE.Group,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    shadow: boolean,
    reach = Infinity,
    each = 1,
  ) {
    this.reach = reach
    this.each = each
    this.parent = parent
    this.geometry = geometry
    this.material = material
    this.shadow = shadow
  }

  add(item: Item) {
    this.items.push(item)
    this.dirty = true
  }

  remove(item: Item) {
    this.items.splice(this.items.indexOf(item), 1)
    this.dirty = true
  }

  sync(eye: THREE.Vector3) {
    const many = this.reach < Infinity && this.items.length > FEW * this.each
    if (many && this.seen.distanceTo(eye) > LOOK_AGAIN) this.dirty = true
    if (!this.dirty) return
    this.dirty = false
    this.seen.copy(eye)
    this.shown = this.items
    this.near = this.items.length
    if (many) {
      const away = ({ matrix: { elements: e } }: Item) => Math.hypot(e[12] - eye.x, e[14] - eye.z)
      this.shown = this.items.filter(it => away(it) < this.reach + LOOK_AGAIN).sort((a, b) => away(a) - away(b))
      this.near = this.shown.filter(it => away(it) < SHADOW_REACH + LOOK_AGAIN).length
    }
    const n = this.shown.length
    // Room for all, also for those that are too far away, so that it is ready when you come near.
    if (!this.mesh || this.mesh.instanceMatrix.count < this.items.length) {
      this.drop()
      if (!this.items.length) return
      this.mesh = new THREE.InstancedMesh(this.geometry, this.material, roomFor(this.items.length))
      this.mesh.castShadow = this.shadow
      shadowOfFirst(this.mesh, () => this.near)
      this.mesh.receiveShadow = true
      this.mesh.setColorAt(0, new THREE.Color())
      this.parent.add(this.mesh)
    }
    this.mesh.count = n
    this.mesh.visible = n > 0
    this.shown.forEach((it, i) => {
      this.mesh!.setMatrixAt(i, it.hidden ? nowhere : it.matrix)
      this.mesh!.setColorAt(i, it.color)
    })
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.instanceColor!.needsUpdate = true
    this.mesh.computeBoundingSphere()
  }

  drop() {
    if (!this.mesh) return
    drop(this.mesh)
    this.mesh = undefined
  }
}
