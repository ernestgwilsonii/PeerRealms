/** Everything around you, derived from the Realm file: sun, sky, haze and weather over land, water and grass. */
import { SkyMesh, sky as skyOf } from 'three/addons/objects/SkyMesh.js'
import {
  atan,
  cameraPosition,
  color,
  exp,
  float,
  fog as fogOf,
  hash,
  mix,
  positionLocal,
  positionWorld,
  sin,
  texture,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import * as THREE from 'three/webgpu'
import { type Biome, biomeOf, biomes } from './biomes.ts'
import { Grass } from './grass.ts'
import { ground, heightMap } from './ground.ts'
import { type Spot, skyline, woods } from './horizon.ts'
import { bumps as rough } from './noise.ts'
import type { Quality } from './quality.ts'
import type { RealmFile } from './types.ts'
import { water } from './water.ts'
import { air, Weather } from './weather.ts'

export class Scenery {
  group = new THREE.Group()
  weather: Weather
  grass?: Grass
  /** Trees past the edge, for whoever draws trees. */
  forest: Spot[]
  sun = new THREE.DirectionalLight(0xffffff, 3)
  /** 0 by day, 1 at night. */
  night: number
  /** How much of the light is lost on each metre. */
  haze = uniform(0.001)
  private biome: Biome
  private sunDir = new THREE.Vector3()
  private fill = new THREE.HemisphereLight(0xffffff, 0x445533, 0.4)
  private scene: THREE.Scene
  private renderer: THREE.WebGPURenderer
  /** Light of a sky covered in cloud. */
  private grey = uniform(new THREE.Color())
  private base = { sun: 1, fill: 1, env: 1, haze: 0.001, exposure: 0.6 }
  private cover?: THREE.Mesh
  private disposables: { dispose(): void }[] = []

  constructor(scene: THREE.Scene, renderer: THREE.WebGPURenderer, realm: RealmFile, heights: Float32Array, q: Quality) {
    this.scene = scene
    this.renderer = renderer
    this.biome = biomeOf(realm.terrain.biome)
    const hour = realm.sky.time
    const height = Math.sin(((hour - 6) / 12) * Math.PI) // 1 at noon, 0 at 6 and 18
    this.night = THREE.MathUtils.clamp(-height * 5 + 0.25, 0, 1)
    const elevation = Math.max(height, 0.06) * 1.15
    const azimuth = ((hour - 12) / 12) * Math.PI * 0.9 + 2.4
    this.sunDir.set(
      Math.cos(elevation) * Math.sin(azimuth),
      Math.sin(elevation),
      Math.cos(elevation) * Math.cos(azimuth),
    )

    this.lights(height, q)
    this.sky(scene, renderer, realm, height)
    this.group.add(...ground(realm, heights, q, this.night))
    const map = heightMap(heights)
    this.disposables.push(map)
    if (realm.terrain.water > -50) this.group.add(water(realm, map, this.biome.water))
    if (this.biome === biomes.city || this.biome === biomes.neon) {
      const towers = skyline(realm, heights, q, this.night)
      this.group.add(towers)
      this.disposables.push(towers.geometry)
    }
    this.forest = woods(realm, heights, q)
    this.weather = new Weather(realm, q, this.grey)
    this.group.add(this.weather.group)
    if (this.biome.grass) {
      this.grass = new Grass(realm, map, q, this.biome)
      this.group.add(this.grass.mesh)
      this.disposables.push(this.grass)
    }
    scene.add(this.group)
  }

  /** Fewer blades can be drawn at any time to save work. */
  get blades(): { count: number } | undefined {
    return this.grass?.mesh
  }

  private lights(height: number, q: Quality) {
    const low = THREE.MathUtils.clamp(1 - height * 2.2, 0, 1)
    if (this.night > 0.5) {
      this.sun.color.set(0x8fb0ff)
      this.sun.intensity = 1.7
    } else {
      this.sun.color.set(0xfff3e0).lerp(new THREE.Color(0xff9a55), low)
      this.sun.intensity = 3.6 - low * 1.1
    }
    this.fill.color.set(this.night > 0.5 ? 0x4a5f9a : 0xcfe4ff)
    // The night sky lets you see where you walk, also on dark grass with no lamp near. The ground throws little of it
    // back, so that walls stay dark around their windows.
    this.fill.groundColor.set(this.biome.tint).multiplyScalar(this.night > 0.5 ? 0.11 : 0.35)
    this.fill.intensity = this.night > 0.5 ? 7.5 : 0.45 + low * 0.9
    this.base.sun = this.sun.intensity
    this.base.fill = this.fill.intensity
    // Eyes adjust: a low sun or night is dim, not black.
    this.base.exposure = this.night > 0.5 ? 0.74 : 0.52 + low * 0.4
    if (this.night > 0.5) this.grey.value.set(this.biome === biomes.city ? 0x3a3a48 : 0x232c44).multiplyScalar(0.8)
    else this.grey.value.setRGB(0.62, 0.66, 0.72).multiplyScalar((0.45 + 0.55 * (1 - low)) * 1.5)
    const s = this.sun.shadow
    this.sun.castShadow = true
    s.mapSize.set(q.shadow, q.shadow)
    const r = q.post ? 42 : 26
    Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 220 })
    s.bias = -0.0004
    s.normalBias = 0.04
    s.radius = 2
    this.group.add(this.sun, this.sun.target, this.fill)
  }

  private sky(scene: THREE.Scene, renderer: THREE.WebGPURenderer, realm: RealmFile, height: number) {
    const stage = new THREE.Scene()
    let band: any // the sky just above the horizon, by direction
    const round = uv()
      .x.sub(0.5)
      .mul(Math.PI * 2)
    const level = vec3(sin(round), 0.05, sin(round.add(Math.PI / 2))).normalize()
    if (this.night > 0.5) {
      // Painted night sky: deep gradient, stars, and a glow at the horizon.
      const neon = this.biome === biomes.neon
      const top = color(neon ? 0x05030f : 0x050a1c)
      const low = color(neon ? 0x3a1470 : this.biome === biomes.city ? 0x54506a : 0x1b2c55)
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false })
      const dir = positionLocal.normalize()
      const cell = dir.mul(170).floor()
      const star = hash(cell.x.add(cell.y.mul(57.3)).add(cell.z.mul(131.7))).step(0.9975)
      const twinkle = sin(time.mul(1.5).add(cell.x)).mul(0.3).add(0.7)
      m.colorNode = mix(low, top, dir.y.max(0).pow(0.45)).add(star.mul(twinkle).mul(dir.y.smoothstep(0, 0.25)).mul(0.9))
      const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m)
      dome.scale.setScalar(900)
      dome.frustumCulled = false
      dome.renderOrder = -10
      stage.add(dome)
      band = mix(low, top, float(0.05).pow(0.45)).mul(0.9)
      this.makeEnvironment(scene, renderer, stage, 3.2)
      this.group.add(dome)
    } else {
      const sky = new SkyMesh()
      sky.scale.setScalar(1800)
      sky.frustumCulled = false
      const low = THREE.MathUtils.clamp(1 - height * 2, 0, 1)
      sky.rayleigh.value = 1.1 + low * 1.6
      sky.mieCoefficient.value = 0.004 + low * 0.006
      sky.mieDirectionalG.value = 0.8
      sky.sunPosition.value.copy(this.sunDir)
      sky.cloudCoverage.value = 0.42
      sky.cloudDensity.value = 0.45
      sky.showSunDisc.value = 0
      stage.add(sky)
      this.makeEnvironment(scene, renderer, stage, 0.36)
      sky.showSunDisc.value = 1
      this.group.add(sky)
      const s: any = skyOf(level)
      s.rayleigh.value = sky.rayleigh.value
      s.mieCoefficient.value = sky.mieCoefficient.value
      s.sunPosition.value.copy(this.sunDir)
      s.cloudCoverage.value = 0
      s.showSunDisc.value = 0
      band = s.rgb
      this.disposables.push(sky, s)
    }
    // Haze takes the colour of the sky behind it, so far hills melt into the horizon.
    const paint = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false } as any)
    paint.colorNode = band
    const strip = new THREE.RenderTarget(256, 4, { type: THREE.HalfFloatType, depthBuffer: false })
    strip.texture.wrapS = THREE.RepeatWrapping
    const quad = new THREE.QuadMesh(paint)
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(strip)
    quad.render(renderer)
    renderer.setRenderTarget(before)
    this.disposables.push(strip, paint)
    const to = positionWorld.sub(cameraPosition)
    let tone: any = (
      texture(
        strip.texture,
        vec2(
          atan(to.x, to.z)
            .div(Math.PI * 2)
            .add(0.5),
          0.5,
        ),
      ) as any
    ).level(0).rgb
    if (this.biome === biomes.desert) tone = mix(tone, color(0xe8c79a).mul(0.8), 0.35)
    if (realm.sky.tint) tone = mix(tone, color(realm.sky.tint), 0.6)
    // Towards the sun the sky is far brighter than haze should be, so all three colours lose as much as the strongest.
    // Around sunrise and sunset that would leave deep orange where the sky looks pale: there each loses by itself.
    const strongest = vec3(tone.r.max(tone.g).max(tone.b))
    const pale = THREE.MathUtils.clamp(1 - (height * 4) ** 2, 0, 1)
    tone = tone.div(mix(strongest, tone, pale).mul(0.9).add(1)).mul(0.95)
    tone = mix(tone, this.grey, air.cloud).add(air.flash.mul(0.25))
    const f = realm.sky.fog
    this.base.haze = f * 0.0004 + f * f * 0.006
    const thin = positionWorld.y.smoothstep(20, 260).mul(0.45).oneMinus()
    scene.fogNode = fogOf(tone, exp(to.length().mul(this.haze).mul(thin).negate()).oneMinus())
    this.clouds(realm)
  }

  /** A lid of rain cloud that closes over the sky. */
  private clouds(realm: RealmFile) {
    if (['', 'clear'].includes(realm.sky.weather ?? '')) return
    const m = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
    })
    const d: any = positionLocal.normalize()
    const p = d.xz.div(d.y.max(0).add(0.16)).mul(1.1).add(vec2(0.012, 0.006).mul(time))
    const n = rough(p)
      .mul(0.6)
      .add(rough(p.mul(2.7).add(time.mul(0.008))).mul(0.3))
      .add(rough(p.mul(6.1).sub(time.mul(0.013))).mul(0.14))
    const up = d.y.smoothstep(0.02, 0.3)
    m.colorNode = this.grey
      .mul(mix(float(1), n.mul(0.75).add(0.85), up))
      .add(vec3(0.7, 0.78, 1).mul(air.flash).mul(n.add(0.9)).mul(0.8))
    m.opacityNode = n
      .mul(0.5)
      .add(0.5)
      .smoothstep(air.cloud.oneMinus().mul(1.15).sub(0.25), air.cloud.oneMinus().mul(1.15).add(0.05))
      .mul(air.cloud.smoothstep(0, 0.3))
    this.cover = new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 20), m)
    this.cover.frustumCulled = false
    this.cover.renderOrder = -5
    this.group.add(this.cover)
  }

  private makeEnvironment(scene: THREE.Scene, renderer: THREE.WebGPURenderer, stage: THREE.Scene, intensity: number) {
    const pmrem = new THREE.PMREMGenerator(renderer)
    const target = pmrem.fromScene(stage, 0.02, 0.1, 3000)
    scene.environment = target.texture
    this.base.env = intensity * (this.night > 0.5 ? 1 : 1.1)
    this.disposables.push(target, pmrem)
  }

  /** Keep the shadow, sky and grass centred on the player. */
  follow(p: THREE.Vector3, dt: number, eye: THREE.Vector3, roof: (at: THREE.Vector3) => boolean) {
    this.weather.update(dt, eye, roof)
    const c = air.cloud.value,
      b = this.base,
      dark = this.night > 0.5
    this.sun.intensity = b.sun * (1 - c * (dark ? 0.6 : 0.86))
    this.fill.intensity = b.fill + (dark ? 0 : c * 1.1) + air.flash.value * 5
    this.scene.environmentIntensity = b.env * (1 - c * (dark ? 0.1 : 0.25))
    this.haze.value = b.haze + this.weather.fog
    this.renderer.toneMappingExposure = b.exposure
    this.cover?.position.set(eye.x, 0, eye.z)
    this.grass?.follow(p)
    // Snap to shadow texels so edges don't shimmer while walking.
    const texel = (this.sun.shadow.camera.right * 2) / this.sun.shadow.mapSize.x
    const s = (v: number) => Math.round(v / texel / 4) * texel * 4
    this.sun.target.position.set(s(p.x), s(p.y), s(p.z))
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 100)
  }

  dispose() {
    for (const d of this.disposables) d.dispose()
    this.sun.dispose()
  }
}
