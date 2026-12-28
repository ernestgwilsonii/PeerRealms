// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Ability, type ActionId, actionIds } from '../../../web/src/input/actions.ts'
import { Bindings } from '../../../web/src/input/bindings.ts'
import { Intents } from '../../../web/src/input/intents.ts'
import { Look } from '../../../web/src/input/look.ts'
import { MouseControl } from '../../../web/src/input/mouse.ts'

const LEFT = 0
const RIGHT = 2

let game: HTMLElement
let intents: Intents
let look: Look
let mouse: MouseControl
/** What was done once, in order. */
let done: ActionId[]
/** What this realm can do. */
let can: Ability[]
/** Nothing lies over the game. */
let plays: boolean
/** When a finger was on the glass. */
let touched: number
/** The element that has the mouse, as the browser says. */
let owner: Element | null
/** Ends what a test listens to. The page stays, and the next test must not move the mouse of this one as well. */
let over: AbortController
const desk = {
  plays: () => plays,
  stage: () => ({ width: 800, height: 600, safe: { left: 0, top: 0, right: 0, bottom: 0 } }),
  touched: () => touched,
  onUse: vi.fn(),
  onState: vi.fn(),
  onLost: vi.fn(),
}

beforeEach(() => {
  vi.useFakeTimers()
  over = new AbortController()
  const { signal } = over
  for (const target of [window, document]) {
    const listen = target.addEventListener.bind(target)
    vi.spyOn(target, 'addEventListener').mockImplementation((type: string, f: unknown) =>
      listen(type, f as () => void, { signal }),
    )
  }
  document.body.innerHTML = '<div id="game"></div>'
  game = document.getElementById('game')!
  owner = null
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => owner })
  // Browsers answer later. Here that is done with `give`.
  document.exitPointerLock = vi.fn()
  game.requestPointerLock = vi.fn(async () => {})
  done = []
  can = []
  plays = true
  touched = Number.NEGATIVE_INFINITY
  intents = new Intents()
  intents.can = ability => can.includes(ability)
  intents.onAction = id => done.push(id)
  intents.enter('foot')
  const bindings = new Bindings(
    () => ({ keys: {}, pad: {} }),
    () => false,
  )
  look = new Look(() => ({ horizontal: 1, vertical: 1, touch: 1, mouse: 1, stick: 1, aimed: 1, invertY: false }))
  vi.spyOn(look, 'mouse')
  vi.spyOn(look, 'drag')
  mouse = new MouseControl(game, intents, bindings, look, desk)
})
afterEach(() => {
  over.abort()
  Reflect.deleteProperty(document, 'pointerLockElement')
  Reflect.deleteProperty(document, 'exitPointerLock')
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
})

/** A button of the mouse goes down. False when the browser does not do what it usually would. */
const pointer = { clientX: 400, clientY: 300 }
const press = (button = LEFT, on: Element = game) =>
  on.dispatchEvent(new MouseEvent('mousedown', { ...pointer, button, bubbles: true, cancelable: true }))
const lift = (button = LEFT) => dispatchEvent(new MouseEvent('mouseup', { button }))
const click = (button = LEFT) => {
  press(button)
  lift(button)
}
const move = (movementX: number, movementY = 0) => dispatchEvent(new MouseEvent('mousemove', { movementX, movementY }))
/** With the left button down. Without a lock there is a pointer, too, and it goes the same way. */
const drag = (movementX: number, movementY = 0) => {
  pointer.clientX += movementX
  pointer.clientY += movementY
  return dispatchEvent(new MouseEvent('mousemove', { ...pointer, movementX, movementY, buttons: 1 }))
}
const roll = (deltaY: number, more: object = {}, on: Element = game) =>
  on.dispatchEvent(Object.assign(new WheelEvent('wheel', { deltaY, bubbles: true }), more))

/** The browser gives the mouse to an element, or takes it from all of them. */
function give(to: Element | null) {
  owner = to
  document.dispatchEvent(new Event('pointerlockchange'))
}
/** The player has clicked, the game has the mouse, and its first movement is over. */
function lock() {
  click()
  give(game)
  move(1)
  vi.clearAllMocks()
}
/** The browser does not want to give it. */
function refuse() {
  document.dispatchEvent(new Event('pointerlockerror'))
}

const held = () => actionIds.filter(id => intents.holds(id))
/** What began and ended since the last time. Something is lost when it was taken away and not let go of. */
const story = () => intents.take().map(e => `${e.id} ${e.down ? 'on' : e.cancelled ? 'lost' : 'off'}`)

describe('a free mouse', () => {
  it('is asked for by a click on the game, and that click does nothing else', () => {
    intents.enter('build')
    press()
    expect(game.requestPointerLock).toHaveBeenCalledTimes(1)
    give(game)
    lift()
    expect(mouse.state).toBe('locked')
    expect(done).toEqual([])
    click()
    expect(done).toEqual(['place'])
  })

  it('does not fire with that click either, however long the button is held', () => {
    can = ['weapons']
    press()
    give(game)
    move(5)
    move(5)
    expect(held()).toEqual([])
    lift()
    expect(story()).toEqual([])
    press()
    expect(held()).toEqual(['fire'])
  })

  it.each([1, RIGHT, 3, 4])('is not asked for with button %i, which does nothing at all then', button => {
    intents.enter('build')
    click(button)
    expect(game.requestPointerLock).not.toHaveBeenCalled()
    drag(50)
    expect(look.drag).not.toHaveBeenCalled()
    expect(done).toEqual([])
  })

  it('does not turn the view when it only passes by, or when its button went down somewhere else', () => {
    move(100, 50)
    drag(100, 50)
    expect([look.mouse, look.drag].map(f => vi.mocked(f).mock.calls)).toEqual([[], []])
    expect(desk.onUse).not.toHaveBeenCalled()
  })

  it.each([
    '<button><b>Menu</b></button>',
    '<a href="#there"><b>Help</b></a>',
    '<form><input></form>',
    '<div data-browser><b>A list</b></div>',
  ])('belongs to what lies over the game, and is not asked for there: %s', html => {
    game.innerHTML = html
    press(LEFT, game.querySelector('b, input')!)
    drag(50)
    expect(game.requestPointerLock).not.toHaveBeenCalled()
    expect(look.drag).not.toHaveBeenCalled()
    expect(desk.onUse).not.toHaveBeenCalled()
  })

  it('stays free while a window is open', () => {
    plays = false
    click()
    drag(50)
    expect(game.requestPointerLock).not.toHaveBeenCalled()
    expect(desk.onUse).not.toHaveBeenCalled()
  })

  it('does not become ours when another part of the page gets it', () => {
    give(document.body)
    expect(mouse.state).toBe('free')
    expect(desk.onState).not.toHaveBeenCalled()
  })
})

describe('a mouse that the game has', () => {
  beforeEach(lock)

  it('turns the view to the right and up, once for each movement', () => {
    const { yaw, pitch } = look
    move(30, -20)
    expect(vi.mocked(look.mouse).mock.calls).toEqual([[30, -20]])
    look.update(0, { x: 0, y: 0 }, false, 0)
    expect(look.yaw, 'to the right is less').toBeLessThan(yaw)
    expect(look.pitch).toBeGreaterThan(pitch)
    expect(look.drag).not.toHaveBeenCalled()
    expect(desk.onUse).toHaveBeenCalled()
  })

  it('does not turn it by the leap that comes first, each time that we get it', () => {
    give(null)
    give(game)
    move(400, -300)
    expect(look.mouse).not.toHaveBeenCalled()
    move(2, 1)
    expect(vi.mocked(look.mouse).mock.calls).toEqual([[2, 1]])
  })

  it('leaves out leaps that no hand can make, and nothing smaller', () => {
    for (const [x, y] of [
      [601, 0],
      [-601, 0],
      [3, 601],
      [3, -601],
    ])
      move(x, y)
    expect(look.mouse).not.toHaveBeenCalled()
    move(600, -600)
    move(-600, 600)
    expect(look.mouse).toHaveBeenCalledTimes(2)
  })

  /** What the browser tells when it has had no time for a while: every report, and then their sum. */
  const flood = (...reports: [number, number?][]) => {
    const coalesced = reports.map(([movementX, movementY = 0]) => ({ movementX, movementY }))
    dispatchEvent(Object.assign(new Event('pointermove'), { getCoalescedEvents: () => coalesced }))
    const sum = (what: 'movementX' | 'movementY') => coalesced.reduce((all, r) => all + r[what], 0)
    move(sum('movementX'), sum('movementY'))
  }

  it('turns as far with a quick hand on a slow computer, where one event tells of many reports', () => {
    flood([-250, 20], [-250, 20], [-250, 20])
    flood([400, -300], [400, -300], [400, -300])
    expect(vi.mocked(look.mouse).mock.calls).toEqual([
      [-750, 60],
      [1200, -900],
    ])
  })

  it('leaves out only the leap when there is one among many reports', () => {
    flood([20], [-960, 5], [30, 2])
    expect(vi.mocked(look.mouse).mock.calls).toEqual([[50, 2]])
  })

  it('does not count reports of another picture for a leap that comes without any', () => {
    flood([30], [40])
    vi.mocked(look.mouse).mockClear()
    dispatchEvent(new Event('pointermove'))
    move(900)
    expect(look.mouse).not.toHaveBeenCalled()
  })

  it('is not in use when the browser tells of a movement that was none', () => {
    move(0, 0)
    expect(desk.onUse).not.toHaveBeenCalled()
    expect(look.mouse).not.toHaveBeenCalled()
  })

  it('is not in use while it only trembles, so that the hints stay those of a gamepad, and then it is', () => {
    // Once for each picture, for three seconds.
    for (let i = 0; i < 180; i++) {
      move(i % 2 ? 1 : -1, i % 3 ? 1 : -2)
      vi.advanceTimersByTime(17)
    }
    expect(look.mouse).toHaveBeenCalledTimes(180)
    expect(desk.onUse).not.toHaveBeenCalled()
    for (let i = 0; i < 12; i++) {
      move(1)
      vi.advanceTimersByTime(17)
    }
    expect(desk.onUse).toHaveBeenCalled()
  })

  it.each([
    ['to the side', 1, 0],
    ['up', 0, -1],
  ])('is in use when a hand moves it, but not when it drifts by a point now and then: %s', (_, x, y) => {
    for (let i = 0; i < 100; i++) {
      move(x, y)
      vi.advanceTimersByTime(100)
    }
    expect(desk.onUse).not.toHaveBeenCalled()
    for (let i = 0; i < 12; i++) {
      move(x, y)
      vi.advanceTimersByTime(17)
    }
    expect(desk.onUse).toHaveBeenCalled()
  })

  it('places a piece with each left click, and removes one with each right click', () => {
    intents.enter('build')
    click()
    click(RIGHT)
    click()
    expect(done).toEqual(['place', 'remove', 'place'])
  })

  it('fires and aims for as long as its buttons are down, whichever comes up first', () => {
    can = ['weapons']
    press(RIGHT)
    press()
    expect(held()).toEqual(['fire', 'aim'])
    lift(RIGHT)
    expect(held()).toEqual(['fire'])
    lift()
    expect(story()).toEqual(['aim on', 'fire on', 'aim off', 'fire off'])
  })

  it('does nothing with its other buttons, or with a button that means nothing here', () => {
    for (const button of [1, 3, 4, LEFT, RIGHT]) click(button)
    expect([done, story()]).toEqual([[], []])
  })

  it('does nothing while a window is open, also when the browser is late to take it back', () => {
    intents.enter('build')
    plays = false
    click()
    move(50)
    roll(-100)
    expect(done).toEqual([])
    expect(look.mouse).not.toHaveBeenCalled()
  })

  it('needs a new click in a car: a trigger that is still held is no longer one', () => {
    can = ['weapons']
    press()
    intents.enter('driver')
    expect(held()).toEqual([])
    intents.press('gas', 'keys', 'KeyW')
    lift()
    expect(held()).toEqual(['gas'])
  })

  it('fires again with the next click, although nobody told that the button had come up', () => {
    can = ['weapons']
    press()
    press()
    expect(story(), 'and that was not on purpose').toEqual(['fire on', 'fire lost', 'fire on'])
    lift()
    expect(held()).toEqual([])
  })

  it('is not asked for again', () => {
    mouse.grab()
    expect(game.requestPointerLock).not.toHaveBeenCalled()
  })

  it('is not lost when the browser refuses another request', () => {
    refuse()
    expect(mouse.state).toBe('locked')
    expect(desk.onState).not.toHaveBeenCalled()
  })
})

describe('a mouse that goes', () => {
  beforeEach(lock)

  it('tells that the player has taken it, and ends what it held without letting go on purpose', () => {
    can = ['weapons']
    intents.press('fire', 'keys', 'KeyF')
    press()
    press(RIGHT)
    give(null)
    expect(mouse.state).toBe('free')
    expect(desk.onState).toHaveBeenCalledTimes(1)
    expect(desk.onLost).toHaveBeenCalledTimes(1)
    expect(story().slice(3)).toEqual(['fire lost', 'aim lost'])
    expect(held(), 'the key goes on').toEqual(['fire'])
    lift()
    lift(RIGHT)
    expect(story()).toEqual([])
  })

  it('does not turn the view with the button that was down when it went, not even with the click that asked', () => {
    press()
    give(null)
    drag(40)
    lift()
    press()
    give(game)
    give(null)
    drag(40)
    expect(look.drag).not.toHaveBeenCalled()
    expect(look.mouse).not.toHaveBeenCalled()
  })

  it('is not lost when the game gives it back, but it is when the player takes it the next time', () => {
    mouse.release()
    expect(document.exitPointerLock).toHaveBeenCalledTimes(1)
    give(null)
    expect(mouse.state).toBe('free')
    expect(desk.onState).toHaveBeenCalledTimes(1)
    expect(desk.onLost).not.toHaveBeenCalled()
    lock()
    give(null)
    expect(desk.onLost).toHaveBeenCalledTimes(1)
  })

  it('is not lost either when it is given back twice, or when Esc was quicker', () => {
    mouse.release()
    mouse.release()
    give(null)
    mouse.release()
    expect(document.exitPointerLock).toHaveBeenCalledTimes(2)
    expect(desk.onLost).not.toHaveBeenCalled()
    lock()
    give(null)
    expect(desk.onLost).toHaveBeenCalledTimes(1)
  })
})

it.each([
  ['a window has opened', false],
  ['the player wants to choose a piece', true],
])('gives the mouse back at once when it comes only after that: %s', (_, goesOn) => {
  mouse.grab()
  mouse.release()
  plays = goesOn
  vi.clearAllMocks()
  give(game)
  expect(document.exitPointerLock).toHaveBeenCalledTimes(1)
  give(null)
  expect(desk.onLost).not.toHaveBeenCalled()
})

it('keeps the mouse when the player has asked for it again before it came', () => {
  mouse.grab()
  mouse.release()
  mouse.grab()
  give(game)
  expect(document.exitPointerLock).not.toHaveBeenCalled()
  give(null)
  expect(desk.onLost).toHaveBeenCalledTimes(1)
})

it('is asked for as soon as it is back, when a window opens and closes faster than the browser can take it', () => {
  lock()
  mouse.release()
  mouse.grab(true)
  expect(game.requestPointerLock).not.toHaveBeenCalled()
  give(null)
  expect(game.requestPointerLock).toHaveBeenCalledTimes(1)
  expect(desk.onLost).not.toHaveBeenCalled()
  give(game)
  expect(mouse.state).toBe('locked')
  give(null)
  expect(game.requestPointerLock, 'the player has taken it, and nobody else').toHaveBeenCalledTimes(1)
  expect(desk.onLost).toHaveBeenCalledTimes(1)
})

describe('a mouse that the browser does not give', () => {
  it.each<[how: string, ask: () => Promise<void>]>([
    ['by a promise that it breaks', () => Promise.reject(new DOMException('Too soon after Esc', 'SecurityError'))],
    [
      'by an event, as older browsers do',
      () => {
        queueMicrotask(refuse)
        return undefined as never
      },
    ],
    [
      'because it cannot, as on an iPad',
      () => {
        throw new TypeError('requestPointerLock is not a function')
      },
    ],
  ])('is refused %s, and the player is told', async (_, ask) => {
    vi.mocked(game.requestPointerLock).mockImplementation(ask)
    click()
    await vi.advanceTimersByTimeAsync(0)
    expect(mouse.state).toBe('refused')
    expect(desk.onState).toHaveBeenCalled()
    expect(desk.onLost).not.toHaveBeenCalled()
  })

  it('is no news when it was only asked for again, and no player has clicked', async () => {
    vi.mocked(game.requestPointerLock).mockRejectedValueOnce(new DOMException('No click', 'NotAllowedError'))
    mouse.grab(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(mouse.state).toBe('free')
    expect(desk.onState).not.toHaveBeenCalled()
    click()
    refuse()
    expect(mouse.state).toBe('refused')
  })

  it('turns the view by dragging, already with the click that was refused', () => {
    const { yaw, pitch } = look
    press()
    refuse()
    drag(30, -20)
    expect(vi.mocked(look.drag).mock.calls).toEqual([[30, -20, 800, 600, 'mouse']])
    look.update(0, { x: 0, y: 0 }, false, 0)
    expect(look.yaw, 'to the right is less').toBeLessThan(yaw)
    expect(look.pitch).toBeGreaterThan(pitch)
    expect(look.mouse).not.toHaveBeenCalled()
  })

  it('goes by where the pointer is then, because browsers do not agree on how long a movement is', () => {
    refuse()
    press()
    // On a screen that shows everything at 150%, some count its own dots here.
    const { clientX, clientY } = pointer
    dispatchEvent(new MouseEvent('mousemove', { clientX: clientX + 10, clientY, movementX: 15, buttons: 1 }))
    pointer.clientX += 15
    pointer.clientY -= 2
    dispatchEvent(new MouseEvent('mousemove', { ...pointer, movementX: 0, buttons: 1 }))
    expect(vi.mocked(look.drag).mock.calls.map(([x, y]) => [x, y])).toEqual([
      [10, 0],
      [5, -2],
    ])
  })

  it('stops turning it when the button comes up, also when nobody tells', () => {
    refuse()
    press()
    move(10)
    expect(look.drag, 'no button is down any more').not.toHaveBeenCalled()
    press()
    lift()
    drag(10)
    expect(look.drag, 'some other drag').not.toHaveBeenCalled()
  })

  it('goes on turning it while another button is clicked', () => {
    refuse()
    press()
    lift(RIGHT)
    drag(10)
    expect(look.drag).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['when the button came up on the game', () => lift()],
    ['when nobody told that it came up', () => {}],
  ])('does not turn the view by a drag that begins on a button of the game: %s', (_, before) => {
    game.innerHTML = '<button data-do="menu">Menu</button>'
    refuse()
    press()
    before()
    move(3)
    press(LEFT, game.firstElementChild!)
    drag(40)
    expect(look.drag).not.toHaveBeenCalled()
  })

  it('never fires, places or removes anything with a click. There are keys for that', () => {
    can = ['weapons']
    refuse()
    for (const context of ['foot', 'build'] as const) {
      intents.enter(context)
      for (const button of [LEFT, RIGHT]) click(button)
    }
    expect([done, story()]).toEqual([[], []])
  })

  it('is asked for again with the next click, and then it is as good as any', () => {
    refuse()
    vi.clearAllMocks()
    press()
    expect(game.requestPointerLock).toHaveBeenCalledTimes(1)
    drag(5)
    give(game)
    expect([mouse.state, desk.onState.mock.calls.length]).toEqual(['locked', 1])
    vi.clearAllMocks()
    drag(5)
    drag(6)
    expect(look.drag).not.toHaveBeenCalled()
    expect(vi.mocked(look.mouse).mock.calls).toEqual([[6, 0]])
  })

  it.each([
    [
      'a window opens',
      () => {
        plays = false
      },
    ],
    ['it is needed for something else', () => mouse.release()],
  ])('turns nothing any more when %s', (_, happens) => {
    refuse()
    press()
    happens()
    drag(20)
    expect(look.drag).not.toHaveBeenCalled()
    expect(document.exitPointerLock).not.toHaveBeenCalled()
  })

  it.each([
    [
      'in another realm',
      () => {
        intents.enter('transfer')
        intents.enter('foot')
      },
    ],
    ['after another window was in front', () => intents.clear()],
  ])('needs a new press %s, as fingers do', (_, happens) => {
    refuse()
    press()
    drag(20)
    happens()
    drag(20)
    expect(look.drag).toHaveBeenCalledTimes(1)
    press()
    drag(20)
    expect(look.drag).toHaveBeenCalledTimes(2)
  })
})

describe('the wheel', () => {
  /** After a rest, so that each one counts. */
  const notch = (deltaY: number, more: object = {}, on: Element = game) => {
    vi.advanceTimersByTime(300)
    roll(deltaY, more, on)
  }

  it.each<[does: string, can: Ability[], up: ActionId, down: ActionId]>([
    ['moves the camera', [], 'nearer', 'farther'],
    ['changes the weapon', ['weapons'], 'previousWeapon', 'nextWeapon'],
  ])('%s by one step for each click of it, whoever has the mouse', (_, abilities, up, down) => {
    can = abilities
    notch(-100)
    notch(100)
    lock()
    notch(-100)
    notch(-3, { deltaMode: 1 }) // Firefox counts in lines
    expect(done).toEqual([up, down, up, up])
  })

  it('makes single steps of the many small ones of a trackpad', () => {
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(16)
      roll(-6)
    }
    expect(done).toEqual(['nearer', 'nearer'])
  })

  it('scrolls a list that lies over the game, and nothing else', () => {
    game.innerHTML = '<div data-browser><p>Pieces</p></div>'
    notch(-100, {}, game.querySelector('p')!)
    expect(done).toEqual([])
  })

  it('zooms the page with Ctrl, or with two fingers on a trackpad, and nothing else', () => {
    notch(-100, { ctrlKey: true })
    expect(done).toEqual([])
  })

  it('does nothing while a window is open', () => {
    plays = false
    notch(-100)
    expect(done).toEqual([])
  })

  it('does nothing where it means nothing', () => {
    intents.enter('chat')
    notch(-100)
    expect([done, story()]).toEqual([[], []])
  })

  it('still changes the weapon while you sprint: with Shift, a Mac rolls sideways', () => {
    can = ['weapons']
    notch(0, { deltaX: 100 })
    expect(done, 'a swipe to the side on a trackpad').toEqual([])
    intents.press('sprint', 'keys', 'ShiftLeft')
    notch(0, { deltaX: -100, shiftKey: true })
    notch(0, { deltaX: 100, shiftKey: true })
    expect(done).toEqual(['previousWeapon', 'nextWeapon'])
  })
})

describe('a mouse event that a browser makes of a touch', () => {
  it.each([
    [0, false],
    [1000, false],
    [1001, true],
  ])('is told from a real click by the time since then: %i ms', (ms, real) => {
    touched = performance.now()
    vi.advanceTimersByTime(ms)
    move(3)
    click()
    roll(-100)
    expect(vi.mocked(game.requestPointerLock).mock.calls.length > 0).toBe(real)
    expect(desk.onUse.mock.calls.length > 0, 'hints stay those for fingers').toBe(real)
    expect(done).toEqual(real ? ['nearer'] : [])
  })
})

it('does not let a click give the focus to a button of the game, or the space bar would press it again', () => {
  const buttons = '<button data-do="interact"><b>Drive</b></button><button data-browser>Place</button>'
  game.innerHTML = `${buttons}<input type="color"><input>`
  const [ours, inside, other, color, field] = ['button', 'b', '[data-browser]', '[type]', 'input:not([type])'].map(
    s => game.querySelector(s)!,
  )
  expect([ours, inside, other, color].map(e => press(LEFT, e))).toEqual([false, false, false, false])
  expect(
    [field, game].map(e => press(LEFT, e)),
    'a field for words needs it',
  ).toEqual([true, true])
})
