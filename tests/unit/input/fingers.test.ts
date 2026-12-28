/** The list of fingers by itself. What they do in the game is in touch.test.ts. */
import { describe, expect, it } from 'vitest'
import type { Point } from '../../../web/src/input/axes.ts'
import { type FingerId, Fingers, type Listed, type Role } from '../../../web/src/input/fingers.ts'

const at = (x: number, y: number): Point => ({ x, y })
const walking = at(95, 710)
const looking = at(276, 430)

/** Fingers that nobody has let go of, each with its place. */
function known(...all: [id: FingerId, at: Point, listed?: Listed][]) {
  const fingers = new Fingers<string>()
  for (const [id, p, listed] of all) fingers.begin(id, p, 'look', 0, undefined, listed)
  return fingers
}

describe('the list of fingers', () => {
  it.each([0, -1, -2147483648, 2147483647, 'touch 0'])('finds a finger again by any number: %s', id => {
    const fingers = known([7, looking])
    const finger = fingers.begin(id, walking, 'stick', 0)
    expect(fingers.get(id)).toBe(finger)
    expect(fingers.end(id)).toBe(finger)
    expect(fingers.get(id)).toBeUndefined()
    expect([...fingers].map(f => f.id)).toEqual([7])
  })

  it('tells a number from a text that looks the same', () => {
    const fingers = known([7, looking], ['7', walking])
    fingers.end('7')
    expect(fingers.get(7)?.at).toEqual(looking)
    expect(fingers.size).toBe(1)
  })

  it('ends a finger only once, however often that is told', () => {
    const fingers = known([1, walking], [2, looking])
    expect(fingers.end(1)?.id).toBe(1)
    expect(fingers.end(1)).toBeUndefined()
    expect(fingers.size).toBe(1)
  })

  it('knows how far a finger has gone since the last time, and still where it came down', () => {
    const fingers = known([1, walking])
    const finger = fingers.get(1)!
    expect(fingers.move(finger, at(100, 700))).toEqual(at(5, -10))
    expect(fingers.move(finger, at(100, 700))).toEqual(at(0, 0))
    expect(fingers.move(finger, at(90, 705))).toEqual(at(-10, 5))
    expect([finger.from, finger.at]).toEqual([walking, at(90, 705)])
  })

  it('turns the view only with a finger that came down to look around', () => {
    const fingers = new Fingers<string>()
    const roles: Role[] = ['stick', 'look', 'control', 'browser', 'none']
    const looks = roles.filter((role, id) => fingers.begin(id, looking, role, 0, 'Fire').looks)
    expect(looks).toEqual(['look'])
    // A button can allow it later.
    fingers.end(1)
    expect(fingers.looking(0)).toBeUndefined()
    fingers.get(2)!.looks = true
    expect(fingers.looking(0)?.control).toBe('Fire')
  })

  it('finds who walks and who looks, but nobody from before everything was let go of', () => {
    const fingers = new Fingers<string>()
    fingers.begin(1, walking, 'stick', 3)
    fingers.begin(2, looking, 'look', 3)
    expect([fingers.with('stick', 3)?.id, fingers.looking(3)?.id]).toEqual([1, 2])
    expect(fingers.with('stick', 4) ?? fingers.looking(4) ?? fingers.with('control', 3)).toBeUndefined()
    fingers.begin(3, walking, 'stick', 4)
    expect([fingers.with('stick', 3)?.id, fingers.with('stick', 4)?.id]).toEqual([1, 3])
  })

  it('counts all, and those that the browser must have in its own list', () => {
    const fingers = known([1, walking], [2, looking, 'perhaps'], [3, looking, 'no'], [4, looking], [5, looking])
    expect([fingers.size, fingers.count]).toEqual([5, 3])
  })
})

describe('comparing with what the browser sees', () => {
  const compare = (fingers: Fingers<string>, ...there: Point[]) => {
    const { gone, strange } = fingers.compare(there)
    return { gone: gone.map(f => f.id).sort(), strange: strange.sort() }
  }

  it('finds nothing wrong when both agree, in any order, and although the fingers have moved a little', () => {
    const fingers = known([1, walking], [2, looking])
    expect(compare(fingers, walking, looking)).toEqual({ gone: [], strange: [] })
    expect(compare(fingers, at(250, 440), at(130, 690))).toEqual({ gone: [], strange: [] })
  })

  it('finds the finger that has gone, whichever it is', () => {
    const fingers = known([1, walking], [2, looking], [3, at(340, 770)])
    expect(compare(fingers, at(270, 425), at(341, 771))).toEqual({ gone: [1], strange: [] })
    expect(compare(fingers, at(341, 771), walking)).toEqual({ gone: [2], strange: [] })
    expect(compare(fingers)).toEqual({ gone: [1, 2, 3], strange: [] })
  })

  it('finds the finger that was never announced, by its place in the list', () => {
    const fingers = known([1, walking], [2, looking])
    expect(compare(fingers, walking, at(340, 770), looking)).toEqual({ gone: [], strange: [1] })
    expect(compare(known(), walking, looking)).toEqual({ gone: [], strange: [0, 1] })
  })

  it('changes nothing by itself, so that whoever asks can end what has gone', () => {
    const fingers = known([1, walking], [2, looking])
    for (let i = 0; i < 2; i++) expect(compare(fingers, looking)).toEqual({ gone: [1], strange: [] })
    expect(fingers.size).toBe(2)
  })

  it('never misses the mouse, or a pen, which only some browsers have in the list', () => {
    const fingers = known([1, walking, 'no'], [2, looking, 'perhaps'])
    expect(compare(fingers)).toEqual({ gone: [], strange: [] })
    expect(compare(fingers, looking)).toEqual({ gone: [], strange: [] })
  })

  it('does not take the mouse for a finger that lies in the same place', () => {
    expect(compare(known([1, walking, 'no']), walking)).toEqual({ gone: [], strange: [0] })
  })

  it('has one touch for each finger, also when they lie close together', () => {
    const fingers = known([1, at(100, 100)], [2, at(110, 100)])
    expect(compare(fingers, at(102, 100))).toEqual({ gone: [2], strange: [] })
    expect(compare(fingers, at(108, 100))).toEqual({ gone: [1], strange: [] })
    expect(compare(fingers, at(100, 100), at(104, 100), at(110, 100))).toEqual({ gone: [], strange: [1] })
  })

  it('takes the finger that came last for the one that is there, when both came down on the same spot', () => {
    // An older one can have gone without a word. The last one has just been announced.
    expect(compare(known([1, walking], [2, walking]), walking)).toEqual({ gone: [1], strange: [] })
  })

  it('leaves over as many as there are too many or too few, wherever ten fingers are', () => {
    // Always the same places, but without any order.
    let seed = 7
    const some = (most: number) => {
      seed = (seed * 16807) % 2147483647
      return seed % most
    }
    for (let i = 0; i < 200; i++) {
      const places = (n: number) => Array.from({ length: n }, () => at(some(390), some(844)))
      const [ours, theirs] = [places(some(6)), places(some(6))]
      const { gone, strange } = compare(known(...ours.map((p, id): [number, Point] => [id, p])), ...theirs)
      expect(ours.length - gone.length, `${ours.length} known, ${theirs.length} there`).toBe(
        theirs.length - strange.length,
      )
    }
  })
})
