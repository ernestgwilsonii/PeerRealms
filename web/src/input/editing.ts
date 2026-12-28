/**
 * Moving and resizing the controls on the screen. Whatever is in the way makes room, and it does so alike in every
 * situation. A place over the stick or over the free view is refused, and so is one that would leave another control
 * without any place. So nothing that is saved can take a control away.
 */
import { clamp } from './axes.ts'
import {
  APART,
  arrange,
  boxOf,
  type Custom,
  overlap,
  placeOf,
  problems,
  type Rect,
  SIZES,
  type Slot,
  type Stage,
  type Wishes,
  wishFor,
} from './layout.ts'

/** What is in the way. */
export type InTheWay = Slot | 'stick' | 'view'

/** These never move. From the menu everything can be set back, whatever has become of the rest. */
export const settled: ReadonlySet<string> = new Set<Slot>(['menu', 'map'])

/** How closely a new place is looked for, in points. */
const GRID = 8

export class Editing {
  custom: Custom
  /** How it was before this move. What has made room goes back when the finger moves on. */
  private before: Custom
  private stage: Stage
  private wishes: Omit<Wishes, 'slots' | 'custom'>
  /** All that is there at the same time: on foot, building, driving. */
  private groups: readonly (readonly Slot[])[]

  constructor(
    stage: Stage,
    wishes: Omit<Wishes, 'slots' | 'custom'>,
    groups: readonly (readonly Slot[])[],
    custom: Custom,
  ) {
    this.stage = stage
    this.wishes = wishes
    this.groups = groups
    this.custom = custom
    this.before = custom
  }

  layout(slots: readonly Slot[], custom = this.custom) {
    return arrange(this.stage, { ...this.wishes, slots, custom })
  }

  /** Where something is, as a box. */
  where(slot: Slot | 'stick', slots: readonly Slot[]): Rect | undefined {
    const { rest, radius, places } = this.layout(slots)
    if (slot !== 'stick') return places[slot]
    return { x: rest.x - radius, y: rest.y - radius, w: radius * 2, h: radius * 2 }
  }

  /** Somebody takes hold of a control. */
  begin() {
    this.before = this.custom
  }

  /** Puts it there, or tells what is in the way. Nothing has changed then. */
  put(slot: Slot | 'stick', to: Rect): InTheWay | undefined {
    const wish = wishFor(slot, to, this.stage, this.wishes)
    if (!wish) return
    let custom: Custom = { ...this.before, [slot]: { ...wish, size: clamp(wish.size, ...SIZES) } }
    if (slot !== 'stick') {
      // Not over an edge, for example.
      const r = placeOf(slot, custom[slot]!, this.stage, this.wishes) ?? to
      for (const other of this.under(slot, r)) {
        if (other === 'stick' || other === 'view') return other
        const room = settled.has(other) ? undefined : this.room(other, custom, r)
        const there = room && wishFor(other, room, this.stage, this.wishes)
        if (!there) return other
        custom = { ...custom, [other]: there }
      }
      const lost = this.lost(custom)
      if (lost) return lost
    }
    this.custom = custom
  }

  /** What had a place before this move, and would have none with these wishes. */
  private lost(custom: Custom) {
    for (const slots of this.groups) {
      const before = this.layout(slots, this.before).left
      const without = this.layout(slots, custom).left.find(slot => !before.includes(slot))
      if (without) return without
    }
  }

  /** What is there now, in any situation in which this one is there too. */
  private under(slot: Slot, r: Rect) {
    const groups = this.groups.filter(group => group.includes(slot))
    const found = groups.flatMap(slots => problems(this.layout(slots, this.before), { [slot]: r }))
    return new Set(found.map(p => p.with))
  }

  /** The nearest place where a control is in nobody's way, in none of the situations. `mover` needs it to go there. */
  private room(slot: Slot, custom: Custom, mover: Rect): Rect | undefined {
    const groups = this.groups.filter(group => group.includes(slot))
    const now = groups.map(slots => this.layout(slots, this.before).places[slot]).find(r => r)
    if (!now) return
    const { region, lane } = this.layout([])
    const { left, top, right, bottom } = boxOf(this.stage)
    const taken = groups.flatMap(slots =>
      Object.values(
        this.layout(
          slots.filter(s => s !== slot),
          custom,
        ).places,
      ),
    )
    const free = (r: Rect) =>
      !overlap(r, region) && !overlap(r, lane) && ![mover, ...taken].some(other => overlap(r, other, APART - 0.5))
    let best: Rect | undefined
    let nearest = Number.POSITIVE_INFINITY
    for (let x = left; x <= right - now.w; x += GRID)
      for (let y = top; y <= bottom - now.h; y += GRID) {
        const r = { ...now, x, y }
        const far = Math.hypot(x - now.x, y - now.y)
        if (far >= nearest || !free(r)) continue
        best = r
        nearest = far
      }
    return best
  }

  /** Makes it so many times bigger or smaller, round its middle. */
  scale(slot: Slot | 'stick', slots: readonly Slot[], times: number) {
    const now = this.where(slot, slots)
    if (!now) return
    this.begin()
    const [w, h] = [now.w * times, now.h * times]
    return this.put(slot, { x: now.x + (now.w - w) / 2, y: now.y + (now.h - h) / 2, w, h })
  }

  /** Everything back to where it usually is. */
  reset() {
    this.custom = {}
    this.begin()
  }
}
