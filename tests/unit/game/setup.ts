/**
 * What the game needs and Node does not have: a canvas to paint on, files, and a graphics card.
 * Everything else in these tests is real: three.js, sessions, hosts, and the rules in the core.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cameraPosition, normalWorldGeometry, positionWorld } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { vi } from 'vitest'
import { loadPeople } from '../../../web/src/game/avatars.ts'
import { gltf } from '../../../web/src/game/gltf.ts'
import { levels, type Quality } from '../../../web/src/game/quality.ts'
import { type Events, Session } from '../../../web/src/game/session.ts'
import type { RealmFile } from '../../../web/src/game/types.ts'
import { HostRunner } from '../../../web/src/net/host-runner.ts'
import { pair } from '../../../web/src/net/link.ts'
import { core, root } from '../../helpers/core.ts'

/** Everything painted on any canvas, in order, such as ['fillStyle', '#fff'] and ['fillText', 'Ann', 90, 39]. */
export const painted: [string, ...unknown[]][] = []
const brush = new Proxy(
  {},
  {
    get: (_, what: string) =>
      what === 'measureText'
        ? (text: string) => ({ width: text.length * 20 })
        : (...how: unknown[]) => void painted.push([what, ...how]),
    set: (_, what: string, value) => !!painted.push([what, value]),
  },
)
/** What was given to this command or property, such as every text or every colour. */
export const used = (what: string) => painted.filter(([w]) => w === what).map(([, first]) => first)

/** Call before each test. Models stay on their way for ever, which the game must cope with. */
export async function standIns() {
  painted.length = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(brush as never)
  vi.spyOn(gltf, 'loadAsync').mockReturnValue(new Promise(() => {}))
  const { prototype } = THREE.WebGPURenderer
  vi.spyOn(prototype, 'hasInitialized').mockReturnValue(true)
  vi.spyOn(prototype, 'render').mockReturnValue(undefined as never)
  document.body.innerHTML = '<canvas id="map" width="200" height="200" hidden></canvas>'
  const publicFile = (name: string) => readFileSync(join(root, 'web/public', name), 'utf8')
  vi.stubGlobal('fetch', async (file: string) => Response.json(JSON.parse(publicFile(file))))
  await loadPeople('high') // with less detail their pictures are made smaller, which takes a real picture
}

/** A model file with meshes of these names. */
export const modelFile = (names: string[], geometry: THREE.BufferGeometry = new THREE.BoxGeometry()) => ({
  scene: new THREE.Group().add(
    ...names.map(name => Object.assign(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()), { name })),
  ),
})

/**
 * How high each move holds the hips of the character below, a hundred to the metre as in the real files. No two
 * moves share a height, so the body tells which one it is in.
 */
export const moves: Record<string, number> = {
  Idle: 100,
  Walk: 98,
  Jog: 96,
  Run: 94,
  Jump: 92,
  Sit: 60,
  Wave: 102,
  Dance: 104,
  Cheer: 106,
  Yes: 108,
  No: 110,
  Clap: 112,
}

/** What the game loads by itself: trees, cars and characters, each as small as it can be. */
export function gameFiles(): Record<string, object> {
  const kinds = ['oak', 'ash', 'aspen', 'pine']
  const trees = kinds.flatMap(kind => ['bark', 'leaves', 'bark_mid', 'leaves_mid'].map(part => `${kind}_${part}`))
  const hips = Object.assign(new THREE.Bone(), { name: 'Bip01' })
  hips.position.y = moves.Idle
  const bodies = ['near', 'far'].map(name => {
    const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
    const body = Object.assign(new THREE.SkinnedMesh(new THREE.BoxGeometry(), material), { name })
    body.bind(new THREE.Skeleton([hips]))
    return body
  })
  const person = new THREE.Group().add(hips, ...bodies)
  person.scale.setScalar(0.01)
  // Made for somebody taller, because the game fits the moves to the height of each character.
  const animations = Object.entries(moves).map(([name, y]) => {
    const track = new THREE.VectorKeyframeTrack('Bip01.position', [0], [0, y / 0.9, 0])
    return new THREE.AnimationClip(name, 1, [track])
  })
  return {
    'models/trees.glb': modelFile(trees),
    'models/car.glb': modelFile(['body', 'glass', 'wheel', 'bodyFar', 'wheelFar']),
    'people/Female_Adult_01.glb': { scene: person },
    'people/women.glb': { animations },
  }
}

/** Makes these files arrive. All others are not there. */
export const online = (files: Record<string, object>) =>
  vi.mocked(gltf.loadAsync).mockImplementation(async url => {
    if (url in files) return files[url] as never
    throw new Error('404')
  })

export const renderer = () => new THREE.WebGPURenderer({ canvas: document.createElement('canvas') })

/** A whole Realm file from the parts that matter to a test. */
export const realmOf = (parts: object = {}): RealmFile => JSON.parse(core.clean_realm(JSON.stringify(parts)))

/** Lets everything already sent arrive. */
export async function arrive() {
  for (let i = 0; i < 4; i++) await null
}

/** A camera as in the game. Looks north unless told otherwise. */
export function cameraAt(x: number, y: number, z: number, yaw = 0) {
  const c = new THREE.PerspectiveCamera(68, 16 / 9, 0.1, 2500)
  c.position.set(x, y, z)
  c.rotation.set(0, yaw, 0, 'YXZ')
  c.updateMatrixWorld()
  c.matrixWorldInverse.copy(c.matrixWorld).invert()
  return c
}

/** A real host with a clock that only moves when the test says so. Needs fake timers. */
export function openRealm(file: object = {}) {
  const runner = new HostRunner(new core.Host(JSON.stringify({ terrain: { height: 0 }, ...file })))
  const visits: Visit[] = []
  return {
    runner,
    /** Somebody connects. They are not in the realm before they are drawn and have taken a step. */
    async join(name = 'Ann', quality: Quality['name'] = 'low') {
      const [mine, theirs] = pair()
      const session = new Session('realm:test', mine)
      runner.attach(theirs, { name, color: '#ff8800', look: 'Female_Adult_01', key: name }, name)
      await session.ready
      const v = new Visit(session, levels[quality])
      visits.push(v)
      return v
    },
    /** Time goes by, sixty steps a second, for the host and for everybody who has entered. */
    async pass(seconds: number) {
      for (let i = 0; i < seconds * 60; i++) {
        vi.advanceTimersByTime(1000 / 60)
        runner.tick()
        await arrive()
        for (const v of visits) v.frame()
        await arrive()
      }
    },
  }
}

/** One player's screen. */
export class Visit {
  session: Session
  /** What the page was told, such as ['chat', 'Ann', '#ff8800', 'Hello']. */
  told: unknown[][] = []
  /** What the player holds down: sideways, forwards (negative z), and buttons. */
  keys = { x: 0, z: 0, buttons: 0 }
  yaw = 0
  private quality: Quality
  private entered = false

  constructor(session: Session, quality: Quality) {
    this.session = session
    this.quality = quality
    const hear =
      (what: string) =>
      (...how: unknown[]) =>
        void this.told.push([what, ...how])
    const all = ['chat', 'came', 'left', 'note', 'orb', 'answer', 'horn', 'fires', 'lands'] as const
    session.events = Object.fromEntries(all.map(what => [what, hear(what)])) as unknown as Events
    session.onClosed = hear('closed')
  }

  enter() {
    this.session.build(renderer(), this.quality)
    this.entered = true
    return this
  }

  /** One frame. False when there was nothing to draw yet. */
  frame() {
    if (!this.entered || this.session.closed) return false
    const { session: s, keys } = this
    s.step(keys.x, keys.z, this.yaw, keys.buttons)
    const { x, y, z } = s.position
    const camera = cameraAt(x + Math.sin(this.yaw) * 5, y + 2, z + Math.cos(this.yaw) * 5, this.yaw)
    const drawn = s.update(1 / 60, performance.now() / 1000, 1, camera, this.yaw, false, this.quality)
    s.scene.updateMatrixWorld() // as drawing it would
    return drawn
  }
}

/** The people this visitor sees, their own character first. Everybody carries a name, shown or not. */
export const people = (v: Visit) =>
  v.session.scene.children.filter(o => o.children.some(c => c instanceof THREE.Sprite))

const uploaded = new WeakMap<THREE.BufferAttribute, { version: number; array: Float32Array }>()

/** What the graphics card has of this. Like three.js, it is given a change only when its version says so. */
export function onCard(a: THREE.BufferAttribute) {
  const copy = uploaded.get(a)
  if (copy?.version === a.version && a.usage !== THREE.DynamicDrawUsage) return copy.array
  const array = Float32Array.from(a.array)
  uploaded.set(a, { version: a.version, array })
  return array
}

/** Where everything below this object is drawn, one place for each copy. What is hidden is left out. */
export function drawn(group: THREE.Object3D) {
  const at: THREE.Vector3[] = []
  const m = new THREE.Matrix4()
  group.updateMatrixWorld()
  group.traverseVisible(o => {
    const mesh = o as THREE.InstancedMesh
    // The shaders of buildings and of distant trees put each copy in its place.
    const places = mesh.geometry?.attributes.at ?? mesh.geometry?.attributes.place
    if (mesh.isInstancedMesh) {
      // three.js leaves out all copies when this ball is out of sight, so every one of them has to be inside.
      if (!mesh.boundingSphere) mesh.computeBoundingSphere()
      const matrices = onCard(mesh.instanceMatrix)
      for (let i = 0; i < mesh.count; i++) {
        const place = new THREE.Vector3().setFromMatrixPosition(m.fromArray(matrices, i * 16))
        const inside = !mesh.frustumCulled || mesh.boundingSphere!.containsPoint(place)
        if (m.determinant() && inside) at.push(place)
      }
    } else if (places) {
      const { instanceCount } = mesh.geometry as THREE.InstancedBufferGeometry
      const all = onCard(places as THREE.BufferAttribute)
      for (let i = 0; i < instanceCount; i++) at.push(new THREE.Vector3().fromArray(all, i * places.itemSize))
    } else if (mesh.isMesh || o instanceof THREE.Sprite) at.push(o.getWorldPosition(new THREE.Vector3()))
  })
  return at
}

/** The same for the shadows: which of these things are drawn into them. */
export function shaded(group: THREE.Object3D) {
  const parts: THREE.Object3D[] = []
  group.traverse(o => parts.push(o))
  const call = (when: 'onBeforeShadow' | 'onAfterShadow') => {
    for (const part of parts) (part[when] as () => void)()
  }
  call('onBeforeShadow')
  const at = drawn(group)
  call('onAfterShadow')
  return at
}

const sums: Record<string, (a: number, b: number, c: number) => number> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a - b * Math.floor(a / b),
  abs: Math.abs,
  max: (a, b) => Math.max(a, b),
  step: (edge, v) => (v < edge ? 0 : 1),
  smoothstep: (from, to, v) => THREE.MathUtils.smoothstep(v, from, to),
  oneMinus: a => 1 - a,
  mix: (a, b, k) => a + (b - a) * k,
}

/**
 * The colour that a shader makes of these attributes, as red, green and blue. Works it out one step after the
 * other, and knows only the steps that a test has needed so far. Every picture it reads is `plain` all over.
 * `at` is where it is in the Realm. It is level there, and you look from close by.
 */
export function shade(
  node: any,
  attributes: Record<string, number> = {},
  plain: number[] = [],
  at = new THREE.Vector3(),
): number[] {
  if (node.isTextureNode) return plain
  if (node === positionWorld || node === cameraPosition) return at.toArray()
  if (node === normalWorldGeometry) return [0, 1, 0]
  if (node.type === 'ConvertNode') return shade(node.node, attributes, plain, at)
  if (node.type === 'SplitNode') {
    const whole = shade(node.node, attributes, plain, at)
    return [0, 1, 2].map(i => whole['xyz'.indexOf(node.components[i] ?? node.components[0])])
  }
  const value = node.type === 'AttributeNode' ? attributes[node.getAttributeName()] : node.value
  if (value !== undefined) return value.toArray?.() ?? [value, value, value]
  const step = node.op ?? node.method
  const parts = [node.aNode, node.bNode, node.cNode].filter(Boolean).map(n => shade(n, attributes, plain, at))
  if (step === 'length') return Array(3).fill(Math.hypot(...parts[0]))
  const sum = sums[step]
  if (!sum) throw new Error(`shade() does not know the step "${step}" yet`)
  return [0, 1, 2].map(i => sum(parts[0][i], parts[1]?.[i], parts[2]?.[i]))
}

interface Sound {
  /** What it is made of: noise, or the shape of a wave. */
  from: string
  /** The filter it passes, such as "lowpass". */
  filter: string
  loud: number
  pitch: number
  /** From -1, left, to 1, right. */
  side: number
  at: number
}

/** An AudioContext that stays silent, but can say what you would hear. */
export function silentAudio() {
  const speakers = {}
  const playing: any[] = []
  const knob = (value: number) => ({
    value,
    setTargetAtTime(v: number) {
      this.value = v
    },
    setValueAtTime(v: number) {
      this.value = v
    },
    exponentialRampToValueAtTime() {},
  })
  const node = (more: object) => {
    const n: any = {
      ...more,
      connect(next: object) {
        n.to = next
        return next
      },
      start(at = 0) {
        n.at = at
        playing.push(n)
      },
      stop() {},
    }
    return n
  }
  const context = {
    currentTime: 0,
    sampleRate: 100,
    destination: speakers,
    createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => node({ type: 'noise', playbackRate: knob(1), frequency: knob(0) }),
    createOscillator: () => node({ type: 'sine', frequency: knob(440) }),
    createGain: () => node({ gain: knob(1) }),
    createBiquadFilter: () => node({ filter: true, type: 'lowpass', frequency: knob(350) }),
    createStereoPanner: () => node({ pan: knob(0) }),
  }
  /** Follows every sound on its way to the speakers. */
  const heard = () =>
    playing.map((s): Sound => {
      const out: Sound = { from: s.type, filter: '', loud: 1, pitch: s.frequency.value, side: 0, at: s.at }
      let n = s.to
      for (; n && n !== speakers; n = n.to) {
        if (n.gain) out.loud *= n.gain.value
        if (n.pan) out.side = n.pan.value
        if (n.filter) out.filter = n.type
      }
      if (!n) out.loud = 0
      return out
    })
  return { context: context as unknown as AudioContext, heard }
}
