/**
 * Where everything is for a single thumb: in cells of one size round the stick or the arrows, on the side of the hand that
 * plays. What is needed most lies where a thumb gets to without letting go of the phone.
 */
import { clamp } from './axes.ts'
import type { Slot } from './layout.ts'

/** Controls that are never needed at the same time share a cell. */
const kinds = {
  todo: ['interact', 'piece'],
  go: ['auto'],
  jump: ['jump', 'horn'],
  trigger: ['main', 'handbrake'],
  more: ['more'],
  out: ['exit', 'done', 'choose'],
  second: ['second', 'boost'],
  third: ['third'],
  look: ['look'],
  stand: ['duck'],
  '^': ['ahead'],
  v: ['behind'],
  '<': ['toLeft'],
  '>': ['toRight'],
} as const satisfies Record<string, readonly Slot[]>
type Kind = keyof typeof kinds
/** Nobody can play without these. How to crouch is also in the list of all actions, and so is the rest. */
const needed = new Set<string>(['todo', 'go', 'jump', 'trigger', 'more', 'out', '^', 'v', '<', '>'] satisfies Kind[])

/**
 * One picture for each size of the cells and each shape of the screen. The edge of the hand is at the left, `#` is where
 * the thumb pushes the stick, and a dot is an empty cell. Where there is no room for all rows, they are left out from the
 * top, and what was in them is in the list of all actions. The `needed` ones, counted from below, always have to fit.
 */
interface Picture {
  needed: number
  /** The farthest cell is no farther away than this, in points. Without it, the phone has to lie on a table. */
  reach?: number
  rows: string
}

/** The first one that fits is taken. */
const withStick: Picture[] = [
  {
    needed: 4,
    reach: 380,
    rows: `
      look go jump second  stand
      #    #  #    todo    todo
      #    #  #    trigger more
      #    #  #    third   out`,
  },
  {
    needed: 4,
    rows: `
      .    stand third   out
      look go    jump    second
      #    #     todo    todo
      #    #     trigger more`,
  },
  {
    needed: 3,
    rows: `
      look go jump    second stand
      #    #  todo    todo   third
      #    #  trigger more   out`,
  },
  {
    needed: 4,
    rows: `
      stand third second
      look  todo  todo
      out   go    jump
      #     #     trigger
      #     #     more`,
  },
  {
    needed: 2,
    rows: `
      # # go      jump todo   todo look
      # # trigger more second out  third`,
  },
]
/** Four arrows stand as on a keyboard. */
const withArrows: Picture[] = [
  {
    needed: 3,
    reach: 380,
    rows: `
      stand third out  second  .
      look  ^     jump todo    todo
      <     v     >    trigger more`,
  },
  {
    needed: 3,
    rows: `
      stand third second .
      .     more  todo   todo
      look  ^     jump   out
      <     v     >      trigger`,
  },
  {
    needed: 4,
    rows: `
      stand third   second
      .     todo    todo
      more  trigger out
      look  ^       jump
      <     v       >`,
  },
  {
    needed: 2,
    rows: `
      look ^ jump todo    todo second third
      <    v >    trigger more out    stand`,
  },
]

/** Of the usual size, and what is between two of them, in points. A thumb that hits well needs 9 mm, and that is 56. */
export const CELL = 56
export const GAP = 12
const SMALLEST = 48
/** Cells may be so much smaller than the player wants them, if more of them fit then. */
const NEARLY = 0.87

/** From the corner of the hand: how far inwards and upwards it begins, how wide and how high it is. */
export type Box = readonly [u: number, v: number, w: number, h: number]

export interface Grid {
  cells: Partial<Record<Slot, Box>>
  /** What has no room in them, as big as it would be. A player can have given it a place of its own. */
  without: Partial<Record<Slot, Box>>
  /** Where the thumb pushes the stick, or where the arrows are. */
  area: Box
  /** Everything together. */
  whole: Box
  cell: number
}

export interface Room {
  wide: number
  high: number
  /** 1 is the usual size. */
  size: number
  arrows: boolean
  /** Where the middle of the stick should be, from the same corner. */
  middle: { u?: number; v: number }
  /** Here the screen ends. When that is farther than `wide`, a very small one may go beyond `wide`. */
  end?: number
}

const split = <T>(all: readonly T[], at: number) => [all.slice(0, at), all.slice(at)] as const

/** Some cells side by side, counted from the corner of the hand. */
interface Cells {
  u: number
  v: number
  w: number
  h: number
}

/** Which cells each kind has in these rows. */
function places(rows: readonly (readonly string[])[]) {
  const at: Partial<Record<Kind | '#', Cells>> = {}
  for (const [j, row] of rows.entries())
    for (const [i, kind] of (row as (Kind | '#')[]).entries()) {
      const { u, v } = at[kind] ?? { u: i, v: j }
      at[kind] = { u, v, w: i - u + 1, h: j - v + 1 }
    }
  return at
}

/** How long so many cells are together, and how long each of them can be. */
const long = (n: number, cell: number) => n * cell + (n - 1) * GAP
const each = (n: number, all: number) => (all - (n - 1) * GAP) / n

/** How many cells of the smallest size there is room for. */
const fit = (all: number) => Math.floor((all + GAP) / (SMALLEST + GAP) + 0.001)

export function gridFor({ wide, high, size, arrows, middle, end = wide }: Room): Grid {
  const all = (arrows ? withArrows : withStick).map(({ needed: rowsNeeded, reach = wide, rows }) => {
    const cells = rows
      .trim()
      .split('\n')
      .map(row => row.trim().split(/ +/))
    const columns = cells[0].length
    const most = Math.min(each(columns, Math.min(reach, wide)), each(rowsNeeded, high))
    // What has no room even when all of them are as small as can be.
    const cut = cells.flatMap((row, i) => (i < cells.length - fit(high) ? row : row.slice(fit(end))))
    const lost = new Set(cut.filter(kind => needed.has(kind))).size
    return { cells, columns, lost, cell: Math.min(CELL * size, most) }
  })
  // In a very small window something has no room. It never gets too small to be pressed instead.
  const best = all.reduce((a, b) => ((b.lost - a.lost || a.cell - b.cell) < 0 ? b : a))
  const { cells, columns, ...picture } = all.find(p => p.cell >= Math.max(SMALLEST, CELL * size * NEARLY)) ?? best
  const cell = Math.max(SMALLEST, picture.cell)
  // From below: that is where the thumb is.
  const [rows, gone] = split(cells.toReversed(), Math.floor((high + GAP) / (cell + GAP) + 0.001))

  const step = cell + GAP
  const at = places(rows)
  const area = at['#'] ?? { u: 0, v: 0, w: 3, h: 2 }
  const box = ({ u, v, w, h }: Cells, [left, low]: readonly [number, number]): Box => [
    left + u * step,
    low + v * step,
    long(w, cell),
    long(h, cell),
  ]
  // The whole goes along with the stick, as far as there is room for it.
  const [w, h] = [long(columns, cell), long(rows.length, cell)]
  const [, , across, along] = box(area, [0, 0])
  const from = [
    clamp((middle.u ?? 0) - across / 2, 0, Math.max(0, wide - w)),
    clamp(middle.v - along / 2, 0, Math.max(0, high - h)),
  ] as const
  const boxes = (at: ReturnType<typeof places>) =>
    Object.fromEntries(
      (Object.entries(kinds) as [Kind, readonly Slot[]][]).flatMap(([kind, slots]) =>
        slots.flatMap(slot => (at[kind] ? [[slot, box(at[kind], from)]] : [])),
      ),
    ) as Grid['cells']
  return { cells: boxes(at), without: boxes(places(gone)), area: box(area, from), whole: [...from, w, h], cell }
}
