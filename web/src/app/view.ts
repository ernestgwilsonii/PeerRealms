/** From a realm's scene to your screen: renderer, camera, effects, and holding the frame rate. */
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import {
  emissive,
  exp,
  mix,
  mrt,
  normalView,
  output,
  packNormalToRGB,
  pass,
  sample,
  unpackRGBToNormal,
  vec4,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { loaded } from '../game/loading.ts'
import { levels, type Quality, Resolution } from '../game/quality.ts'
import type { Session } from '../game/session.ts'
import { store } from './store.ts'

/** WebGPU where it is solid, WebGL 2 everywhere else. */
export function needsWebGL(browser: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>, forced = false) {
  if (forced) return true
  // An iPad says it is a Mac, but no Mac has a touch screen.
  const ios =
    /iP(hone|ad|od)/.test(browser.userAgent) || (browser.platform === 'MacIntel' && browser.maxTouchPoints > 1)
  const v = /Version\/(\d+)\.(\d+)/.exec(browser.userAgent)
  // Early iOS 26 WebGPU had instancing crashes and flicker, fixed by 26.4.
  return ios && (!v || +v[1] < 26 || (+v[1] === 26 && +v[2] < 4))
}

const below = { high: 'medium', medium: 'low', low: undefined } as const

/** How long we wait for models that are slow to come, in milliseconds. After that they appear while you play. */
const PATIENCE = 4000
/** A graphics card that has not answered for this long, twice in a row, never will, in milliseconds. */
const SILENCE = 4000

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

export const SILENT = 'The graphics driver is not responding. Try restarting the browser.'

/** The two ways to the graphics card. Neither is there before it has answered for the first time. */
interface Card {
  device?: Pick<GPUDevice, 'queue'>
  gl?: WebGL2RenderingContext
}

/** Comes true as soon as the graphics card has done what it was asked for before. */
async function sign({ device, gl }: Card) {
  if (device) await device.queue.onSubmittedWorkDone()
  else if (gl) {
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!
    gl.flush()
    while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) await wait(100)
    gl.deleteSync(fence)
  }
  return true
}

/**
 * Comes true with the work. Ends with an error when the graphics card falls silent before that: some do when much is
 * asked of them at once, and neither the browser nor three.js says so. A long wait alone is no sign of it on a slow phone.
 */
async function answered(work: Promise<unknown>, card: Card) {
  let over = false
  const end = work.then(() => {
    over = true
  })
  for (let silent = 0; !over; ) {
    const said = await Promise.race([sign(card), end, wait(SILENCE)])
    silent = said || over ? 0 : silent + 1
    if (silent > 1) throw new Error(SILENT)
    if (said) await Promise.race([end, wait(SILENCE)])
  }
}

/**
 * Shows everything, also what is behind you or hidden for now, and returns how to undo that. Lights stay as they are:
 * another number of them would be another shader.
 */
function reveal(scene: THREE.Object3D) {
  const changed: [THREE.Object3D, Pick<THREE.Object3D, 'visible' | 'frustumCulled'>][] = []
  scene.traverse(o => {
    const { visible, frustumCulled } = o
    if ((visible && !frustumCulled) || (o as THREE.Light).isLight) return
    changed.push([o, { visible, frustumCulled }])
    o.visible = true
    o.frustumCulled = false
  })
  return () => {
    for (const [o, before] of changed) Object.assign(o, before)
  }
}

export class View {
  camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 2500)
  /** How much you see from top to bottom, in degrees, when you do not aim. */
  private wide = 68
  private size = { width: innerWidth, height: innerHeight }
  /** How far the middle of the view is from that of the picture, in points: to the right, and down. */
  private aside = { x: 0, y: 0 }
  renderer: THREE.WebGPURenderer
  /** Shared by everything that draws, so it is changed in place and never replaced. */
  quality: Quality
  /** Set once the graphics card has answered. */
  resolution?: Resolution
  /** Even a lower resolution does not hold the frame rate. */
  onTooSlow: () => void = () => {}
  /** The graphics card does not answer any more, so there is no picture. */
  onSilence: () => void = () => {}
  private pipeline?: THREE.RenderPipeline
  /** What the effects draw on. Freed by us: the pipeline does not. */
  private passes: { dispose(): void }[] = []

  constructor(canvas: HTMLCanvasElement, quality: Quality, forceWebGL: boolean) {
    this.quality = quality
    this.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: !quality.post,
      forceWebGL,
      powerPreference: 'high-performance',
    })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
  }

  /** Call when the renderer is ready. */
  begin() {
    this.resolution = new Resolution(this.quality.maxPixelRatio, r => this.renderer.setPixelRatio(r))
    this.resolution.onTooSlow = () => this.onTooSlow()
    this.resize(this.size)
  }

  /** In points, as the page counts them. How many dots each has is up to `resolution`. */
  resize({ width, height }: { width: number; height: number }) {
    if (width < 1 || height < 1) return
    this.size = { width, height }
    this.camera.aspect = width / height
    this.camera.fov = this.wide = width < height ? 78 : 68
    this.shape()
    // Before the graphics card has answered, there is nothing to change yet.
    if (this.resolution) this.renderer.setSize(width, height, false)
  }

  /**
   * Where the middle of the view is in the picture, in points. It is somewhere else than that of the picture when buttons
   * for a single hand would lie over that. The camera looks the same way, so whatever aims with it aims as before.
   */
  center({ x, y }: { x: number; y: number }) {
    const { width, height } = this.size
    const aside = { x: x - width / 2, y: y - height / 2 }
    if (aside.x === this.aside.x && aside.y === this.aside.y) return
    this.aside = aside
    this.shape()
  }

  private shape() {
    const { camera, aside, size } = this
    const { width, height } = size
    if (aside.x || aside.y) camera.setViewOffset(width, height, -aside.x, -aside.y, width, height)
    else camera.clearViewOffset()
  }

  /** How high the picture is, in points. */
  get height() {
    return this.size.height
  }

  /** Shows everything so many times larger, for whoever aims. */
  enlarge(times: number) {
    const half = (this.wide / 360) * Math.PI
    const fov = (Math.atan(Math.tan(half) / times) * 360) / Math.PI
    if (Math.abs(fov - this.camera.fov) < 0.01) return
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()
  }

  /**
   * Compiles everything a realm needs while the screen is still covered: no stutter on arrival, and none when you turn
   * round for the first time. three.js itself leaves out whatever the camera does not see at that moment.
   */
  async prepare(s: Session) {
    const tidy = s.samples()
    try {
      await this.compile(s)
    } finally {
      tidy()
    }
  }

  private async compile(s: Session) {
    const picture = this.effects(s)
    const [x, y, z] = s.realm.spawn
    this.camera.position.set(x, y + 3, z + 6)
    this.camera.lookAt(x, y, z - 10)
    // Twice, because trees, cars and people arrive while the rest compiles.
    for (const again of [false, true]) {
      if (again) await loaded(PATIENCE, s.dressed)
      s.objects.update(0, this.camera.position, 0, this.camera)
      const hide = reveal(s.scene)
      const done = picture?.compileAsync(this.renderer) ?? this.renderer.compileAsync(s.scene, this.camera)
      await answered(
        done.catch(() => {}),
        this.renderer.backend as Card,
      ).catch(e => {
        this.onSilence()
        throw e
      })
      // That leaves out the shadows. A first picture, which nobody sees, makes them ready as well.
      if (again) this.render(s.scene)
      hide()
    }
  }

  /**
   * Lets go of the realms that you have left. three.js notes for whatever it makes in which scene that was, and what all
   * realms have in common would keep the first one for ever.
   */
  forget() {
    for (const made of this.renderer.info.resources) made.creator = null
  }

  render(scene: THREE.Scene) {
    if (this.pipeline) this.pipeline.render()
    else this.renderer.render(scene, this.camera)
  }

  /** This device cannot keep up: one level down, now and on later visits. */
  lower(s: Session) {
    const next = below[this.quality.name]
    if (!next) return
    const grass = this.quality.grass
    Object.assign(this.quality, levels[next])
    store.set('quality-auto', next)
    if (s.scenery.blades) s.scenery.blades.count *= this.quality.grass / grass
    this.effects(s)
    this.resolution?.limit(this.quality.maxPixelRatio)
  }

  /** Soft shade in corners and a glow round bright things, for those who can afford it. Returns what they lie over. */
  private effects(s: Session) {
    this.pipeline?.dispose()
    for (const pass of this.passes.splice(0)) pass.dispose()
    this.pipeline = undefined
    if (!this.quality.post) return
    const p = new THREE.RenderPipeline(this.renderer)
    const scenePass = pass(s.scene, this.camera, { samples: 4 })
    const targets = mrt({
      output,
      normal: vec4(packNormalToRGB(normalView), output.a),
      emissive: vec4(emissive, output.a),
    })
    for (const n of ['normal', 'emissive']) targets.setBlendMode(n, new THREE.BlendMode(THREE.NormalBlending))
    scenePass.setMRT(targets)
    scenePass.getTexture('normal').type = THREE.UnsignedByteType
    const colour = scenePass.getTextureNode('output')
    const packed = scenePass.getTextureNode('normal')
    const normal = sample(uv => unpackRGBToNormal(packed.sample(uv)))
    const shade = ao(scenePass.getTextureNode('depth'), normal as any, this.camera)
    shade.resolutionScale = 0.5
    shade.radius.value = 0.6
    // The further off a corner is, the more haze lies in front of it, and shade does not darken haze.
    const clear = exp(scenePass.getViewZNode().mul(s.scenery.haze))
    const lit = vec4(colour.rgb.mul(mix(1, shade.getTextureNode().r, clear.mul(0.85))), colour.a)
    const glow = bloom(scenePass.getTextureNode('emissive'), 0.55, 0.6)
    p.outputNode = lit.add(glow)
    this.passes.push(scenePass, shade, glow)
    this.pipeline = p
    return scenePass
  }
}
