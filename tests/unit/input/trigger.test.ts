import { describe, expect, it } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import { Intents } from '../../../web/src/input/intents.ts'
import type { Way } from '../../../web/src/input/stance.ts'
import { type Pull, Trigger } from '../../../web/src/input/trigger.ts'

const nothing: Pull = { down: false, presses: 0, released: false, cancelled: false, aims: false }

/** A trigger, and what fingers, keys and buttons do to it. */
function hands(way: Way = 'hold') {
  const trigger = new Trigger()
  const edge = (id: ActionId, down: boolean, source: string, cancelled = false) =>
    trigger.edge({ id, down, device: 'touch', source, cancelled }, way)
  return {
    trigger,
    press: (source = 'finger 1', id: ActionId = 'fire') => edge(id, true, source),
    lift: (source = 'finger 1', id: ActionId = 'fire') => edge(id, false, source),
    /** A call comes in, or the browser loses the finger. */
    lose: (source = 'finger 1', id: ActionId = 'fire') => edge(id, false, source, true),
    steps: (count: number) => Array.from({ length: count }, () => trigger.step()),
  }
}

/** Does what the comments on `Pull` say. It is drawn while the trigger is held, and an arrow flies when that ends. */
class Bow {
  drawn = 0
  /** For how many steps each of the arrows was drawn. */
  arrows: number[] = []

  step({ down, released, cancelled }: Pull) {
    if (down) this.drawn++
    if (released && !cancelled) this.arrows.push(this.drawn)
    if (released || cancelled) this.drawn = 0
  }
}
/** Somebody who has drawn a bow for so many steps, with one finger. */
function archer(drawn = 30) {
  const all = hands()
  const bow = new Bow()
  const live = (count: number) => {
    for (const pull of all.steps(count)) bow.step(pull)
  }
  all.press()
  live(drawn)
  return { ...all, bow, live }
}

describe('the trigger', () => {
  it('is down from the press to the release, and tells each of them once', () => {
    const { trigger, press, lift, steps } = hands()
    expect([trigger.held, ...steps(1)]).toEqual([false, nothing])
    press()
    expect(trigger.held).toBe(true)
    expect(steps(3)).toEqual([
      { ...nothing, down: true, presses: 1 },
      { ...nothing, down: true },
      { ...nothing, down: true },
    ])
    lift()
    expect(trigger.held).toBe(false)
    expect(steps(2)).toEqual([{ ...nothing, released: true }, nothing])
  })

  it('that was taken away is never told as let go of', () => {
    const { press, lose, steps } = hands()
    press()
    steps(5)
    lose()
    expect(steps(2)).toEqual([{ ...nothing, cancelled: true }, nothing])
    press()
    lose()
    expect(steps(2)).toEqual([{ ...nothing, down: true, presses: 1, cancelled: true }, nothing])
  })

  it('fires with a tap that begins and ends between two steps, and only in one of them', () => {
    const { press, lift, steps } = hands()
    press()
    lift()
    expect(steps(2)).toEqual([{ ...nothing, down: true, presses: 1, released: true }, nothing])
  })

  it('counts every fresh press, and none of them twice', () => {
    const { press, lift, steps } = hands()
    for (let i = 0; i < 3; i++) {
      press()
      lift()
    }
    press()
    expect(steps(3).map(({ presses }) => presses)).toEqual([4, 0, 0])
  })

  it('stays down until the last of two has let go, whichever that is', () => {
    for (const [first, last] of [
      ['finger 1', 'mouse 0'],
      ['mouse 0', 'finger 1'],
    ]) {
      const { press, lift, steps } = hands()
      press('finger 1')
      press('mouse 0')
      lift(first)
      expect(steps(2), `${first} goes first`).toEqual([
        { ...nothing, down: true, presses: 2 },
        { ...nothing, down: true },
      ])
      lift(last)
      expect(steps(1)).toEqual([{ ...nothing, released: true }])
    }
  })

  it('takes no notice of a release that has no press', () => {
    const { press, lift, lose, steps } = hands()
    lift()
    lose()
    expect(steps(1)).toEqual([nothing])
    press('finger 1')
    lift('finger 2')
    expect(steps(1)).toEqual([{ ...nothing, down: true, presses: 1 }])
  })

  it('is not pulled by anything else that is pressed', () => {
    const { press, lift, steps } = hands()
    for (const id of ['jump', 'gas', 'duck'] as const) {
      press('finger 1', id)
      expect(steps(1), id).toEqual([nothing])
      lift('finger 1', id)
      expect(steps(1), id).toEqual([nothing])
    }
  })

  it('stays up with something else in your hands, until you press again', () => {
    const { trigger, press, lift, steps } = hands()
    press()
    steps(5)
    trigger.clear()
    // The finger is still there.
    expect(trigger.held).toBe(false)
    expect(steps(3)).toEqual([{ ...nothing, cancelled: true }, nothing, nothing])
    lift()
    expect(steps(1)).toEqual([nothing])
    press()
    expect(steps(1)).toEqual([{ ...nothing, down: true, presses: 1 }])
  })

  it('forgets a tap that came just before something else was in your hands', () => {
    const { trigger, press, lift, steps } = hands()
    press()
    lift()
    trigger.clear()
    expect(steps(1)).toMatchObject([{ down: false, presses: 0, released: false }])
  })
})

describe('a bow, or anything else that is charged', () => {
  it('shoots when you let go of it, with all the time that you have drawn it', () => {
    const { bow, live, lift, press } = archer(30)
    expect(bow.arrows).toEqual([])
    lift()
    live(10)
    press()
    live(5)
    lift()
    live(10)
    expect(bow.arrows).toEqual([30, 5])
  })

  it('does not shoot when the finger is lost, and the next arrow is drawn from the beginning', () => {
    const { bow, live, lose, press, lift } = archer(30)
    lose()
    live(10)
    expect(bow.arrows).toEqual([])
    press()
    live(5)
    lift()
    live(1)
    expect(bow.arrows).toEqual([5])
  })

  it('stays drawn while another finger still holds it, and what the last one does counts', () => {
    const { bow, live, lose, lift, press } = archer(30)
    press('finger 2')
    lose('finger 1')
    live(10)
    expect(bow.arrows).toEqual([])
    lift('finger 2')
    live(1)
    expect(bow.arrows).toEqual([40])
    press('finger 1')
    press('finger 2')
    live(10)
    lift('finger 1')
    lose('finger 2')
    live(10)
    expect(bow.arrows).toEqual([40])
  })

  it('does not lend its strength to a tap that comes right after the finger was lost', () => {
    const { bow, live, lose, press, lift } = archer(30)
    // All of it between two steps, as when the page stands still for a moment.
    lose()
    press('finger 2')
    lift('finger 2')
    live(1)
    // An arrow of the tap itself would be all right.
    expect(Math.max(0, ...bow.arrows)).toBeLessThanOrEqual(1)
  })

  it('is drawn from the beginning by a finger that comes right after another one was lost', () => {
    const { bow, live, lose, press, lift } = archer(30)
    lose()
    press('finger 2')
    live(6)
    lift('finger 2')
    live(1)
    expect(bow.arrows).toHaveLength(1)
    expect(bow.arrows[0]).toBeLessThanOrEqual(6)
  })

  it.each<[when: string, clear: (trigger: Trigger, lift: () => void) => void]>([
    ['once', trigger => trigger.clear()],
    // A window opens: the page lets go of everything, and then again because the context is another one.
    [
      'twice before the next step',
      trigger => {
        trigger.clear()
        trigger.clear()
      },
    ],
    [
      'right after the finger went up',
      (trigger, lift) => {
        lift()
        trigger.clear()
      },
    ],
  ])('is not drawn any more when everything is let go of %s', (_, clear) => {
    const { trigger, bow, live, press, lift } = archer(30)
    clear(trigger, lift)
    live(10)
    expect(bow.arrows).toEqual([])
    press()
    live(1)
    lift()
    live(1)
    expect(bow.arrows).toEqual([1])
  })

  it.each<[why: string, end: (intents: Intents) => void]>([
    ['the browser loses the finger', intents => intents.lift('fire', 'finger 1', true)],
    ['its device is gone', intents => intents.quit('touch')],
    ['you begin to build', intents => intents.enter('build')],
  ])('does not shoot when %s', (_, end) => {
    const intents = new Intents()
    intents.can = () => true
    intents.enter('foot')
    const trigger = new Trigger()
    const bow = new Bow()
    const live = (count: number) => {
      for (let i = 0; i < count; i++) {
        for (const edge of intents.take()) trigger.edge(edge, 'toggle')
        bow.step(trigger.step())
      }
    }
    intents.press('fire', 'touch', 'finger 1')
    live(20)
    end(intents)
    live(20)
    // The finger may still be there, and goes up only now.
    intents.lift('fire', 'finger 1')
    live(1)
    expect([bow.arrows, bow.drawn]).toEqual([[], 0])
  })
})

describe('the sights', () => {
  const aims = (pulls: Pull[]) => pulls.map(pull => pull.aims)

  it('go up with one tap and down with the next, so that the thumb is free to fire', () => {
    const { trigger, press, lift, steps } = hands('toggle')
    press('finger 2', 'aim')
    lift('finger 2', 'aim')
    expect(aims(steps(3))).toEqual([true, true, true])
    press('finger 2')
    lift('finger 2')
    expect(steps(1)).toEqual([{ ...nothing, down: true, presses: 1, released: true, aims: true }])
    press('pad 6', 'aim')
    expect(trigger.aims).toBe(false)
    lift('pad 6', 'aim')
    expect(aims(steps(1))).toEqual([false])
  })

  it('stay up as long as they are held, if the player wants that, until the last of two lets go', () => {
    const { trigger, press, lift, steps } = hands('hold')
    press('mouse 2', 'aim')
    press('KeyX', 'aim')
    lift('mouse 2', 'aim')
    expect(aims(steps(2))).toEqual([true, true])
    lift('KeyX', 'aim')
    expect([trigger.aims, ...aims(steps(1))]).toEqual([false, false])
  })

  it('that a finger has switched on stay up when the mouse lets go, and go down with the finger while it holds', () => {
    const { trigger } = hands()
    const tap = () => {
      for (const down of [true, false]) trigger.edge({ id: 'aim', down, device: 'touch', source: 'finger 2' }, 'toggle')
    }
    const mouse = (down: boolean) => trigger.edge({ id: 'aim', down, device: 'mouse', source: 'mouse 2' }, 'hold')
    tap()
    mouse(true)
    expect(trigger.aims).toBe(true)
    mouse(false)
    expect(trigger.aims).toBe(true)
    mouse(true)
    tap()
    expect(trigger.aims).toBe(true)
    mouse(false)
    expect(trigger.aims).toBe(false)
  })

  it.each<Way>(['toggle', 'hold'])('go down with something else in your hands, and need a fresh press: %s', way => {
    const { trigger, press, lift, steps } = hands(way)
    press('mouse 2', 'aim')
    trigger.clear()
    expect([trigger.aims, ...steps(1)]).toEqual([false, nothing])
    lift('mouse 2', 'aim')
    expect(trigger.aims).toBe(false)
    press('mouse 2', 'aim')
    expect(trigger.aims).toBe(true)
  })
})

describe('a trigger that one press holds', () => {
  /** Somebody who cannot hold a button and do something else at the same time. */
  function tapper() {
    const trigger = new Trigger()
    const edge = (down: boolean) =>
      trigger.edge({ id: 'fire', down, device: 'touch', source: 'finger 1' }, 'toggle', true)
    return {
      trigger,
      tap() {
        edge(true)
        edge(false)
      },
    }
  }

  it('goes on until the next press, and that one lets go of it on purpose', () => {
    const { trigger, tap } = tapper()
    tap()
    expect([trigger.step(), trigger.step(), trigger.held]).toEqual([
      { ...nothing, down: true, presses: 1 },
      { ...nothing, down: true },
      true,
    ])
    tap()
    expect([trigger.step(), trigger.step(), trigger.held]).toEqual([{ ...nothing, released: true }, nothing, false])
  })

  it('draws a bow with one press and shoots the arrow with the next', () => {
    const { trigger, tap } = tapper()
    const bow = new Bow()
    tap()
    for (let i = 0; i < 40; i++) bow.step(trigger.step())
    tap()
    bow.step(trigger.step())
    expect(bow.arrows).toEqual([40])
  })

  it('ends by itself when there is nothing left to fire, so that the next press is a fresh one', () => {
    const { trigger, tap } = tapper()
    tap()
    trigger.step()
    trigger.rest()
    expect([trigger.held, trigger.step()]).toEqual([false, nothing])
    tap()
    expect(trigger.step()).toEqual({ ...nothing, down: true, presses: 1 })
  })

  it('is lost with everything else, and shoots no arrow then', () => {
    const { trigger, tap } = tapper()
    const bow = new Bow()
    tap()
    bow.step(trigger.step())
    trigger.clear()
    bow.step(trigger.step())
    expect([trigger.held, bow.arrows]).toEqual([false, []])
  })

  it('does not let go of what a finger holds', () => {
    const { trigger, press, lift } = hands()
    press()
    trigger.step()
    trigger.rest()
    expect(trigger.held).toBe(true)
    lift()
    expect(trigger.step()).toEqual({ ...nothing, released: true })
  })
})
