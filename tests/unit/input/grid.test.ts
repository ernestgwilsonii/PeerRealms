import { describe, expect, it } from 'vitest'
import { type Box, CELL, GAP, type Grid, gridFor, type Room } from '../../../web/src/input/grid.ts'
import type { Slot } from '../../../web/src/input/layout.ts'

/** What is left for the buttons on an iPhone in Safari, on a small one, and on both held sideways. */
const rooms = {
  phone: { wide: 374, high: 594 },
  small: { wide: 292, high: 334 },
  sideways: { wide: 361, high: 368 },
  low: { wide: 361, high: 268 },
}
const grid = (room: Partial<Room> = {}) =>
  gridFor({ ...rooms.phone, size: 1, arrows: false, middle: { v: 100 }, ...room })
const all = Object.entries(rooms).flatMap(([name, room]) =>
  [1, 1.5, 2].flatMap(size =>
    [false, true].map(arrows => ({
      name: `${name}, size ${size}${arrows ? ', arrows' : ''}`,
      room: { ...room, size, arrows },
    })),
  ),
)

const overlap = ([x, y, w, h]: Box, [u, v, s, t]: Box, apart = 0) =>
  x < u + s + apart && u < x + w + apart && y < v + t + apart && v < y + h + apart
/** Controls that are never there at the same time have the same cell. */
const cellsOf = ({ cells }: Grid) => [...new Map(Object.values(cells).map(box => [box.join(), box])).values()]

describe('the cells for a single hand', () => {
  it.each(all)('have a gap between them, and none lies where the thumb pushes: $name', ({ room }) => {
    const g = grid(room)
    const boxes = [...cellsOf(g), ...(room.arrows ? [] : [g.area])]
    const near = boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => overlap(a, b, GAP - 0.01)))
    expect(near).toEqual([])
  })

  it.each(all)('all fit into the room, and are never smaller than 48 points: $name', ({ room }) => {
    const { cells, area, whole, cell } = grid(room)
    for (const [u, v, w, h] of [...Object.values(cells), area, whole]) {
      expect(Math.min(u, v)).toBeGreaterThanOrEqual(-0.01)
      expect(u + w).toBeLessThan(room.wide + 0.01)
      expect(v + h).toBeLessThan(room.high + 0.01)
    }
    expect(cell).toBeGreaterThanOrEqual(48)
  })

  it.each(all)('have what nobody can play without: $name', ({ room }) => {
    const needed: Slot[] = ['jump', 'main', 'interact', 'more', 'exit', 'done', 'piece']
    needed.push(...((room.arrows ? ['ahead', 'behind', 'toLeft', 'toRight'] : ['auto']) as Slot[]))
    expect(needed.filter(slot => !grid(room).cells[slot])).toEqual([])
  })

  it('are as big as the player wants, or nearly, and fewer where there is no room for all of them', () => {
    const [usual, large, larger] = [1, 1.5, 2].map(size => grid({ size }))
    expect([usual.cell, large.cell, larger.cell]).toEqual([CELL, 1.5 * CELL, 2 * CELL])
    expect(usual.cells.second && usual.cells.duck).toBeDefined()
    expect(larger.cells.second).toBeUndefined()
  })

  it('lose what is needed least in a very narrow page, and never a column of them', () => {
    // An iPhone SE in Safari, with the page zoomed to 150 %.
    for (const arrows of [false, true]) {
      const { cells, whole } = grid({ wide: 222, high: 217, arrows })
      expect(whole[0] + whole[2]).toBeLessThanOrEqual(222)
      expect([cells.more, cells.exit, cells.jump, cells.main]).not.toContain(undefined)
    }
  })

  it('tell how big those would be that have no room, for a player who has put one elsewhere', () => {
    const [usual, larger] = [1, 2].map(size => grid({ size }))
    expect(usual.without).toEqual({})
    expect(larger.without.second?.slice(2)).toEqual([2 * CELL, 2 * CELL])
    const both = Object.keys(larger.without).filter(slot => slot in larger.cells)
    expect(both).toEqual([])
    expect(Object.keys({ ...larger.cells, ...larger.without }).sort()).toEqual(Object.keys(usual.cells).sort())
  })

  it('keep the four arrows together as on a keyboard, with nothing between them', () => {
    const { cells, cell } = grid({ arrows: true })
    const { ahead, behind, toLeft, toRight } = cells as Record<'ahead' | 'behind' | 'toLeft' | 'toRight', Box>
    const step = cell + GAP
    expect([toLeft, toRight].map(([u, v]) => [u - behind[0], v - behind[1]])).toEqual([
      [-step, 0],
      [step, 0],
    ])
    expect([ahead[0] - behind[0], ahead[1] - behind[1]]).toEqual([0, step])
  })

  it('go along with the stick, but only as far as all of them still fit', () => {
    const at = (u: number, v: number) => grid({ middle: { u, v } })
    const [near, far] = [at(94, 100), at(110, 250)]
    expect(far.area[1] - near.area[1]).toBeCloseTo(150)
    expect(far.cells.main![0] - near.cells.main![0]).toBeCloseTo(far.area[0] - near.area[0])
    const corner = at(9999, 9999)
    expect(corner.whole[0] + corner.whole[2]).toBeCloseTo(rooms.phone.wide)
    expect(corner.whole[1] + corner.whole[3]).toBeCloseTo(rooms.phone.high)
    expect(at(-50, -50).whole.slice(0, 2)).toEqual([0, 0])
  })

  it('put the trigger right beside the stick, and what there is to do above it', () => {
    const { cells, area } = grid()
    expect(cells.main![0]).toBeCloseTo(area[0] + area[2] + GAP)
    expect(cells.interact![1]).toBeGreaterThan(cells.main![1])
    // Wide enough for the words on it.
    expect(cells.interact![2]).toBeCloseTo(2 * CELL + GAP)
  })
})
