/** A PeerGate: a ring with moving light in it, which shows whether anyone answers on the other side. */
import { atan, color, mix, mx_noise_float, sin, time, uniform, uv, vec3 } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { erase } from './drop.ts'
import { label } from './label.ts'
import { defaults } from './materials.ts'
import type { Thing } from './types.ts'

const D = Math.PI / 180

export class PeerGate {
  group = new THREE.Group()
  thing: Thing
  state: 'idle' | 'checking' | 'open' | 'closed' = 'idle'
  title: string
  color: string
  private wide: number
  private tall: number
  private energy = uniform(0.45)
  private sign?: THREE.Sprite

  constructor(t: Thing) {
    this.thing = t
    const [w, h] = t.size?.[0] ? t.size : [3, 4]
    this.wide = w
    this.tall = h
    this.title = t.text || 'PeerGate'
    this.color = t.color || defaults.peergate
    const hue = uniform(new THREE.Color(this.color))
    const frame = new THREE.MeshStandardNodeMaterial({ color: 0x23202e, roughness: 0.35, metalness: 0.7 })
    frame.emissiveNode = hue.mul(this.energy).mul(0.7)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 14, 56), frame)
    ring.scale.set(w, h, 2.6)
    ring.castShadow = true
    const p = uv().sub(0.5).mul(2)
    const r = p.length()
    const swirl = atan(p.y, p.x).add(r.mul(5)).sub(time.mul(1.3))
    const n = mx_noise_float(vec3(sin(swirl).mul(r.mul(2)), r.mul(3).sub(time.mul(0.9)), time.mul(0.3)))
      .mul(0.5)
      .add(0.5)
    const disc = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false })
    disc.colorNode = mix(hue.mul(0.35), mix(hue as any, color(0xffffff), 0.45).mul(1.7), n.pow(2)).mul(
      this.energy.add(0.4),
    )
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.5, 48), disc)
    face.scale.set(w * 0.97, h * 0.97, 1)
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.55, w * 0.62, 0.16, 32),
      new THREE.MeshStandardNodeMaterial({ color: 0x4a4658, roughness: 0.8 }),
    )
    base.position.y = -h / 2 + 0.05
    base.receiveShadow = true
    this.group.add(ring, face, base)
    this.group.position.set(t.pos[0], t.pos[1] + h / 2, t.pos[2])
    this.group.rotation.set((t.rot?.[0] ?? 0) * D, (t.rot?.[1] ?? 0) * D, (t.rot?.[2] ?? 0) * D, 'YXZ')
    this.set('idle')
  }

  set(state: PeerGate['state']) {
    this.state = state
    this.energy.value = { idle: 0.8, checking: 0.95, open: 1.5, closed: 0.05 }[state]
    if (this.sign) erase(this.sign)
    const note = { idle: '', checking: ' · connecting…', open: '', closed: ' · offline' }[state]
    this.sign = label(this.title + note, { size: 0.5, bg: '#1a1730' })
    this.sign.position.y = this.tall / 2 + 0.6
    this.group.add(this.sign)
  }

  /** Did a move from a to b pass through the disc? */
  crossed(a: THREE.Vector3, b: THREE.Vector3) {
    const la = this.group.worldToLocal(a.clone()),
      lb = this.group.worldToLocal(b.clone())
    const inside = Math.abs(lb.x) < this.wide * 0.5 && Math.abs(lb.y) < this.tall * 0.6
    return inside && (Math.sign(la.z) !== Math.sign(lb.z) || Math.abs(lb.z) < 0.25)
  }
}
