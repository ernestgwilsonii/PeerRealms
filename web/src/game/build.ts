/** In-realm building: aim, place, rotate, remove. The host has the last word. */
import * as THREE from 'three/webgpu'
import { drop } from './drop.ts'
import type { Session } from './session.ts'
import type { Thing } from './types.ts'

export interface Piece {
  kind: string
  name: string
  icon: string
  size?: [number, number, number]
  material?: string
  /** Its position is its foot, not its centre. */
  base?: true
  /** It takes the colour that the player has chosen. */
  colored?: true
}
export const palette: Piece[] = [
  { kind: 'box', name: 'Block', icon: '🧱', size: [2, 2, 2], colored: true },
  { kind: 'box', name: 'Wall', icon: '🧱', size: [4, 3, 0.4], material: 'plaster', colored: true },
  { kind: 'box', name: 'Brick', icon: '🧱', size: [6, 4, 0.5], material: 'brick' },
  { kind: 'box', name: 'Concrete', icon: '⬜', size: [4, 0.5, 4], material: 'concrete' },
  { kind: 'box', name: 'Floor', icon: '⬜', size: [4, 0.3, 4], material: 'wood', colored: true },
  { kind: 'ramp', name: 'Ramp', icon: '📐', size: [3, 2, 4], colored: true },
  { kind: 'cylinder', name: 'Pillar', icon: '🏛️', size: [1, 4, 1], material: 'stone', colored: true },
  { kind: 'box', name: 'Glass', icon: '🪟', size: [3, 3, 0.2], material: 'glass', colored: true },
  { kind: 'box', name: 'Glow', icon: '💡', size: [1, 1, 1], material: 'glow', colored: true },
  { kind: 'car', name: 'Car', icon: '🚗', size: [2, 1.2, 4.4], base: true, colored: true },
  { kind: 'crate', name: 'Crate', icon: '📦', size: [1, 1, 1] },
  { kind: 'ball', name: 'Ball', icon: '⚽', size: [1.2, 1.2, 1.2], colored: true },
  { kind: 'tree', name: 'Tree', icon: '🌳', size: [3, 6, 3], base: true },
  { kind: 'rock', name: 'Rock', icon: '🪨', size: [2, 1.6, 2] },
  { kind: 'lamp', name: 'Lamp', icon: '🏮', size: [0.3, 3.5, 0.3], base: true },
  { kind: 'orb', name: 'Orb', icon: '✨', size: [0.6, 0.6, 0.6] },
  { kind: 'bounce', name: 'Bounce', icon: '🌀', size: [2.4, 0.3, 2.4] },
  { kind: 'sign', name: 'Sign', icon: '🪧', size: [3, 1.2, 0.15] },
  { kind: 'peergate', name: 'PeerGate', icon: '🚪', size: [3, 4, 0.4], base: true },
]

/** To choose by name, for pieces that can have any colour. With a mouse there is a field for all the others. */
export const colors = {
  Sand: '#d9d4c8',
  White: '#f5f5f2',
  Grey: '#8b9099',
  Black: '#24262c',
  Red: '#c9433d',
  Orange: '#e28a35',
  Yellow: '#e8ca4c',
  Green: '#5b9f56',
  Blue: '#3f80c6',
  Purple: '#8558c2',
  Pink: '#e28cb2',
  Brown: '#8a5f3d',
}

export class Builder {
  on = false
  piece = palette[0]
  color = colors.Sand
  turn = 0
  private ghost: THREE.Mesh
  private at = new THREE.Vector3()
  private valid = false
  /** Asks the player for text or an address when a piece needs one. */
  ask: (kind: string) => Promise<{ text?: string; to?: string } | undefined> = async () => ({})

  constructor() {
    const m = new THREE.MeshBasicNodeMaterial({
      color: 0x66ffcc,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      fog: false,
    })
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m)
    this.ghost.renderOrder = 9
  }

  update(s: Session, camera: THREE.Camera) {
    if (!this.on) {
      if (this.ghost.parent) drop(this.ghost)
      return
    }
    if (this.ghost.parent !== s.scene) s.scene.add(this.ghost)
    const o = camera.position,
      d = camera.getWorldDirection(new THREE.Vector3())
    const hit = s.client.ray(o.x, o.y, o.z, d.x, d.y, d.z, 40)
    this.valid = hit.length > 0
    this.ghost.visible = this.valid
    if (!this.valid) return
    const [w, h, l] = this.piece.size!
    const sideways = this.turn % 180 !== 0
    const [ex, ez] = sideways ? [l, w] : [w, l]
    // Rest the piece against the surface you point at, on a half-metre grid.
    const snap = (v: number) => Math.round(v * 2) / 2
    this.at.copy(o).addScaledVector(d, hit[0])
    const [nx, ny, nz] = [hit[1], hit[2], hit[3]]
    const flat = ny > 0.6
    this.at.x = snap(this.at.x + (flat ? 0 : (nx * ex) / 2))
    this.at.z = snap(this.at.z + (flat ? 0 : (nz * ez) / 2))
    const lift = this.piece.kind === 'orb' ? 0.7 : 0 // orbs float above the ground
    this.at.y = flat ? this.at.y + h / 2 + lift : ny < -0.6 ? this.at.y - h / 2 : snap(this.at.y - h / 2) + h / 2
    this.ghost.position.copy(this.at)
    this.ghost.scale.set(w, h, l)
    this.ghost.rotation.y = this.turn * (Math.PI / 180)
  }

  async place(s: Session) {
    if (!this.on || !this.valid) return
    const p = this.piece
    const pos = this.at.clone()
    const extra = p.kind === 'sign' || p.kind === 'peergate' ? await this.ask(p.kind) : {}
    if (!extra) return
    const round = (v: number) => Math.round(v * 100) / 100
    const obj: Partial<Thing> = {
      kind: p.kind,
      pos: [round(pos.x), round(p.base ? pos.y - p.size![1] / 2 : pos.y), round(pos.z)],
      rot: [0, this.turn, 0],
      size: p.size,
      ...(p.material ? { material: p.material } : {}),
      ...(p.colored ? { color: this.color } : {}),
      ...extra,
    }
    s.send({ t: 'place', obj })
  }

  remove(s: Session, camera: THREE.Camera) {
    if (!this.on) return
    const hit = s.objects.pick(camera.position, camera.getWorldDirection(new THREE.Vector3()), 40)
    if (hit?.id) s.send({ t: 'remove', id: hit.id })
  }
}
