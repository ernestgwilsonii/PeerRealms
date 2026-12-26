import { resolveObjectURL } from 'node:buffer'

/** Node has no workers like those of a browser. This one runs the code it is given, by the clock of the test. */
export class StandInWorker {
  onmessage?: () => void
  private timers: ReturnType<typeof setInterval>[] = []
  private ended = false

  constructor(url: string) {
    const every = (f: () => void, ms: number) => this.timers.push(setInterval(f, ms))
    const post = () => this.onmessage?.()
    const run = (code: string) => this.ended || new Function('setInterval', 'postMessage', code)(every, post)
    resolveObjectURL(url)!.text().then(run)
  }

  terminate() {
    this.ended = true
    for (const timer of this.timers) clearInterval(timer)
  }
}
