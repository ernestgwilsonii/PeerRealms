// @vitest-environment happy-dom
/** Everything with one hand, put together as on the page: a stick, arrows or taps, and one half of a gamepad. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type ActionId, PAD } from '../../../web/src/input/actions.ts'
import type { Point } from '../../../web/src/input/axes.ts'
import { DUCK, JUMP, RUN } from '../../../web/src/input/controls.ts'
import type { Mechanics } from '../../../web/src/input/mechanics.ts'
import type { Ride } from '../../../web/src/input/ride.ts'
import type { Moves, OneHand, Settings } from '../../../web/src/input/settings.ts'
import {
  controls,
  done,
  eachWithANewPage,
  field,
  finger,
  frame,
  ground,
  hold,
  key,
  open as openPage,
  pad,
  plugIn,
  press,
  release,
  root,
  situation,
  step,
  stored,
  thumb,
} from './setup.ts'

eachWithANewPage()

/** A phone, for somebody with one hand who gets about like this. */
const open = (moves: Moves = 'stick', wish: Partial<OneHand> = {}, more: Partial<Settings> = {}) =>
  openPage({ hands: 'one', one: { ...usualHand, moves, ...wish }, ...more }, ['pointer: coarse'])
const usualHand: OneHand = {
  hand: 'right',
  moves: 'stick',
  size: 1,
  moved: { upright: {}, sideways: {} },
  keeps: true,
  helps: true,
  fire: 'hold',
}
/** So many seconds go by, step by step. Gives what the simulation was told last. */
function wait(seconds: number, here: Partial<Ride> | (() => Partial<Ride>) = {}) {
  let told = step(ground, typeof here === 'function' ? here() : here)
  for (let t = 1 / 60; t < seconds - 1e-9; t += 1 / 60) told = step(ground, typeof here === 'function' ? here() : here)
  return told
}
const lift = () => finger('pointerup', 1, 0, 0)

let next = 20
/** Every button has a place of its own, as on the page. */
const places = new Map<ActionId, Point>()
/** A button that the page has put there, under a thumb. */
function on(id: ActionId) {
  const { size: n } = places
  const at = places.get(id) ?? { x: 40 + 70 * (n % 5), y: 150 + 70 * Math.floor(n / 5) }
  places.set(id, at)
  const el = document.createElement('button')
  el.dataset.do = id
  el.getBoundingClientRect = () => new DOMRect(at.x - 28, at.y - 28, 56, 56)
  root.append(el)
  const init = { pointerId: next++, pointerType: 'touch', bubbles: true, clientX: at.x, clientY: at.y }
  el.dispatchEvent(new PointerEvent('pointerdown', init))
  return () => {
    el.dispatchEvent(new PointerEvent('pointerup', init))
    el.remove()
  }
}
const tapOn = (id: ActionId) => on(id)()
/** Longer than a double tap. */
const later = () => vi.advanceTimersByTime(1000)

describe('one stick', () => {
  beforeEach(() => void open())

  it('walks ahead, turns to the side, and never steps to the side', () => {
    thumb(0, 0.8)
    expect(step()).toEqual({ x: 0, z: expect.closeTo(-1), buttons: 0 })
    lift()
    const { yaw } = controls
    thumb(1, 0)
    expect(wait(1)).toEqual({ x: 0, z: 0, buttons: 0 })
    // More is further to the left. About 2.2 radians in a second.
    expect(controls.yaw - yaw).toBeCloseTo(-2.2, 1)
  })

  it('turns as far in a second, however many pictures that has', () => {
    const turned = [30, 60, 120].map(fps => {
      open()
      thumb(-1, 0)
      for (let i = 0; i < fps; i++) frame(1 / fps)
      return controls.yaw
    })
    for (const yaw of turned) expect(yaw).toBeCloseTo(2.2, 1)
  })

  it('turns also for people who want a calm camera: they have asked for it', () => {
    controls.preferences.change({ calm: true })
    frame()
    thumb(-1, 0)
    wait(1)
    expect(controls.yaw).toBeCloseTo(2.2, 1)
  })

  it('runs at its rim', () => {
    thumb(0, 1)
    expect(step().buttons).toBe(RUN)
  })

  it('goes on by itself after Go, and turns meanwhile', () => {
    expect(controls.goesOn).toBe(false)
    controls.flip()
    expect([controls.goesOn, controls.auto, step().z]).toEqual([true, false, -1])
    const { yaw } = controls
    thumb(-1, 0)
    expect(wait(0.5).z).toBeLessThan(-0.5)
    expect(controls.yaw).toBeGreaterThan(yaw + 0.5)
    lift()
    expect(step().z).toBe(-1)
    controls.flip()
    expect([controls.goesOn, step().z]).toEqual([false, 0])
  })

  it.each<[string, () => void]>([
    ['a window opens', () => Object.assign(situation, { menu: true })],
    ['a list opens', () => Object.assign(situation, { list: true })],
    ['the chat opens', () => Object.assign(situation, { typing: true })],
    ['you go through a PeerGate', () => Object.assign(situation, { travelling: true })],
    ['you get into a car', () => Object.assign(situation, { seat: 1 })],
    ['another app comes to the front', () => void dispatchEvent(new Event('blur'))],
    ['the phone is turned', () => void dispatchEvent(new Event('orientationchange'))],
    ['they choose arrows instead', () => controls.preferences.changeOne({ moves: 'arrows' })],
    ['they play with both hands', () => controls.preferences.setHands('two', 'upright')],
  ])('does not go on by itself any more after %s', (_, happens) => {
    controls.flip()
    expect(step().z).toBe(-1)
    happens()
    step()
    Object.assign(situation, { menu: false, typing: false, list: false, travelling: false, seat: undefined })
    expect([step().z, controls.goesOn]).toEqual([0, false])
  })

  it('looks around instead of walking while Look is on, or while you aim', () => {
    const { pitch } = controls
    controls.alone.stride.looks = true
    thumb(0, 0.8)
    expect(wait(0.3).z).toBe(0)
    expect(controls.pitch).toBeGreaterThan(pitch + 0.2)
    controls.alone.stride.looks = false
    expect(step().z).toBeLessThan(-0.9)
    controls.can = () => true
    controls.mechanics = armed('single')
    tapOn('aim')
    expect([step().z, controls.pull?.aims, controls.tilts]).toEqual([0, true, true])
  })

  it('looks around as a passenger, who has nothing to steer: by dragging, or with the stick of a gamepad', () => {
    situation.seat = 1
    frame()
    const { pitch } = controls
    // There is no stick on the screen now, so this is a drag.
    thumb(0, 0.8)
    expect(wait(0.3)).toEqual({ x: 0, z: 0, buttons: 0 })
    const up = controls.pitch
    expect(up).toBeGreaterThan(pitch + 0.2)
    wait(0.5)
    expect(controls.pitch).toBeCloseTo(up)
    plugIn()
    hold(pad(0, -1))
    expect(wait(0.3)).toEqual({ x: 0, z: 0, buttons: 0 })
    expect(controls.pitch).toBeLessThan(up - 0.2)
    hold(pad(1, 0))
    const { yaw } = controls
    wait(0.3)
    expect(controls.yaw).toBeLessThan(yaw - 0.3)
  })

  it('has the view straight again while you walk, but not soon after you looked up, and not with a piece or a weapon', () => {
    const looksUp = () => {
      controls.look.by({ x: 0, y: 0.8 })
      frame()
      controls.flip()
      return controls.pitch
    }
    const up = looksUp()
    wait(2.5)
    expect(controls.pitch).toBeCloseTo(up)
    wait(4)
    expect(controls.pitch).toBeCloseTo(-0.18, 1)
    open()
    controls.mechanics = armed('single')
    const still = looksUp()
    wait(8)
    expect(controls.pitch).toBeCloseTo(still)
    open('stick', {}, { calm: true })
    const calm = looksUp()
    wait(8)
    expect(controls.pitch).toBeCloseTo(calm)
  })

  it('ducks and aims with one press, whatever is chosen for keys and for two hands', () => {
    controls.can = () => true
    controls.preferences.change({ duck: 'hold', aimByTouch: 'hold', sprint: 'hold' })
    tapOn('duck')
    expect(step().buttons).toBe(DUCK)
    tapOn('aim')
    expect([step().buttons, controls.pull?.aims]).toEqual([DUCK, true])
    later()
    tapOn('duck')
    tapOn('aim')
    expect([step().buttons, controls.pull?.aims]).toEqual([0, false])
  })

  it('jumps while it goes on by itself', () => {
    controls.flip()
    step()
    const up = on('jump')
    expect(step()).toEqual({ x: 0, z: -1, buttons: JUMP })
    up()
  })
})

describe('arrows', () => {
  beforeEach(() => void open('arrows'))

  it('walk on after one press, run after another, and stop', () => {
    tapOn('forward')
    expect(wait(0.2).z).toBeCloseTo(-0.6)
    later()
    tapOn('forward')
    tapOn('forward')
    expect(step()).toEqual({ x: 0, z: -1, buttons: RUN })
    expect(controls.goesOn).toBe(true)
    tapOn('back')
    expect([step().z, controls.goesOn]).toEqual([0, false])
  })

  it('turn a little with one press, and on when they are held', () => {
    const { yaw } = controls
    tapOn('turnLeft')
    wait(0.5)
    expect(controls.yaw - yaw).toBeCloseTo(Math.PI / 12)
    const up = on('turnLeft')
    wait(1.2)
    up()
    expect(controls.yaw - yaw).toBeGreaterThan(1.5)
  })

  it('turn by less while somebody aims, until they no longer do', () => {
    controls.can = () => true
    controls.mechanics = armed('single')
    const turn = () => {
      const { yaw } = controls
      later()
      tapOn('turnLeft')
      wait(0.5)
      return controls.yaw - yaw
    }
    tapOn('aim')
    wait(0.1)
    expect(turn()).toBeCloseTo(Math.PI / 72)
    later()
    tapOn('aim')
    wait(0.1)
    expect(turn()).toBeCloseTo(Math.PI / 12)
  })

  it('drive a car: ahead, to the side, and Stop', () => {
    situation.seat = 0
    frame()
    tapOn('gas')
    expect(step().z).toBeLessThan(0)
    expect(controls.goesOn).toBe(true)
    const up = on('steerRight')
    expect(step(ground, 6).x).toBe(1)
    up()
    tapOn('brake')
    expect([step(ground, 6).z, controls.goesOn]).toEqual([1, false])
  })
})

describe('taps', () => {
  beforeEach(() => {
    open('tap')
    // Everything is flat, and one metre is 100 points. Up on the screen is ahead.
    controls.spot = ({ x, y }) => ({ x: (x - 195) / 100, y: 0, z: (y - 600) / 100, far: y < 100 })
  })
  const tap = (x: number, y: number) => {
    finger('pointerdown', 1, x, y)
    finger('pointerup', 1, x, y)
  }

  it('walk to the place, and no farther', () => {
    tap(195, 300)
    expect([controls.goesOn, step(ground).z]).toEqual([true, -1])
    expect(step(ground, { z: -2.8 }).z).toBe(0)
    expect(controls.goesOn).toBe(false)
  })

  it('turn the view to where you go, but not soon after you have looked around, and not for a calm camera', () => {
    /** It is to the right of where you look. */
    let x = 0
    const walk = (seconds: number) =>
      wait(seconds, () => {
        x += 5 / 60
        return { x }
      })
    const goes = () => {
      controls.alone.tap({ x: x + 60, y: 0, z: 0, far: false }, 0)
      expect(step(ground, { x }).x).toBeGreaterThan(0.8)
    }
    goes()
    walk(0.5)
    expect(controls.yaw).toBeCloseTo(-0.6, 1)
    walk(2)
    expect(controls.yaw).toBeCloseTo(-Math.PI / 2, 1)
    open('tap')
    controls.look.by({ x: -0.5, y: 0 })
    frame()
    goes()
    walk(2.5)
    expect(controls.yaw).toBeCloseTo(0.5)
    walk(3)
    expect(controls.yaw).toBeCloseTo(-Math.PI / 2, 1)
    open('tap', {}, { calm: true })
    goes()
    walk(3)
    expect(controls.yaw).toBeCloseTo(0)
  })

  it('stop you with Stop, and walk on after Go', () => {
    tap(195, 300)
    step()
    controls.flip()
    expect([controls.goesOn, step().z]).toEqual([false, 0])
    controls.flip()
    expect([controls.goesOn, step().z]).toEqual([true, -1])
  })

  it('send the car to the place, and know where it is at that moment', () => {
    situation.seat = 0
    step(ground, 0)
    tap(195, 200)
    expect(step(ground, 0).z).toBeLessThan(0)
    expect([controls.goesOn, controls.alone.guide.goal?.z]).toEqual([true, -4])
    // It is there.
    step(ground, { z: -3.5, speed: 1 })
    expect(controls.alone.guide.goal).toBeUndefined()
  })
})

describe('at the wheel', () => {
  beforeEach(() => {
    open()
    situation.seat = 0
    frame()
  })

  it('goes on by itself after Go, and the thumb only steers', () => {
    controls.flip()
    expect([step().z < 0, controls.goesOn]).toEqual([true, true])
    thumb(0.6, 0)
    expect(step(ground, 6).x).toBeGreaterThan(0.4)
    lift()
    controls.flip()
    expect([step(ground, 6).z, controls.goesOn]).toEqual([1, false])
  })

  it('has the pedals on the stick, and no Boost at its rim', () => {
    thumb(0, 1)
    expect(step(ground, 5)).toMatchObject({ z: -1, buttons: 0 })
    lift()
    thumb(0, -1)
    expect(step(ground, 5).z).toBe(1)
  })

  it('has Boost and the handbrake on buttons: one is a switch, and the other one is held', () => {
    tapOn('boost')
    expect(wait(1, { speed: 9 })).toMatchObject({ z: -1, buttons: RUN })
    const up = on('handbrake')
    expect(step(ground, 20).buttons & JUMP).toBe(JUMP)
    up()
    later()
    tapOn('boost')
    expect(step(ground, 20).buttons).toBe(0)
  })

  it('brakes while a list is open, because there is no other hand for that, and stands afterwards', () => {
    controls.flip()
    step(ground, 9)
    situation.list = true
    expect(step(ground, 9)).toMatchObject({ x: 0, z: 1 })
    expect(step(ground, 0)).toMatchObject({ z: 0, buttons: JUMP })
    situation.list = false
    expect([step(ground, 0).z, controls.goesOn]).toEqual([0, false])
    // With two hands the car rolls on, as before.
    open()
    controls.preferences.setHands('two', 'upright')
    Object.assign(situation, { seat: 0, list: true })
    expect(step(ground, 9).z).toBe(0)
  })

  it('does not turn the view with the stick that steers', () => {
    thumb(1, 0)
    wait(0.5, { speed: 9 })
    expect(controls.yaw).toBe(0)
  })

  it('looks around with the stick while the car stands, if somebody wants that, and steers again as soon as it is to go', () => {
    const { stride, cruise } = controls.alone
    stride.looks = true
    const { pitch } = controls
    thumb(-0.7, 0.7)
    expect(wait(0.5)).toEqual({ x: 0, z: 0, buttons: 0 })
    expect([controls.yaw > 0.4, controls.pitch > pitch + 0.2, cruise.keep]).toEqual([true, true, 0])
    lift()
    controls.flip()
    step()
    const { yaw } = controls
    thumb(-0.7, 0)
    expect(wait(0.5, { speed: 6 }).x).toBeLessThan(-0.5)
    expect([stride.looks, controls.yaw]).toEqual([false, yaw])
  })

  it('stops the car before something in its way, unless somebody does not want that', () => {
    const wall = { speed: 9, far: () => 4 }
    controls.flip()
    expect(step(ground, wall).z).toBe(1)
    controls.preferences.changeOne({ helps: false })
    step(ground, 0)
    controls.flip()
    expect(step(ground, { ...wall, speed: 0 }).z).toBeLessThan(0)
  })
})

/** Somebody in a realm where people practise, with this in their hands. */
function armed(mode: string, state = 'ready') {
  const weapon = { id: 'x', name: 'X', mode, modes: [mode], ammo: 5, state }
  return { can: ['weapons', 'inventory'], weapon } as unknown as Mechanics
}

describe('the way past something', () => {
  const way = { side: 1, line: 5 } as const
  const drives = () => {
    open('arrows')
    situation.seat = 0
    step(ground, 0)
    controls.alone.cruise.go()
    controls.alone.lane.round = way
    step(ground, 5)
    return controls.alone
  }

  it.each(['list', 'menu', 'typing', 'away'] as const)('is still there when the car stops for this: %s', what => {
    const { cruise, lane } = drives()
    situation[what] = true
    step(ground, 5)
    expect([cruise.keep, lane.round]).toEqual([0, way])
    situation[what] = false
    step(ground, 0)
    expect([cruise.keep, lane.round]).toEqual([0, way])
  })

  it.each<[string, () => unknown]>([
    ['get out', () => (situation.seat = undefined)],
    ['take another seat', () => (situation.seat = 1)],
    [
      'get out by a list',
      () => {
        situation.list = true
        step(ground, 0)
        Object.assign(situation, { list: false, seat: undefined })
      },
    ],
    ['come into another Realm', () => controls.reborn()],
    ['fall out of this one', () => step({ ...ground, stale: true }, 0)],
    ['turn round', () => controls.turnRound()],
    ['play with two hands now', () => controls.preferences.change({ hands: 'two' })],
  ])('is no longer there when they %s', (_, does) => {
    const { lane } = drives()
    does()
    step(ground, 0)
    expect(lane.round).toBeUndefined()
  })
})

describe('Fire', () => {
  beforeEach(() => {
    open('stick', { fire: 'toggle' })
    controls.can = () => true
  })
  const pulls = () => {
    step()
    const { down, presses, released } = controls.pull!
    return { down, presses, released }
  }

  it.each(['automatic', 'charged'])('goes on after one press until the next, with a weapon that is %s', mode => {
    controls.mechanics = armed(mode)
    step()
    expect(controls.fires).toBe(false)
    tapOn('fire')
    expect([pulls(), pulls(), controls.fires]).toEqual([
      { down: true, presses: 1, released: false },
      { down: true, presses: 0, released: false },
      true,
    ])
    later()
    tapOn('fire')
    expect([pulls(), controls.fires]).toEqual([{ down: false, presses: 0, released: true }, false])
  })

  it('fires once for each press with a weapon that does no more than that', () => {
    controls.mechanics = armed('single')
    step()
    tapOn('fire')
    expect([pulls(), pulls(), controls.fires]).toEqual([
      { down: true, presses: 1, released: true },
      { down: false, presses: 0, released: false },
      undefined,
    ])
  })

  it('is held like a trigger when somebody wants that, and always with two hands', () => {
    controls.mechanics = armed('automatic')
    for (const wish of [{ one: { ...usualHand } }, { hands: 'two' as const }]) {
      controls.preferences.change(wish)
      step()
      expect(controls.fires).toBeUndefined()
      later()
      const up = on('fire')
      pulls()
      expect(pulls().down).toBe(true)
      up()
      expect(pulls()).toEqual({ down: false, presses: 0, released: true })
    }
  })

  it('ends when there is nothing left in it, so that the next press loads it', () => {
    controls.mechanics = armed('automatic')
    step()
    tapOn('fire')
    expect(pulls().down).toBe(true)
    controls.mechanics = armed('automatic', 'empty')
    pulls()
    expect(controls.fires).toBe(false)
    later()
    tapOn('fire')
    expect(pulls().presses).toBe(1)
  })
})

describe('who has one hand for everything', () => {
  it('has only what works with one hand, and nobody else has that', () => {
    openPage()
    expect(controls.intents.can('alone')).toBe(false)
    controls.preferences.setHands('one', 'upright')
    expect([controls.intents.can('alone'), controls.moves, controls.using.alone]).toEqual([true, 'stick', 'stick'])
    controls.preferences.changeOne({ moves: 'arrows' })
    expect([controls.moves, controls.using.alone]).toEqual(['arrows', 'arrows'])
    controls.preferences.setHands('two', 'upright')
    expect([controls.intents.can('alone'), controls.moves, controls.using.alone]).toEqual([false, undefined, undefined])
  })

  it('has a size and places of their own, and those for two hands stay as they were', () => {
    openPage({ size: 1.2 })
    const before = JSON.stringify(controls.layout)
    controls.preferences.setHands('one', 'upright')
    const small = controls.layout
    expect([small.alone, small.side]).toEqual(['stick', 'right'])
    controls.preferences.changeOne({ size: 1.4 })
    expect(controls.layout.radius).toBeGreaterThan(small.radius)
    controls.preferences.changeOne({ hand: 'left' })
    expect(controls.layout.side).toBe('left')
    controls.preferences.setHands('two', 'upright')
    expect(JSON.stringify(controls.layout)).toBe(before)
  })

  it('walks and drives with the keyboard as everybody does', () => {
    open()
    controls.flip()
    step()
    press('KeyD')
    expect([step(), controls.moves]).toEqual([{ x: 1, z: 0, buttons: 0 }, undefined])
    release('KeyD')
    // Nor does anything go on by itself after that.
    expect(step()).toEqual({ x: 0, z: 0, buttons: 0 })
    situation.seat = 0
    frame()
    press('KeyW')
    expect(step(ground, 5)).toEqual({ x: 0, z: -1, buttons: 0 })
  })

  it('finds the same settings again on the next visit', () => {
    open('tap', { hand: 'left' })
    controls.preferences.changeOne({ size: 1.5 })
    const kept = JSON.parse(stored.controls)
    openPage(kept)
    expect(controls.preferences.now).toMatchObject({ hands: 'one', one: { hand: 'left', moves: 'tap', size: 1.5 } })
  })

  const drives = () => {
    situation.seat = 0
    frame()
  }
  const turns = () => {
    finger('pointerdown', 1, 300, 300)
    finger('pointermove', 1, 240, 260)
  }
  it.each<[string, ...(() => unknown)[]]>([
    ['walks', () => thumb(0.6, 0.8)],
    ['looks around', turns],
    ['steers', drives, () => thumb(0.6, 0.8)],
    ['drives with pedals', drives, () => on('gas'), () => on('boost')],
    ['walks on by themselves', () => controls.flip()],
  ])('changes nothing for two hands, however they had it: %s', (_, ...acts) => {
    const plays = (wish: Partial<Settings>) => {
      openPage(wish)
      for (const act of acts) act()
      const told = Array.from({ length: 30 }, () => step(ground, 5))
      return { told, yaw: controls.yaw, pitch: controls.pitch, layout: controls.layout }
    }
    const changed: OneHand = { ...usualHand, hand: 'left', moves: 'arrows', size: 2, keeps: false, fire: 'toggle' }
    expect(plays({ hands: 'two', one: changed })).toEqual(plays({}))
  })
})

describe('a gamepad in one hand', () => {
  /** With these of its buttons pressed, and its stick pushed. */
  const held = (x = 0, y = 0, ...buttons: number[]) => hold(pad(x, y, ...buttons))
  beforeEach(() => {
    open('tap', { hand: 'left' })
    plugIn()
  })

  it('walks and turns with its stick, also for somebody who taps on the screen', () => {
    held(0, 1)
    step()
    expect([controls.using.device, controls.using.alone, controls.moves]).toEqual(['pad', 'stick', 'stick'])
    expect(step()).toMatchObject({ x: 0, z: -1 })
    held(-1, 0)
    const { yaw } = controls
    wait(0.5)
    expect(controls.yaw).toBeGreaterThan(yaw + 0.8)
  })

  it('has both sticks for people who hold it with both hands, whatever they do on the screen', () => {
    controls.preferences.change({ half: 'both' })
    frame()
    held(1, 0)
    expect([step(), controls.moves, controls.using.alone]).toEqual([{ x: 1, z: 0, buttons: 0 }, undefined, undefined])
  })

  // The screen may have a stick as well, and still nobody has a thumb on it.
  it.each<[string, () => void]>([
    ['taps', () => {}],
    ['a stick', () => void controls.preferences.changeOne({ moves: 'stick' })],
    ['two hands', () => void controls.preferences.change({ hands: 'two', half: 'left' })],
  ])('goes on by itself until its battery is empty, on foot and in a car: %s on the screen', (_, change) => {
    change()
    for (const seat of [undefined, 0]) {
      plugIn()
      situation.seat = seat
      // In the car, a stick counts only after it has been in its middle there.
      step(ground, 0)
      held(0, 1)
      step(ground, 6)
      held()
      if (seat === undefined) controls.flip()
      expect(step(ground, 5).z).toBeLessThan(0)
      expect(controls.goesOn).toBe(true)
      hold()
      expect(step(ground, 6).z).toBe(0)
      expect([controls.goesOn, controls.using.device]).toEqual([false, 'touch'])
    }
  })

  it.each<[string, () => void]>([
    ['taps', () => {}],
    ['a stick', () => void controls.preferences.changeOne({ moves: 'stick' })],
    ['arrows', () => void controls.preferences.changeOne({ moves: 'arrows' })],
    ['two hands', () => void controls.preferences.change({ hands: 'two', half: 'left' })],
  ])('sets off with its very first button also when the screen was used before it: %s', (_, change) => {
    change()
    controls.onAction = id => {
      if (id === 'auto' || id === 'go') controls.flip()
    }
    for (const seat of [undefined, 0]) {
      plugIn()
      situation.seat = seat
      frame()
      finger('pointerdown', 1, 200, 300)
      finger('pointerup', 1, 200, 300)
      wait(1)
      controls.alone.clear()
      expect([controls.using.device, controls.goesOn]).toEqual(['touch', false])
      held(0, 0, PAD.leftTrigger)
      step(ground, 0)
      expect([controls.using.device, controls.goesOn]).toEqual(['pad', true])
      held()
      expect(step(ground, 0).z).toBeLessThan(0)
    }
  })

  it('gives the screen back with a touch, which does nothing else', () => {
    controls.spot = () => ({ x: 0, y: 0, z: -9, far: false })
    held(0, 1)
    step()
    held()
    step()
    finger('pointerdown', 1, 200, 300)
    finger('pointerup', 1, 200, 300)
    expect([controls.using.device, controls.goesOn]).toEqual(['touch', false])
    finger('pointerdown', 1, 200, 300)
    finger('pointerup', 1, 200, 300)
    expect(controls.goesOn).toBe(true)
  })

  it('drives with a pedal for whoever wants one, and with that of the other half', () => {
    controls.preferences.change({ halves: { right: {}, left: { gas: [PAD.leftTrigger] } } })
    situation.seat = 0
    for (const trigger of [PAD.leftTrigger, PAD.rightTrigger]) {
      held()
      controls.alone.clear()
      expect(step(ground, 0).z).toBe(0)
      held(0, 0, trigger)
      expect(step(ground, 0).z).toBe(-1)
      // The stick steers meanwhile, and a brake is more than any pedal.
      held(0.7, 0, trigger)
      expect(step(ground, 5)).toMatchObject({ x: expect.closeTo(0.8, 0), z: expect.any(Number) })
      expect(step(ground, 5).z).toBeLessThan(0)
      held(0, 0, trigger, PAD.leftBumper)
      expect(step(ground, 5).z).toBe(1)
    }
  })

  it('drives: the button above the trigger brakes, and holds the car for as long as it is pressed', () => {
    situation.seat = 0
    step()
    held(0, 1)
    expect(step(ground, 0).z).toBeLessThan(0)
    step(ground, 5)
    held()
    // It goes on as fast as it was.
    expect(step(ground, 4).z).toBeLessThan(0)
    held(0, 0, PAD.leftBumper)
    expect(step(ground, 5).z).toBe(1)
    expect(step(ground, 0)).toMatchObject({ z: 0, buttons: JUMP })
    expect(step(ground, 0)).toMatchObject({ z: 0, buttons: JUMP })
  })
})

describe('a screen that must not go dark', () => {
  it('is known: somebody uses a gamepad, or goes on by themselves, and has done something lately', () => {
    open()
    expect(controls.busy).toBe(false)
    thumb(0, 0.5)
    lift()
    expect(controls.busy).toBe(false)
    controls.flip()
    expect(controls.busy).toBe(true)
    vi.advanceTimersByTime(6 * 60_000)
    expect(controls.busy).toBe(false)
    controls.flip()
    plugIn()
    hold(pad(0, 1))
    step()
    expect(controls.busy).toBe(true)
    hold(pad())
    step()
    vi.advanceTimersByTime(4 * 60_000)
    expect(controls.busy).toBe(true)
    vi.advanceTimersByTime(2 * 60_000)
    expect(controls.busy).toBe(false)
    // An iPhone listens to this only just after a touch, so that has to be the moment when somebody asks.
    thumb(0, 0.5)
    lift()
    expect([controls.using.device, controls.busy]).toEqual(['touch', true])
    hold()
    step()
    expect(controls.busy).toBe(false)
  })

  it('may go dark behind a window, unless a gamepad is used there', () => {
    open()
    thumb(0, 0.5)
    lift()
    controls.flip()
    situation.menu = true
    step()
    expect(controls.busy).toBe(false)
  })
})

describe('buttons that act once', () => {
  it('are told to the page as always', () => {
    open()
    tapOn('auto')
    situation.seat = 0
    frame()
    for (const id of ['go', 'reverse', 'turnRound'] as const) tapOn(id)
    expect(done).toEqual(['auto', 'go', 'reverse', 'turnRound'])
    // A key for a list that is over the game does not reach them.
    key('keydown', 'KeyW')
    expect(done).toHaveLength(4)
  })
})

/** Only so that a change of its shape is noticed here as well. */
export const nothing: Ride = field
