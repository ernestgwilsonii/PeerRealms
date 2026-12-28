/** Asking the host for something: one tap is one request, and one answer belongs to it. */

/** Why the host said no. `late` is ours: it said nothing. */
export type Why = 'taken' | 'far' | 'moving' | 'blocked' | 'gone' | 'late'

/** How long we wait before we tell the player that nothing came of it, in milliseconds. */
export const PATIENCE = 4000

export interface Asked {
  request: number
  /** What it is about, as Target.id. */
  what: string
  since: number
}

export class Requests {
  /** The one that has no answer yet. */
  asked?: Asked
  private count = 0
  private send: (message: object) => void
  private onNo: (what: string, why: Why) => void

  constructor(send: (message: object) => void, onNo: (what: string, why: Why) => void) {
    this.send = send
    this.onNo = onNo
  }

  /** False while another one waits. So tapping twice asks once. */
  ask(what: string, message: object, now: number) {
    if (this.asked) return false
    const request = ++this.count
    this.asked = { request, what, since: now }
    this.send({ ...message, request })
    return true
  }

  /** An answer to something else, or a second one, changes nothing. */
  answer(request: number, no?: Why) {
    if (this.asked?.request !== request) return
    const { what } = this.asked
    this.asked = undefined
    if (no) this.onNo(what, no)
  }

  /** What we asked for has happened, whether the answer is here or not. */
  settle() {
    this.asked = undefined
  }

  /** Now and then: gives up on a host that does not answer. */
  check(now: number) {
    if (this.asked && now - this.asked.since > PATIENCE) this.answer(this.asked.request, 'late')
  }
}
