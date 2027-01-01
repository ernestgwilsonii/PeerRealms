// @vitest-environment happy-dom
/** The page for whoever looks for a fault: off for everybody else, and never with anybody's words in it. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { placesFor } from '../../../web/src/app/buttons.ts'
import { Diagnostics } from '../../../web/src/app/diagnostics.ts'
import { $ } from '../../../web/src/app/dom.ts'
import type { Play } from '../../../web/src/app/play.ts'
import { store } from '../../../web/src/app/store.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import { Armoury } from '../../../web/src/practice/armoury.ts'
import { eachWithANewPage, ground, key, screen } from '../input/setup.ts'
import { openPage, walking } from './setup.ts'

eachWithANewPage()

let controls: Controls
let diagnostics: Diagnostics
/** What it asks the rest of the page, and the realm. */
let play: { last?: Play['last']; body: Play['body']; onScreen: boolean; interact: { choice: object; requests: object } }
let session: Session

beforeEach(() => {
  localStorage.clear()
  openPage()
  $('safe').style.padding = '47px 0px 34px'
  const root = $('play')
  Object.defineProperty(root, 'clientWidth', { get: () => screen.width })
  Object.defineProperty(root, 'clientHeight', { get: () => screen.height })
  controls = new Controls({ root, probe: $('safe'), shelf: store })
  controls.situation = () => walking
  controls.arrange(placesFor({ context: 'foot', can: () => false, edgeSprint: true }))
  controls.frame(0)
  play = { interact: { choice: {}, requests: {} }, body: ground, onScreen: true }
  session = { position: { x: 0, y: 0, z: 0 } } as Session
  diagnostics = new Diagnostics(controls, play as unknown as Play)
})

const box = () => document.getElementById('debug')
const written = () => box()?.querySelector('pre')?.textContent
const turn = (diagnostics: boolean) => controls.preferences.change({ diagnostics })
/** What it says after a moment. */
function text(s?: Session) {
  vi.advanceTimersByTime(100)
  diagnostics.frame(s)
  return written()
}
function finger(type: string, pointerId: number, clientX: number, clientY: number, on = $('play')) {
  const how = { pointerId, pointerType: 'touch', clientX, clientY, isPrimary: false, bubbles: true, cancelable: true }
  on.dispatchEvent(new PointerEvent(type, how))
}
/** One thumb pushes the stick forwards, the other one turns the view to the right. */
function twoThumbs() {
  const { rest, radius } = controls.layout
  finger('pointerdown', 7, rest.x, rest.y)
  finger('pointermove', 7, rest.x, rest.y - radius)
  finger('pointerdown', 8, 300, 550)
  finger('pointermove', 8, 340, 550)
}

it('is off until somebody asks for it: nothing is on the page, and nothing listens', () => {
  const listen = vi.spyOn($('play'), 'addEventListener')
  const page = document.body.children.length
  for (let i = 0; i < 3; i++) expect(text(session)).toBeUndefined()
  expect(document.body.children).toHaveLength(page)
  expect(listen).not.toHaveBeenCalled()
})

it.each([
  ['the setting', () => turn(true)],
  ['the address of the page', () => Object.assign(diagnostics, { always: true })],
])('comes up with %s, and screen readers do not hear of it', (_, ask) => {
  ask()
  expect(text()).toMatch(/^screen/)
  expect(box()!.ariaHidden ?? box()!.getAttribute('aria-hidden')).toBe('true')
})

describe('when it is on, it', () => {
  beforeEach(() => turn(true))

  it.each([
    ['the viewport', /^screen 390x844 upright/],
    ['the safe bounds', /safe 47 0 34 0$/m],
    ['the contacts and their roles', /^finger 7: stick (\d+),(\d+) > \1,\d+\nfinger 8: look looks 300,550 > 340,550$/m],
    ['the axes', /^move \+0\.00 \+1\.00 by touch, rim \(sprint\)/m],
    ['how far the view has turned', /^look yaw \+(1\d\.\d) \(\+\1\)/m],
    ['the context', /^context foot/m],
    ['the active actions', /^held jump, last jump by keys, 1\.6 s ago$/m],
    ['the target', /^target sit:3:0 1\.2 m, asked sit:3:0$/m],
    ['the step', /^sent x \+0\.00 z -1\.00 buttons 3, step 2$/m],
    ['what the browser tells', /^events pointerdown 2$/m],
  ])('shows %s', (_, line) => {
    text()
    twoThumbs()
    key('keydown', 'Space')
    // A picture later the view is where the finger is.
    controls.frame(1 / 60, performance.now() + 17)
    for (let i = 0; i < 2; i++) controls.read(ground)
    play.last = { id: 'jump', device: 'keys', at: performance.now() - 1500 }
    Object.assign(play.interact.choice, {
      current: { id: 'sit:3:0', does: 'Enter', name: 'Car', distance: 1.23, off: 0 },
    })
    Object.assign(play.interact.requests, { asked: { request: 1, what: 'sit:3:0', since: 0 } })
    expect(text(session)).toMatch(line)
  })

  it('says how far the view has turned since it last said so, and where it is now', () => {
    const { look } = controls
    const say = () => text()!.match(/^look .*$/m)![0]
    Object.assign(look, { yaw: 0, pitch: 0 })
    say()
    Object.assign(look, { yaw: -0.5, pitch: 0.25 })
    expect(say()).toBe('look yaw +28.6 (+28.6), pitch +14.3 (+14.3), 24 ms after a finger')
    Object.assign(look, { yaw: -0.4, pitch: 0.35 })
    expect(say()).toBe('look yaw +22.9 (-5.7), pitch +20.1 (+5.7), 24 ms after a finger')
    expect(say()).toBe('look yaw +22.9 (+0.0), pitch +20.1 (+0.0), 24 ms after a finger')
  })

  it('names what the stick does as the player feels it: how far the thumb is from its middle', () => {
    const { rest, radius } = controls.layout
    finger('pointerdown', 7, rest.x, rest.y)
    const pushed = [0, 0.38, 0.42, 0.73, 0.77].map(far => {
      finger('pointermove', 7, rest.x, rest.y - far * radius)
      return text()!.match(/^move .*\((.*)\), turn/m)![1]
    })
    expect(pushed).toEqual(['idle', 'slow walk', 'walk', 'walk', 'run'])
  })

  it('says what goes on by itself for somebody with one hand, and in which hand a controller is', () => {
    expect(text()).not.toMatch(/^(one hand|controller) /m)
    controls.pads.active = { index: 0, id: 'Some controller', brand: 'xbox', known: true }
    expect(text()).toMatch(/^controller Some controller, in both hands$/m)
    controls.preferences.change({ hands: 'one' })
    expect(text()).toMatch(/^controller Some controller, in the right hand$/m)
    const { stride, cruise, guide } = controls.alone
    const says = () => text()!.match(/^one hand .*$/m)![0]
    expect(says()).toBe('one hand stick, nothing by itself')
    stride.flip()
    expect(says()).toBe('one hand stick, walks on 2')
    stride.stop()
    guide.go({ x: 3, y: 0, z: -4.25, far: false })
    expect(says()).toBe('one hand stick, to 3.0 -4.3')
    guide.go({ x: 3, y: 0, z: -4.25, far: true })
    cruise.go()
    cruise.waits = 7
    expect(says()).toBe('one hand stick, keeps +9.0 m/s, waits 7, to the horizon')
    guide.clear()
    cruise.back()
    cruise.waits = 7
    guide.turning = { side: 1, way: { x: 0, z: -1 }, middle: { x: 0, z: 0 } }
    expect(says()).toMatch(/keeps -2\.0 m\/s, waits 7, turns right$/)
  })

  it('shows which button a finger is on, and which fingers do not count any more', () => {
    const jump = Object.assign(document.createElement('button'), { type: 'button' })
    jump.dataset.do = 'jump'
    $('pads').append(jump)
    finger('pointerdown', 9, 346, 774, jump)
    expect(text()).toMatch(/^finger 9: \w+ jump 346,774 > 346,774$/m)
    controls.letGo()
    expect(text()).toMatch(/^finger 9: .* \(old\)$/m)
  })

  it('shows which part of the page is seen when somebody has zoomed in', () => {
    vi.stubGlobal('visualViewport', { width: 195, height: 422, offsetLeft: 10, offsetTop: 20, scale: 2 })
    expect(text()).toMatch(/seen 195x422 at 10,20 x2\.00/)
  })

  it('tells what comes of it: the body, how fast it really goes, and the seat', () => {
    Object.assign(session.position, { x: 12, y: 0, z: -40 })
    expect(text()).toMatch(/^no realm$/m)
    play.body = { ...ground, ground: false }
    expect(text(session)).toMatch(/^body in the air, 0\.0 m\/s, seat none$/m)
    Object.assign(session.position, { x: 12.3, y: 0, z: -40.4 })
    session.driving = { car: 3, seat: 1, heading: 0, speed: 0 }
    play.body = { ...ground, ducked: true }
    expect(text(session)).toMatch(/^body ground ducked, 5\.0 m\/s, seat 1$/m)
    expect(text(session)).toMatch(/ 0\.0 m\/s/)
  })

  it('has no names in it, and nothing that somebody writes', () => {
    const ann = new Armoury().player()
    ann.bag[0].name = 'Secret weapon'
    controls.mechanics = ann
    for (const id of ['chat-text', 'name', 'address']) $<HTMLInputElement>(id).value = 'Secret words'
    const current = { id: 'gate:g1', does: 'Secret', name: 'Secret place', not: 'Secret', distance: 1, off: 0 }
    Object.assign(play.interact.choice, { current })
    Object.assign(session, {
      address: 'p2p:secret',
      realm: { name: 'Secret' },
      players: new Map([[1, { name: 'Secret' }]]),
    })
    expect(text(session)).toMatch(/target gate:g1/)
    expect(box()!.outerHTML).not.toMatch(/secret/i)
  })

  it('writes at most ten times a second, however many pictures there are', () => {
    const before = text()
    finger('pointerdown', 8, 300, 550)
    vi.advanceTimersByTime(60)
    diagnostics.frame()
    expect(written()).toBe(before)
    vi.advanceTimersByTime(40)
    diagnostics.frame()
    expect(written()).toMatch(/finger 8/)
  })

  it('counts everything that comes in, also what never gets any further', () => {
    $('b-menu').addEventListener('pointerdown', e => e.stopPropagation())
    text()
    finger('pointerdown', 1, 5, 5, $('b-menu'))
    finger('pointercancel', 1, 5, 5)
    expect(text()).toMatch(/^events pointerdown 1, pointercancel 1$/m)
  })

  it('draws where fingers do what, and the fingers', () => {
    const zones = (name: string) => box()!.querySelectorAll<HTMLElement>(`.zone.${name}`)
    const count = () => ['safe', 'walk', 'free', 'button', 'finger'].map(name => zones(name).length)
    twoThumbs()
    text()
    expect(count()).toEqual([1, 1, 1, Object.keys(controls.layout.places).length, 2])
    // Whoever puts a finger on their own figure looks around as well.
    controls.figure = () => ({ x: 87, y: 460, w: 96, h: 320 })
    text()
    expect([...zones('free')].map(({ style }) => style.width)).toContain('96px')
    controls.figure = () => undefined
    $('safe').style.padding = '47px 20px 34px 10px'
    dispatchEvent(new Event('resize'))
    text()
    const { cssText } = zones('safe')[0].style
    expect(cssText.match(/[\d.]+(?=px)/g)).toEqual(['10', '47', '360', '763'])
    const { left, top, width } = zones('finger')[1].style
    expect([left, top].map(v => Number.parseFloat(v) + Number.parseFloat(width) / 2)).toEqual([340, 550])
    // With a mouse there are no such places.
    play.onScreen = false
    text()
    expect(count()).toEqual([1, 0, 0, 0, 2])
  })

  it('leaves nothing behind when it is off again, also after twenty times', () => {
    const page = document.body.children.length
    for (let i = 0; i < 20; i++) {
      turn(true)
      expect(text()).toMatch(/^events none yet$/m)
      finger('pointerup', 1, 300, 550)
      turn(false)
      expect(text()).toBeUndefined()
    }
    expect(document.body.children).toHaveLength(page)
    turn(true)
    text()
    finger('pointerup', 1, 300, 550)
    // A listener from before would count it once more.
    expect(text()).toMatch(/^events pointerup 1$/m)
  })
})
