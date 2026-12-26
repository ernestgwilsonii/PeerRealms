// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { firstPerson } from '../../../web/src/app/camera.ts'
import { Controls, JUMP, RUN } from '../../../web/src/game/controls.ts'

let controls: Controls
const byId = (id: string) => document.getElementById(id)!

beforeEach(() => {
  document.body.innerHTML =
    '<canvas id="view"></canvas><div id="stick"><i></i></div><b id="jump"></b><input id="chat"><button id="build">'
  controls = new Controls(byId('view'))
  controls.enabled = true
})
afterEach(() => {
  dispatchEvent(new Event('blur')) // lets go of all keys
  vi.unstubAllGlobals()
})

/** False when the game keeps the key from the browser. */
const press = (code: string, on: HTMLElement = document.body, more: KeyboardEventInit = {}) =>
  on.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...more }))
/** A finger on the screen, 1024 pixels wide. */
const finger = (what: string, x: number, y: number, pointerId = 1) =>
  byId('view').dispatchEvent(
    new PointerEvent(what, { pointerId, clientX: x, clientY: y, pointerType: 'touch', bubbles: true }),
  )

describe('the keyboard', () => {
  test('moves you in eight directions, all at the same speed', () => {
    press('KeyW')
    expect(controls.read()).toEqual({ x: 0, z: -1, buttons: 0 })
    press('ArrowRight')
    const { x, z } = controls.read()
    expect([Math.hypot(x, z), x, -z]).toEqual([expect.closeTo(1), x, x])
    press('ShiftLeft')
    press('Space')
    expect(controls.read().buttons).toBe(JUMP | RUN)
  })

  test('writes in a text field without moving you', () => {
    press('KeyW', byId('chat'))
    expect(controls.read().z).toBe(0)
  })

  test('belongs to the game, or the browser would scroll, search, or type a T into the chat that T has opened', () => {
    const keys = ['KeyT', 'Enter', 'Space', 'ArrowDown', 'Backspace', 'Digit1']
    expect(keys.filter(code => press(code))).toEqual([])
    // How to get to the buttons, reload the page, or see it full screen.
    const theirs = ['Tab', 'Escape', 'F5', 'F11']
    expect(theirs.filter(code => press(code))).toEqual(theirs)
  })

  test('with Ctrl, Alt or Cmd is the browser alone', () => {
    const pressed = vi.fn()
    controls.onKey = pressed
    for (const more of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }])
      expect(press('KeyX', document.body, more)).toBe(true)
    expect(pressed).not.toHaveBeenCalled()
  })

  test('presses the button that has the focus, for those who play without a mouse', () => {
    for (const code of ['Enter', 'Space']) expect(press(code, byId('build'))).toBe(true)
    expect(controls.read().buttons).toBe(0)
    press('KeyW', byId('build'))
    expect(controls.read().z).toBe(-1)
  })

  test('gets you into a car once while you hold E, not in and out again', () => {
    const pressed: string[] = []
    controls.onKey = code => pressed.push(code)
    for (const repeat of [false, true, true]) press('KeyE', document.body, { repeat })
    expect(pressed).toEqual(['KeyE'])
  })

  test('is let go when you switch to another window, or open one of ours', () => {
    press('KeyW')
    dispatchEvent(new Event('blur'))
    expect(controls.read().z).toBe(0)
    press('KeyW')
    controls.enabled = false
    expect(controls.read().z).toBe(0)
  })
})

describe('the mouse', () => {
  let caught: boolean
  beforeEach(() => {
    caught = false
    const view = byId('view')
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => (caught ? view : null) })
    view.requestPointerLock = async () => {
      caught = true
    }
  })
  afterEach(() => {
    Reflect.deleteProperty(document, 'pointerLockElement')
  })
  const click = (button = 0) => byId('view').dispatchEvent(new MouseEvent('mousedown', { button }))
  const move = (movementX: number) =>
    dispatchEvent(Object.assign(new MouseEvent('mousemove'), { movementX, movementY: 0 }))

  test('is caught by the first click. Only then does it turn you, and only then do clicks build', () => {
    const clicks: number[] = []
    controls.onClick = button => clicks.push(button)
    move(100)
    expect(controls.yaw).toBe(0)
    click()
    expect([caught, clicks]).toEqual([true, []])
    move(100)
    expect(controls.yaw).toBeLessThan(-0.1)
    click()
    click(2)
    expect(clicks).toEqual([0, 2])
  })

  test('is left alone while one of our windows is open', () => {
    controls.enabled = false
    click()
    expect(caught).toBe(false)
  })

  test('brings you closer with its wheel, up to your own eyes, or further away, but not out of sight', () => {
    const wheel = (deltaY: number, notches = 1) => {
      for (let i = 0; i < notches; i++) byId('view').dispatchEvent(new WheelEvent('wheel', { deltaY }))
    }
    const start = controls.zoom
    wheel(-100)
    expect(controls.zoom).toBeLessThan(start)
    expect(firstPerson(controls)).toBe(false)
    wheel(-100, 50)
    expect(firstPerson(controls)).toBe(true)
    wheel(100, 50)
    expect(controls.zoom).toBeGreaterThan(start)
    expect(controls.zoom).toBeLessThan(20) // metres
  })
})

describe('two thumbs on a phone', () => {
  test('on the left is a stick: a little for a stroll, all the way to run', () => {
    finger('pointerdown', 200, 500)
    expect(byId('stick').style.display).toBe('block')
    finger('pointermove', 200, 472)
    expect(controls.read()).toEqual({ x: 0, z: -0.5, buttons: 0 })
    finger('pointermove', 900, 500)
    expect(controls.read()).toEqual({ x: 1, z: 0, buttons: RUN })
    finger('pointerup', 900, 500)
    expect(controls.read()).toEqual({ x: 0, z: 0, buttons: 0 })
    expect(byId('stick').style.display).toBe('none')
  })

  test('let go of the stick when the phone takes the touch away, for a call or a gesture of its own', () => {
    finger('pointerdown', 200, 500)
    finger('pointermove', 260, 500)
    expect(controls.read().x).toBe(1)
    finger('pointercancel', 260, 500)
    expect(controls.read().x).toBe(0)
  })

  test('on the right looks around, but never upside down', () => {
    finger('pointerdown', 200, 500, 1)
    finger('pointerdown', 800, 500, 2)
    finger('pointermove', 700, 500, 2)
    expect(controls.yaw).toBeGreaterThan(0.3)
    expect(controls.read().x).toBe(0)
    finger('pointermove', 700, 90_000, 2)
    expect(controls.pitch).toBeGreaterThan(-Math.PI / 2)
    finger('pointermove', 700, -90_000, 2)
    expect(controls.pitch).toBeLessThan(Math.PI / 2)
  })

  test('jump for as long as the button is held', () => {
    byId('jump').dispatchEvent(new PointerEvent('pointerdown', { cancelable: true }))
    expect(controls.read().buttons).toBe(JUMP)
    byId('jump').dispatchEvent(new PointerEvent('pointerleave'))
    expect(controls.read().buttons).toBe(0)
  })
})

test('a gamepad moves you, ignores a worn stick, and uses a car once for each press', () => {
  const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) }
  vi.stubGlobal('navigator', { getGamepads: () => [pad] })
  const pressed: string[] = []
  controls.onKey = code => pressed.push(code)
  pad.axes = [0.1, -0.1, 0.1, 0.1]
  expect(controls.read()).toEqual({ x: 0, z: 0, buttons: 0 })
  expect(controls.yaw).toBe(0)
  pad.axes = [0, -1, 1, 0]
  pad.buttons[0].pressed = pad.buttons[2].pressed = true
  for (let i = 0; i < 5; i++) expect(controls.read()).toEqual({ x: 0, z: -1, buttons: JUMP })
  expect(controls.yaw).toBeLessThan(-0.1)
  expect(pressed).toEqual(['KeyE'])
})
