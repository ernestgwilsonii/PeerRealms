/** Sixty steps a second for the simulation, and as many pictures as your screen can show. */
import * as THREE from 'three/webgpu'
import type { Builder } from '../game/build.ts'
import type { Session } from '../game/session.ts'
import type { Controls } from '../input/controls.ts'
import { bodyFrom } from '../input/stance.ts'
import { ChaseCamera, figureOn, firstPerson, RoadView } from './camera.ts'
import { crosshair, showStatus } from './hud.ts'
import type { Play } from './play.ts'
import type { Sound } from './sound.ts'
import type { Travel } from './travel.ts'
import type { View } from './view.ts'

const STEP = 1 / 60
/** Whoever aims sees everything so much larger. */
const LARGER = 1.7
/** A shot throws the view up so far, in radians, for as long as you feel it. */
const KICK = 0.006
/** How wide the crosshair is open, in pixels: as you walk about, when you aim, after a shot, and for a slack bow. */
const [OPEN, AIMED, FIRED, SLACK] = [12, 8, 9, 10]

export class Loop {
  /** For automated tests: walks around by itself. */
  bot = false
  /** For each picture, also in the menu. */
  onFrame: (s?: Session) => void = () => {}
  private clock = new THREE.Timer()
  private accumulator = 0
  private statsAt = 0
  private gas = false
  /** The realm in which we last told the simulation what you do. */
  private told?: Session
  private chase = new ChaseCamera()
  private road = new RoadView()
  private larger = 1
  private travel: Travel
  private view: View
  private controls: Controls
  private builder: Builder
  private sound: Sound
  private play: Play

  constructor(travel: Travel, view: View, controls: Controls, builder: Builder, sound: Sound, play: Play) {
    this.travel = travel
    this.view = view
    this.controls = controls
    this.builder = builder
    this.sound = sound
    this.play = play
    controls.figure = () => this.figure()
    // No more pictures are drawn once the page is hidden, so this is the last chance to say that you stand still.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.halt()
    })
  }

  /** Seconds since the page opened, as of the last picture. */
  get now() {
    return this.clock.getElapsed()
  }

  start() {
    this.view.renderer.setAnimationLoop(time => this.frame(time))
  }

  /** Where your own figure is on the screen: nowhere in a car, or when you see through its eyes. */
  private figure() {
    const { travel, view, controls, play, chase } = this
    const s = travel.session
    if (!s?.self || s.driving || firstPerson(controls) || chase.inside) return
    return figureOn(controls.viewport.stage, view.camera, s.position, play.body.ducked)
  }

  /** Tells the host that you do nothing any more. Else it would let you walk on for a moment. */
  private halt() {
    if (this.told && !this.told.closed) this.told.step(0, 0, this.controls.yaw, 0)
    this.told = undefined
  }

  /** `time` is that of the picture, in milliseconds. By the time we get round to it, it can be a few later. */
  private frame(time = performance.now()) {
    const { travel, view, controls } = this
    this.clock.update(time)
    const dt = Math.max(0, this.clock.getDelta())
    // Also in the menu: a gamepad has to be asked, and it leads through that as well.
    controls.frame(dt, time)
    const s = travel.session
    this.onFrame(s)
    if (!s?.objects || travel.busy || s.closed) return this.halt()
    view.resolution?.frame(dt * 1000)
    this.accumulator = Math.min(this.accumulator + dt, 0.25)
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP
      this.step(s)
    }
    const car = s.driving
    if (car && s.objects.mine) car.speed = s.objects.mine.speed
    const { calm } = controls.preferences.now
    const now = performance.now()
    this.road.turn(controls.look, calm ? undefined : car, dt, now, controls.looks(now))
    const alpha = this.accumulator / STEP
    const eyes = firstPerson(controls) || this.chase.inside
    const { doing, weapon } = (!this.play.builds && controls.mechanics) || {}
    s.hands(doing && { ...doing, pitch: controls.pitch, own: eyes })
    if (!s.update(dt, this.now, alpha, view.camera, controls.yaw, eyes, view.quality)) return
    const aims = !car && !!weapon && controls.trigger.aims
    const holds = doing && doing.what !== 'nothing' ? (aims ? 'aims' : 'ready') : undefined
    this.chase.place(view.camera, s, controls, dt, { low: this.play.body.ducked, calm, holds })
    this.larger += ((aims ? LARGER : 1) - this.larger) * (calm ? 1 : Math.min(1, dt * 12))
    view.enlarge(this.larger)
    const kick = s.self?.kick ?? 0
    if (kick && !calm && !car) view.camera.rotateX(KICK * kick)
    const slack = weapon?.mode === 'charged' ? 1 - (doing?.draw ?? 0) : 0
    crosshair(weapon && !car ? (aims ? AIMED : OPEN) + FIRED * kick + SLACK * slack : undefined)
    s.self?.within(eyes ? view.camera.position : undefined)
    s.shooting?.update(dt, view.camera, view.height)
    this.play.frame(s)
    this.builder.update(s, view.camera)
    this.sound.engines(s, controls.yaw, this.gas)
    travel.gates(s)
    if (travel.busy) return // you have just stepped into one
    view.render(s.scene)
    if (this.now > this.statsAt) {
      this.statsAt = this.now + (car ? 0.2 : 0.5)
      this.sound.weather()
      showStatus(s, view.resolution?.fps ?? 0, car?.seat === 0 ? controls.drive.gear : undefined)
    }
  }

  private step(s: Session) {
    const { controls, play } = this
    play.body = bodyFrom(s.client.stance())
    // As of this very step. After a long picture many come at once, and a brake must notice when the car stands.
    const speed = s.client.car()[3]
    const { x, z, buttons } = this.bot ? this.wander() : controls.read(play.body, speed)
    s.step(x, z, controls.yaw, buttons)
    if (controls.pull) controls.mechanics?.step(controls.pull)
    this.told = s
    this.gas = Math.abs(z) > 0.1
  }

  private wander() {
    this.controls.yaw += 0.006
    return { x: 0, z: -1, buttons: (this.now % 3 < 0.05 ? 1 : 0) | (this.now % 8 > 4 ? 2 : 0) }
  }
}
