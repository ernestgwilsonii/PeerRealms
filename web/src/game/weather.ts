/**
 * Weather. Everyone in a realm sees the same sky with nothing sent over the
 * network: "changing" weather and lightning are worked out from the clock.
 */

import {
  cameraPosition,
  float,
  hash,
  instanceIndex,
  mod,
  mrt,
  positionGeometry,
  sin,
  time,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { lookup } from './lookup.ts'
import type { Quality } from './quality.ts'
import type { RealmFile } from './types.ts'

/** Shared by every material: 0 to 1 each. */
export const air = {
  cloud: uniform(0),
  rain: uniform(0),
  snow: uniform(0),
  wind: uniform(0.3),
  /** How far the wind has carried what falls. Wind times clock would leap whenever the wind changes. */
  blown: uniform(0),
  /** How wet the ground is, and how white. Both lag behind the sky. */
  wet: uniform(0),
  white: uniform(0),
  flash: uniform(0),
  shelter: uniform(0),
}

interface State {
  cloud: number
  rain: number
  snow: number
  fog: number
  wind: number
  storm: number
}
const kinds: Record<string, State> = {
  clear: { cloud: 0, rain: 0, snow: 0, fog: 0, wind: 0.3, storm: 0 },
  cloudy: { cloud: 0.75, rain: 0, snow: 0, fog: 0.0004, wind: 0.5, storm: 0 },
  fog: { cloud: 0.8, rain: 0, snow: 0, fog: 0.016, wind: 0.1, storm: 0 },
  rain: { cloud: 0.95, rain: 0.7, snow: 0, fog: 0.0022, wind: 0.6, storm: 0 },
  storm: { cloud: 1, rain: 1, snow: 0, fog: 0.0036, wind: 1, storm: 1 },
  snow: { cloud: 0.85, rain: 0, snow: 1, fog: 0.004, wind: 0.4, storm: 0 },
}
/** What "changing" picks from; repeats are more likely. */
const mixes: Record<string, string[]> = {
  snow: ['clear', 'snow', 'snow', 'cloudy', 'fog'],
  desert: ['clear', 'clear', 'clear', 'cloudy', 'fog'],
  any: ['clear', 'clear', 'cloudy', 'rain', 'storm', 'clear', 'fog'],
}
const mixOf = (realm: RealmFile) => lookup(mixes, realm.terrain.biome) ?? mixes.any
const SPELL = 300 // seconds each kind lasts
const CHANGE = 40 // seconds to blend into the next

const roll = (n: number) => {
  const s = Math.sin(n * 91.17 + 4.7) * 43758.5453
  return s - Math.floor(s)
}

export function forecast(realm: RealmFile, seconds: number): State {
  const kind = realm.sky.weather || 'clear'
  if (kind !== 'changing') return kinds[kind] ?? kinds.clear
  const list = mixOf(realm)
  const spell = Math.floor(seconds / SPELL),
    into = seconds - spell * SPELL
  const at = (n: number) => kinds[list[Math.floor(roll((n % 100_000) + realm.terrain.seed * 13) * list.length)]]
  const a = at(spell - 1),
    b = at(spell),
    k = THREE.MathUtils.smoothstep(into, 0, CHANGE)
  return Object.fromEntries(
    Object.keys(a).map(n => [n, THREE.MathUtils.lerp(a[n as keyof State], b[n as keyof State], k)]),
  ) as unknown as State
}

/** Lightning strikes at the same moment for everybody. Returns brightness, and the strike's number. */
function lightning(seconds: number, storm: number): [number, number] {
  if (storm < 0.5) return [0, -1]
  const slot = Math.floor(seconds / 7),
    n = slot % 100_000
  if (roll(n) < 0.35) return [0, -1]
  const t = seconds - slot * 7 - roll(n + 0.5) * 5
  if (t < 0 || t > 0.7) return [0, -1]
  return [Math.max(Math.exp(-t * 14), t > 0.16 ? 0.8 * Math.exp(-(t - 0.16) * 9) : 0), slot]
}

export class Weather {
  group = new THREE.Group()
  fog = 0
  private realm: RealmFile
  private drops?: THREE.Mesh
  private flakes?: THREE.Mesh
  private counts: [number, number]
  private struck = -1
  private under = 0
  private checked = 0
  private first = true
  /** Heard after the flash; louder when near. */
  onThunder: (delay: number, loud: number) => void = () => {}

  constructor(realm: RealmFile, q: Quality, light: any) {
    this.realm = realm
    this.counts = q.name === 'high' ? [9000, 9000] : q.name === 'medium' ? [3500, 3500] : [1500, 1500]
    const can = (k: 'rain' | 'snow') =>
      realm.sky.weather === 'changing'
        ? mixOf(realm).some(n => kinds[n][k] > 0)
        : (kinds[realm.sky.weather ?? '']?.[k] ?? 0) > 0
    if (can('rain')) this.drops = this.falling(light, false)
    if (can('snow')) this.flakes = this.falling(light, true)
  }

  /** Drops live in a box that moves with the camera but stay fixed in space. */
  private falling(light: any, snow: boolean) {
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    })
    const R = snow ? 13 : 12,
      H = 15
    const id = instanceIndex.toFloat()
    const h = (n: number) => hash(id.add(n * 7919))
    const speed = snow ? h(4).mul(0.6).add(0.9) : h(4).mul(3).add(10)
    const downwind = snow ? vec2(0.5, 0.2) : vec2(2.6, 1.1)
    const drift = snow
      ? vec2(sin(time.mul(0.9).add(h(5).mul(40))), sin(time.mul(0.7).add(h(6).mul(40)))).mul(0.35)
      : vec2(0)
    const xz: any = mod(
      vec2(h(1), h(2))
        .mul(2 * R)
        .add(downwind.mul(air.blown))
        .add(drift)
        .sub(cameraPosition.xz),
      2 * R,
    )
      .sub(R)
      .add(cameraPosition.xz)
    const y = mod(h(3).mul(H).sub(time.mul(speed)).sub(cameraPosition.y), H)
      .sub(H * 0.42)
      .add(cameraPosition.y)
    const at = vec3(xz.x, y, xz.y)
    const away = at.sub(cameraPosition)
    const p = positionGeometry
    const far = away.length()
    const show = far
      .smoothstep(0.5, 1.4)
      .mul(far.smoothstep(R * 0.75, R).oneMinus())
      .mul(xz.sub(cameraPosition.xz).length().step(air.shelter.mul(9)))
    // Both keep some light at night. Without it flakes look like soot in front of the ground, and nobody sees the rain.
    if (snow) {
      const right = away.cross(vec3(0, 1, 0)).normalize(),
        up = right.cross(away).normalize()
      const size = h(7).mul(0.035).add(0.022).mul(show)
      m.positionNode = at.add(right.mul(p.x.mul(size))).add(up.mul(p.y.sub(0.5).mul(size)))
      m.opacityNode = uv().sub(0.5).length().smoothstep(0.2, 0.5).oneMinus().mul(0.9)
      m.colorNode = light.mul(1.5).max(vec3(0.3, 0.35, 0.5))
    } else {
      const lean = downwind.mul(air.wind)
      const fall = vec3(lean.x, speed.negate(), lean.y).normalize()
      const right = away.cross(fall).normalize()
      m.positionNode = at
        .add(right.mul(p.x.mul(far.mul(0.0016).add(0.006)).mul(show)))
        .sub(fall.mul(p.y.mul(0.5).mul(show)))
      m.opacityNode = uv().y.mul(uv().y.oneMinus()).mul(4).mul(float(0.3))
      m.colorNode = light
        .mul(1.35)
        .add(0.03)
        .max(vec3(0.1, 0.12, 0.17))
    }
    // Leave the shapes behind alone, or the corner shadows would treat every drop as solid.
    m.mrtNode = mrt({ normal: vec4(0), emissive: vec4(0) })
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    mesh.renderOrder = 8
    mesh.count = 1
    mesh.visible = false
    this.group.add(mesh)
    return mesh
  }

  update(dt: number, eye: THREE.Vector3, roof: (at: THREE.Vector3) => boolean) {
    const now = Date.now() / 1000
    const s = forecast(this.realm, now)
    const wet = Math.min(1, s.rain * 1.5),
      white = this.realm.terrain.biome === 'snow' ? 0 : s.snow
    const ease = this.first ? 1 : Math.min(1, dt / 25)
    air.wet.value += (wet - air.wet.value) * (wet > air.wet.value ? Math.min(1, ease * 2) : ease)
    air.white.value += (white - air.white.value) * ease
    air.cloud.value = s.cloud
    air.rain.value = s.rain
    air.snow.value = s.snow
    air.wind.value = s.wind
    air.blown.value += s.wind * dt
    this.fog = s.fog
    this.first = false

    this.checked -= dt
    if (this.checked < 0) {
      this.checked = 0.2
      this.under = roof(eye) ? 1 : 0
    }
    air.shelter.value += (this.under - air.shelter.value) * Math.min(1, dt * 5)

    const [flash, strike] = lightning(now, s.storm)
    air.flash.value = flash
    if (strike >= 0 && strike !== this.struck) {
      this.struck = strike
      const far = roll(strike % 1000)
      this.onThunder(0.4 + far * 2.6, 1 - far * 0.6)
    }
    for (const [mesh, amount, n] of [
      [this.drops, s.rain, this.counts[0]],
      [this.flakes, s.snow, this.counts[1]],
    ] as const) {
      if (!mesh) continue
      mesh.visible = amount > 0.01
      mesh.count = Math.max(1, Math.round(n * amount))
    }
  }
}

/** Rain, wind and thunder, made from noise: nothing to download. */
export class WeatherSound {
  private ctx: AudioContext
  private rain: GainNode
  private wind: GainNode
  private noise: AudioBuffer
  private out: GainNode
  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.out = ctx.createGain()
    this.out.connect(ctx.destination)
    this.rain = this.loop('highpass', 1400, 1)
    this.wind = this.loop('lowpass', 260, 0.7)
  }
  private loop(type: BiquadFilterType, hz: number, rate: number) {
    const src = this.ctx.createBufferSource(),
      f = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain()
    src.buffer = this.noise
    src.loop = true
    src.playbackRate.value = rate
    f.type = type
    f.frequency.value = hz
    g.gain.value = 0
    src.connect(f).connect(g).connect(this.out)
    src.start()
    return g
  }
  update(on: boolean) {
    const t = this.ctx.currentTime,
      set = (g: GainNode, v: number) => g.gain.setTargetAtTime(v, t, 0.4)
    this.out.gain.setTargetAtTime(on ? 1 : 0, t, 0.1)
    set(this.rain, air.rain.value * 0.055 * (1 - air.shelter.value * 0.7))
    set(this.wind, Math.max(0, air.wind.value - 0.25) * 0.09 * (1 - air.shelter.value * 0.5))
  }
  thunder(delay: number, loud: number) {
    const src = this.ctx.createBufferSource(),
      f = this.ctx.createBiquadFilter(),
      g = this.ctx.createGain(),
      at = this.ctx.currentTime + delay
    src.buffer = this.noise
    src.playbackRate.value = 0.35
    f.type = 'lowpass'
    f.frequency.setValueAtTime(420 * loud + 80, at)
    f.frequency.exponentialRampToValueAtTime(60, at + 3.5)
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(0.55 * loud, at + 0.05)
    g.gain.exponentialRampToValueAtTime(0.16 * loud, at + 0.8)
    g.gain.exponentialRampToValueAtTime(0.0001, at + 4)
    src.connect(f).connect(g).connect(this.out)
    src.start(at)
    src.stop(at + 4.1)
  }
}
