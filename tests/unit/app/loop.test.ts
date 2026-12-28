// @vitest-environment happy-dom
/** What a picture shows while there is something in your hands. The tests of the page play everything else. */
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ChaseCamera, type How } from '../../../web/src/app/camera.ts'
import { $ } from '../../../web/src/app/dom.ts'
import { Loop } from '../../../web/src/app/loop.ts'
import type { Play } from '../../../web/src/app/play.ts'
import type { Sound } from '../../../web/src/app/sound.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import type { View } from '../../../web/src/app/view.ts'
import type { Doing } from '../../../web/src/game/arms/arms.ts'
import type { Builder } from '../../../web/src/game/build.ts'
import type { Session } from '../../../web/src/game/session.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import type { Rect } from '../../../web/src/input/layout.ts'
import { bodyFrom } from '../../../web/src/input/stance.ts'
import '../../helpers/core.ts'
import { openPage } from './setup.ts'

beforeEach(openPage)
afterEach(() => vi.restoreAllMocks())

/** What is in your hands, and what you do with it. Without `mode` it is no weapon. */
interface Hands {
  what: Doing['what']
  mode?: 'single' | 'charged'
  draw?: number
}

/** You stand in a realm. Everything that has nothing to do with your hands does nothing. */
function play(hands?: Hands, { zoom = 5.5, calm = false }: { zoom?: number; calm?: boolean } = {}) {
  const session = {
    client: { stance: () => 0, car: () => [0, 0, 0, 0], ray: () => [] },
    position: new THREE.Vector3(0, 1, 0),
    objects: {},
    players: new Map(),
    self: { kick: 0, within: vi.fn() },
    shooting: { update: vi.fn() },
    driving: undefined as Session['driving'],
    hands: vi.fn(),
    update: vi.fn(() => true),
    step: vi.fn(),
  }
  const controls = {
    yaw: 0,
    pitch: 0.2,
    zoom,
    look: { yaw: 0, pitch: 0.2, looked: 0 },
    drive: { gear: 'D' },
    trigger: { aims: false },
    preferences: { now: { calm } },
    viewport: { stage: { width: 390, height: 844 } },
    figure: (): Rect | undefined => undefined,
    mechanics: hands && {
      doing: { serial: 7, ...hands },
      weapon: hands.mode && { name: hands.what, mode: hands.mode },
      step: vi.fn(),
    },
    frame: vi.fn(),
    looks: () => false,
    read: () => ({ x: 0, z: 0, buttons: 0 }),
  }
  const view = { camera: new THREE.PerspectiveCamera(), height: 800, enlarge: vi.fn(), render: vi.fn() }
  const page = { builds: false, body: bodyFrom(0), frame: vi.fn() }
  const place = vi.spyOn(ChaseCamera.prototype, 'place')
  let picture: (time: number) => void = () => {}
  const renderer = {
    setAnimationLoop: (frame: typeof picture) => {
      picture = frame
    },
  }
  const loop = new Loop(
    { session, busy: false, gates: vi.fn() } as unknown as Travel,
    { ...view, renderer } as unknown as View,
    controls as unknown as Controls,
    { update: vi.fn() } as unknown as Builder,
    { engines: vi.fn(), weather: vi.fn() } as unknown as Sound,
    page as unknown as Play,
  )
  loop.start()
  let now = 1000
  /** So many pictures, sixty in a second. */
  const show = (pictures = 1) => {
    for (let i = 0; i < pictures; i++) {
      now += 1000 / 60
      picture(now)
    }
  }
  // The clock starts with the first one.
  show()
  return {
    session,
    controls,
    page,
    view,
    show,
    /** How wide the crosshair is open now, or that there is only the dot. */
    cross: () => {
      show()
      return $('cross').classList.contains('armed') && Number($('cross').style.getPropertyValue('--open'))
    },
    /** How the camera was told to stand in the last picture. */
    how: () => {
      show()
      return place.mock.lastCall?.[4] as How
    },
    /** How much larger everything is in the last picture. */
    larger: () => view.enlarge.mock.lastCall?.[0],
    /** How far up the camera looks. */
    pitch: () => {
      show()
      return new THREE.Euler().setFromQuaternion(view.camera.quaternion, 'YXZ').x
    },
  }
}
const drives = { car: 0, seat: 0, heading: 0, speed: 0 }

test('the controls hear of each picture first, and to which moment it belongs', () => {
  const { controls, session, show } = play()
  controls.frame.mockClear()
  show(3)
  const times = controls.frame.mock.calls.map(([dt, time]) => [dt, time].map(v => Math.round(v * 1000)))
  const [first, second, third] = [2, 3, 4].map(n => Math.round((1000 + (n * 1000) / 60) * 1000))
  expect(times).toEqual([first, second, third].map(time => [17, time]))
  const [asked, drawn] = [controls.frame, session.update].map(f => f.mock.invocationCallOrder.at(-1)!)
  expect(asked).toBeLessThan(drawn)
})

describe('the crosshair', () => {
  test('opens for a weapon, and is a dot for a lamp and for empty hands', () => {
    expect(play({ what: 'pistol', mode: 'single' }).cross()).toBe(12)
    expect(play({ what: 'lamp' }).cross()).toBe(false)
    expect(play({ what: 'nothing' }).cross()).toBe(false)
    expect(play().cross()).toBe(false)
  })

  test('is narrower when you aim, and wider right after a shot', () => {
    const { controls, session, cross } = play({ what: 'pistol', mode: 'single' })
    controls.trigger.aims = true
    expect(cross()).toBe(8)
    session.self.kick = 1
    expect(cross()).toBe(17)
    controls.trigger.aims = false
    session.self.kick = 0.5
    expect(cross()).toBe(16.5)
  })

  test('closes as you draw a bow', () => {
    const wide = [undefined, 0, 0.5, 1].map(draw => play({ what: 'bow', mode: 'charged', draw }).cross())
    expect(wide).toEqual([22, 22, 17, 12])
  })

  test('is a dot again in a car, and while you build', () => {
    const { session, page, cross } = play({ what: 'pistol', mode: 'single' })
    session.driving = drives
    expect(cross()).toBe(false)
    session.driving = undefined
    expect(cross()).toBe(12)
    page.builds = true
    expect(cross()).toBe(false)
  })
})

describe('whoever aims', () => {
  test('soon sees everything 1.7 times as large, and as before when they stop', () => {
    const { controls, show, larger } = play({ what: 'rifle', mode: 'single' })
    expect(larger()).toBe(1)
    controls.trigger.aims = true
    show()
    expect(larger()).toBeCloseTo(1 + 0.7 * 0.2)
    show(40)
    expect(larger()).toBeCloseTo(1.7, 2)
    controls.trigger.aims = false
    show(40)
    expect(larger()).toBeCloseTo(1, 2)
  })

  test('sees that at once when they want a calm camera', () => {
    const { controls, show, larger } = play({ what: 'rifle', mode: 'single' }, { calm: true })
    controls.trigger.aims = true
    show()
    expect(larger()).toBe(1.7)
  })

  test.each<[string, Hands]>([
    ['a lamp', { what: 'lamp' }],
    ['nothing', { what: 'nothing' }],
  ])('needs a weapon for that, and not %s', (_, hands) => {
    const { controls, show, larger } = play(hands)
    controls.trigger.aims = true
    show(9)
    expect(larger()).toBe(1)
  })

  test('does not do so in a car', () => {
    const { controls, session, show, larger } = play({ what: 'pistol', mode: 'single' })
    controls.trigger.aims = true
    session.driving = drives
    show(9)
    expect(larger()).toBe(1)
  })
})

describe('the camera', () => {
  test('makes room for what you hold, and comes nearer when you aim', () => {
    const { controls, page, how } = play({ what: 'pistol', mode: 'single' })
    expect(how().holds).toBe('ready')
    controls.trigger.aims = true
    expect(how().holds).toBe('aims')
    page.builds = true
    expect(how().holds).toBeUndefined()
    expect(play({ what: 'lamp' }).how().holds).toBe('ready')
    expect(play({ what: 'nothing' }).how().holds).toBeUndefined()
    expect(play().how().holds).toBeUndefined()
  })

  test('looks up a little for a moment after a shot', () => {
    const { session, pitch } = play({ what: 'pistol', mode: 'single' })
    expect(pitch()).toBeCloseTo(0.2, 6)
    session.self.kick = 1
    expect(pitch()).toBeCloseTo(0.206, 6)
    session.self.kick = 0.5
    expect(pitch()).toBeCloseTo(0.203, 6)
    session.driving = drives
    expect(pitch()).toBeCloseTo(0.2, 6)
  })

  test('stays still for whoever wants it calm', () => {
    const { session, pitch } = play({ what: 'pistol', mode: 'single' }, { calm: true })
    session.self.kick = 1
    expect(pitch()).toBeCloseTo(0.2, 6)
  })
})

describe('your figure', () => {
  test('is told what your hands do, how high you look, and whether you see it from its own eyes', () => {
    const { session } = play({ what: 'bow', mode: 'charged', draw: 0.4 })
    const does = { what: 'bow', mode: 'charged', draw: 0.4, serial: 7, pitch: 0.2 }
    expect(session.hands).toHaveBeenLastCalledWith({ ...does, own: false })
    expect(session.self.within).toHaveBeenLastCalledWith(undefined)
    const near = play({ what: 'bow', mode: 'charged', draw: 0.4 }, { zoom: 0 })
    expect(near.session.hands).toHaveBeenLastCalledWith({ ...does, own: true })
    expect(near.session.self.within).toHaveBeenLastCalledWith(near.view.camera.position)
  })

  test('is where the screen shows it, but not in a car, nor when you see through its eyes', () => {
    const { controls, session, page, view, show } = play()
    show(200)
    // As every picture that is really drawn does.
    view.camera.updateMatrixWorld()
    const { x, y, w, h } = controls.figure()!
    expect(x + w / 2).toBeCloseTo(195, 0)
    expect(y).toBeGreaterThan(300)
    expect(y + h).toBeLessThan(844)
    page.body = bodyFrom(2)
    expect(controls.figure()!.y).toBeGreaterThan(y + h * 0.3)
    session.driving = drives
    expect(controls.figure()).toBeUndefined()
    session.driving = undefined
    expect(controls.figure()).toBeDefined()
    expect(play(undefined, { zoom: 0 }).controls.figure()).toBeUndefined()
    // So near that your own head would fill the picture, you see through your eyes as well.
    const near = play(undefined, { zoom: 0.8 })
    near.show(200)
    expect(near.controls.figure()).toBeUndefined()
  })

  test('has empty hands while you build, and where nobody has weapons', () => {
    const { session, page, show } = play({ what: 'pistol', mode: 'single' })
    page.builds = true
    show()
    expect(session.hands).toHaveBeenLastCalledWith(undefined)
    expect(play().session.hands).toHaveBeenLastCalledWith(undefined)
  })
})
