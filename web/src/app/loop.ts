/** Sixty steps a second for the simulation, and as many pictures as your screen can show. */
import * as THREE from 'three/webgpu'
import type { Builder } from '../game/build.ts'
import type { Controls } from '../game/controls.ts'
import type { Session } from '../game/session.ts'
import { ChaseCamera, firstPerson, lookAhead } from './camera.ts'
import { showStatus } from './hud.ts'
import type { Sound } from './sound.ts'
import type { Travel } from './travel.ts'
import type { View } from './view.ts'

const STEP = 1 / 60

export class Loop {
  /** For automated tests: walks around by itself. */
  bot = false
  private clock = new THREE.Timer()
  private accumulator = 0
  private statsAt = 0
  private gas = false
  private chase = new ChaseCamera()
  private travel: Travel
  private view: View
  private controls: Controls
  private builder: Builder
  private sound: Sound

  constructor(travel: Travel, view: View, controls: Controls, builder: Builder, sound: Sound) {
    this.travel = travel
    this.view = view
    this.controls = controls
    this.builder = builder
    this.sound = sound
  }

  /** Seconds since the page opened, as of the last picture. */
  get now() {
    return this.clock.getElapsed()
  }

  start() {
    this.view.renderer.setAnimationLoop(() => this.frame())
  }

  private frame() {
    const { travel, view, controls } = this
    this.clock.update()
    const dt = this.clock.getDelta()
    const s = travel.session
    if (!s?.objects || travel.busy) return
    view.resolution?.frame(dt * 1000)
    this.accumulator = Math.min(this.accumulator + dt, 0.25)
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP
      this.step(s)
    }
    const car = s.driving
    if (car && s.objects.mine) car.speed = s.objects.mine.speed
    // The camera comes round behind the car, unless you are looking about.
    if (car && performance.now() - controls.looked > 1200) lookAhead(controls, car, dt)
    const alpha = this.accumulator / STEP
    if (!s.update(dt, this.now, alpha, view.camera, controls.yaw, firstPerson(controls), view.quality)) return
    this.chase.place(view.camera, s, controls, dt)
    this.builder.update(s, view.camera)
    this.sound.engines(s, controls.yaw, this.gas)
    travel.gates(s)
    if (travel.busy) return // you have just stepped into one
    view.render(s.scene)
    if (this.now > this.statsAt) {
      this.statsAt = this.now + 0.5
      this.sound.weather()
      showStatus(s, view.resolution?.fps ?? 0)
    }
  }

  private step(s: Session) {
    const { x, z, buttons } = this.bot ? this.wander() : this.controls.read()
    s.step(x, z, this.controls.yaw, buttons)
    this.gas = Math.abs(z) > 0.1
  }

  private wander() {
    this.controls.yaw += 0.006
    return { x: 0, z: -1, buttons: (this.now % 3 < 0.05 ? 1 : 0) | (this.now % 8 > 4 ? 2 : 0) }
  }
}
