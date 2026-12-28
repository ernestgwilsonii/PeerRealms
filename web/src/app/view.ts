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

export class View {
  camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 2500)
  private size = { width: innerWidth, height: innerHeight }
  renderer: THREE.WebGPURenderer
  /** Shared by everything that draws, so it is changed in place and never replaced. */
  quality: Quality
  /** Set once the graphics card has answered. */
  resolution?: Resolution
  /** Even a lower resolution does not hold the frame rate. */
  onTooSlow: () => void = () => {}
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
    this.camera.fov = width < height ? 78 : 68
    this.camera.updateProjectionMatrix()
    // Before the graphics card has answered, there is nothing to change yet.
    if (this.resolution) this.renderer.setSize(width, height, false)
  }

  /** Compiles everything a realm needs while the screen is still covered: no stutter on arrival. */
  async prepare(s: Session) {
    const picture = this.effects(s)
    const [x, y, z] = s.realm.spawn
    this.camera.position.set(x, y + 3, z + 6)
    this.camera.lookAt(x, y, z - 10)
    // Twice, because trees, cars and people often arrive while the rest compiles.
    for (let i = 0; i < 2; i++) {
      s.objects.update(0, this.camera.position, 0, this.camera)
      const done = picture?.compileAsync(this.renderer) ?? this.renderer.compileAsync(s.scene, this.camera)
      await done.catch(() => {})
    }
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
