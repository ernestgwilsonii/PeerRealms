/** Engines, made from plain waves: yours, and the hum of whoever passes by. */
import type * as THREE from 'three/webgpu'
import type { Car } from './cars.ts'

export class EngineSound {
  private ctx: AudioContext
  private out: GainNode
  private mine: GainNode
  private filter: BiquadFilterNode
  private waves: OscillatorNode[]
  private passing: { gain: GainNode; pan: StereoPannerNode; wave: OscillatorNode }
  private revs = 0

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.out = ctx.createGain()
    this.out.gain.value = 0
    this.out.connect(ctx.destination)
    this.mine = ctx.createGain()
    this.mine.gain.value = 0
    this.filter = ctx.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.connect(this.mine).connect(this.out)
    this.waves = (
      [
        ['sawtooth', 0.5],
        ['triangle', 0.9],
        ['square', 0.18],
      ] as const
    ).map(([type, loud]) => {
      const o = ctx.createOscillator(),
        g = ctx.createGain()
      o.type = type
      g.gain.value = loud
      o.connect(g).connect(this.filter)
      o.start()
      return o
    })
    const gain = ctx.createGain(),
      pan = ctx.createStereoPanner(),
      wave = ctx.createOscillator(),
      soft = ctx.createBiquadFilter()
    gain.gain.value = 0
    wave.type = 'sawtooth'
    soft.type = 'lowpass'
    soft.frequency.value = 260
    wave.connect(soft).connect(gain).connect(pan).connect(this.out)
    wave.start()
    this.passing = { gain, pan, wave }
  }

  update(on: boolean, mine: Car | undefined, cars: Iterable<Car>, at: THREE.Vector3, yaw: number, gas: boolean) {
    const t = this.ctx.currentTime,
      to = (p: AudioParam, v: number, slow = 0.06) => p.setTargetAtTime(v, t, slow)
    to(this.out.gain, on ? 1 : 0, 0.1)
    if (!on) return
    if (mine) {
      // Five gears: the note climbs, drops, and climbs again.
      const v = Math.abs(mine.speed),
        tops = [6, 12, 19, 27, 40],
        gear = tops.findIndex(x => v < x),
        low = gear > 0 ? tops[gear - 1] * 0.55 : 0
      const revs = 0.16 + 0.84 * Math.min(1, Math.max(0, (v - low) / (tops[Math.max(0, gear)] - low)))
      this.revs += (revs + (gas ? 0.06 : 0) - this.revs) * 0.12
      const hz = 32 + this.revs * 92
      to(this.waves[0].frequency, hz)
      to(this.waves[1].frequency, hz * 0.5)
      to(this.waves[2].frequency, hz * 1.5)
      to(this.filter.frequency, 180 + this.revs * (gas ? 1100 : 480))
      to(this.mine.gain, 0.035 + this.revs * (gas ? 0.07 : 0.03))
    } else to(this.mine.gain, 0)
    let near: Car | undefined,
      best = 1600
    for (const c of cars) {
      const d = c.group.position.distanceToSquared(at)
      if (c !== mine && Math.abs(c.speed) > 1 && d < best) {
        best = d
        near = c
      }
    }
    to(this.passing.gain.gain, near ? 0.09 * (1 - Math.sqrt(best) / 40) ** 2 : 0, 0.15)
    if (near) {
      const x = near.group.position.x - at.x,
        z = near.group.position.z - at.z
      to(this.passing.pan.pan, Math.max(-1, Math.min(1, (x * Math.cos(yaw) - z * Math.sin(yaw)) / 12)), 0.1)
      to(this.passing.wave.frequency, 42 + Math.abs(near.speed) * 3)
    }
  }
}
