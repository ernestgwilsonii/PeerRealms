import { beforeEach, describe, expect, it } from 'vitest'
import { PATIENCE, Requests, type Why } from '../../../web/src/input/requests.ts'

const sit = { t: 'sit', car: 3, seat: 0 }
const out = { t: 'out', car: 3 }

/** What has gone to the host. */
let sent: { request: number }[]
/** What the player was told. */
let told: [what: string, why: Why][]
let requests: Requests
beforeEach(() => {
  sent = []
  told = []
  requests = new Requests(
    message => sent.push(message as { request: number }),
    (what, why) => told.push([what, why]),
  )
})
/** The number of the last question. */
const last = () => sent.at(-1)!.request

describe('one tap', () => {
  it('asks once, and more taps ask nothing while the answer is on its way', () => {
    expect(requests.ask('sit:3:0', sit, 0)).toBe(true)
    expect(requests.ask('sit:3:0', sit, 90)).toBe(false)
    expect(requests.ask('out', out, 180)).toBe(false)
    expect(sent).toEqual([{ ...sit, request: expect.any(Number) }])
    // The button shows that we wait, and for what.
    expect(requests.asked).toMatchObject({ what: 'sit:3:0', since: 0 })
  })

  it('has a number of its own, whatever came of the ones before', () => {
    requests.ask('sit:3:0', sit, 0)
    requests.answer(last())
    requests.ask('out', out, 0)
    requests.answer(last(), 'moving')
    requests.ask('out', out, 0)
    requests.settle()
    requests.ask('sit:3:0', sit, 0)
    requests.check(PATIENCE * 2)
    requests.ask('sit:3:0', sit, PATIENCE * 2)
    expect(new Set(sent.map(message => message.request)).size).toBe(5)
  })

  it('takes no number from the message, and leaves the message as it was', () => {
    const message = Object.freeze({ ...sit, request: 77 })
    requests.ask('sit:3:0', message, 0)
    requests.answer(last())
    requests.ask('sit:3:0', message, 0)
    expect(sent[1].request).not.toBe(sent[0].request)
  })
})

describe('the answer', () => {
  it('yes needs no words, and the player can ask for the next thing', () => {
    requests.ask('sit:3:0', sit, 0)
    requests.answer(last())
    expect(told).toEqual([])
    expect(requests.asked).toBeUndefined()
    expect(requests.ask('out', out, 100)).toBe(true)
  })

  it.each<Why>(['taken', 'far', 'moving', 'blocked', 'gone'])('no tells the player what went wrong: %s', why => {
    requests.ask('sit:3:0', sit, 0)
    requests.answer(last(), why)
    expect(told).toEqual([['sit:3:0', why]])
    expect(requests.asked).toBeUndefined()
  })

  it('counts once, also when the host sends it again', () => {
    requests.ask('sit:3:0', sit, 0)
    for (let i = 0; i < 3; i++) requests.answer(last(), 'taken')
    expect(told).toEqual([['sit:3:0', 'taken']])
  })

  it('to another question changes nothing, and the right one still counts', () => {
    requests.ask('sit:3:0', sit, 0)
    requests.answer(last())
    requests.ask('out', out, 0)
    for (const wrong of [sent[0].request, last() + 1, -last(), 0, Number.NaN]) requests.answer(wrong, 'gone')
    expect(told).toEqual([])
    expect(requests.asked?.what).toBe('out')
    requests.answer(last(), 'blocked')
    expect(told).toEqual([['out', 'blocked']])
  })

  it('to nothing we have asked is not heard, before the first question and after it', () => {
    requests.answer(0, 'gone')
    requests.answer(1, 'gone')
    requests.ask('sit:3:0', sit, 0)
    // An answer without a number arrives as 0, see messages.ts.
    requests.answer(0, 'gone')
    expect(told).toEqual([])
    expect(requests.asked?.what).toBe('sit:3:0')
  })

  it('may be there before the question is out of our hands, from a host in the same page', () => {
    const near = new Requests(
      message => near.answer((message as { request: number }).request, 'taken'),
      (what, why) => told.push([what, why]),
    )
    expect(near.ask('sit:3:0', sit, 0)).toBe(true)
    expect(told).toEqual([['sit:3:0', 'taken']])
    expect(near.asked).toBeUndefined()
    near.check(PATIENCE * 2)
    expect(told).toHaveLength(1)
  })

  it('lets the game ask for something else at the very moment it hears no', () => {
    const stubborn = new Requests(
      message => sent.push(message as { request: number }),
      (what, why) => {
        told.push([what, why])
        stubborn.ask('sit:3:1', { ...sit, seat: 1 }, 100)
      },
    )
    stubborn.ask('sit:3:0', sit, 0)
    stubborn.answer(last(), 'taken')
    expect(sent.map(({ request, ...message }) => message)).toEqual([sit, { ...sit, seat: 1 }])
    expect(stubborn.asked).toMatchObject({ what: 'sit:3:1', since: 100 })
  })
})

describe('a host that does not answer', () => {
  it('is given some time, and then the player is told once', () => {
    requests.ask('sit:3:0', sit, 1000)
    requests.check(1000)
    requests.check(1000 + PATIENCE - 1)
    expect(told).toEqual([])
    expect(requests.asked?.what).toBe('sit:3:0')
    for (const later of [1, 2, PATIENCE]) requests.check(1000 + PATIENCE + later)
    expect(told).toEqual([['sit:3:0', 'late']])
    expect(requests.asked).toBeUndefined()
  })

  it('has the same time for each question, however long ago the first one was', () => {
    requests.ask('sit:3:0', sit, 0)
    requests.answer(last())
    requests.ask('out', out, PATIENCE * 10)
    requests.check(PATIENCE * 11 - 1)
    expect(told).toEqual([])
    requests.check(PATIENCE * 11 + 1)
    expect(told).toEqual([['out', 'late']])
  })

  it('cannot answer the next question with what it says too late', () => {
    requests.ask('sit:3:0', sit, 0)
    requests.check(PATIENCE + 1)
    requests.answer(last(), 'taken')
    expect(told).toEqual([['sit:3:0', 'late']])
    requests.ask('out', out, PATIENCE + 2)
    requests.answer(sent[0].request, 'taken')
    expect(told).toHaveLength(1)
    expect(requests.asked?.what).toBe('out')
  })

  it('is no trouble when nobody has asked for anything', () => {
    requests.check(PATIENCE * 100)
    expect(told).toEqual([])
  })
})

describe('what we can see for ourselves', () => {
  it('needs no answer any more, and a late no is not shown', () => {
    requests.ask('sit:3:0', sit, 0)
    requests.settle()
    expect(requests.asked).toBeUndefined()
    requests.answer(last(), 'taken')
    requests.check(PATIENCE * 2)
    expect(told).toEqual([])
  })

  it('leaves no answer behind for the next realm', () => {
    requests.ask('sit:3:0', sit, 0)
    const before = last()
    requests.settle()
    requests.ask('sit:3:0', sit, 50)
    requests.answer(before, 'gone')
    expect(told).toEqual([])
    expect(requests.asked).toMatchObject({ what: 'sit:3:0', since: 50 })
  })

  it('can be settled twice', () => {
    requests.settle()
    requests.ask('out', out, 0)
    requests.settle()
    requests.settle()
    expect(requests.ask('out', out, 1)).toBe(true)
  })
})
