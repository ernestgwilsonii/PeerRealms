// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { arrive } from '../../../tools/browser.mjs'
import type { Travel } from '../../../web/src/app/travel.ts'
import type { View } from '../../../web/src/app/view.ts'
import type { Builder } from '../../../web/src/game/build.ts'
import type { Controls } from '../../../web/src/game/controls.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { soon } from '../../helpers/soon.ts'
import { moveTo, Net, openPage, siteFiles, speakers, standIns } from './setup.ts'

/** The whole page, started by main.ts and played with keys and clicks. */

// Models never load here, so say that yours has arrived. Everyone else's may stay on their way.
vi.mock(import('../../../web/src/game/avatars.ts'), async original => ({ ...(await original()), person: vi.fn() }))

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

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetModules()
  friends = new Net()
  friends.open(GARDEN, { name: 'Garden', description: 'Mind the roses', ...flat })
  driver = async () => {}
  draw = undefined
  // Every test starts a new page, and the old one must stop listening.
  listeners = []
  const listen = globalThis.addEventListener
  vi.stubGlobal('addEventListener', (...a: Parameters<typeof listen>) => {
    listeners.push(a as (typeof listeners)[number])
    listen(...a)
  })
})
afterEach(async () => {
  game()?.session?.leave()
  await vi.advanceTimersByTimeAsync(1000)
  for (const l of listeners) removeEventListener(...l)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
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
    expect($('stats').textContent).toMatch(/^\d+ fps · \d+ ms · 1 player$/)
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
    press('KeyV')
    await play(100)
    expect(game().camera.position.distanceTo(position)).toBeLessThan(1)
    press('KeyV')
    await play(1000)
    expect(game().camera.position.distanceTo(position)).toBeGreaterThan(3)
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
    line.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }))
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

  test.each(['KeyM', 'Escape'])('%s does not let you walk about behind an open window', async code => {
    $('b-share').click()
    await vi.waitFor(() => expect($<HTMLDialogElement>('dialog').open).toBe(true))
    press(code)
    expect(game().controls.enabled).toBe(false)
  })

  test.each([
    ['X', () => press('KeyX')],
    ['a right-click', () => game().controls.onClick(2)],
  ])('B, a piece and a click build something, and %s takes it away again', async (_, remove) => {
    await hold('KeyW', AWAY)
    const free = vi.spyOn(game().controls, 'release')
    press('KeyB')
    expect(shown('palette')).toBe(true)
    // Or the click meant for a piece would build another block.
    expect(free).toHaveBeenCalled()
    tap('pieces', 'Crate')
    press('KeyR')
    expect(game().builder.turn).toBe(45)
    // Look down at the ground in front of you.
    game().controls.pitch = -0.7
    await play(200)
    game().controls.onClick(0)
    await play(300)
    expect(things()).toEqual(['crate'])
    game().controls.onClick(1) // the middle button
    await play(300)
    expect(things()).toEqual(['crate'])
    remove()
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

describe('on a phone', () => {
  beforeEach(async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    localStorage.setItem('name', 'Ann')
    friends.open(GARDEN, { name: 'Garden', ...flat, objects: [{ id: 'taxi', kind: 'car', pos: [2, 0, 6] }] })
    await visit(`/?quality=low#${GARDEN}`)
    await play(1500)
  })

  test('buttons build, without advice about a mouse', async () => {
    $('b-build').click()
    expect(shown('palette')).toBe(true)
    expect($('hint').textContent).not.toMatch(/click/)
    tap('pieces', 'Crate')
    await hold('KeyW', AWAY)
    game().controls.pitch = -0.7
    await play(200)
    tap('tools', 'Place')
    await play(300)
    expect(things()).toEqual(['car', 'crate'])
    tap('tools', 'Remove')
    await play(300)
    expect(things()).toEqual(['car'])
  })

  test('buttons say what they do without naming a key', async () => {
    await hold('KeyD', 200)
    await play(600)
    expect($('use').textContent).toBe('Drive')
  })

  test('a button opens the start page', () => {
    $('b-menu').click()
    expect(shown('home')).toBe(true)
  })

  test('the invitation goes to the apps you share things with, or can be copied', async () => {
    const invite = async () => {
      $('b-share').click()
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
  game().controls.onClick(0)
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
  expect($('use').textContent).toBe('Drive (E)')
  expect(weather.lastCall).toEqual([true])
  press('KeyE')
  await play(800)
  expect(shown('use')).toBe(true)
  expect($('use').textContent).toBe('Get out (E)')
  expect($('jump').textContent).toBe('Brake')
  expect($('stats').textContent).toMatch(/ · 0 km\/h$/)
  const gas = () => engine.lastCall!.at(-1)
  expect(gas()).toBe(false)

  // The camera comes round behind the car, but not while you look about.
  const { controls } = game()
  controls.yaw = 1
  controls.looked = performance.now()
  key('keydown', 'KeyW')
  await play(1000)
  expect(controls.yaw).toBe(1)
  await play(1500)
  expect(Math.abs(controls.yaw)).toBeLessThan(0.1)
  expect($('stats').textContent).toMatch(/ · [1-9]\d* km\/h$/)
  expect(gas()).toBe(true)
  key('keyup', 'KeyW')
  // Nobody jumps out of a car that drives.
  await hold('Space', 3000)
  await play(200)

  $('use').focus()
  $('use').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  // Or the space bar would press it again.
  expect(document.activeElement).not.toBe($('use'))
  await play(2000)
  expect($('jump').textContent).toBe('Jump')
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
  await play(1000)
  expect(game().session!.position.distanceTo(from)).toBeGreaterThan(2)
})

test('browser tests and screenshots find what they need', async () => {
  await visit('/?quality=low')
  await play(500)
  expect(Object.keys(game()).sort()).toEqual(
    ['address', 'builder', 'camera', 'controls', 'enter', 'fps', 'quality', 'renderer', 'session'].sort(),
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
