/**
 * Moving and resizing the controls on the screen. Whatever is in the way makes room, and it does so alike in every
 * situation. A place over the stick or over the free view is refused, and so is one that would leave another control
 * without any place. So nothing that is saved can take a control away.
 */
import { clamp, type Point } from './axes.ts'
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
  views,
  type Wishes,
  wishFor,
} from './layout.ts'

/** What is in the way. */
export type InTheWay = Slot | 'stick' | 'view'

/** These never move. From the menu everything can be set back, whatever has become of the rest. */
export const settled: ReadonlySet<string> = new Set<Slot>(['menu', 'map'])
/** With one hand, these stay at the top. All others are round its stick, or round what it has instead. */
export const atTop: ReadonlySet<string> = new Set<Slot>(['menu', 'map', 'item'])

/** How closely a new place is looked for, in points. */
const GRID = 8
/** Half of a thumb. Nobody sees that something is so much beside the place where they wanted it. */
const NEAR = 20
/** How exactly the nearest height is looked for that something can have. */
const CLOSE = 2
/** So far above the lower edge of the glass a panel can end, and a thumb still gets to its last row. */
const FAR = 387

export class Editing {
  custom: Custom
  /** How it was before this move. What has made room goes back when the finger moves on. */
  private before: Custom
  /** What had no place then, in each situation. Only worked out when somebody asks. */
  private missing?: Slot[][]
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
    this.missing = undefined
  }

  /** Puts it there, or tells what is in the way. Nothing has changed then. */
  put(slot: Slot | 'stick', to: Rect): InTheWay | undefined {
    const wish = wishFor(slot, to, this.stage, this.wishes)
    if (!wish) return
    let custom: Custom = { ...this.before, [slot]: { ...wish, size: clamp(wish.size, ...SIZES) } }
    if (slot === 'stick') {
      // With two hands nothing else goes by it.
      if (this.wishes.alone) custom = this.along(custom)
    } else {
      // Not over an edge, for example.
      const r = placeOf(slot, custom[slot]!, this.stage, this.wishes) ?? to
      for (const other of this.under(slot, r)) {
        if (other === 'stick' || other === 'view') return other
        const room = settled.has(other) ? undefined : this.room(other, custom, r)
        const there = room && wishFor(other, room, this.stage, this.wishes)
        if (!there) return other
        custom = { ...custom, [other]: there }
      }
    }
    const lost = slot !== 'stick' || this.wishes.alone ? this.lost(custom) : undefined
    if (lost) return lost
    this.custom = custom
  }

  /** With one hand, whatever is round the stick goes along with it, also what the player has moved singly. */
  private along(custom: Custom): Custom {
    const { stage, wishes } = this
    const [{ rest: from }, { rest: to, clear }] = [this.before, custom].map(c => this.layout([], c))
    const all = Object.entries(custom).map(([slot, at]) => {
      const r = atTop.has(slot) || slot === 'stick' ? undefined : placeOf(slot as Slot, at, stage, wishes)
      const there = r && { ...r, x: r.x + to.x - from.x, y: r.y + to.y - from.y }
      return [slot, { ...at, ...(there && wishFor(slot as Slot, there, stage, wishes)), size: at.size }]
    })
    // Where you see it, and not where the finger has gone on to. No bigger than the room that it has.
    const most = wishFor('stick', { ...clear, w: Math.min(clear.w, clear.h) }, stage, wishes)!.size
    const stick = wishFor('stick', { ...to, w: 0, h: 0 }, stage, wishes)!
    return { ...Object.fromEntries(all), stick: { ...stick, size: Math.min(custom.stick!.size, Math.max(1, most)) } }
  }

  /** Brings everything to a thumb that rests here, or as near as nothing loses its place. Tells whether it is there. */
  bring({ x, y }: Point) {
    const { w, h, ...now } = this.where('stick', [])!
    const at = (y: number) => this.put('stick', { x: x - w / 2, y: y - h / 2, w, h })
    // Only what is at the top can be in the way, so it is the height that has to change.
    let [refused, good] = [y, now.y + h / 2]
    if (at(y))
      while (Math.abs(refused - good) > CLOSE) {
        const between = (refused + good) / 2
        if (at(between)) refused = between
        else good = between
      }
    const { rest } = this.layout([])
    return Math.hypot(rest.x - x, rest.y - y) < NEAR
  }

  /**
   * Where a panel can be for one hand: right above what is round its thumb, or right below, and always in reach. That
   * is how far its lower edge is from the lower edge of the screen. `best` hides the least. Buttons that somebody has
   * moved singly do not count, so the panel stays where it is while they are moved.
   */
  beside({ x, w, h }: Omit<Rect, 'y'>, slots: readonly Slot[]) {
    const { height, below: bar = 0 } = this.stage
    const { stick } = this.custom
    const { places, clear } = this.layout(slots, stick ? { stick } : {})
    const near = Object.entries(places).flatMap(([slot, r]) => (atTop.has(slot) ? [] : [r]))
    // Where the arrows are, there is no stick.
    if (clear.h) near.push(this.where('stick', slots)!)
    const { top, bottom } = boxOf(this.stage)
    const above = Math.max(top, height + bar - FAR - h, Math.min(...near.map(r => r.y)) - APART - h)
    const below = Math.min(bottom - h, Math.max(...near.map(r => r.y + r.h)) + APART)
    const common = (from: number, long: number, a: number, b: number) =>
      Math.max(0, Math.min(from + long, a + b) - Math.max(from, a))
    const hides = (y: number) => near.reduce((sum, r) => sum + common(x, w, r.x, r.w) * common(y, h, r.y, r.h), 0)
    const best = hides(above) < hides(below) ? 'above' : 'below'
    const end = height - h
    return { above: end - above, below: end - below, best } as const
  }

  /** What had a place before this move, and would have none with these wishes. */
  private lost(custom: Custom) {
    this.missing ??= this.groups.map(slots => this.layout(slots, this.before).left)
    for (const [i, slots] of this.groups.entries()) {
      const without = this.layout(slots, custom).left.find(slot => !this.missing![i].includes(slot))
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
    const layout = this.layout([])
    const empty = [layout.clear, ...views(layout)]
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
      !empty.some(e => overlap(r, e)) && ![mover, ...taken].some(other => overlap(r, other, APART - 0.5))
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
