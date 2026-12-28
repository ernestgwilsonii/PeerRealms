/** Waiting for what is still on its way, so that nothing has to be made ready while somebody plays. */
import { DefaultLoadingManager as files } from 'three/webgpu'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loaded } from '../../../web/src/game/loading.ts'

let done: boolean
beforeEach(() => {
  vi.useFakeTimers()
  done = false
})
afterEach(() => {
  vi.useRealTimers()
})

/** Begins to wait, for so many milliseconds at most. */
function wait(patience: number, also?: Promise<unknown>) {
  void loaded(patience, also).then(() => {
    done = true
  })
}

test('takes no time when nothing is on its way', async () => {
  wait(4000)
  await vi.advanceTimersByTimeAsync(5)
  expect(done).toBe(true)
})

test('lasts until every file is here, also those that the first ones ask for', async () => {
  files.itemStart('trees.glb')
  files.itemStart('bark.webp')
  wait(4000)
  files.itemEnd('trees.glb')
  await vi.advanceTimersByTimeAsync(500)
  expect(done).toBe(false)
  files.itemEnd('bark.webp')
  // Whoever waited for that one now asks for the next.
  void Promise.resolve().then(() => files.itemStart('leaf.webp'))
  await vi.advanceTimersByTimeAsync(500)
  expect(done).toBe(false)
  files.itemEnd('leaf.webp')
  await vi.advanceTimersByTimeAsync(5)
  expect(done).toBe(true)
})

test('lasts until something else has come true as well', async () => {
  let dress = () => {}
  wait(
    4000,
    new Promise<void>(r => {
      dress = r
    }),
  )
  await vi.advanceTimersByTimeAsync(3000)
  expect(done).toBe(false)
  dress()
  await vi.advanceTimersByTimeAsync(5)
  expect(done).toBe(true)
})

test('ends when it has taken too long, and the next one starts afresh', async () => {
  files.itemStart('slow.glb')
  wait(4000)
  await vi.advanceTimersByTimeAsync(3900)
  expect(done).toBe(false)
  await vi.advanceTimersByTimeAsync(200)
  expect(done).toBe(true)
  files.itemEnd('slow.glb')
  done = false
  wait(4000)
  await vi.advanceTimersByTimeAsync(5)
  expect(done).toBe(true)
})
