/** What you can do right here, and which of it the button means. */

export interface Target {
  /** Always the same for the same thing to do: "sit:car-3:0". */
  id: string
  /** Exactly what will happen, for the button: "Enter driver seat". */
  does: string
  /** What it happens to, beside the middle of the screen: "Neon Harbor". */
  name: string
  /** Metres. */
  distance: number
  /** Radians between where you look and where it is. */
  off: number
  /** Why it cannot be done at the moment. The button says so and does nothing. */
  not?: string
}

/** Another target has to be this much nearer to the middle of the view before it takes over, in radians. */
const STEADY = 0.12
/** What we compare is counted in steps of this size, in radians and metres. */
const FINE = 0.08
const NEAR = 0.25

/** Best first: where you look, then how near it is, and then always in the same order. */
export const ranked = (targets: readonly Target[]) =>
  [...targets].sort(
    (a, b) =>
      Math.round(a.off / FINE) - Math.round(b.off / FINE) ||
      Math.round(a.distance / NEAR) - Math.round(b.distance / NEAR) ||
      (a.id < b.id ? -1 : 1),
  )

export class Choice {
  /** All there is to do, best first. */
  all: Target[] = []
  /** What the button means. */
  current?: Target
  /** The player has chosen this one from the list. It stays until it is out of reach. */
  private picked = ''

  /** Call it as often as you like. A hand that shakes a little does not change the choice. */
  update(targets: readonly Target[]) {
    this.all = ranked(targets)
    const [best] = this.all
    const same = (id?: string) => this.all.find(t => t.id === id)
    const picked = same(this.picked)
    if (!picked) this.picked = ''
    const before = same(this.current?.id)
    this.current = picked ?? (before && before.off <= best.off + STEADY && !(before.not && !best.not) ? before : best)
  }

  pick(id: string) {
    this.picked = id
    this.current = this.all.find(t => t.id === id) ?? this.current
  }

  clear() {
    this.all = []
    this.current = undefined
    this.picked = ''
  }
}
