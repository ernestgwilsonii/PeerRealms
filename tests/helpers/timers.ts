/**
 * When a page closes, the browser forgets what the page still wanted to do later. Here the page is gone as soon as the
 * tests of a file are over. A timer that comes after that would look for a document that is no longer there, and all the
 * tests would count as failed, though only now and then.
 */
import { afterAll } from 'vitest'

const open: ReturnType<typeof setTimeout>[] = []
const { setTimeout: once, setInterval: often } = globalThis

const remembering = <T extends typeof once | typeof often>(start: T) =>
  new Proxy(start, {
    apply(start, self, how) {
      const timer = Reflect.apply(start, self, how)
      open.push(timer)
      return timer
    },
  })

globalThis.setTimeout = remembering(once)
globalThis.setInterval = remembering(often)

/** Of all that is done after the tests of a file this comes last, because it was the first to ask. */
afterAll(() => {
  Object.assign(globalThis, { setTimeout: once, setInterval: often })
  for (const timer of open) clearTimeout(timer)
})
