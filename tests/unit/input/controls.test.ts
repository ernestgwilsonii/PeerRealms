// @vitest-environment happy-dom
/**
 * All ways of playing together, as the page uses them: what comes in from the browser, and what the simulation is told.
 * How each device works by itself is in the tests beside this one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import { DUCK, JUMP, RUN } from '../../../web/src/input/controls.ts'
import type { Mechanics } from '../../../web/src/input/mechanics.ts'
import { Armoury, type Player } from '../../../web/src/practice/armoury.ts'
import {
  browserHas,
  controls,
  done,
  driving,
  eachWithANewPage,
  finger,
  frame,
  ground,
  hold,
  key,
  open,
  pad,
  plugIn,
  press,
  release,
  root,
  screen,
  situation,
  step,
  thumb,
  walking,
} from './setup.ts'

eachWithANewPage()

describe('walking', () => {
  beforeEach(() => void open())

  it('is the same with keys, a thumb and a gamepad', () => {
    press('KeyW')
    expect(step()).toEqual({ x: 0, z: -1, buttons: 0 })
    release('KeyW')
    expect(step()).toEqual({ x: 0, z: 0, buttons: 0 })
    thumb(0, 0.94)
    expect(step().z).toBeCloseTo(-0.93, 1)
    finger('pointerup', 1, 0, 0)
    expect(step().z).toBe(0)
    plugIn()
    hold(pad(0, 1))
    expect(step()).toEqual({ x: 0, z: -1, buttons: 0 })
  })

  it('is no faster at an angle, with keys, a thumb and a gamepad', () => {
    press('KeyW', 'KeyD')
    const { x, z } = step()
    expect([x, z]).toEqual([expect.closeTo(Math.SQRT1_2), expect.closeTo(-Math.SQRT1_2)])
    release('KeyW', 'KeyD')
    thumb(1, 1)
    const push = step()
    expect(Math.hypot(push.x, push.z)).toBeCloseTo(1)
    expect(push.x).toBeCloseTo(-push.z)
    finger('pointerup', 1, 0, 0)
    plugIn()
    hold(pad(1, 1))
    const stick = step()
    expect(Math.hypot(stick.x, stick.z)).toBeCloseTo(1)
  })

  it('goes on with one device when another lets go', () => {
    plugIn()
    press('KeyW')
    hold(pad(0, 1))
    expect(step().z).toBe(-1)
    release('KeyW')
    expect(step().z).toBe(-1)
    hold(pad(0, 0))
    expect(step().z).toBe(0)
  })

  it('is not taken over by a worn stick that never comes to rest', () => {
    plugIn()
    press('KeyW')
    step()
    hold(pad(0.17, 0))
    expect(step()).toEqual({ x: 0, z: -1, buttons: 0 })
    release('KeyW')
    expect(step().z).toBe(0)
  })

  it('is slow while you hold Z', () => {
    press('KeyW', 'KeyZ')
    expect(step().z).toBeCloseTo(-0.4)
    release('KeyZ')
    expect(step().z).toBe(-1)
  })

  it('is a sprint with Shift, and with the thumb at the rim, but not with a stick of a gamepad', () => {
    press('KeyW', 'ShiftLeft')
    expect(step().buttons).toBe(RUN)
    release('KeyW', 'ShiftLeft')
    expect(step().buttons).toBe(0)
    thumb(0, 1)
    expect(step().buttons).toBe(RUN)
    finger('pointermove', 1, controls.layout.rest.x, controls.layout.rest.y - controls.layout.radius * 0.5)
    expect(step().buttons).toBe(0)
    finger('pointerup', 1, 0, 0)
    plugIn()
    hold(pad(0, 1))
    expect(step()).toEqual({ x: 0, z: -1, buttons: 0 })
  })

  it('is a sprint once the left stick was pressed, also while you walk on by yourself', () => {
    plugIn()
    hold(pad(0, 1, 10))
    expect(step().buttons).toBe(RUN)
    hold(pad(0, 1))
    expect(step().buttons).toBe(RUN)
    hold(pad())
    step()
    expect(step().buttons).toBe(0)
    controls.auto = true
    hold(pad(0, 0, 10))
    expect(step()).toEqual({ x: 0, z: -1, buttons: RUN })
    hold(pad())
    expect(step()).toEqual({ x: 0, z: -1, buttons: RUN })
  })

  it('goes on by itself until you do anything else, and until a window opens', () => {
    controls.auto = true
    expect(step().z).toBe(-1)
    press('KeyD')
    expect(step()).toMatchObject({ x: 1, z: 0 })
    release('KeyD')
    expect(step().z).toBe(0)
    controls.auto = true
    situation.menu = true
    step()
    situation.menu = false
    expect(step().z).toBe(0)
  })
})

describe('jumping and ducking', () => {
  beforeEach(() => void open())

  it('happen once for each press, however short or long that is', () => {
    press('Space')
    release('Space')
    expect(step().buttons).toBe(JUMP)
    // You are in the air, and the key stays down until after you have landed.
    press('Space')
    for (let i = 0; i < 20; i++) step({ ...ground, ground: false })
    expect([step().buttons, step().buttons]).toEqual([0, 0])
  })

  it('duck stays until you press again or jump', () => {
    press('KeyC')
    release('KeyC')
    expect([step().buttons, step().buttons]).toEqual([DUCK, DUCK])
    press('Space')
    expect(step().buttons).toBe(JUMP)
  })

  it('you stay low while the menu is open, and do nothing else', () => {
    press('KeyC', 'KeyW')
    step()
    press('Space')
    situation.menu = true
    // The jump would have made you stand up, but the menu was faster.
    expect(step()).toEqual({ x: 0, z: 0, buttons: DUCK })
  })
})

describe('what counts', () => {
  beforeEach(() => void open())

  it.each<[string, () => void]>([
    ['a window opens', () => Object.assign(situation, { menu: true })],
    ['the chat opens', () => Object.assign(situation, { typing: true })],
    ['a list opens', () => Object.assign(situation, { list: true })],
    ['you go through a PeerGate', () => Object.assign(situation, { travelling: true })],
    ['another window comes to the front', () => void dispatchEvent(new Event('blur'))],
    ['the page is put away', () => void dispatchEvent(new Event('pagehide'))],
    ['another tab is shown', () => void document.dispatchEvent(new Event('visibilitychange'))],
  ])('is only what you press afresh after %s', (_, happens) => {
    plugIn()
    press('KeyW')
    thumb(1, 0)
    hold(pad(0, 1, 0))
    expect(step().z).not.toBe(0)
    happens()
    expect(step()).toEqual({ x: 0, z: 0, buttons: 0 })
    Object.assign(situation, { menu: false, typing: false, list: false, travelling: false })
    // Everything is still held, and none of it moves you.
    key('keydown', 'KeyW', { repeat: true })
    finger('pointermove', 1, 200, 700)
    expect(step()).toEqual({ x: 0, z: 0, buttons: 0 })
    release('KeyW')
    press('KeyW')
    expect(step().z).toBe(-1)
  })

  it('is nothing that you held before you fell out of the realm, and you do not walk on by yourself there', () => {
    plugIn()
    press('KeyW', 'Space')
    thumb(1, 0)
    hold(pad(0, 1, 0))
    expect(step().z).not.toBe(0)
    const elsewhere = { ...ground, stale: true }
    expect(step(elsewhere)).toEqual({ x: 0, z: 0, buttons: 0 })
    expect(step()).toEqual({ x: 0, z: 0, buttons: 0 })
    release('KeyW')
    press('KeyW')
    expect(step().z).toBe(-1)
    release('KeyW')
    controls.auto = true
    expect(step().z).toBe(-1)
    expect([step(elsewhere).z, step().z, controls.auto]).toEqual([0, 0, false])
  })

  it('goes on while you begin to build or stop building', () => {
    press('KeyW')
    step()
    situation.building = true
    expect(step().z).toBe(-1)
    situation.building = false
    expect(step().z).toBe(-1)
  })

  it('does not turn a pedal into a trigger when you get out, nor walking into steering when you get in', () => {
    press('KeyW')
    step()
    situation.seat = 0
    expect(step(ground, 0)).toMatchObject({ x: 0, z: 0 })
    press('KeyW')
    release('KeyW')
    press('KeyW')
    expect(step(ground, 0).z).toBe(-1)
    situation.seat = undefined
    expect(step().z).toBe(0)
  })

  it('is nothing when the phone was turned round under your thumb', () => {
    thumb(0, 1)
    expect(step().z).toBeCloseTo(-1)
    Object.assign(screen, { width: 844, height: 390 })
    dispatchEvent(new Event('resize'))
    expect(step().z).toBe(0)
    finger('pointermove', 1, 100, 100)
    expect(step().z).toBe(0)
    thumb(0, 1)
    expect(step().z).toBeCloseTo(-1)
  })

  it('is nothing after the controls have moved under your thumb', () => {
    thumb(0, 1)
    expect(step().z).toBeCloseTo(-1)
    controls.preferences.swap('upright')
    expect(step().z).toBe(0)
    expect(controls.layout.side).toBe('right')
  })

  it('leaves nothing behind when you arrive somewhere: you stand, and look straight ahead', () => {
    press('KeyC', 'KeyW')
    step()
    controls.pitch = 0.7
    controls.reborn(2)
    expect(step()).toEqual({ x: 0, z: 0, buttons: 0 })
    expect(controls.yaw).toBe(2)
    expect(Math.abs(controls.pitch)).toBeLessThan(0.2)
  })
})

describe('in a car', () => {
  beforeEach(() => {
    open()
    situation.seat = 0
    controls.arrange(driving)
    frame()
  })

  it('you steer and use pedals, the handbrake and extra speed', () => {
    press('KeyW', 'KeyD')
    expect(step(ground, 5)).toEqual({ x: 1, z: -1, buttons: 0 })
    press('ShiftLeft')
    expect(step(ground, 5).buttons).toBe(RUN)
    release('ShiftLeft')
    press('Space')
    expect(step(ground, 5).buttons).toBe(JUMP)
  })

  it('the brake stops the car, and only a fresh press drives backwards', () => {
    press('KeyS')
    expect(step(ground, 10).z).toBe(1)
    const standing = step(ground, 0.1)
    expect(standing).toEqual({ x: 0, z: 0, buttons: JUMP })
    expect(step(ground, 0).z).toBe(0)
    release('KeyS')
    step(ground, 0)
    press('KeyS')
    expect(step(ground, 0).z).toBe(1)
    expect(controls.drive.gear).toBe('R')
  })

  it('a trigger of a gamepad is a pedal that you can press a little', () => {
    plugIn()
    const half = pad()
    Object.assign(half.buttons![7], { value: 0.5, pressed: true })
    hold(half)
    const { z } = step(ground, 5)
    expect(z).toBeLessThan(-0.3)
    expect(z).toBeGreaterThan(-0.8)
  })

  it('one thumb is enough: its stick has the pedals too', () => {
    controls.preferences.change({ oneThumb: true })
    frame()
    thumb(0, 1)
    expect(step(ground, 5).z).toBeCloseTo(-1)
    finger('pointermove', 1, controls.layout.rest.x, controls.layout.rest.y + controls.layout.radius)
    expect(step(ground, 5).z).toBeCloseTo(1)
  })

  it('without that, the stick only steers', () => {
    thumb(0.7, 0.7)
    expect(step(ground, 5)).toMatchObject({ x: expect.closeTo(0.7, 0), z: 0 })
    // Nor does its rim do anything but steer.
    finger('pointermove', 1, controls.layout.rest.x, controls.layout.rest.y - controls.layout.radius)
    expect(step(ground, 5)).toEqual({ x: 0, z: 0, buttons: 0 })
  })

  it('a gamepad has pedals of its own, also for people who play with one thumb', () => {
    controls.preferences.change({ oneThumb: true })
    plugIn()
    hold(pad(0.5, 1))
    expect(step(ground, 5)).toMatchObject({ x: expect.closeTo(0.42, 1), z: 0, buttons: 0 })
  })

  /** A thumb on this button, which the page has put there. */
  function thumbOn(id: ActionId) {
    const el = document.createElement('button')
    el.dataset.do = id
    root.append(el)
    const at = { pointerId: 7, pointerType: 'touch', bubbles: true, clientX: 300, clientY: 700 }
    el.dispatchEvent(new PointerEvent('pointerdown', at))
    return () => void el.dispatchEvent(new PointerEvent('pointerup', at))
  }

  it('the button for extra speed drives as well, because the thumb on it cannot be on the pedal too', () => {
    const lift = thumbOn('boost')
    expect(step(ground, 5)).toEqual({ x: 0, z: -1, buttons: RUN })
    lift()
    expect(step(ground, 5)).toEqual({ x: 0, z: 0, buttons: 0 })
    // A key for it is beside the one for the pedal.
    press('ShiftLeft')
    expect(step(ground, 5)).toEqual({ x: 0, z: 0, buttons: 0 })
  })

  it('one thumb gets extra speed at the rim of its stick, unless the player does not want that', () => {
    controls.preferences.change({ oneThumb: true })
    frame()
    thumb(0, 1)
    expect(step(ground, 5)).toMatchObject({ z: -1, buttons: RUN })
    finger('pointermove', 1, controls.layout.rest.x, controls.layout.rest.y - controls.layout.radius * 0.8)
    expect(step(ground, 5).buttons).toBe(0)
    finger('pointerup', 1, 0, 0)
    controls.preferences.change({ edgeSprint: false })
    frame()
    thumb(0, 1)
    expect(step(ground, 5)).toMatchObject({ z: -1, buttons: 0 })
  })

  it('passengers move nothing', () => {
    situation.seat = 1
    press('KeyW', 'Space', 'KeyC')
    expect(step(ground, 5)).toEqual({ x: 0, z: 0, buttons: 0 })
  })

  it('nobody sits there ducked, also if they were when they got in', () => {
    situation.seat = undefined
    step()
    press('KeyC')
    expect(step().buttons).toBe(DUCK)
    situation.seat = 1
    expect(step(ground, 5).buttons).toBe(0)
    // Nor do they get out like that.
    situation.seat = undefined
    expect(step(ground, 5).buttons).toBe(0)
  })
})

describe('looking around', () => {
  beforeEach(() => void open())

  it('keys turn you as far in a second, however many pictures that has', () => {
    const turned = [30, 60, 120].map(fps => {
      open()
      press('ArrowLeft')
      for (let i = 0; i < fps; i++) frame(1 / fps)
      return controls.yaw
    })
    expect(turned[0]).toBeGreaterThan(1)
    for (const yaw of turned) expect(yaw).toBeCloseTo(turned[0], 1)
  })

  it('a key that is held during a long pause does not spin you round', () => {
    press('ArrowLeft')
    frame(20)
    expect(controls.yaw).toBeLessThan(1)
  })

  it('works while you walk, with one hand for each', () => {
    press('KeyD')
    const { rest } = controls.layout
    finger('pointerdown', 1, rest.x, rest.y)
    finger('pointermove', 1, rest.x, rest.y - 60)
    finger('pointerdown', 2, 300, 300)
    finger('pointermove', 2, 250, 260)
    const { z } = step()
    expect(z).toBeLessThan(0)
    expect(controls.yaw).toBeGreaterThan(0.1)
    expect(controls.pitch).toBeGreaterThan(-0.1)
  })

  it('is not possible behind a window, and nothing of it comes later', () => {
    situation.menu = true
    frame()
    const { yaw } = controls
    controls.look.mouse(500, 0)
    press('ArrowLeft')
    frame()
    situation.menu = false
    frame()
    expect(controls.yaw).toBe(yaw)
  })

  it('the camera knows when it must leave the view alone', () => {
    expect(controls.looks()).toBe(false)
    press('ArrowLeft')
    frame()
    release('ArrowLeft')
    expect(controls.looks()).toBe(true)
    frame(2)
    expect(controls.looks()).toBe(false)
  })

  it('with one thumb, the view turns the way you walk', () => {
    controls.preferences.change({ oneThumb: true })
    frame()
    thumb(-0.7, 0.7)
    for (let i = 0; i < 60; i++) step()
    expect(controls.yaw).toBeGreaterThan(0.5)
    finger('pointermove', 1, controls.layout.rest.x, controls.layout.rest.y - controls.layout.radius)
    step()
    const { yaw } = controls
    for (let i = 0; i < 60; i++) step()
    expect(controls.yaw).toBeCloseTo(yaw)
  })

  it('with one thumb, the view turns as far in a second, however many pictures that has', () => {
    const turned = [30, 60, 120].map(fps => {
      open({ oneThumb: true })
      thumb(-0.7, 0.7)
      for (let i = 0; i < fps; i++) frame(1 / fps)
      // A radian and a half with the stick all the way to the side.
      return controls.yaw / -controls.intents.move.value.x
    })
    for (const yaw of turned) expect(yaw).toBeCloseTo(1.5, 5)
  })

  it('with one thumb, the view stays where it is for people who want a calm camera', () => {
    controls.preferences.change({ oneThumb: true, calm: true })
    frame()
    thumb(-0.7, 0.7)
    for (let i = 0; i < 60; i++) step()
    expect(controls.yaw).toBe(0)
  })
})

describe('sights and triggers', () => {
  let ann: Player
  beforeEach(() => {
    open()
    controls.can = () => true
  })

  it('are down when you begin to build, because nothing there could put them down', () => {
    controls.preferences.change({ aim: 'toggle' })
    press('KeyX')
    release('KeyX')
    step()
    expect(controls.pull?.aims).toBe(true)
    situation.building = true
    step()
    expect(controls.pull?.aims).toBe(false)
  })

  it('are told once for each step: pressed, held, let go of', () => {
    press('KeyF')
    step()
    expect(controls.pull).toMatchObject({ down: true, presses: 1, released: false })
    step()
    expect(controls.pull).toMatchObject({ down: true, presses: 0 })
    release('KeyF')
    step()
    expect(controls.pull).toMatchObject({ down: false, released: true, cancelled: false })
  })

  it.each<[string, () => unknown]>([
    ['another weapon', () => ann.ask({ request: 1, revision: 1, action: 'equip', id: 'rifle' })],
    ['a lamp', () => ann.ask({ request: 1, revision: 1, action: 'equip', id: 'lamp' })],
    ['nothing', () => ann.ask({ request: 1, revision: 1, action: 'unequip', id: 'pistol' })],
  ])('are taken away when you have something else in your hands, until you press again: %s', (_, changes) => {
    ann = new Armoury().player()
    controls.mechanics = ann
    ann.bag.push({ id: 'lamp', name: 'oil lamp', group: 'Things', count: 1 })
    step()
    press('KeyF')
    press('KeyX')
    step()
    expect(controls.pull).toMatchObject({ down: true, aims: true })
    changes()
    step()
    expect(controls.pull).toMatchObject({ down: false, presses: 0, released: false, cancelled: true, aims: false })
    step()
    expect(controls.pull!.down).toBe(false)
    release('KeyF')
    press('KeyF')
    step()
    expect(controls.pull).toMatchObject({ down: true, presses: 1 })
  })

  it('stay down when the thing in your hands only says something else now, and not when it is another one', () => {
    const holds = (id: string, does: string) => {
      controls.mechanics = { can: ['weapons'], tool: { id, name: id, does } } as unknown as Mechanics
      step()
      return controls.pull!.down
    }
    holds('lamp', 'Light')
    press('KeyF')
    expect([holds('lamp', 'Light'), holds('lamp', 'Put out'), holds('torch', 'Light')]).toEqual([true, true, false])
  })

  it('are taken away, and not let go of, when a call comes in', () => {
    press('KeyF')
    step()
    dispatchEvent(new Event('blur'))
    step()
    expect(controls.pull).toMatchObject({ down: false, released: false, cancelled: true })
  })
})

describe('the way you play', () => {
  it.each([
    ['a phone', ['pointer: coarse'], 'touch'],
    ['a computer', [], 'keys'],
  ])('is guessed at first on %s', (_, media, device) => {
    expect(open({}, media).using.device).toBe(device)
  })

  it('is what you have just used', () => {
    const changed = vi.fn()
    open().onChange = changed
    plugIn()
    thumb(0, 1)
    expect(controls.using.device).toBe('touch')
    press('KeyW')
    expect(controls.using.device).toBe('keys')
    hold(pad(0, 1))
    frame()
    expect(controls.using).toMatchObject({ device: 'pad', brand: 'xbox' })
    expect(changed.mock.calls.length).toBeGreaterThanOrEqual(3)
    changed.mockClear()
    // A gamepad that lies on the table says nothing.
    hold(pad())
    press('KeyD')
    frame()
    frame()
    expect(controls.using.device).toBe('keys')
    // The same again is no news, or the hints would be drawn again for every key.
    changed.mockClear()
    press('KeyA', 'KeyS')
    expect(changed).not.toHaveBeenCalled()
  })

  it('is not the mouse that browsers make up after a finger', () => {
    open()
    const mouse = () => root.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    thumb(0, 1)
    finger('pointerup', 1, 0, 0)
    mouse()
    expect(controls.using.device).toBe('touch')
    vi.advanceTimersByTime(2000)
    mouse()
    expect(controls.using.device).toBe('keys')
  })

  it('shows what is printed on your keys, as the browser tells or as you press them', async () => {
    browserHas({ keyboard: { getLayoutMap: async () => new Map([['KeyW', 'z']]) } })
    open()
    const changed = vi.fn()
    controls.onChange = changed
    await vi.advanceTimersByTimeAsync(0)
    expect(controls.using.local?.get('KeyW')).toBe('z')
    expect(changed).toHaveBeenCalled()
    key('keydown', 'KeyA', { key: 'q' })
    expect([...controls.using.local!]).toEqual([
      ['KeyW', 'z'],
      ['KeyA', 'q'],
    ])
  })

  it('keeps names of keys that say what everybody expects', () => {
    open()
    key('keydown', 'KeyA', { key: 'a' })
    expect(controls.using.local).toBeUndefined()
  })

  it('knocks in your hand for a button on the screen, and strongly when something is wrong', () => {
    const vibrate = vi.fn()
    browserHas({ vibrate })
    open({}, ['pointer: coarse'])
    controls.knock()
    controls.knock(true)
    expect(vibrate.mock.calls).toEqual([[8], [40]])
    controls.preferences.change({ vibration: false })
    controls.knock(true)
    expect(vibrate).toHaveBeenCalledTimes(2)
  })

  it.each(['interact', 'jump'] as const)(
    'knocks in your hand once for a button on the screen, and not for a key: %s',
    id => {
      const vibrate = vi.fn()
      browserHas({ vibrate })
      open({}, ['pointer: coarse'])
      controls.intents.press(id, 'touch', 'finger 1')
      step()
      controls.intents.lift(id, 'finger 1')
      step()
      expect(vibrate.mock.calls).toEqual([[8]])
      press('KeyE', 'Space')
      step()
      release('KeyE', 'Space')
      step()
      expect(vibrate).toHaveBeenCalledTimes(1)
    },
  )

  it('knocks in a gamepad only when something is wrong, and in the one that you hold', () => {
    open()
    const effects = [vi.fn(async () => 'complete'), vi.fn(async () => 'complete')]
    const two = (y: number) =>
      effects.map((playEffect, index) => ({
        ...pad(0, index ? y : 0),
        index,
        vibrationActuator: { playEffect } as unknown as GamepadHapticActuator,
      }))
    hold(...two(0))
    frame()
    hold(...two(1))
    frame()
    controls.knock()
    expect(effects[1]).not.toHaveBeenCalled()
    controls.knock(true)
    expect(effects.map(e => e.mock.calls.length)).toEqual([0, 1])
  })
})

describe('the mouse', () => {
  /** The browser, as far as the mouse is concerned. */
  const lock = (on: boolean) => {
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => (on ? root : null) })
    document.dispatchEvent(new Event('pointerlockchange'))
  }
  let asked: ReturnType<typeof vi.fn<() => Promise<void>>>
  beforeEach(() => {
    open()
    asked = vi.fn(async () => {})
    root.requestPointerLock = asked as never
    document.exitPointerLock = () => lock(false)
  })
  afterEach(() => void Reflect.deleteProperty(document, 'pointerLockElement'))

  it('is asked for when you go on playing, except by touch', () => {
    controls.play()
    expect(asked).toHaveBeenCalledTimes(1)
    thumb(0, 1)
    controls.play()
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('that you take back with Esc opens the menu once: the same Esc does not close it again', () => {
    controls.onMouseLost = () => {
      situation.menu = true
      controls.refresh()
    }
    controls.play()
    lock(true)
    lock(false)
    press('Escape')
    release('Escape')
    expect(done).toEqual([])
    vi.advanceTimersByTime(1000)
    press('Escape')
    expect(done).toEqual<ActionId[]>(['dismiss'])
  })

  it('that we give back for a window is not lost', () => {
    const lost = vi.fn()
    controls.onMouseLost = lost
    lock(true)
    press('KeyW')
    step()
    controls.release()
    expect(controls.mouse.state).toBe('free')
    expect(lost).not.toHaveBeenCalled()
    expect(step().z).toBe(0)
  })

  it.each(['list', 'typing', 'menu'] as const)('goes back to the game once nothing needs it any more: %s', what => {
    /** Something opens, or closes. */
    const lies = (over: 'list' | 'typing' | 'menu', open: boolean) => {
      situation[over] = open
      if (open) controls.release()
      controls.refresh()
    }
    controls.play()
    lock(true)
    asked.mockClear()
    lies(what, true)
    expect(controls.mouse.state).toBe('free')
    // From a list, one can come to a window.
    lies(what, false)
    if (what === 'list') {
      expect(asked).toHaveBeenCalledTimes(1)
      lock(true)
      lies(what, true)
      Object.assign(situation, { list: false, menu: true })
      controls.refresh()
      expect(asked).toHaveBeenCalledTimes(1)
      lies('menu', false)
      expect(asked).toHaveBeenCalledTimes(2)
    } else expect(asked).toHaveBeenCalledTimes(1)
  })

  it('goes back to the game also when one window follows the other faster than the browser answers', () => {
    controls.play()
    lock(true)
    asked.mockClear()
    situation.list = true
    controls.release()
    controls.refresh()
    // A line of the list is chosen. It closes, the game asks for the mouse, and at once the chat opens.
    situation.list = false
    controls.refresh()
    expect(asked).toHaveBeenCalledTimes(1)
    situation.typing = true
    controls.release()
    controls.refresh()
    situation.typing = false
    controls.refresh()
    expect(asked).toHaveBeenCalledTimes(2)
  })

  it('does not go back by itself after the player has taken it, only when they go on playing', () => {
    controls.onMouseLost = () => {
      situation.menu = true
      controls.release()
      controls.refresh()
    }
    controls.play()
    lock(true)
    asked.mockClear()
    lock(false)
    situation.menu = false
    controls.refresh()
    expect(asked).not.toHaveBeenCalled()
    controls.play()
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('does not go back by itself after the player has taken it, also when a list had it before', () => {
    controls.play()
    lock(true)
    situation.list = true
    controls.release()
    controls.refresh()
    situation.list = false
    controls.refresh()
    lock(true)
    asked.mockClear()
    // Now Esc, which opens the menu, and then the menu closes.
    lock(false)
    situation.menu = true
    controls.refresh()
    situation.menu = false
    controls.refresh()
    expect(asked).not.toHaveBeenCalled()
  })

  it('is no news when the browser wants another click before it gives it back', async () => {
    controls.play()
    lock(true)
    situation.list = true
    controls.release()
    controls.refresh()
    asked.mockRejectedValue(new Error('NotAllowedError'))
    situation.list = false
    controls.refresh()
    await vi.advanceTimersByTimeAsync(0)
    expect(controls.mouse.state).toBe('free')
    // But it is, when the player has just clicked for it.
    controls.play()
    await vi.advanceTimersByTimeAsync(0)
    expect(controls.mouse.state).toBe('refused')
  })

  it('stays free when it was free before', () => {
    situation.list = true
    controls.release()
    controls.refresh()
    situation.list = false
    controls.refresh()
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('the screen', () => {
  it('has its controls worked out again only when it or your wishes change', () => {
    open()
    const { layout } = controls
    controls.arrange([...walking])
    expect(controls.layout).toBe(layout)
    controls.arrange(driving)
    expect(controls.layout).not.toBe(layout)
    const before = controls.layout
    controls.preferences.change({ size: 1.3 })
    expect(controls.layout).not.toBe(before)
  })

  it('has room for a Sprint button when you want one, however big the buttons are', () => {
    open({ size: 1.5, edgeSprint: false })
    for (const [width, height] of [
      [390, 664],
      [390, 844],
      [844, 390],
    ]) {
      Object.assign(screen, { width, height })
      dispatchEvent(new Event('resize'))
      expect(controls.arrange([...walking, 'sprint']).places.sprint, `${width}x${height}`).toBeDefined()
    }
  })

  it('tells its new size, and which way it is held', () => {
    open()
    const sizes = vi.fn()
    controls.onSize = sizes
    expect(controls.held).toBe('upright')
    Object.assign(screen, { width: 844, height: 390 })
    dispatchEvent(new Event('resize'))
    expect(controls.held).toBe('sideways')
    expect(sizes).toHaveBeenCalledWith(expect.objectContaining(screen))
  })

  it('is drawn again when a window opens, and when its size or your wishes change', () => {
    open()
    const changed = vi.fn()
    controls.onChange = changed
    situation.menu = true
    controls.refresh()
    expect(changed).toHaveBeenCalledTimes(1)
    controls.refresh()
    expect(changed).toHaveBeenCalledTimes(1)
    changed.mockClear()
    Object.assign(screen, { width: 844, height: 390 })
    dispatchEvent(new Event('resize'))
    expect(changed).toHaveBeenCalled()
    changed.mockClear()
    controls.preferences.change({ size: 1.3 })
    expect(changed).toHaveBeenCalled()
  })

  it.each([
    ['the page is there again', () => document.dispatchEvent(new Event('visibilitychange'))],
    ['the browser takes it out of its memory', () => dispatchEvent(new Event('pageshow'))],
  ])('is measured again when %s, also if nobody tells of a new size', (_, comes) => {
    open()
    vi.advanceTimersByTime(5000)
    Object.assign(screen, { width: 844, height: 390 })
    vi.advanceTimersByTime(5000)
    expect(controls.held).toBe('upright')
    comes()
    vi.advanceTimersByTime(5000)
    expect(controls.held).toBe('sideways')
  })

  it('has the stick on the side that you chose for this way of holding it', () => {
    open({ side: { upright: 'left', sideways: 'right' }, sameSide: false })
    expect(controls.layout.side).toBe('left')
    Object.assign(screen, { width: 844, height: 390 })
    dispatchEvent(new Event('resize'))
    expect(controls.layout.side).toBe('right')
  })
})

it('shows nothing as held any more after a window has opened', () => {
  open()
  const button = document.createElement('button')
  button.dataset.do = 'jump'
  root.append(button)
  const sticks = vi.fn()
  controls.onStick = sticks
  thumb(0, 1)
  const at = { pointerId: 7, pointerType: 'touch', bubbles: true, clientX: 300, clientY: 700 }
  button.dispatchEvent(new PointerEvent('pointerdown', at))
  expect([button.className, sticks.mock.lastCall?.[0]]).toEqual(['down', expect.anything()])
  situation.menu = true
  controls.refresh()
  expect([button.className, sticks.mock.lastCall?.[0]]).toEqual(['', undefined])
})

it('is told at once when you are away, because there are no pictures then that could tell', () => {
  open()
  situation.away = true
  dispatchEvent(new Event('blur'))
  expect(controls.intents.context).toBe('inactive')
})

it('can be turned to look somewhere, as when you arrive', () => {
  open()
  Object.assign(controls, { yaw: 1, pitch: -0.5 })
  expect([controls.look.yaw, controls.look.pitch]).toEqual([1, -0.5])
})

it('counts the steps and keeps the last one, for whoever looks for a fault', () => {
  open()
  press('KeyW')
  step()
  step()
  expect(controls.told).toEqual({ x: 0, z: -1, buttons: 0, step: 2 })
})
