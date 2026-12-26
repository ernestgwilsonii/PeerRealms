// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { needsWebGL, View } from '../../../web/src/app/view.ts'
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
  const open = (quality: Quality) => new View(document.createElement('canvas'), { ...quality }, true)
  /** A realm with grass, as far as the view looks at it. */
  const meadow = () =>
    ({
      scene: new THREE.Scene(),
      realm: { spawn: [50, 1, 50] },
      objects: { update: () => {} },
      scenery: { blades: { count: 1000 } },
    }) as unknown as Session

  test('fits the window, and shows more above and below when a phone is held upright', () => {
    const view = open(levels.low)
    const size = vi.spyOn(view.renderer, 'setSize')
    const turn = (width: number, height: number) => {
      vi.stubGlobal('innerWidth', width)
      vi.stubGlobal('innerHeight', height)
      dispatchEvent(new Event('resize'))
      expect(size).toHaveBeenLastCalledWith(width, height, false)
      // What the graphics card is told, from which the angles follow.
      const { elements } = view.camera.projectionMatrix
      expect(elements[5] / elements[0]).toBeCloseTo(width / height)
      return Math.atan(1 / elements[5]) * 2
    }
    view.begin()
    expect(size).toHaveBeenLastCalledWith(innerWidth, innerHeight, false)
    const upright = turn(390, 844)
    const sideways = turn(844, 390)
    expect(upright).toBeGreaterThan(sideways)
  })

  test('has effects at high quality only, and they stop when it is lowered', async () => {
    const plain = vi.spyOn(THREE.WebGPURenderer.prototype, 'render').mockReturnValue()
    const effects = vi.spyOn(THREE.RenderPipeline.prototype, 'render').mockReturnValue()
    const compile = vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockResolvedValue()
    const s = meadow()
    const view = open(levels.high)
    await view.prepare(s)
    // From about where you will arrive, so that the right things are ready.
    expect(view.camera.position.distanceTo(new THREE.Vector3(50, 1, 50))).toBeLessThan(10)
    expect(compile).not.toHaveBeenCalled()
    view.render(s.scene)
    expect(effects).toHaveBeenCalledTimes(1)
    expect(plain).not.toHaveBeenCalled()
    view.lower(s)
    expect(view.quality).toEqual(levels.medium)
    view.render(s.scene)
    expect(effects).toHaveBeenCalledTimes(1)
    expect(plain).toHaveBeenCalledExactlyOnceWith(s.scene, view.camera)
    // Without effects, everything is made ready before you see it.
    await view.prepare(s)
    expect(compile).toHaveBeenCalledExactlyOnceWith(s.scene, view.camera)
  })

  test('does not keep what it drew the effects of the last realm on: that is tens of megabytes', async () => {
    const made = new Set<object>()
    const freed = new Set<object>()
    const { setSize, dispose } = THREE.RenderTarget.prototype
    vi.spyOn(THREE.RenderTarget.prototype, 'setSize').mockImplementation(function (this: THREE.RenderTarget, ...size) {
      made.add(this)
      return setSize.apply(this, size)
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
