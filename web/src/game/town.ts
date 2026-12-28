/** What makes a city move: traffic lights, people on the pavements, and the map in the corner. */

import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { attribute, color, mix, step, uniform } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { stand_height } from '../../core/peerrealms_core.js'
import { AMBER, type CityPlan, CYCLE, GO, KERB, lightShift, pitchOf, spanOf, streetAt } from '../shared/city-plan.ts'
import { Avatar, crowd } from './avatars.ts'
import type { Car } from './cars.ts'
import type { Quality } from './quality.ts'
import type { City, RealmFile, Thing } from './types.ts'

const roll = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** Where walker `n` is. It follows from the shared clock, so everyone sees the same people. */
export function walkerAt(c: CityPlan, n: number, t: number, out: THREE.Vector3) {
  const r = (k: number) => roll(n + 1, k)
  const bx = Math.floor(r(1) * c.blocks),
    bz = Math.floor(r(2) * c.blocks)
  const h = c.block / 2 - 2.1 - r(3) * 1.5,
    pace = (1.25 + r(4) * 0.4) * (r(5) < 0.5 ? -1 : 1)
  const round = THREE.MathUtils.euclideanModulo(r(6) * 8 * h + pace * t, 8 * h),
    side = Math.floor(round / (2 * h)),
    a = round - side * 2 * h - h
  const [x, z] = [
    [a, -h],
    [h, a],
    [-a, h],
    [-h, -a],
  ][side % 4]
  const middle = pitchOf(c) / 2
  return out.set(streetAt(c, bx) + middle + x, KERB + stand_height(), streetAt(c, bz) + middle + z)
}

interface Walker {
  who: Avatar
  n: number
  /** How far they have stepped aside for a car or for you. */
  away: THREE.Vector3
}

export class Town {
  group = new THREE.Group()
  private city: City
  private clock = uniform(0)
  walkers: Walker[] = []
  private most: number
  private plan: HTMLCanvasElement
  private map: HTMLCanvasElement

  constructor(realm: RealmFile, things: Thing[], q: Quality, night: number) {
    this.city = realm.city!
    this.most = Math.min(this.city.people, { low: 5, medium: 9, high: 24 }[q.name])
    this.group.add(this.signals(night))
    this.plan = this.draw(things)
    this.map = document.getElementById('map') as HTMLCanvasElement
  }

  private signals(night: number) {
    const parts: THREE.BufferGeometry[] = []
    const add = (g: THREE.BufferGeometry, lamp: number) => {
      const n = g.toNonIndexed()
      n.deleteAttribute('uv')
      n.setAttribute(
        'lamp',
        new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count).fill(lamp), 1),
      )
      parts.push(n)
    }
    const head = (x: number, y: number) => {
      add(new THREE.BoxGeometry(0.34, 1.0, 0.24).translate(x, y, 0), 0)
      const lamp = (dy: number, n: number) => add(new THREE.CircleGeometry(0.115, 14).translate(x, y + dy, 0.125), n)
      lamp(0.31, 1)
      lamp(0, 2)
      lamp(-0.31, 3)
    }
    // Stands at the right-hand kerb; the driver looks at its +Z side.
    add(new THREE.CylinderGeometry(0.07, 0.1, 5.6, 8).translate(0, 2.8, 0), 0)
    add(new THREE.CylinderGeometry(0.045, 0.06, 4.4, 6).rotateZ(Math.PI / 2).translate(-2.2, 5.4, 0), 0)
    head(0.28, 2.9)
    head(-4.1, 4.95)
    const g = mergeGeometries(parts)
    const { blocks, road } = this.city
    const spots: { m: THREE.Matrix4; shift: number }[] = []
    const way = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]
    for (let i = 0; i <= blocks; i++)
      for (let j = 0; j <= blocks; j++)
        for (let d = 0; d < 4; d++) {
          const [fx, fz] = way[d],
            from = [i - fx, j - fz]
          if (from.some(v => v < 0 || v > blocks)) continue
          const [rx, rz] = way[(d + 1) % 4],
            a = road / 2 + 0.55
          const m = new THREE.Matrix4().makeRotationY((-d * Math.PI) / 2)
          m.setPosition(streetAt(this.city, i) - fx * a + rx * a, KERB, streetAt(this.city, j) - fz * a + rz * a)
          spots.push({ m, shift: lightShift(i, j, d) })
        }
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.3 })
    const lamp = attribute('lamp', 'float') as any,
      t = this.clock.add(attribute('shift', 'float') as any).mod(CYCLE)
    const green = step(t, GO),
      amber = step(GO, t).mul(step(t, GO + AMBER)),
      red = step(GO + AMBER, t)
    const is = (n: number) => step(lamp.sub(n).abs(), 0.1)
    const on = is(1).mul(red).add(is(2).mul(amber)).add(is(3).mul(green))
    const hue: any = mix(mix(color(0xff2a18), color(0xffb020), step(1.5, lamp)), color(0x25ff8a), step(2.5, lamp))
    mat.colorNode = mix(color(0x23272c), hue.mul(0.12), step(0.5, lamp))
    mat.emissiveNode = hue
      .mul(on)
      .mul(step(0.5, lamp))
      .mul(2.6 + night * 1.5)
    const mesh = new THREE.InstancedMesh(g, mat, spots.length)
    g.setAttribute('shift', new THREE.InstancedBufferAttribute(new Float32Array(spots.map(s => s.shift)), 1))
    spots.forEach((s, i) => {
      mesh.setMatrixAt(i, s.m)
    })
    mesh.castShadow = true
    mesh.frustumCulled = false
    return mesh
  }

  private looked = -1
  private near: { n: number; d: number }[] = []
  private at = new THREE.Vector3()
  private off = new THREE.Vector3()
  update(dt: number, now: number, me: THREE.Vector3, eye: THREE.Vector3, yaw: number, cars: Iterable<Car>, q: Quality) {
    this.clock.value = now % (CYCLE * 100)
    // The nearest ones are real characters; the rest are out of sight anyway.
    if (Math.abs(now - this.looked) > 0.3) {
      this.looked = now
      const near: { n: number; d: number }[] = []
      const held = new Set(this.walkers.map(w => w.n))
      for (let n = 0; n < this.city.people; n++) {
        const d = walkerAt(this.city, n, now, this.at).distanceTo(me)
        if (d < 110) near.push({ n, d: d - (held.has(n) ? 8 : 0) })
      }
      near.sort((a, b) => a.d - b.d).splice(this.most)
      this.near = near
      const wanted = new Set(near.map(x => x.n))
      for (const w of this.walkers) if (!wanted.has(w.n)) w.who.dispose()
      this.walkers = this.walkers.filter(w => wanted.has(w.n))
    }
    // One newcomer per frame, so nobody notices the work.
    const fresh = this.near.find(x => !this.walkers.some(w => w.n === x.n))
    if (fresh) {
      const who = new Avatar({ id: 0, name: '', color: '#fff', score: 0, look: crowd(fresh.n), holds: 'nothing' })
      this.walkers.push({ who, n: fresh.n, away: new THREE.Vector3() })
      this.group.add(who.group)
    }
    const close = [...cars].filter(c => c.group.position.distanceToSquared(me) < 14400)
    this.walkers.forEach(({ who, n, away }, i) => {
      walkerAt(this.city, n, now, this.at)
      away.multiplyScalar(Math.exp(-dt * 0.9))
      let jump = false
      // Out of the way of a car on the pavement, or of you.
      for (const c of close) {
        const o = this.off.copy(this.at).add(away).sub(c.group.position)
        o.y = 0
        const d = o.length()
        if (d > 0.01 && d < 3.4 + Math.abs(c.speed) * 0.16) {
          away.addScaledVector(o.normalize(), dt * (3 + Math.abs(c.speed)))
          jump = Math.abs(c.speed) > 5
        }
      }
      const o = this.off.copy(this.at).add(away).sub(me)
      o.y = 0
      const d = o.length()
      if (d > 0.01 && d < 0.8) away.addScaledVector(o.normalize(), dt * 4)
      away.clampLength(0, 5)
      this.at.add(away)
      who.showTag(false)
      who.update(dt, this.at.x, this.at.y, this.at.z, 0, jump ? 3 : 1, eye, i < q.avatarShadows / 2)
    })
    this.drawMap(now, me, yaw, close)
  }

  // ---- the map

  private draw(things: Thing[]) {
    const c = document.createElement('canvas'),
      span = spanOf(this.city),
      g = c.getContext('2d')!
    c.width = c.height = 1024
    const k = 1024 / span
    g.setTransform(k, 0, 0, k, 512, 512)
    g.fillStyle = '#59606e'
    g.fillRect(-span / 2, -span / 2, span, span)
    for (const t of things) {
      const [w, , d] = t.size ?? [0, 0, 0]
      if (t.kind === 'building') g.fillStyle = '#1e2432'
      else if (t.material === 'lawn') g.fillStyle = '#3f6b3a'
      else if (t.kind === 'box' && w > 30) g.fillStyle = '#343b4a'
      else continue
      g.fillRect(t.pos[0] - w / 2, t.pos[2] - d / 2, w, d)
    }
    return c
  }

  private drawn = 0
  private drawMap(now: number, me: THREE.Vector3, yaw: number, cars: Car[]) {
    if (now - this.drawn < 0.1 && now >= this.drawn) return
    this.drawn = now
    const g = this.map.getContext('2d')!,
      size = this.map.width,
      k = size / 190,
      span = spanOf(this.city)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#23301f'
    g.fillRect(0, 0, size, size)
    // Up is the way you look.
    g.translate(size / 2, size / 2)
    g.rotate(yaw)
    g.scale(k, k)
    g.translate(-me.x, -me.z)
    g.drawImage(this.plan, -span / 2, -span / 2, span, span)
    for (const c of cars) {
      const p = c.group.position
      g.fillStyle = '#' + c.paint.getHexString()
      g.save()
      g.translate(p.x, p.z)
      g.rotate(-c.heading())
      g.fillRect(-1.3, -2.6, 2.6, 5.2)
      g.restore()
    }
    for (const m of this.marks) {
      // PeerGates stay on the rim when they are further off.
      const dx = m.x - me.x,
        dz = m.z - me.z,
        d = Math.hypot(dx, dz),
        in_ = Math.min(1, 86 / Math.max(d, 1))
      g.fillStyle = m.color
      g.beginPath()
      g.arc(me.x + dx * in_, me.z + dz * in_, m.r, 0, 7)
      g.fill()
      g.lineWidth = 1
      g.strokeStyle = '#fff'
      g.stroke()
    }
    g.setTransform(1, 0, 0, 1, size / 2, size / 2)
    g.fillStyle = '#fff'
    g.beginPath()
    g.moveTo(0, -9)
    g.lineTo(7, 8)
    g.lineTo(0, 4)
    g.lineTo(-7, 8)
    g.fill()
  }
  /** Other players and PeerGates. */
  marks: { x: number; z: number; color: string; r: number }[] = []

  dispose() {
    for (const w of this.walkers) w.who.dispose()
    const m = this.group.children.find(c => (c as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh
    m.geometry.dispose()
    ;(m.material as THREE.Material).dispose()
  }
}
