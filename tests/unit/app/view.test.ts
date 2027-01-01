// @vitest-environment happy-dom
import { uniform } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { needsWebGL, SILENT, View } from '../../../web/src/app/view.ts'
import { levels, type Quality } from '../../../web/src/game/quality.ts'
import type { Session } from '../../../web/src/game/session.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

/** What real browsers say about themselves. Since iOS 26, Safari no longer gives the version of iOS itself. */
const iphone = (safari: string, ios = '18_6') => ({
  userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS ${ios} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${safari} Mobile/15E148 Safari/604.1`,
  platform: 'iPhone',
  maxTouchPoints: 5,
})
const mac = (version: string, maxTouchPoints: number) => ({
  userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Safari/605.1.15`,
  platform: 'MacIntel',
  maxTouchPoints,
})
const chrome = (system: string, platform: string, maxTouchPoints: number) => ({
  userAgent: `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36`,
  platform,
  maxTouchPoints,
})
const windows = 'Windows NT 10.0; Win64; x64'

test.each([
  ['an iPhone on iOS 18, which has no WebGPU', iphone('Version/18.5', '18_5')],
  ['an iPhone on iOS 26.3, where it still crashes', iphone('Version/26.3')],
  ['Chrome on an iPhone, which hides the version of Safari', iphone('CriOS/143.0.7499.92')],
  ['an iPad on iPadOS 18, which says it is a Mac', mac('18.5', 5)],
  ['an iPad on iPadOS 26.3', mac('26.3', 5)],
])('WebGL 2 for %s', (_, browser) => {
  expect(needsWebGL(browser)).toBe(true)
})

test.each([
  ['an iPhone on iOS 26.4, the first good one', iphone('Version/26.4')],
  ['an iPhone on iOS 26.5', iphone('Version/26.5')],
  ['an iPhone on iOS 27', iphone('Version/27.0')],
  ['an iPad on iPadOS 26.5', mac('26.5', 5)],
  ['a real Mac', mac('26.3', 0)],
  ['Chrome on a PC', chrome(windows, 'Win32', 0)],
  ['Chrome on a laptop with a touch screen', chrome(windows, 'Win32', 10)],
  ['Chrome on an Android phone', chrome('Linux; Android 10; K', 'Linux armv81', 5)],
])('WebGPU for %s', (_, browser) => {
  expect(needsWebGL(browser)).toBe(false)
})

test('WebGL 2 anywhere, when the address asks for it', () => {
  expect(needsWebGL(chrome(windows, 'Win32', 0), true)).toBe(true)
})

describe('the picture', () => {
  // There is no graphics card here.
  beforeEach(() => {
    vi.spyOn(THREE.WebGPURenderer.prototype, 'render').mockReturnValue(undefined as never)
  })

  const open = (quality: Quality) => new View(document.createElement('canvas'), { ...quality }, true)
  /** A realm with grass, as far as the view looks at it. */
  const meadow = () =>
    ({
      scene: new THREE.Scene(),
      realm: { spawn: [50, 1, 50] },
      objects: { update: () => {} },
      scenery: { haze: uniform(0.001), blades: { count: 1000 } },
      samples: () => () => {},
    }) as unknown as Session

  test('has the size it is told, and shows more above and below when a phone is held upright', () => {
    const view = open(levels.low)
    const size = vi.spyOn(view.renderer, 'setSize')
    const turn = (width: number, height: number) => {
      view.resize({ width, height })
      expect(size).toHaveBeenLastCalledWith(width, height, false)
      // What the graphics card is told, from which the angles follow.
      const { elements } = view.camera.projectionMatrix
      expect(elements[5] / elements[0]).toBeCloseTo(width / height)
      return Math.atan(1 / elements[5]) * 2
    }
    // The page knows its size before the graphics card has answered.
    view.resize({ width: 1024, height: 768 })
    expect(size).not.toHaveBeenCalled()
    view.begin()
    expect(size).toHaveBeenLastCalledWith(1024, 768, false)
    // A page that is not shown has none, and no picture can be made for that.
    view.resize({ width: 0, height: 0 })
    expect(size).toHaveBeenLastCalledWith(1024, 768, false)
    const upright = turn(390, 844)
    const sideways = turn(844, 390)
    expect(upright).toBeGreaterThan(sideways)
  })

  test('does not keep a realm that you have left, although something was made there that others need as well', () => {
    const view = open(levels.low)
    const { resources } = view.renderer.info
    const [{ scene }, { camera }] = [meadow(), view]
    const call = { scene, camera, renderTarget: null, activeCubeFace: 0, activeMipmapLevel: 0 }
    for (const creator of [[call], [call, call], null]) resources.add({ type: 'textures', name: '', size: 1, creator })
    view.forget()
    expect([...resources].map(({ creator }) => creator)).toEqual([null, null, null])
  })

  test('shows everything larger for whoever aims, and as before when they stop', () => {
    const view = open(levels.low)
    const larger = () => view.camera.projectionMatrix.elements[5]
    view.resize({ width: 390, height: 844 })
    const upright = larger()
    const anew = vi.spyOn(view.camera, 'updateProjectionMatrix')
    view.enlarge(1)
    expect(anew, 'for most pictures there is nothing to work out').not.toHaveBeenCalled()
    view.enlarge(1.7)
    expect(larger() / upright).toBeCloseTo(1.7)
    // The phone is turned while they aim.
    view.resize({ width: 844, height: 390 })
    expect(view.height).toBe(390)
    const sideways = larger()
    view.enlarge(1.7)
    expect(larger() / sideways).toBeCloseTo(1.7)
    view.enlarge(1)
    expect(larger()).toBeCloseTo(sideways)
  })

  test('has its middle where it is told, however the phone is held and however large everything is', () => {
    const view = open(levels.low)
    const { camera } = view
    /** Where you see what the camera looks at, in points from the upper left corner. */
    const seen = (width: number, height: number) => {
      const { x, y } = new THREE.Vector3(0, 0, -10).applyMatrix4(camera.matrixWorld).project(camera)
      return [((1 + x) / 2) * width, ((1 - y) / 2) * height].map(Math.round)
    }
    camera.rotation.set(-0.3, 1, 0)
    camera.updateMatrixWorld()
    view.resize({ width: 390, height: 844 })
    const usual = camera.projectionMatrix.clone()
    expect(seen(390, 844)).toEqual([195, 422])
    view.center({ x: 195, y: 321 })
    expect(seen(390, 844)).toEqual([195, 321])
    // Nothing is larger, smaller or narrower for that.
    const [now, before] = [camera.projectionMatrix.elements, usual.elements]
    expect([now[0], now[5]]).toEqual([expect.closeTo(before[0]), expect.closeTo(before[5])])
    view.enlarge(1.7)
    expect(seen(390, 844)).toEqual([195, 321])
    view.enlarge(1)
    view.resize({ width: 844, height: 390 })
    view.center({ x: 381, y: 195 })
    expect(seen(844, 390)).toEqual([381, 195])
    const anew = vi.spyOn(camera, 'updateProjectionMatrix')
    view.center({ x: 381, y: 195 })
    expect(anew, 'for most pictures there is nothing to work out').not.toHaveBeenCalled()
    view.resize({ width: 390, height: 844 })
    view.center({ x: 195, y: 422 })
    expect(camera.projectionMatrix.elements).toEqual(usual.elements.map(v => expect.closeTo(v)))
  })

  test.each([true, false])(
    'is ready for what people may build, and nothing of that stays (it works: %s)',
    async works => {
      const compile = vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync')
      const s = meadow()
      const samples: string[] = []
      s.samples = () => {
        samples.push('a block')
        return () => void samples.pop()
      }
      const there: number[] = []
      compile.mockImplementation(async () => void there.push(samples.length))
      s.objects.update = () => {
        if (!works) throw new Error('broken')
      }
      await open(levels.low)
        .prepare(s)
        .catch(() => {})
      expect(there).toEqual(works ? [1, 1] : [])
      expect(samples).toEqual([])
    },
  )

  test('has effects at high quality only, and they stop when it is lowered', async () => {
    const plain = vi.mocked(THREE.WebGPURenderer.prototype.render)
    const effects = vi.spyOn(THREE.RenderPipeline.prototype, 'render').mockReturnValue()
    const compile = vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync')
    /** Where the pictures go for which it compiles. `null` is the screen. */
    const drawnOn: unknown[] = []
    compile.mockImplementation(async function (this: THREE.WebGPURenderer) {
      drawnOn.push(this.getRenderTarget())
    })
    const s = meadow()
    const view = open(levels.high)
    await view.prepare(s)
    // From about where you will arrive, so that the right things are ready.
    expect(view.camera.position.distanceTo(new THREE.Vector3(50, 1, 50))).toBeLessThan(10)
    // Everything is made ready before you see it, for the picture that the effects are laid over.
    expect(compile).toHaveBeenLastCalledWith(s.scene, view.camera)
    expect(drawnOn.at(-1)).toBeInstanceOf(THREE.RenderTarget)
    effects.mockClear()
    view.render(s.scene)
    expect(effects).toHaveBeenCalledTimes(1)
    expect(plain).not.toHaveBeenCalled()
    view.lower(s)
    expect(view.quality).toEqual(levels.medium)
    view.render(s.scene)
    expect(effects).toHaveBeenCalledTimes(1)
    expect(plain).toHaveBeenCalledExactlyOnceWith(s.scene, view.camera)
    await view.prepare(s)
    expect(compile).toHaveBeenLastCalledWith(s.scene, view.camera)
    expect(drawnOn.at(-1)).toBeNull()
  })

  test('does not lay the shade in far corners over the haze in front of them', async () => {
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockResolvedValue()
    const effects = vi.spyOn(THREE.RenderPipeline.prototype, 'render').mockReturnValue()
    const s = meadow()
    const view = open(levels.high)
    await view.prepare(s)
    const parts: unknown[] = []
    const { outputNode } = effects.mock.contexts[0] as THREE.RenderPipeline
    outputNode.traverse((part: unknown) => parts.push(part))
    expect(parts).toContain(s.scenery.haze)
  })

  /** Something in a realm, and whether it could be seen each time that the library was asked to get ready. */
  const watch = (s: Session, shown: boolean, thing: THREE.Object3D = new THREE.Mesh()) => {
    thing.visible = shown
    s.scene.add(new THREE.Group().add(thing))
    const told: string[] = []
    const note = (what: string) => {
      const { visible, frustumCulled } = thing
      told.push(`${what}: ${visible ? 'there' : 'hidden'}${frustumCulled ? ', if it is in view' : ''}`)
    }
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockImplementation(async () => note('compiled'))
    vi.mocked(THREE.WebGPURenderer.prototype.render).mockImplementation(() => note('drawn'))
    return { thing, told }
  }

  test.each([true, false])('is ready for what is behind you, or not shown for now (shown: %s)', async shown => {
    const s = meadow()
    const { thing, told } = watch(s, shown)
    await open(levels.low).prepare(s)
    // The library itself leaves both out, and then stops for a moment when you turn round. It never makes shadows
    // ready ahead of time. Only a picture does.
    expect(told).toEqual(['compiled: there', 'compiled: there', 'drawn: there'])
    expect([thing.visible, thing.frustumCulled]).toEqual([shown, true])
  })

  test('has as many lights as before: with another number, all that was made ready would be of no use', async () => {
    const s = meadow()
    const { told } = watch(s, false, new THREE.PointLight())
    await open(levels.low).prepare(s)
    expect(told.every(what => what.includes('hidden'))).toBe(true)
  })

  test('waits for your own figure and for models, and not for ever', async () => {
    vi.useFakeTimers()
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockResolvedValue()
    const drawn = vi.mocked(THREE.WebGPURenderer.prototype.render)
    let dress = () => {}
    const s = meadow()
    s.dressed = new Promise(r => {
      dress = r
    })
    const view = open(levels.low)
    void view.prepare(s)
    await vi.advanceTimersByTimeAsync(1000)
    expect(drawn).not.toHaveBeenCalled()
    dress()
    await vi.advanceTimersByTimeAsync(50)
    expect(drawn).toHaveBeenCalledTimes(1)
    // This one never comes.
    THREE.DefaultLoadingManager.itemStart('trees.glb')
    void view.prepare(meadow())
    await vi.advanceTimersByTimeAsync(2000)
    expect(drawn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(3000)
    expect(drawn).toHaveBeenCalledTimes(2)
    THREE.DefaultLoadingManager.itemEnd('trees.glb')
    vi.useRealTimers()
  })

  test.each([
    ['is patient with a slow graphics card that still answers', true, 60_000, false],
    ['gives up a graphics card that has fallen silent', false, 9000, true],
    ['does not mistake one late answer for silence', 'after 5 s', 20_000, false],
  ])('%s, by WebGPU and by WebGL', async (_, answers, time, silent) => {
    vi.useFakeTimers()
    // It never ends, also not on the silent one.
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockReturnValue(new Promise(() => {}))
    const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
    const answer = vi.fn(async (first: boolean) => {
      if (!answers) await new Promise(() => {})
      if (answers !== true && first) await wait(5000)
    })
    let asked = 0
    const device = { queue: { onSubmittedWorkDone: () => answer(!asked++) } }
    const gl = {
      SIGNALED: 1,
      flush: vi.fn(),
      deleteSync: () => {},
      fenceSync: () => {
        const fence = { done: 0 }
        void answer(!asked++).then(() => {
          fence.done = 1
        })
        return fence
      },
      getSyncParameter: (fence: { done: number }) => fence.done,
    }
    for (const card of [{ device }, { gl }]) {
      asked = 0
      const view = open(levels.low)
      Object.assign(view.renderer.backend, card)
      const told = vi.fn()
      view.onSilence = told
      const failed = vi.fn()
      view.prepare(meadow()).catch(e => failed(e.message))
      await vi.advanceTimersByTimeAsync(time)
      expect(asked).toBeGreaterThan(0)
      expect(told).toHaveBeenCalledTimes(silent ? 1 : 0)
      expect(failed.mock.calls).toEqual(silent ? [[SILENT]] : [])
    }
    // Without that a browser may keep the question to itself for ever.
    expect(gl.flush).toHaveBeenCalled()
    vi.useRealTimers()
  })

  test('is also ready for a car that arrives while the rest compiles', async () => {
    const s = meadow()
    const car = new THREE.Object3D()
    let here = false
    let ready = false
    s.objects.update = () => {
      if (here) s.scene.add(car)
    }
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockImplementation(async scene => {
      ready = scene.children.includes(car)
      here = true
    })
    await open(levels.low).prepare(s)
    expect(ready).toBe(true)
  })

  test('does not keep what it drew the effects of the last realm on: that is tens of megabytes', async () => {
    const freed = new Set<object>()
    const { setSize, dispose } = THREE.RenderTarget.prototype
    vi.spyOn(THREE.RenderTarget.prototype, 'setSize').mockImplementation(function (this: THREE.RenderTarget, ...size) {
      setSize.apply(this, size)
      freed.delete(this) // lets go of its old size only
    })
    vi.spyOn(THREE.RenderTarget.prototype, 'dispose').mockImplementation(function (this: THREE.RenderTarget) {
      freed.add(this)
      return dispose.call(this)
    })
    const view = open(levels.high)
    await view.prepare(meadow())
    expect(freed.size).toBe(0)
    await view.prepare(meadow())
    // The realm itself, the shade in corners, and several sizes of the glow.
    expect(freed.size).toBeGreaterThan(8)
  })

  test('gets easier to draw one level at a time, down to the lowest', () => {
    vi.stubGlobal('devicePixelRatio', 3)
    const s = meadow()
    const view = open(levels.medium)
    view.begin()
    expect(view.renderer.getPixelRatio()).toBe(levels.medium.maxPixelRatio)
    view.lower(s)
    expect(view.quality).toEqual(levels.low)
    expect(view.renderer.getPixelRatio()).toBe(levels.low.maxPixelRatio)
    const { blades } = s.scenery
    expect(blades!.count).toBeCloseTo((1000 * levels.low.grass) / levels.medium.grass)
    expect(localStorage.getItem('quality-auto')).toBe('low')
    const { count } = blades!
    view.lower(s)
    expect(view.quality).toEqual(levels.low)
    expect(blades!.count).toBe(count)
    expect(localStorage.getItem('quality-auto')).toBe('low')
  })
})
