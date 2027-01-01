/**
 * The controls put together as on the page, with a screen, a keyboard, fingers and gamepads that a test can use. What
 * the browser would do is played here. Everything of the game is real.
 */
import { afterEach, beforeEach, vi } from 'vitest'
import type { Situation } from '../../../web/src/input/context.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import type { Slot } from '../../../web/src/input/layout.ts'
import type { Ride } from '../../../web/src/input/ride.ts'
import type { Settings } from '../../../web/src/input/settings.ts'
import type { Body } from '../../../web/src/input/stance.ts'

export const ground: Body = { ground: true, ducked: false, keptDown: false, swims: false, stale: false }
const playing: Situation = {
  away: false,
  inside: true,
  travelling: false,
  menu: false,
  typing: false,
  list: false,
  building: false,
}
/** What the page shows on foot and in a car, without weapons. */
export const walking: Slot[] = ['menu', 'map', 'more', 'jump', 'duck', 'interact']
export const driving: Slot[] = ['menu', 'map', 'more', 'gas', 'brake', 'handbrake', 'boost', 'exit', 'horn']

export let controls: Controls
export let root: HTMLElement
/** What goes on in the page. */
export const situation: Situation = { ...playing }
export const screen = { width: 390, height: 844 }
/** What the browser keeps. */
export let stored: Record<string, string>
/** What was done once, in order. */
export let done: string[]
let listeners: Parameters<typeof removeEventListener>[]
let pads: (Partial<Gamepad> | null)[]

/** An old page must stop listening. */
function close() {
  for (const l of listeners) for (const at of [globalThis, document]) at.removeEventListener(...l)
  listeners = []
}

/** What this browser can do besides, until the test is over. */
export const browserHas = (more: Record<string, unknown>) => {
  for (const [name, value] of Object.entries(more))
    Object.defineProperty(navigator, name, { configurable: true, value })
}

/** A new page. `wish` is what the player had chosen on an earlier visit. */
export function open(wish: Partial<Settings> = {}, media: string[] = []) {
  close()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: media.some(m => query.includes(m)) }))
  stored = { controls: JSON.stringify(wish) }
  done = []
  Object.assign(situation, { seat: undefined }, playing)
  root = document.createElement('div')
  const probe = document.createElement('i')
  root.append(probe)
  document.body.replaceChildren(root)
  Object.defineProperty(root, 'clientWidth', { get: () => screen.width })
  Object.defineProperty(root, 'clientHeight', { get: () => screen.height })
  root.getBoundingClientRect = () => new DOMRect(0, 0, screen.width, screen.height)
  root.setPointerCapture = () => {}
  const shelf = { get: (name: string) => stored[name] ?? '', set: (name: string, v: string) => (stored[name] = v) }
  controls = new Controls({ root, probe, shelf })
  controls.situation = () => situation
  controls.can = ability => ['duck', 'seats', 'horn', 'build'].includes(ability)
  controls.onAction = id => done.push(id)
  controls.arrange(walking)
  frame()
  return controls
}

/** Call this once in a file. */
export function eachWithANewPage() {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.assign(screen, { width: 390, height: 844 })
    pads = []
    browserHas({ getGamepads: () => pads })
    listeners = []
    for (const at of [globalThis, document]) {
      const listen = at.addEventListener
      vi.spyOn(at, 'addEventListener').mockImplementation((...a: Parameters<typeof listen>) => {
        listeners.push(a as (typeof listeners)[number])
        listen.apply(at, a)
      })
    }
  })
  afterEach(() => {
    close()
    for (const name of ['getGamepads', 'vibrate', 'keyboard']) Reflect.deleteProperty(navigator, name)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
}

/** A picture is drawn, `dt` seconds after the last one. */
export function frame(dt = 1 / 60) {
  vi.advanceTimersByTime(dt * 1000)
  controls.frame(dt)
}
/** An open field, with nothing in the way of a car. */
export const field: Ride = {
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  pitch: 0,
  roll: 0,
  speed: 0,
  far: () => Number.POSITIVE_INFINITY,
}
/** What the simulation is told in its next step. In a car, `here` is its speed, or everything about it. */
export const step = (body = ground, here: number | Partial<Ride> = 0) => {
  frame()
  return controls.read(body, { ...field, ...(typeof here === 'number' ? { speed: here } : here) })
}
export const key = (type: 'keydown' | 'keyup', code: string, more: KeyboardEventInit = {}) =>
  document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...more }))
export const press = (...codes: string[]) => codes.map(code => key('keydown', code))
export const release = (...codes: string[]) => codes.map(code => key('keyup', code))

export const finger = (type: string, id: number, x: number, y: number) =>
  root.dispatchEvent(
    new PointerEvent(type, {
      pointerId: id,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
      isPrimary: id === 1,
      bubbles: true,
      cancelable: true,
    }),
  )
/** Puts a thumb on the stick and pushes it so far: 1 is to the rim, and `y` is forwards. */
export function thumb(x: number, y: number) {
  const { rest, radius } = controls.layout
  finger('pointerdown', 1, rest.x, rest.y)
  finger('pointermove', 1, rest.x + x * radius, rest.y - y * radius)
}

/** A gamepad with its left stick pushed, `y` being forwards. */
export const pad = (x = 0, y = 0, ...buttons: number[]) =>
  ({
    index: 0,
    id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
    mapping: 'standard',
    axes: [x, -y, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({
      pressed: buttons.includes(i),
      touched: false,
      value: buttons.includes(i) ? 1 : 0,
    })),
  }) as unknown as Partial<Gamepad>

/** These are plugged in now, and held like this. */
export const hold = (...now: typeof pads) => {
  pads = now
}
/** Plugs one in. Nothing is pressed yet. */
export function plugIn() {
  hold(pad())
  frame()
}
