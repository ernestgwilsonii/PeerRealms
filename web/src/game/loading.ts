/** Models, pictures and people that are still on their way. */
import { DefaultLoadingManager as files } from 'three/webgpu'

let coming = false
const waiting: (() => void)[] = []
files.onStart = () => {
  coming = true
}
files.onLoad = () => {
  coming = false
  for (const go of waiting.splice(0)) go()
}

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

async function here() {
  // One file often asks for the next, so it looks again once whoever waited for the last one has had their turn.
  for (await wait(0); coming; await wait(0)) await new Promise<void>(r => waiting.push(r))
}

/**
 * Until everything that was asked for is here and in its place, and `also` has come true, but no longer than this, in
 * milliseconds.
 */
export const loaded = (patience: number, also?: Promise<unknown>) =>
  Promise.race([Promise.all([here(), also]), wait(patience)])
