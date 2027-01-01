// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { arrive } from '../../../tools/browser.mjs'
import type { Travel } from '../../../web/src/app/travel.ts'
import type { View } from '../../../web/src/app/view.ts'
import type { Builder } from '../../../web/src/game/build.ts'
import type { Session } from '../../../web/src/game/session.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import { soon } from '../../helpers/soon.ts'
import { moveTo, Net, openPage, siteFiles, speakers, standIns } from './setup.ts'

/** The whole page, started by main.ts and played with keys and clicks. */

// Models never load here, so say that yours has arrived. Everyone else's may stay on their way.
vi.mock(import('../../../web/src/game/avatars.ts'), async original => ({ ...(await original()), person: vi.fn() }))
// Nor does anybody wait for them. The tests of the view are about that.
vi.mock(import('../../../web/src/game/loading.ts'), () => ({ loaded: async () => {} }))

/** What the browser tests and tools/shot.mjs hold on to. */
interface Handle {
  session?: Session
  fps?: number
  address?: string
  renderer: View['renderer']
  camera: View['camera']
  quality: View['quality']
  controls: Controls
  builder: Builder
  enter: Travel['enter']
}
const game = () => (globalThis as unknown as { peerrealms: Handle }).peerrealms
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const shown = (id: string) => !$(id).closest('[hidden]')
/** The kinds of the things around you. */
const things = () => [...game().session!.objects.things.values()].map(t => t.kind)

const GARDEN = 'wss://far.example/ws/garden'
const PLAZA = 'wss://far.example/ws/plaza'
const flat = { terrain: { biome: 'neon', size: 80, height: 0 }, spawn: [0, 1, 6] }
const meadow = { address: 'realm:meadow', name: 'Meadow', description: 'Rolling hills', biome: 'meadow' }

let friends: Net
/** What the graphics driver answers when it is asked to start. */
let driver: () => Promise<void>
let draw: (() => void) | undefined
let listeners: Parameters<typeof removeEventListener>[]
let screen: { w: number; h: number }

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetModules()
  friends = new Net()
  friends.open(GARDEN, { name: 'Garden', description: 'Mind the roses', ...flat })
  driver = async () => {}
  draw = undefined
  // Every test starts a new page, and the old one must stop listening.
  listeners = []
  for (const at of [globalThis, document]) {
    const listen = at.addEventListener
    vi.spyOn(at, 'addEventListener').mockImplementation((...a: Parameters<typeof listen>) => {
      listeners.push(a as (typeof listeners)[number])
      listen.apply(at, a)
    })
  }
  // The screen has a size in browsers.
  screen = { w: 1280, h: 720 }
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => screen.w)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => screen.h)
  // The mouse is given to whoever asks for it, and taken back.
  let owner: Element | null = null
  const give = (to: Element | null) => {
    owner = to
    queueMicrotask(() => document.dispatchEvent(new Event('pointerlockchange')))
  }
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => owner })
  Element.prototype.requestPointerLock = async function () {
    give(this)
  }
  document.exitPointerLock = () => give(null)
})
afterEach(async () => {
  game()?.session?.leave()
  await vi.advanceTimersByTimeAsync(1000)
  for (const l of listeners) for (const at of [globalThis, document]) at.removeEventListener(...l)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  for (const made of ['pointerLockElement', 'hidden']) Reflect.deleteProperty(document, made)
})

/** Opens the page at this address, on a site with these files. The site lies below a path, as on GitHub Pages. */
async function visit(url: string, files: Record<string, unknown> = {}) {
  await moveTo(`http://localhost:3000/PeerRealms${url}`)
  openPage()
  standIns(friends, siteFiles({ 'realms/index.json': [], 'realms/meadow.json': { name: 'Meadow', ...flat }, ...files }))
  vi.spyOn(THREE.WebGPURenderer.prototype, 'init').mockImplementation(driver as never)
  vi.spyOn(THREE.WebGPURenderer.prototype, 'setAnimationLoop').mockImplementation(async frame => {
    draw = frame as () => void
  })
  // Loading the core here keeps real work out of the fake time.
  await import('../../helpers/core.ts')
  const { TabHost } = await import('../../../web/src/net/tab-host.ts')
  vi.spyOn(TabHost.prototype, 'open').mockImplementation(async function (this: InstanceType<typeof TabHost>) {
    this.address = `p2p:${this.room}~AbCdEfGhIjKlMnOpQrStUv`
    return this.address
  })
  await import('../../../web/src/main.ts')
}

/** Time passes: hosts work, and the page draws `fps` pictures a second. */
async function play(ms: number, fps = 60) {
  for (let t = 0; t < ms; t += 1000 / fps) {
    await vi.advanceTimersByTimeAsync(1000 / fps)
    friends.tick()
    draw?.()
  }
}

/** False when the page keeps the key from the browser. */
const key = (type: 'keydown' | 'keyup', code: string) =>
  document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }))
const press = (code: string) => {
  key('keydown', code)
  key('keyup', code)
}
async function hold(code: string, ms: number) {
  key('keydown', code)
  await play(ms)
  key('keyup', code)
}
/** A click with this button of the mouse, as a browser tells it. The first one on the game only gives it the mouse. */
async function click(button = 0) {
  for (const type of ['mousedown', 'mouseup'])
    $('view').dispatchEvent(new MouseEvent(type, { button, bubbles: true, cancelable: true }))
  await play(20)
}
/** A finger on the glass, above whatever is there. */
const finger = (type: string, id: number, x: number, y: number, on: HTMLElement = $('view')) =>
  on.dispatchEvent(
    new PointerEvent(`pointer${type}`, {
      pointerId: id,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  )
/** Pushes the stick on the screen this way for a while. `y` is forwards. */
async function walk(x: number, y: number, ms: number) {
  const { rest, radius } = game().controls.layout
  finger('down', 1, rest.x, rest.y)
  finger('move', 1, rest.x + x * radius, rest.y - y * radius)
  await play(ms)
  finger('up', 1, rest.x + x * radius, rest.y - y * radius)
}
/** Looks for the button that says this, and touches it. The browser sends no click for it. */
async function touch(says: string) {
  const b = [...$('hud').querySelectorAll('button')].find(b => !b.closest('[hidden]') && b.textContent === says)
  if (!b) throw new Error(`There is no button that says "${says}"`)
  finger('down', 9, 0, 0, b)
  finger('up', 9, 0, 0, b)
  // Without a style sheet they are all at one place, and two quick taps on that would count as one.
  await play(420)
}
/** So long takes the walk to where visitors may build, a few steps from the entrance. */
const AWAY = 1500
/** Presses the button that says this. */
const tap = (within: string, text: string) =>
  [...$(within).querySelectorAll('button')].find(b => b.textContent?.includes(text))!.click()
const drawn = () => vi.mocked(THREE.WebGPURenderer.prototype.render).mock

describe('opening the page', () => {
  test('takes a returning visitor with a link straight in', async () => {
    localStorage.setItem('name', 'Ann')
    await visit(`/?quality=low#${GARDEN}`)
    await play(1500)
    expect(shown('home')).toBe(false)
    expect(shown('hud')).toBe(true)
    expect($('realm-name').textContent).toBe('Garden')
    expect($('hint').textContent).toBe('Mind the roses')
    expect($('fade').classList.contains('on')).toBe(false)
    expect($('stats').textContent).toMatch(/^1 player · \d+ fps · \d+ ms$/)
  })

  test('is left as it is once the graphics driver has answered', async () => {
    await visit('/?quality=low')
    await play(13_000, 1)
    expect(location.search).toBe('?quality=low')
    expect($('error').hidden).toBe(true)
  })

  test('lets a new visitor with a link choose a name first', async () => {
    await visit(`/?quality=low#${GARDEN}`)
    await play(500)
    expect(shown('home')).toBe(true)
    expect(friends.calls).toEqual([])
    $<HTMLInputElement>('name').value = 'Bob'
    expect($('resume').textContent).toBe('Join this realm')
    $('resume').click()
    await play(1500)
    expect(shown('home')).toBe(false)
    const { name, key, color } = friends.calls[0].hello
    expect(name).toBe('Bob')
    expect(key).toMatch(/^[0-9a-f]{32}$/)
    expect(color).toMatch(/^#[0-9a-f]{6}$/)
    press('KeyM')
    expect($('resume').textContent).toBe('Back to Garden')
  })

  test('fills in the name from the address', async () => {
    localStorage.setItem('name', 'Ann')
    await visit('/?quality=low&name=Cat')
    expect($<HTMLInputElement>('name').value).toBe('Cat')
  })

  test.each(['100%', 'hello', 'realm:my%20realm'])('says so when a link is damaged: #%s', async hash => {
    localStorage.setItem('name', 'Ann')
    await visit(`/?quality=low#${hash}`)
    await play(500)
    expect(shown('home')).toBe(true)
    expect($('error').textContent).toBe('That link does not lead to a realm')
  })

  test('cannot be used for travelling before it is ready', async () => {
    const files = Promise.withResolvers<never[]>()
    await visit('/?quality=low', { 'realms/index.json': files.promise })
    expect($('places').hasAttribute('inert')).toBe(true)
    expect($('realms').textContent).toBe('Loading…')
    files.resolve([])
    await play(500)
    expect($('places').hasAttribute('inert')).toBe(false)
    expect($('realms').textContent).toBe('')
  })

  test('says so when the realm behind a link does not answer', async () => {
    localStorage.setItem('name', 'Ann')
    await visit('/?quality=low#wss://far.example/ws/nowhere')
    await play(1500)
    expect(shown('home')).toBe(true)
    expect($('error').textContent).toBe('There is no such realm, or its server cannot be reached')
    expect($('resume').hidden).toBe(true)
  })

  test('works in a browser that will not store anything', async () => {
    const refuse = () => {
      throw new DOMException('Access is denied for this document.', 'SecurityError')
    }
    vi.stubGlobal('localStorage', new Proxy({} as Storage, { get: refuse, ownKeys: refuse }))
    await visit('/?quality=low', { 'realms/index.json': [meadow] })
    await play(500)
    expect($('error').hidden).toBe(true)
    tap('realms', 'Meadow')
    await play(1500)
    expect($('realm-name').textContent).toBe('Meadow')
  })

  test('works on a site that offers no realms', async () => {
    await visit('/?quality=low', { 'realms/index.json': undefined })
    await play(500)
    expect(shown('home')).toBe(true)
    expect($('error').hidden).toBe(true)
    expect($('realms').children).toHaveLength(0)
  })

  test.each([
    ["this site's own relays, if the address names none", '/?quality=low&relay=', ['wss://relay.example']],
    ['the relay in the address', '/?quality=low&relay=ws://localhost:7790', ['ws://localhost:7790']],
    [
      'all relays in the address',
      '/?quality=low&relay=wss://one.example&relay=wss://two.example',
      ['wss://one.example', 'wss://two.example'],
    ],
  ])('lets friends find you through %s', async (_, url, relays) => {
    await visit(url, { 'realms/index.json': [meadow], 'network.json': { relays: ['wss://relay.example'] } })
    await play(500)
    tap('realms', 'Meadow')
    await play(1500)
    const { TabHost } = await import('../../../web/src/net/tab-host.ts')
    expect(TabHost.prototype.open).toHaveBeenCalledWith({
      relays,
      appId: 'peerrealms/v1',
      page: '',
      iceServers: expect.anything(),
    })
  })

  test('lists the realms of a site without a server', async () => {
    await visit('/?quality=low', { 'realms/index.json': [meadow] })
    await play(500)
    tap('realms', 'Rolling hills')
    await play(1500)
    expect(game().session?.realm.name).toBe('Meadow')
    // Friends can follow this address, unlike "realm:meadow" on somebody else's page.
    expect(game().address).toBe('p2p:meadow~AbCdEfGhIjKlMnOpQrStUv')
  })

  test('lists the realms of a central server, and plays there', async () => {
    friends.open('ws://localhost:3000/ws/meadow', { name: 'Meadow with others', ...flat })
    await visit('/?quality=low', { 'api/realms': [{ ...meadow, description: '3 people' }] })
    await play(500)
    tap('realms', '3 people')
    await play(1500)
    expect(game().session?.realm.name).toBe('Meadow with others')
    expect(game().address).toBe('realm:meadow')
  })

  test('says what went wrong when the 3D view does not start', async () => {
    driver = () => Promise.reject(new Error('No graphics card'))
    await visit('/?quality=low')
    await play(500)
    expect(shown('home')).toBe(true)
    expect($('error').textContent).toMatch(/^This browser cannot show 3D graphics/)
    expect($('places').hasAttribute('inert')).toBe(true)
    // And not a second time, when the wait for the driver would have been over.
    $('error').textContent = ''
    await play(13_000, 1)
    expect($('error').textContent).toBe('')
    expect(location.search).toBe('?quality=low')
  })

  test('does not blame the graphics driver for a slow connection', async () => {
    const people = Promise.withResolvers<unknown>()
    await visit('/?quality=low', { 'people/people.json': people.promise })
    await play(20_000, 1)
    expect(location.search).toBe('?quality=low')
    expect($('error').hidden).toBe(true)
    people.resolve([{ id: 'Rosa', name: 'Rosa', moves: 'women' }])
    await play(500)
    expect($('places').hasAttribute('inert')).toBe(false)
  })

  test('says so when something could not be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await visit('/?quality=low', { 'people/people.json': undefined })
    await play(500)
    expect($('error').textContent).toMatch(/^Something could not be loaded/)
    expect(console.error).toHaveBeenCalled()
  })

  test('comes back by itself when the graphics card has been reset', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    await visit('/?quality=low')
    await play(500)
    const lost = () => game().renderer.onDeviceLost({ api: 'WebGPU', message: 'gone', reason: null, originalEvent: {} })
    // But not for ever, if every new page loses it again.
    const age = vi.spyOn(performance, 'now').mockReturnValue(5000)
    lost()
    expect(reload).not.toHaveBeenCalled()
    expect($('error').textContent).toMatch(/^The graphics card stopped working/)
    age.mockReturnValue(60_000)
    lost()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test.each([
    ['tries WebGL', '/?quality=low', '?quality=low&webgl=1', ''],
    [
      'says so when WebGL does not help either',
      '/?webgl=1',
      '?webgl=1',
      'The graphics driver is not responding. Try restarting the browser.',
    ],
  ])('%s when the graphics driver never answers', async (_, url, search, error) => {
    driver = () => new Promise(() => {})
    await visit(url)
    await play(11_000, 1)
    expect(location.search).toBe(url.slice(1))
    expect($('error').textContent).toBe('')
    await play(2000, 1)
    expect(location.search).toBe(search)
    expect($('error').textContent).toBe(error)
  })
})

test('a graphics card that falls silent on the way into a realm is asked in another way, in the same realm', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.setItem('name', 'Ann')
  await visit(`/?quality=low#${GARDEN}`)
  vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockReturnValue(new Promise(() => {}))
  const queue = { onSubmittedWorkDone: () => new Promise(() => {}) }
  Object.assign(game().renderer.backend, { device: { queue } })
  await play(5000, 1)
  expect(location.search).toBe('?quality=low')
  await play(6000, 1)
  expect(location.search + location.hash).toBe(`?quality=low&webgl=1#${GARDEN}`)
})

test('the start page asks how you play, and hears of a controller by itself', async () => {
  let pads: unknown[] = []
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads })
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'getGamepads'))
  await visit('/?quality=low')
  await play(500)
  const { body } = document
  const choices = () => [...$('hand').querySelectorAll('label')].filter(l => !l.closest('[hidden]'))
  const lit = () => choices().flatMap(l => (l.querySelector('input')!.checked ? [l.textContent] : []))
  const answer = (text: string) =>
    choices()
      .find(l => l.textContent === text)!
      .querySelector('input')!
      .click()
  expect([lit(), body.className, body.dataset.hand]).toEqual([['Two hands', 'Right-handed'], '', ''])
  answer('One hand')
  answer('Left hand')
  expect([lit(), body.className, body.dataset.hand]).toEqual([['One hand', 'Left hand', 'Stick'], 'one-hand', 'left'])
  // The browser tells of a controller when a button is pressed. One that is still held then says nothing yet.
  for (const pressed of [true, false, true, false]) {
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed && i === 10, value: 0 }))
    pads = [{ index: 0, id: 'DualSense', mapping: 'standard', axes: [0, 0, 0, 0], buttons }]
    await play(100)
  }
  expect($('hand').textContent).toContain('Connected: PlayStation controller.')
  // The hand that is there for the screen holds the controller as well, until somebody says something else.
  expect(lit()).toEqual(['Controller', 'Left hand'])
  answer('Two hands')
  expect([lit(), body.className, body.dataset.hand]).toEqual([['Two hands', 'Right-handed'], '', ''])
})

describe('tools that wait for the page hear', () => {
  /** Asks the page again and again, as Playwright does. */
  const outside = {
    async waitForFunction(look: () => unknown) {
      for (let t = 0; t < 2000; t += 100) {
        const answer = look()
        if (answer) return { jsonValue: async () => answer }
        await play(100)
      }
      throw new Error('nothing happens')
    },
  }

  test('that the start page can be used', async () => {
    const files = Promise.withResolvers<never[]>()
    await visit('/?quality=low', { 'realms/index.json': files.promise })
    expect(await arrive(outside)).toBe('nothing happens')
    files.resolve([])
    expect(await arrive(outside)).toBe('')
  })

  test('that you are in the realm of the address', async () => {
    localStorage.setItem('name', 'Ann')
    const ready = Promise.withResolvers<void>()
    await visit(`/?quality=low#${GARDEN}`)
    vi.spyOn(THREE.WebGPURenderer.prototype, 'compileAsync').mockReturnValue(ready.promise as never)
    // While it gets ready to be drawn, a picture would show the start page.
    expect(await arrive(outside)).toBe('nothing happens')
    ready.resolve()
    expect(await arrive(outside)).toBe('')
    expect(game().session?.realm.name).toBe('Garden')
    expect(shown('home')).toBe(false)
  })

  test('why you do not get in', async () => {
    localStorage.setItem('name', 'Ann')
    await visit('/?quality=low#wss://far.example/ws/nowhere')
    expect(await arrive(outside)).toBe('There is no such realm, or its server cannot be reached')
  })
})

describe('playing', () => {
  beforeEach(async () => {
    localStorage.setItem('name', 'Ann')
    await visit(`/?quality=low#${GARDEN}`)
    await play(1500)
  })

  test('W walks forward, and the camera follows', async () => {
    const from = game().session!.position.z
    await hold('KeyW', 1000)
    const { position } = game().session!
    expect(position.z).toBeLessThan(from - 3)
    expect(game().camera.position.z).toBeGreaterThan(position.z + 3)
    press('KeyN')
    await play(100)
    expect(game().camera.position.distanceTo(position)).toBeLessThan(1)
    press('KeyN')
    await play(1000)
    expect(game().camera.position.distanceTo(position)).toBeGreaterThan(3)
  })

  test('your own figure is in the picture, but never in front of your eyes', async () => {
    const seen = () => game().session!.self!.group.visible
    const each = [seen()]
    for (let i = 0; i < 2; i++) {
      press('KeyN')
      await play(100)
      each.push(seen())
    }
    expect(each).toEqual([true, false, true])
    // A wall right behind you pushes the camera into your back.
    const wall = { id: 'wall', kind: 'box', pos: [0, 2, 7.2], size: [8, 4, 0.4] }
    friends.open(PLAZA, { name: 'Plaza', ...flat, objects: [wall] })
    void game().enter(PLAZA)
    await play(1500)
    expect(seen()).toBe(false)
    await hold('KeyW', 1000)
    await play(500)
    expect(seen()).toBe(true)
  })

  test('the corner says how many pictures there are in a second, and is written twice in it', async () => {
    await play(3000)
    expect($('stats').textContent).toMatch(/^1 player · (59|60|61) fps · \d+ ms$/)
    let written = 0
    const watch = new MutationObserver(changes => {
      written += changes.filter(({ addedNodes }) => addedNodes.length).length
    })
    watch.observe($('stats'), { childList: true })
    await play(4000)
    watch.disconnect()
    expect(written).toBeGreaterThan(6)
    expect(written).toBeLessThan(10)
  })

  test('you move evenly, also on a screen that is faster than the game', async () => {
    key('keydown', 'KeyW')
    await play(1000)
    const places: number[] = []
    for (let i = 0; i < 40; i++) {
      await play(1, 144) // one picture
      places.push(game().session!.position.z)
    }
    key('keyup', 'KeyW')
    const strides = places.slice(1).map((z, i) => places[i] - z)
    expect(Math.min(...strides)).toBeGreaterThan(Math.max(...strides) * 0.8)
  })

  test('you see the realm you are in, and nothing while you travel', async () => {
    await play(100)
    const { calls } = drawn()
    expect(calls.at(-1)![0]).toBe(game().session!.scene)
    expect(calls.at(-1)![1]).toBe(game().camera)
    friends.open(PLAZA, { name: 'Plaza', ...flat })
    void game().enter(PLAZA)
    const before = calls.length
    await play(200)
    expect(calls).toHaveLength(before)
    await play(1500)
    expect(calls.at(-1)![0]).toBe(game().session!.scene)
  })

  test('a tab that was asleep does not catch up on everything it missed', async () => {
    const steps = vi.spyOn(game().session!, 'step')
    await vi.advanceTimersByTimeAsync(60_000)
    draw!()
    expect(steps.mock.calls.length).toBeGreaterThan(0)
    expect(steps.mock.calls.length).toBeLessThan(20)
  })

  test.each(['Enter', 'KeyT'])('after %s everyone hears what you say, and the keys are yours again', async code => {
    const line = $<HTMLInputElement>('chat-text')
    const say = async (text: string) => {
      line.value = text
      const sent = new Event('submit', { cancelable: true })
      $('chat').dispatchEvent(sent)
      // Or the browser would load the page again.
      expect(sent.defaultPrevented).toBe(true)
      await play(200)
    }
    await hold('KeyW', 200)
    key('keydown', 'KeyW')
    // In a browser this very key would go on into the line: Enter would send nothing, and T would be its first letter.
    expect(key('keydown', code)).toBe(false)
    key('keyup', code)
    expect(document.activeElement).toBe(line)
    // You do not walk on while you type.
    const from = game().session!.position.clone()
    await play(500)
    expect(game().session!.position.distanceTo(from)).toBeLessThan(1)
    const sent = vi.spyOn(game().session!, 'send')
    await say('  ')
    expect(sent).not.toHaveBeenCalledWith(expect.objectContaining({ t: 'chat' }))
    await say('hello')
    expect($('log').textContent).toBe('Ann: hello')
    expect(line.value).toBe('')
    expect(document.activeElement).not.toBe(line)
  })

  test('Escape leaves the chat, and the line is still there when you come back', () => {
    const line = $<HTMLInputElement>('chat-text')
    press('KeyT')
    line.value = 'wait for'
    line.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    expect(document.activeElement).not.toBe(line)
    expect(line.value).toBe('wait for')
    expect(shown('home')).toBe(false)
  })

  test('you read who comes and goes beside the chat, not in the middle of the screen', async () => {
    const { Session } = await import('../../../web/src/game/session.ts')
    let bob: Session | undefined
    void friends.dial(GARDEN, { name: 'Bob', color: '#00ff00', key: 'b' }).then(link => {
      bob = new Session(GARDEN, link)
    })
    await play(300)
    // Somebody who has only connected is not there yet. The first step counts.
    expect($('log').textContent).toBe('')
    bob!.step(0, 0, 0, 0)
    await play(300)
    bob!.leave()
    await play(300)
    expect([...$('log').children].map(line => line.textContent)).toEqual(['Bob joined', 'Bob left'])
    expect($('hint').textContent).toBe('Mind the roses')
  })

  test('the realm tells you when something is not allowed', async () => {
    friends.open(PLAZA, {
      name: 'Plaza',
      ...flat,
      rules: { build: 'own' },
      objects: [{ id: 'wall', kind: 'box', pos: [0, 2, 0], size: [12, 4, 1] }],
    })
    await Promise.all([game().enter(PLAZA), play(1500)])
    await hold('KeyW', 100)
    press('KeyB')
    press('KeyX')
    await play(300)
    expect(things()).toEqual(['box'])
    expect($('hint').textContent).toBe('You can only remove things you built')
    expect($('log').textContent).toBe('')
  })

  test('1 to 6 are gestures, and no other key is', () => {
    const sent = vi.spyOn(game().session!, 'send')
    for (const code of ['Digit0', 'Digit1', 'Digit6', 'Digit7']) press(code)
    expect(sent.mock.calls).toEqual([[{ t: 'emote', id: 0 }], [{ t: 'emote', id: 5 }]])
  })

  test('M opens the start page, and you stand still meanwhile', async () => {
    press('KeyM')
    expect(shown('home')).toBe(true)
    const from = game().session!.position.z
    await hold('KeyW', 500)
    expect(game().session!.position.z).toBeCloseTo(from, 1)
    $('resume').click()
    await hold('KeyW', 500)
    expect(game().session!.position.z).toBeLessThan(from - 1)
  })

  test.each(['KeyM', 'Escape'])('%s closes it again, but not while you type your name', code => {
    press('KeyM')
    expect(document.activeElement).toBe($('resume'))
    const typed = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true })
    $('name').dispatchEvent(typed)
    expect(shown('home')).toBe(true)
    press(code)
    expect(shown('home')).toBe(false)
    expect(game().controls.enabled).toBe(true)
  })

  test.each(['KeyM', 'Escape'])('you do not walk about behind an open window, and %s closes only that', async code => {
    const dialog = $<HTMLDialogElement>('dialog')
    $('b-share').click()
    await vi.waitFor(() => expect(dialog.open).toBe(true))
    expect(game().controls.enabled).toBe(false)
    const from = game().session!.position.z
    await hold('KeyW', 500)
    expect(game().session!.position.z).toBeCloseTo(from, 1)
    press(code)
    expect(dialog.open).toBe(false)
    expect(shown('home')).toBe(false)
    await hold('KeyW', 500)
    expect(game().session!.position.z).toBeLessThan(from - 1)
  })

  test.each([
    ['X', () => press('KeyX')],
    ['a right-click', () => click(2)],
  ])('B, a piece and a click build something, and %s takes it away again', async (_, remove) => {
    const { mouse } = game().controls
    await click()
    expect(mouse.state).toBe('locked')
    await hold('KeyW', AWAY)
    press('KeyB')
    await play(20)
    expect(shown('palette')).toBe(true)
    // You need it to choose a piece.
    expect(mouse.state).toBe('free')
    tap('pieces', 'Crate')
    press('KeyR')
    expect(game().builder.turn).toBe(45)
    // Look down at the ground in front of you.
    game().controls.pitch = -0.7
    await play(200)
    await click()
    await play(300)
    expect(things(), 'that click only gave the mouse back to the game').toEqual([])
    await click()
    await play(300)
    expect(things()).toEqual(['crate'])
    await click(1) // the middle button
    await play(300)
    expect(things()).toEqual(['crate'])
    await remove()
    await play(300)
    expect(things()).toEqual([])
    press('KeyB')
    expect(shown('palette')).toBe(false)
  })

  test('Backspace takes you back to where you arrived', async () => {
    const start = game().session!.position.clone()
    await hold('KeyW', 1500)
    expect(game().session!.position.distanceTo(start)).toBeGreaterThan(4)
    press('Backspace')
    await play(500)
    expect(game().session!.position.distanceTo(start)).toBeLessThan(3)
  })

  test('an address bar without an address leaves you where you are', () => {
    location.hash = ''
    dispatchEvent(new Event('hashchange'))
    expect($('fade').classList.contains('on')).toBe(false)
  })

  test('a link in the address bar takes you to another realm, where you start by walking', async () => {
    friends.open(PLAZA, { name: 'Plaza', ...flat })
    press('KeyB')
    location.hash = `#${PLAZA}`
    dispatchEvent(new Event('hashchange'))
    await play(1500)
    expect($('realm-name').textContent).toBe('Plaza')
    expect(shown('palette')).toBe(false)
  })
})

describe('in a realm with weapons', () => {
  const armed = { ...flat, rules: { weapons: 'practice' } }
  const go = async (address: string) => {
    void game().enter(address)
    await play(1500)
    return [$('realm-name').textContent, game().controls.mechanics] as const
  }

  test('you keep what you carry when you choose the one in which you are once more', async () => {
    localStorage.setItem('name', 'Ann')
    await visit('/?quality=low#realm:range', {
      'realms/range.json': { name: 'Range', ...armed },
      'realms/yard.json': { name: 'Yard', ...armed },
    })
    await play(1500)
    const mine = game().controls.mechanics!
    mine.ask({ request: 1, revision: mine.revision, action: 'equip', id: 'rifle' })
    press('KeyM')
    const [name, again] = await go('realm:range')
    expect([name, again === mine, again?.weapon?.name, shown('home')]).toEqual(['Range', true, 'Rifle', false])
    // In another one, and where there are none, that is different.
    const [yard, others] = await go('realm:yard')
    expect([yard, others === mine, others?.weapon?.name]).toEqual(['Yard', false, 'Pistol'])
    expect(await go(GARDEN)).toEqual(['Garden', undefined])
  })
})

describe('on a phone', () => {
  beforeEach(async () => {
    screen = { w: 390, h: 844 }
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    localStorage.setItem('name', 'Ann')
    friends.open(GARDEN, { name: 'Garden', ...flat, objects: [{ id: 'taxi', kind: 'car', pos: [2, 0, 6] }] })
    await visit(`/?quality=low#${GARDEN}`)
    await play(1500)
  })

  test('buttons build, without advice about a mouse', async () => {
    await touch('Actions')
    tap('sheet', 'Build')
    await play(100)
    expect($('hint').textContent).not.toMatch(/click/)
    await touch('Block')
    tap('sheet', 'Crate')
    await walk(0, 1, AWAY)
    game().controls.pitch = -0.7
    await play(200)
    await touch('Place')
    await play(300)
    expect(things()).toEqual(['car', 'crate'])
    await touch('Remove')
    await play(300)
    expect(things()).toEqual(['car'])
  })

  test('one thumb walks round something while the other looks at it, and each can let go by itself', async () => {
    const { controls } = game()
    const { layout } = controls
    const at = () => game().session!.position.clone()
    const { x, z } = at()
    // To the right with the left thumb.
    finger('down', 1, layout.rest.x, layout.rest.y)
    finger('move', 1, layout.rest.x + layout.radius, layout.rest.y)
    await play(200)
    expect(at().x).toBeGreaterThan(x + 0.5)
    expect(at().z).toBeCloseTo(z, 1)
    // The right thumb turns the view to the left at the same time.
    finger('down', 2, 330, 300)
    for (let i = 1; i <= 20; i++) {
      finger('move', 2, 330 - i * 5, 300)
      await play(16)
    }
    const { yaw } = controls
    expect(yaw).not.toBeCloseTo(0, 1)
    const before = at()
    await play(200)
    expect(at().distanceTo(before)).toBeGreaterThan(0.5)
    // The first goes, and the view still follows the second.
    finger('up', 1, layout.rest.x + layout.radius, layout.rest.y)
    await play(500)
    const stands = at()
    finger('move', 2, 330, 300)
    await play(200)
    expect(controls.yaw).not.toBeCloseTo(yaw, 1)
    expect(at().distanceTo(stands)).toBeLessThan(0.05)
    finger('up', 2, 330, 300)
  })

  describe('at the wheel', () => {
    /** The angle from where the car goes to where you look, in radians. */
    const aside = () => {
      const { yaw } = game().controls
      const { heading } = game().session!.driving!
      return Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading))
    }
    const heading = () => game().session!.driving!.heading
    beforeEach(async () => {
      await walk(1, 0, 200)
      await touch('Enter driver seat')
      await play(600)
      expect(game().session!.driving?.seat).toBe(0)
    })

    test('the view goes round every bend while the thumbs only steer and rest on Go', async () => {
      const { rest, radius } = game().controls.layout
      finger('down', 9, 330, 700, $('gas'))
      await play(1500)
      finger('down', 1, rest.x, rest.y)
      finger('move', 1, rest.x + radius, rest.y)
      await play(2500)
      // Far round by now, and the camera with it.
      expect(Math.abs(heading())).toBeGreaterThan(1)
      expect(Math.abs(aside())).toBeLessThan(0.6)
      finger('move', 1, rest.x, rest.y)
      await play(1500)
      expect(Math.abs(aside())).toBeLessThan(0.05)
    })

    test('the view stays where you turned it, also round a bend, until you want it straight ahead', async () => {
      const { controls } = game()
      const { rest, radius } = controls.layout
      finger('down', 9, 330, 700, $('gas'))
      await play(300)
      // The thumb on Go looks to the left, and stays where it is then.
      for (let i = 1; i <= 20; i++) finger('move', 9, 330 - 5 * i, 700, $('gas'))
      await play(100)
      const wanted = aside()
      expect(wanted).toBeGreaterThan(0.6)
      // Longer than the camera waits in any case.
      await play(1300)
      expect(aside()).toBeCloseTo(wanted, 2)
      const before = heading()
      finger('down', 1, rest.x, rest.y)
      finger('move', 1, rest.x + radius, rest.y)
      await play(1300)
      finger('up', 1, rest.x + radius, rest.y)
      expect(Math.abs(heading() - before)).toBeGreaterThan(0.5)
      await play(800)
      expect(aside()).toBeCloseTo(wanted, 1)
      controls.look.recenter(heading())
      await play(1500)
      expect(Math.abs(aside())).toBeLessThan(0.05)
    })

    test('a calm camera never turns by itself', async () => {
      const { controls } = game()
      controls.preferences.change({ calm: true })
      const { rest, radius } = controls.layout
      const { yaw } = controls
      finger('down', 9, 330, 700, $('gas'))
      finger('down', 1, rest.x, rest.y)
      finger('move', 1, rest.x + radius, rest.y)
      await play(2500)
      expect(Math.abs(heading())).toBeGreaterThan(0.5)
      expect(controls.yaw).toBe(yaw)
    })
  })

  test('locking it while you walk makes you stand at once, for the others too, and you do not walk on afterwards', async () => {
    const { rest, radius } = game().controls.layout
    const at = () => game().session!.position.clone()
    finger('down', 1, rest.x, rest.y)
    finger('move', 1, rest.x, rest.y - radius)
    await play(300)
    const steps = vi.spyOn(game().session!, 'step')
    let hidden = true
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    document.dispatchEvent(new Event('visibilitychange'))
    // No picture is drawn from now on, so this is the last that the host hears.
    expect(steps.mock.calls).toEqual([[0, 0, expect.any(Number), 0]])
    await vi.advanceTimersByTimeAsync(5000)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(steps).toHaveBeenCalledTimes(1)
    // Nobody ever tells that the thumb is gone.
    await play(200)
    const from = at()
    await play(500)
    expect(at().distanceTo(from)).toBeLessThan(0.05)
    await walk(0, 1, 500)
    expect(at().distanceTo(from)).toBeGreaterThan(1)
  })

  test('buttons say what they do without naming a key', async () => {
    await walk(1, 0, 200)
    await play(600)
    expect($('use').textContent).toBe('Enter driver seat')
  })

  test('a button opens the start page', async () => {
    await touch('Menu')
    expect(shown('home')).toBe(true)
  })

  test('the invitation goes to the apps you share things with, or can be copied', async () => {
    const invite = async () => {
      await touch('Actions')
      tap('sheet', 'Invite')
      await soon(() => expect($<HTMLDialogElement>('dialog').open).toBe(true))
    }
    await invite()
    // This browser has no such list of apps.
    expect($('dialog').textContent).toContain('Copy link')
    tap('dialog', 'Close')
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    await invite()
    tap('dialog', 'Share link')
    expect(share).toHaveBeenCalledWith({ title: 'Garden', url: `http://localhost:3000/PeerRealms/#${GARDEN}` })
    Reflect.deleteProperty(navigator, 'share')
  })
})

test('an orb you walk into is yours, which you see and hear', async () => {
  localStorage.setItem('name', 'Ann')
  const { notes } = speakers()
  friends.open(GARDEN, { name: 'Garden', ...flat, objects: [{ id: 'orb', kind: 'orb', pos: [0, 1, 3] }] })
  await visit(`/?quality=low#${GARDEN}`)
  await play(1500)
  await hold('KeyW', 1000)
  expect($('hint').textContent).toBe('✨ 1')
  expect(notes).toHaveLength(2)
  // Somebody else's is theirs alone.
  game().session!.events!.orb(false, 7)
  expect($('hint').textContent).toBe('✨ 1')
  expect(notes).toHaveLength(2)
})

test('walking into a PeerGate brings you to another realm, with a way back', async () => {
  localStorage.setItem('name', 'Ann')
  const { notes } = speakers()
  const gate = { id: 'gate', kind: 'peergate', pos: [0, 0, 0], to: 'realm:plaza' }
  friends.open(GARDEN, { name: 'Garden', ...flat, objects: [gate] })
  friends.open(PLAZA, { name: 'Plaza', ...flat })
  await visit(`/?quality=low#${GARDEN}`)
  await play(1500)
  await hold('KeyW', 2500)
  expect($('realm-name').textContent).toBe('Plaza')
  expect(notes).toHaveLength(3)
  expect(game().session?.objects.gates.has('back')).toBe(true)
  // It stands behind you.
  await hold('KeyS', 3000)
  expect($('realm-name').textContent).toBe('Garden')
})

test('a PeerGate you build can lead to every realm you know, except the one you are in', async () => {
  localStorage.setItem('name', 'Ann')
  const neon = { address: 'realm:neon', name: 'Neon' }
  localStorage.setItem('visited', JSON.stringify([{ address: PLAZA, name: 'Plaza' }, neon]))
  await visit(`/?quality=low#${GARDEN}`, { 'api/realms': [{ ...neon, description: '', biome: 'neon' }] })
  await play(1500)
  await hold('KeyW', AWAY)
  press('KeyB')
  tap('pieces', 'PeerGate')
  game().controls.pitch = -0.7
  await play(200)
  await click()
  await click()
  await play(100)
  const choices = [...$('dialog').querySelectorAll('option')].map(o => [o.value, o.textContent])
  expect(choices).toEqual([
    ['', 'Choose a realm you know…'],
    // In somebody else's realm, "realm:neon" would be a neighbour of theirs.
    ['ws://localhost:3000/ws/neon', 'Neon'],
    [PLAZA, 'Plaza'],
  ])
  const pick = $('dialog').querySelector('select')!
  pick.value = PLAZA
  pick.dispatchEvent(new Event('change'))
  tap('dialog', 'Place it')
  await play(300)
  const gates = [...game().session!.objects.gates.values()]
  expect(gates.map(g => [g.title, g.thing.to])).toEqual([['Plaza', PLAZA]])
})

test('getting into a car, driving about, and getting out again', async () => {
  localStorage.setItem('name', 'Ann')
  speakers()
  friends.open(GARDEN, { name: 'Garden', ...flat, objects: [{ id: 'taxi', kind: 'car', pos: [2, 0, 6] }] })
  await visit(`/?quality=low#${GARDEN}`)
  const { EngineSound } = await import('../../../web/src/game/engine-sound.ts')
  const { WeatherSound } = await import('../../../web/src/game/weather.ts')
  const engine = vi.spyOn(EngineSound.prototype, 'update').mock
  const weather = vi.spyOn(WeatherSound.prototype, 'update').mock
  await play(1500)
  await hold('KeyD', 200)
  await play(600)
  expect(shown('use')).toBe(true)
  expect($('use').textContent).toBe('Enter driver seat E')
  expect(weather.lastCall).toEqual([true])
  press('KeyE')
  await play(800)
  expect(shown('use')).toBe(false)
  expect($('exit').textContent).toBe('Get out E')
  expect($('stats').textContent).toBe('Drive · 0 km/h')
  const gas = () => engine.lastCall!.at(-1)
  expect(gas()).toBe(false)

  // The camera comes round behind the car, but not while you look about.
  const { controls } = game()
  await hold('ArrowLeft', 400)
  const { yaw } = controls
  expect(yaw).toBeGreaterThan(0.5)
  key('keydown', 'KeyW')
  await play(600)
  expect(controls.yaw).toBeCloseTo(yaw)
  const before = weather.calls.length
  await play(2000)
  expect(Math.abs(controls.yaw)).toBeLessThan(0.1)
  expect($('stats').textContent).toMatch(/^Drive · [1-9]\d* km\/h$/)
  // In a car it is written five times a second.
  expect(Math.abs(weather.calls.length - before - 10)).toBeLessThan(2)
  expect(gas()).toBe(true)
  key('keyup', 'KeyW')

  // Too fast to get out, and the page says so.
  press('KeyE')
  await play(300)
  expect(shown('exit')).toBe(true)
  expect($('hint').textContent).toBe('Too fast to get out. Brake first')
  await hold('Space', 2500)
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  $('exit').dispatchEvent(down)
  // It does not get the focus, or the space bar would press it again.
  expect(down.defaultPrevented).toBe(true)
  $('exit').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  await play(1000)
  expect(shown('exit')).toBe(false)
  expect(shown('use')).toBe(true)
  // A few steps on there is no car to get into.
  await hold('KeyS', 2000)
  await play(600)
  expect(shown('use')).toBe(false)
})

test('a passenger looks where the car is going', async () => {
  localStorage.setItem('name', 'Ann')
  friends.open(GARDEN, { name: 'Garden', ...flat, objects: [{ id: 'taxi', kind: 'car', pos: [2, 0, 6] }] })
  await visit(`/?quality=low#${GARDEN}`)
  await play(1500)
  const { Session } = await import('../../../web/src/game/session.ts')
  let bob: Session | undefined
  void friends.dial(GARDEN, { name: 'Bob', color: '#00ff00', key: 'b' }).then(link => {
    bob = new Session(GARDEN, link)
  })
  await play(300)
  /** Bob keeps pushing his stick this way. */
  const together = async (ms: number, x: number, z: number) => {
    for (let t = 0; t < ms; t += 1000 / 60) {
      bob!.step(x, z, 0, 0)
      await play(1)
    }
  }
  // He gets in first, so he drives.
  await together(200, 1, 0)
  bob!.send({ t: 'use' })
  await together(200, 0, 0)
  await hold('KeyD', 200)
  press('KeyE')
  await together(300, 0, 0)
  expect(game().session!.driving?.seat).toBe(1)
  await together(3000, 1, -1)
  const { heading } = game().session!.driving!
  // Round the corner, and so is the camera.
  expect(Math.cos(heading)).toBeLessThan(0.7)
  expect(Math.cos(game().controls.yaw - heading)).toBeGreaterThan(0.8)
})

describe('a device that cannot keep up', () => {
  /** Long enough for the resolution to come down and not be enough. */
  const struggle = () => play(20_000, 20)

  test('gets less detail, now and on the next visit', async () => {
    localStorage.setItem('name', 'Ann')
    localStorage.setItem('quality-auto', 'medium')
    await visit(`/#${GARDEN}`)
    await play(1500)
    expect(game().quality.name).toBe('medium')
    await struggle()
    expect(game().quality.name).toBe('low')
    expect(localStorage.getItem('quality-auto')).toBe('low')
  })

  test.each([
    ['in the settings', '/', 'medium'],
    ['in the address', '/?quality=medium', ''],
  ])('keeps the detail that you asked for %s', async (_, url, setting) => {
    localStorage.setItem('name', 'Ann')
    localStorage.setItem('quality', setting)
    await visit(`${url}#${GARDEN}`)
    await play(1500)
    await struggle()
    expect(game().quality.name).toBe('medium')
  })
})

test('the test player walks by itself', async () => {
  localStorage.setItem('name', 'Ann')
  await visit(`/?quality=low&bot=1#${GARDEN}`)
  await play(1500)
  const from = game().session!.position.clone()
  const { yaw } = game().controls
  await play(1000)
  expect(game().session!.position.distanceTo(from)).toBeGreaterThan(2)
  // In a wide circle, so that it never leaves.
  expect(game().controls.yaw - yaw).toBeCloseTo(0.36, 1)
})

test('with ?debug in the address you see what the controls are doing, also before you are anywhere', async () => {
  localStorage.setItem('name', 'Ann')
  await visit('/?quality=low&debug')
  await play(500)
  const nowhere = $('debug').textContent
  await Promise.all([game().enter(GARDEN), play(1500)])
  await hold('KeyW', 500)
  expect($('debug').textContent).not.toBe(nowhere)
})

test('browser tests and screenshots find what they need', async () => {
  await visit('/?quality=low')
  await play(500)
  expect(Object.keys(game()).sort()).toEqual(
    ['address', 'builder', 'camera', 'controls', 'enter', 'fps', 'play', 'quality', 'renderer', 'session'].sort(),
  )
  expect(game().quality.name).toBe('low')
  expect(game().session).toBeUndefined()
  await Promise.all([game().enter(GARDEN), play(1500)])
  expect(game().session?.realm.name).toBe('Garden')
  expect(game().address).toBe(GARDEN)
  expect(game().fps).toBeGreaterThan(30)
})

test('a field takes as many letters as a realm keeps', async () => {
  const long = 'x'.repeat(999)
  const most = (id: string) => $<HTMLInputElement>(id).maxLength
  await visit(`/?quality=low&name=${long}`)
  await play(500)
  await Promise.all([game().enter(GARDEN), play(1500)])
  const { session } = game()
  expect(session!.players.get(session!.id)!.name).toHaveLength(most('name'))
  session!.send({ t: 'chat', text: long })
  await play(100)
  expect($('log').querySelector('b')!.nextSibling!.textContent).toHaveLength(most('chat-text'))
  const { core } = await import('../../helpers/core.ts')
  expect(JSON.parse(core.clean_realm(JSON.stringify({ name: long }))).name).toHaveLength(most('new-name'))
})

test('every button in the page says whether it sends a form', () => {
  openPage()
  const buttons = [...document.querySelectorAll('button')]
  expect(buttons.length).toBeGreaterThan(5)
  expect(buttons.filter(b => !b.hasAttribute('type')).map(b => b.id)).toEqual([])
})
