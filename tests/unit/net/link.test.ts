import { expect, test } from 'vitest'
import { type Link, pair } from '../../../web/src/net/link.ts'

/** Lets everything already sent arrive. */
const settle = () => new Promise(done => setImmediate(done))

/** Writes down all that reaches one end, in order. */
function record(link: Link) {
  const seen: unknown[] = []
  link.onText = text => seen.push(text)
  link.onFast = bytes => seen.push([...bytes])
  link.onClose = why => seen.push(`(${why})`)
  return seen
}

test('what one end sends arrives at the other, in order', async () => {
  const [a, b] = pair()
  const [atA, atB] = [record(a), record(b)]
  a.sendText('one')
  a.sendFast(new Uint8Array([2]))
  a.sendText('three')
  await settle()
  expect(atB).toEqual(['one', [2], 'three'])
  expect(atA).toEqual([])
})

test('both ends can talk, and neither hears itself', async () => {
  const [a, b] = pair()
  const [atA, atB] = [record(a), record(b)]
  a.sendText('from a')
  b.sendText('from b')
  await settle()
  expect(atA).toEqual(['from b'])
  expect(atB).toEqual(['from a'])
})

test('nothing arrives while the sender is still talking, as on a real connection', async () => {
  const [a, b] = pair()
  const atB = record(b)
  a.sendText('hello')
  expect(atB).toEqual([])
  await settle()
  expect(atB).toEqual(['hello'])
})

test('a listener set just after the first message still hears it', async () => {
  const [a, b] = pair()
  a.sendText('early')
  const atB = record(b)
  await settle()
  expect(atB).toEqual(['early'])
})

test('closing tells the other end, after everything already sent', async () => {
  const [a, b] = pair()
  const [atA, atB] = [record(a), record(b)]
  a.sendText('goodbye')
  a.close()
  await settle()
  expect(atB).toEqual(['goodbye', '(closed)'])
  expect(atA).toEqual([])
})
