/**
 * Regenerates the example realms: node tools/make-realms.mjs [folder]
 * Realms are plain JSON; this is just a pencil.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { examplesDir, realmText } from '../cli/lib/realm-files.mjs'
import { Client, initSync } from '../web/core/peerrealms_core.js'

const out = process.argv[2] ?? examplesDir
let s = 7
const rnd = () => {
  s = (s * 16807) % 2147483647
  return s / 2147483647
}
const range = (a, b) => a + rnd() * (b - a)
const r2 = v => Math.round(v * 100) / 100

/** Scatter on open ground, away from the flat centre. */
const ring = (n, min, max, make) =>
  Array.from({ length: n }, () => {
    const a = rnd() * Math.PI * 2,
      r = Math.sqrt(range(min * min, max * max))
    return make(r2(Math.cos(a) * r), r2(Math.sin(a) * r))
  })
/** y: null means "stand on the ground". How high that is, the core says further down. */
const tree = (x, z) => {
  const h = r2(range(6.5, 12))
  return { kind: 'tree', pos: [x, null, z], rot: [0, Math.round(rnd() * 360), 0], size: [h / 2, h, h / 2] }
}
const rock = (x, z) => {
  const k = range(0.8, 3.2)
  return {
    kind: 'rock',
    pos: [x, null, z],
    rot: [0, Math.round(rnd() * 360), 0],
    size: [r2(k * range(1, 1.5)), r2(k * 0.8), r2(k)],
  }
}
const gate = (x, z, turn, text, to, color) => ({ kind: 'peergate', pos: [x, 0, z], rot: [0, turn, 0], text, to, color })
const lamp = (x, z, color) => ({ kind: 'lamp', pos: [x, 0, z], ...(color ? { color } : {}) })
const box = (pos, size, color, material, rot) => ({
  kind: 'box',
  pos,
  size,
  color,
  ...(material ? { material } : {}),
  ...(rot ? { rot } : {}),
})

/** A little stone house: four walls with a door, a floor and a pitched roof. */
function house(x, z, turn, wall, roof) {
  const a = (turn * Math.PI) / 180,
    c = Math.cos(a),
    n = Math.sin(a)
  const at = (dx, y, dz) => [r2(x + dx * c + dz * n), y, r2(z - dx * n + dz * c)]
  const w = (p, size, col = wall, mat = 'plaster', rot = [0, turn, 0]) => box(at(...p), size, col, mat, rot)
  return [
    w([0, 0.1, 0], [7, 0.2, 6], '#8a6a4a', 'wood'),
    w([0, 1.7, -2.85], [7, 3, 0.3]),
    w([-3.35, 1.7, 0], [0.3, 3, 6]),
    w([3.35, 1.7, 0], [0.3, 3, 6]),
    w([-2.25, 1.7, 2.85], [2.5, 3, 0.3]),
    w([2.25, 1.7, 2.85], [2.5, 3, 0.3]),
    w([0, 2.85, 2.85], [2, 0.7, 0.3]),
    w(
      [0, 4.15, -1.75],
      [7.8, 0.22, 4.2],
      roof,
      'wood',
      [30, turn, 0].map((v, i) => (i === 0 ? -30 : v)),
    ),
    w([0, 4.15, 1.75], [7.8, 0.22, 4.2], roof, 'wood', [30, turn, 0]),
    { kind: 'lamp', pos: at(2.4, 0.2, -2), size: [0.2, 2.2, 0.2] },
  ]
}

const scan = (name, x, z, turn, size, y = 0) => ({
  kind: 'model',
  url: `models/${name}.glb`,
  pos: [r2(x), y, r2(z)],
  rot: [0, turn, 0],
  size,
})

/** A brick building on one side of the street. `side` is -1 (left) or 1 (right). */
function block(side, z, wide, floors, seed) {
  s = seed
  const face = side * 8.6,
    turn = side < 0 ? 90 : -90,
    deep = 11,
    x = face + (side * deep) / 2
  const top = 4.2 + floors * 3.3
  const wall = ['brick', 'concrete', 'brick', 'brick'][seed % 4],
    tint = ['#ffffff', '#c9c4bb', '#d8b9a6', '#b8b0a8'][seed % 4]
  /** @type {object[]} */
  const out = [
    box([x, 2.1, z], [deep, 4.2, wide], '#8f8d89', 'concrete'),
    box([x, r2(4.2 + floors * 1.65), z], [deep, r2(floors * 3.3), wide], tint, wall),
    box([r2(x - side * 0.15), 4.3, z], [deep + 0.5, 0.35, wide + 0.02], '#a9a6a0', 'concrete'),
    box([r2(x - side * 0.2), r2(top + 0.25), z], [deep + 0.7, 0.55, wide + 0.02], '#9a9791', 'concrete'),
  ]
  const n = Math.floor(wide / 2.7)
  for (let f = 0; f < floors; f++)
    for (let i = 0; i < n; i++) {
      const wz = r2(z + (i - (n - 1) / 2) * 2.7),
        wy = r2(4.2 + f * 3.3 + 1.75),
        lit = rnd() < 0.34
      out.push(
        box(
          [r2(face - side * 0.02), wy, wz],
          [0.16, 1.9, 1.3],
          lit ? ['#ffb566', '#ffd9a0', '#ff9d4d'][Math.floor(rnd() * 3)] : '#10151c',
          lit ? 'glow' : 'metal',
        ),
      )
      out.push(
        box([r2(face - side * 0.1), r2(wy - 1.02), wz], [0.34, 0.14, 1.6], '#b3b0a9', 'concrete'),
        box([r2(face - side * 0.07), r2(wy + 1.05), wz], [0.26, 0.24, 1.6], '#b3b0a9', 'concrete'),
      )
      out.push(
        box([r2(face - side * 0.12), wy, wz], [0.06, 1.9, 0.07], '#1b1d20', 'metal'),
        box([r2(face - side * 0.12), wy, wz], [0.06, 0.07, 1.3], '#1b1d20', 'metal'),
      )
      if (rnd() < 0.12)
        out.push(scan('exterior_aircon_unit', face - side * 0.35, wz, turn, [1.2, 0.62, 0.3], r2(wy - 0.95)))
    }
  for (let i = 0; i < Math.floor(wide / 5); i++) {
    const dz = z + (i - (Math.floor(wide / 5) - 1) / 2) * 5
    out.push(
      scan(
        ['rollershutter_door', 'rollershutter_window_01', 'rollershutter_window_03'][Math.floor(rnd() * 3)],
        face - side * 0.28,
        dz,
        turn,
        [3.08, 2.4, 0.3],
        0.15,
      ),
    )
  }
  return out
}

const car = (x, z, deg, color) => ({ kind: 'car', pos: [x, null, z], rot: [0, deg, 0], ...(color ? { color } : {}) })
const up = (x, z, deg, size = [7, 1.8, 9]) => ({
  kind: 'ramp',
  pos: [x, size[1] / 2, z],
  rot: [0, deg, 0],
  size,
  material: 'concrete',
})
const wall = (x, z) =>
  [0, 1, 2].flatMap(h => [0, 1, 2, 3].map(i => ({ kind: 'crate', pos: [x + i * 1.05 - 1.6, 0.5 + h * 1.02, z] })))

// ---- The practice range ---------------------------------------------------------------------------------------------

/** People arrive so far from the middle of it, and look at the targets. */
const LINE = 46
/** What its things are made of: a colour and, if it is not plaster, a surface. */
const [GOLD, IRON, STEEL] = ['#ffc62e', '#3c4048', '#cfd8e0'].map(color => [color, 'metal'])
const [POST, OAK, LID] = ['#7a5535', '#8a5a30', '#a06a38'].map(color => [color, 'wood'])
const KEG = ['#a8662b', '#99591f', '#b5733a'].map(color => [color, 'wood'])
const PLANKS = ['#b98955', '#a87a49', '#c49763'].map(color => [color, 'wood'])
const STRAW = ['#e2c06a', '#d6b159', '#eacb7c'].map(color => [color, 'wood'])
const STONES = ['#b5aea0', '#a69f91', '#c2bbad'].map(color => [color, 'stone'])
const [SAND, EARTH] = ['#cfae7e', '#a98557'].map(color => [color, 'stone'])
const GRASS = ['#f4f0da', 'lawn']
const [RED, WHITE, BLACK, BLUE, YELLOW, ORANGE] = ['#d9261c', '#f8f6f0', '#23252b', '#2f8fd8', '#ffc62e', '#f08a2c']
const [CLOTH, VELVET, PAPER] = [['#23407a'], ['#9c1f3a'], ['#f4e9c8']]

const many = (n, make) => Array.from({ length: n }, (_, i) => make(i)).flat()
/** Something on the left and on the right, or at the front and at the back. */
const both = make => [-1, 1].flatMap(make)

/**
 * Something that stands so many metres ahead of where people arrive and `x` to their right, `y` above the ground, turned
 * and leaning back in degrees. The answer makes its parts, each of them so far to its right, up, and towards you.
 * @returns {(kind: string, at: number[], size: number[], look: string[], more?: any) => any}
 */
function stand(x, ahead, turn = 0, lean = 0, y = 0) {
  const [s, c, sl, cl] = [turn, lean]
    .map(deg => (deg * Math.PI) / 180)
    .flatMap(angle => [Math.sin(angle), Math.cos(angle)])
  return (kind, [right, up, out], size, [color, material], { tilt = [0, 0, 0], ...more } = {}) => {
    const front = out * cl - up * sl
    const pos = [x + right * c + front * s, y + up * cl + out * sl, LINE - ahead - right * s + front * c]
    const rot = [tilt[0] - lean, tilt[1] + turn, tilt[2]].map(r2)
    return {
      kind,
      ...more,
      pos: pos.map(n => Math.round(n * 1000) / 1000),
      ...(rot.some(Boolean) ? { rot } : {}),
      size: size.map(r2),
      color,
      ...(material ? { material } : {}),
    }
  }
}

/** Discs, each a little in front of the one before. What has an id like these counts as a hit. */
const rings = (part, id, y, wide, colors = [RED, WHITE, RED, WHITE, RED]) =>
  colors.map((color, i) => {
    const w = wide * (1 - i / colors.length)
    const at = [0, y, 0.04 + i * Math.max(0.02, wide * 0.01)]
    return part('cylinder', at, [w, 0.05, w], [color], { id: id + 'abcde'[i], tilt: [90, 0, 0] })
  })

/** How far away a target is, in letters that grow with it. */
const distance = (part, y, high, ahead) =>
  part('sign', [0, y + high * 0.55, 0], [high * 2.5, high, 0.1], ['#2b3040'], { text: `${ahead} m` })

/** A target on boards between two posts. Its middle is `y` above the ground, and the posts begin at `foot`. */
function boards(x, ahead, y, wide, { turn = 0, foot = 0, id = `target${ahead}`, far = true } = {}) {
  const part = stand(x, ahead, turn, 5)
  const [half, post, n] = [wide * 0.57, wide * 0.05, Math.round(5 + wide * 0.8)]
  const high = (half * 2) / n
  return [
    ...both(side => {
      const at = [side * (half + post / 2), (y + half + foot) / 2 + 0.05, -post]
      return part('box', at, [post, y + half - foot, post], POST)
    }),
    ...many(n, i => {
      const at = [0, y - half + high * (i + 0.5), -post * 0.6]
      return part('box', at, [half * 2, high - 0.02, 0.08], PLANKS[(i * 2 + (i >> 1)) % 3])
    }),
    ...rings(part, id, y, wide),
    ...(far ? [distance(part, y + half, wide * (ahead < 30 ? 0.24 : 0.35), ahead)] : []),
  ]
}

/** Stones or bales of straw in rows, every other row moved by half of one. */
const rows = (part, n, count, [long, high, deep], looks) =>
  many(n, r =>
    many(count + (r % 2), i => {
      const [from, to] = r % 2 ? [Math.max(0, i - 0.5), Math.min(count, i + 0.5)] : [i, i + 1]
      const at = [((from + to - count) / 2) * long, (r + 0.5) * high, -deep / 2 - ((r + i) % 2) * 0.03]
      return part('box', at, [(to - from) * long - 0.03, high - 0.03, deep], looks[(r * 2 + i) % 3])
    }),
  )

/** A heap of earth, or a hill with grass on it. */
const mound = (x, ahead, [wide, high, deep], [color, material] = GRASS) => ({
  kind: 'sphere',
  pos: [x, -0.1, LINE - ahead],
  size: [wide, r2(high * 2), deep],
  color,
  material,
})

const bench = (part, wide, deep, high) => [
  part('box', [0, high - 0.04, 0], [wide, 0.08, deep], PLANKS[2]),
  ...both(side => part('box', [side * (wide / 2 - 0.2), high / 2 - 0.04, 0], [0.12, high - 0.08, deep * 0.8], POST)),
]

/** Something to stand on, with a word on its front. */
const plinth = (part, wide, deep, text) => [
  part('box', [0, 0.16, 0], [wide, 0.32, deep], POST),
  part('sign', [0, 0.16, deep / 2 + 0.02], [wide - 0.1, 0.28, 0.05], PAPER, { text }),
]

/** Targets, each of them seen from where people arrive, and hills and a wall of earth behind them. */
function targets() {
  const straw = stand(-6, 20.3, 12, 4)
  return [
    ...boards(0, 12, 1.62, 2.6),
    ...rows(straw, 5, 3, [1, 0.54, 0.55], STRAW),
    ...rings(straw, 'target20', 1.45, 2.2, [WHITE, BLACK, BLUE, RED, YELLOW]),
    distance(straw, 2.7, 0.52, 20),
    mound(9.6, 37, [12, 2, 8]),
    ...boards(9.4, 35, 3.9, 3, { turn: -6, foot: 1 }),
    mound(-11.6, 63, [17, 2.6, 11]),
    ...boards(-11, 60, 4.9, 3.9, { turn: 6, foot: 1.5 }),
    ...boards(15, 90, 4.6, 5.4),
    mound(2, 108, [92, 6.8, 22]),
    mound(-22, 106, [44, 5.6, 20]),
    mound(-17, 102, [28, 5.3, 14], EARTH),
    mound(2, 102, [32, 5.8, 14], EARTH),
    mound(20, 102, [28, 5.4, 14], EARTH),
  ]
}

/** What falls over when it is hit. */
function skittles() {
  const [shelf, crates, balls] = [stand(0, 8.2), stand(-4.4, 8.7, 24), stand(4.4, 8.7, -26)]
  const steel = stand(6.5, 10.9, -20, 5)
  const [a, b] = [0.32, 0.36]
  // Here an edge 2 cm high and 8 cm wide touches the outer balls.
  const edge = b + 0.04 + Math.sqrt((b / 2) ** 2 - (b / 2 - 0.02) ** 2)
  return [
    // Before the first target, so that something jumps when people fire without taking aim.
    shelf('box', [0, 0.31, 0], [3.3, 0.08, 0.36], PLANKS[0]),
    ...both(side => shelf('cylinder', [side * 1.2, 0.135, 0], [0.34, 0.27, 0.34], POST)),
    ...[8, -14, 20, -6, 12, -18].map((turn, i) =>
      shelf('crate', [(i - 2.5) * 0.52, 0.49, 0], [0.28, 0.28, 0.28], [[ORANGE, '#4aa3e0', YELLOW][i % 3]], {
        tilt: [0, turn, 0],
      }),
    ),
    // Crates before a wall of stone. They are light and far apart, so that some fall when one below them is gone.
    ...rows(stand(-6.45, 10.9, 24), 4, 3, [1.4, 0.54, 0.4], STONES),
    ...bench(crates, 2, 0.36, 0.9),
    ...many(4, r =>
      many(4 - r, i => {
        const at = [(i - (3 - r) / 2) * (a + 0.1), 0.9 + a * (r + 0.5), 0]
        return crates('crate', at, [a, a, a], [[ORANGE, '#e0b070', '#d07a3a'][(r + i) % 3]])
      }),
    ),
    // Balls before a plate of steel. An edge of 2 cm holds them, and no more, or they would never roll off.
    ...[-1, 0, 1].map(i => steel('box', [i * 1.36, 1.1, 0], [1.33, 1.9, 0.1], STEEL)),
    ...both(side => steel('box', [side * 2.12, 1.1, -0.08], [0.16, 2.3, 0.16], POST)),
    steel('box', [0, 2.15, -0.08], [4.4, 0.16, 0.16], POST),
    ...bench(balls, 1.4, 1.3, 0.9),
    ...both(side => balls('box', [side * edge, 0.89, 0], [0.08, 0.06, 2 * edge + 0.08], POST)),
    ...both(side => balls('box', [0, 0.89, side * edge], [2 * edge - 0.08, 0.06, 0.08], POST)),
    ...[3, 2, 1].flatMap((n, r) =>
      many(n * n, i => {
        const [column, row] = [i % n, Math.floor(i / n)]
        const at = [(column - (n - 1) / 2) * b, 0.9 + b / 2 + r * b * Math.SQRT1_2, (row - (n - 1) / 2) * b]
        return balls('ball', at, [b, b, b], [[RED, YELLOW, '#2f6fbd'][(column + row + r) % 3]])
      }),
    ),
  ]
}

/**
 * What people can take. The page knows these things, and those further down, by their ids, and hides all parts of one
 * together: "key", "key1", "key2". The first part is where the thing is.
 */
function toTake() {
  const table = stand(-2.7, 5.2, 27)
  const key = stand(-2.43, 5.34, 27, -25, 0.94)
  const lamp = stand(-3.07, 5.01, 27, 0, 0.88)
  const pillar = stand(-6.3, 3, 62)
  const cushion = ['#1c3364']
  return [
    ...bench(table, 1.6, 0.8, 0.86),
    table('box', [0, 0.86, 0], [1.3, 0.05, 0.83], CLOTH),
    table('box', [0, 0.73, 0.4], [1.3, 0.3, 0.05], CLOTH),
    table('sign', [0, 0.4, 0.36], [1.1, 0.32, 0.05], PAPER, { text: 'Pick up' }),
    // It lies on a cushion that leans towards you, so that you see from afar that it is a key.
    key('box', [0, 0, 0], [0.62, 0.08, 0.44], cushion),
    table('box', [0.3, 0.93, -0.12], [0.58, 0.1, 0.12], cushion),
    key('box', [0.07, 0.06, 0], [0.34, 0.05, 0.05], GOLD, { id: 'key' }),
    key('cylinder', [-0.16, 0.06, 0], [0.2, 0.05, 0.2], GOLD, { id: 'key1' }),
    key('cylinder', [-0.16, 0.072, 0], [0.1, 0.05, 0.1], ['#14254a'], { id: 'key2' }),
    key('box', [0.21, 0.06, 0.06], [0.05, 0.05, 0.11], GOLD, { id: 'key3' }),
    key('box', [0.12, 0.06, 0.05], [0.05, 0.05, 0.09], GOLD, { id: 'key4' }),
    lamp('box', [0, 0.18, 0], [0.18, 0.24, 0.18], ['#ffd58a', 'glow'], { id: 'lamp' }),
    lamp('box', [0, 0.03, 0], [0.28, 0.06, 0.28], IRON, { id: 'lamp1' }),
    lamp('box', [0, 0.32, 0], [0.28, 0.05, 0.28], IRON, { id: 'lamp2' }),
    lamp('box', [0, 0.37, 0], [0.15, 0.08, 0.15], IRON, { id: 'lamp3' }),
    lamp('box', [-0.1, 0.44, 0], [0.05, 0.2, 0.05], IRON, { id: 'lamp4' }),
    lamp('box', [0.1, 0.44, 0], [0.05, 0.2, 0.05], IRON, { id: 'lamp5' }),
    lamp('box', [0, 0.55, 0], [0.25, 0.05, 0.05], IRON, { id: 'lamp6' }),
    ...many(4, i =>
      lamp('box', [i % 2 ? 0.1 : -0.1, 0.18, i < 2 ? 0.1 : -0.1], [0.05, 0.26, 0.05], IRON, { id: `lamp${i + 7}` }),
    ),

    pillar('box', [0, 0.12, 0], [0.86, 0.18, 0.86], STONES[1]),
    pillar('cylinder', [0, 0.52, 0], [0.5, 0.66, 0.5], STONES[2]),
    pillar('box', [0, 0.9, 0], [0.74, 0.1, 0.74], STONES[1]),
    pillar('box', [0, 0.99, 0], [0.56, 0.08, 0.56], VELVET),
    pillar('cylinder', [0, 1.09, 0], [0.42, 0.12, 0.42], GOLD, { id: 'crown' }),
    pillar('cylinder', [0, 1.13, 0], [0.36, 0.14, 0.36], VELVET, { id: 'crown1' }),
    ...many(8, i => {
      const [turn, look] = [i * 45, [['#ff4058', '#46d0ff'][i % 2], 'glow']]
      const [x, z] = [Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)]
      const [point, jewel] = [
        { id: `crown${i + 2}`, tilt: [0, turn, 0] },
        { id: `crown${i + 10}`, tilt: [45, turn, 0] },
      ]
      return [
        pillar('box', [x * 0.19, 1.2, z * 0.19], [0.09, 0.14, 0.05], GOLD, point),
        pillar('box', [x * 0.2, 1.28, z * 0.2], [0.06, 0.06, 0.06], look, jewel),
      ]
    }),
  ]
}

/** What people can open, and what is too heavy for a bag. */
function toOpen() {
  const chest = stand(3, 5.3, -28, 0, 0.32)
  const frame = stand(6.3, 2.9, -64)
  const hatch = stand(6.3, 2.9, -64, -14.3, 0.29)
  const [stump, keg] = [stand(1.62, 4.65, -12), stand(1.62, 4.65, -12, 0, 0.64)]
  const across = [0, 0, 90]
  return [
    ...plinth(stand(3, 5.3, -28), 1.5, 1.05, 'Open'),
    // Its boards are higher than what fills it, so the gems lie inside.
    chest('box', [0, 0.19, 0], [1.2, 0.38, 0.74], VELVET, { id: 'chest' }),
    ...both(x => chest('box', [x * 0.62, 0.26, 0], [0.06, 0.52, 0.84], OAK)),
    ...both(z => chest('box', [0, 0.26, z * 0.39], [1.18, 0.52, 0.06], OAK)),
    ...both(x => both(z => chest('box', [x * 0.42, 0.26, z * 0.425], [0.09, 0.52, 0.05], IRON))),
    ...['#ff3b5c', '#3bd16f', '#3f9bff', '#c060ff', '#ffb52e'].map((color, i) => {
      const at = [[-0.34, -0.12, 0.1, 0.32, -0.02][i], 0.44, [0.1, -0.08, 0.12, -0.05, -0.22][i]]
      return chest('box', at, [0.13, 0.13, 0.13], [color, 'glow'], { id: `gem${i + 1}`, tilt: [45, i * 40, 35] })
    }),
    chest('cylinder', [0, 0.52, 0], [0.84, 1.3, 0.84], LID, { id: 'lid', tilt: across }),
    chest('cylinder', [-0.42, 0.52, 0], [0.88, 0.09, 0.88], IRON, { id: 'lid1', tilt: across }),
    chest('cylinder', [0.42, 0.52, 0], [0.88, 0.09, 0.88], IRON, { id: 'lid2', tilt: across }),
    chest('box', [0, 0.5, 0.44], [0.18, 0.2, 0.06], GOLD, { id: 'lid3' }),

    // Under this door are steps that get lost in the dark. Its lock is as golden as the key.
    frame('ramp', [0, 0.29, 0], [2.2, 0.56, 2.2], STONES[1]),
    frame('sign', [0, 0.82, -1], [1.2, 0.34, 0.06], PAPER, { text: 'Open' }),
    hatch('box', [0, 0.02, 0], [1.6, 0.05, 1.6], ['#0b0b0f']),
    ...['#8d867a', '#575249', '#2e2b27'].map((color, i) =>
      hatch('box', [0, 0.035, 0.62 - i * 0.36], [1.5 - i * 0.18, 0.05, 0.26 - i * 0.05], [color, 'stone']),
    ),
    ...both(x => hatch('box', [x * 0.88, 0.06, 0], [0.18, 0.12, 1.94], STONES[2])),
    ...both(z => hatch('box', [0, 0.06, z * 0.88], [1.58, 0.12, 0.18], STONES[2])),
    ...[-0.195, 0.195, -0.585, 0.585].map((x, i) =>
      hatch('box', [x, 0.1, 0], [0.38, 0.07, 1.56], PLANKS[i % 3], { id: `door${i || ''}` }),
    ),
    hatch('box', [0, 0.13, -0.52], [1.54, 0.05, 0.1], IRON, { id: 'door4' }),
    hatch('box', [0, 0.13, 0.52], [1.54, 0.05, 0.1], IRON, { id: 'door5' }),
    hatch('box', [0, 0.17, 0.52], [0.24, 0.07, 0.2], GOLD, { id: 'door6' }),
    hatch('box', [0, 0.16, 0.38], [0.16, 0.05, 0.1], IRON, { id: 'door7' }),

    // The keg that people then have in their arms: arms/models.ts has the same measures. It can still be bumped into when
    // it is hidden, so what it stands on is wider.
    stump('cylinder', [0, 0.19, 0], [0.58, 0.38, 0.58], POST),
    stump('cylinder', [0, 0.375, 0], [0.5, 0.05, 0.5], PLANKS[2]),
    stump('sign', [0, 0.2, 0.3], [0.56, 0.24, 0.05], PAPER, { text: 'Carry' }),
    keg('cylinder', [0, 0, 0], [0.26, 0.5, 0.26], ['#8a5426', 'wood'], { id: 'barrel' }),
    keg('cylinder', [0, 0.12, 0], [0.36, 0.05, 0.36], IRON, { id: 'barrel1' }),
    keg('cylinder', [0, -0.12, 0], [0.36, 0.05, 0.36], IRON, { id: 'barrel2' }),
    // Twelve staves, each of two boards that lean towards the middle of the keg at its ends.
    ...many(24, i => {
      const [turn, up] = [i * 30, i < 12 ? 1 : -1]
      const angle = (turn * Math.PI) / 180
      const at = [Math.sin(angle) * 0.137, up * 0.12, Math.cos(angle) * 0.137]
      return keg('box', at, [0.09, 0.24, 0.05], KEG[i % 3], { id: `barrel${i + 3}`, tilt: [up * -7, turn, 0] })
    }),
  ]
}

/** What people can hide behind: a low wall, one with a window, and a hut in which there is only room to crouch. */
function cover() {
  const [bricks, hut] = [stand(-15.8, 6.2), stand(-20.3, 4.6)]
  return [
    ...boards(-19, 21, 1.3, 2, { turn: 14, id: 'targethut', far: false }),
    ...rows(stand(-11.4, 6.2), 2, 2, [1.4, 0.55, 0.45], STONES),
    ...[
      [0, 0.55, 3.2, 1.1],
      [0, 2.4, 3.2, 0.4],
      [-1.15, 1.65, 0.9, 1.1],
      [1.15, 1.65, 0.9, 1.1],
    ].map(([x, y, wide, high]) => bricks('box', [x, y, 0], [wide, high, 0.3], ['#ffffff', 'brick'])),
    ...both(side => bricks('box', [0, 1.65 + side * 0.525, 0], [1.4, 0.08, 0.4], POST)),
    ...both(side => bricks('box', [side * 0.68, 1.65, 0], [0.08, 1.1, 0.4], POST)),
    // The roof is 1.37 m above the ground. People are 1.7 m tall, and 1 m when they crouch.
    hut('box', [0, 1.43, 0], [2.9, 0.12, 3.4], PLANKS[0]),
    hut('box', [0, 0.27, -1.46], [2.42, 0.5, 0.08], PLANKS[1]),
    ...both(side => many(3, i => hut('box', [side * 1.25, 0.24 + i * 0.45, 0], [0.08, 0.42, 3], PLANKS[i]))),
    ...both(x => both(z => hut('box', [x * 1.25, 0.7, z * 1.45], [0.16, 1.4, 0.16], POST))),
    hut('sign', [0, 1.68, 1.66], [1.5, 0.38, 0.06], PAPER, { text: 'Crouch' }),
  ]
}

const realms = {
  city: {
    name: 'Midtown',
    author: 'PeerRealms',
    description: 'A whole city with traffic. Take a car',
    sky: { time: 15.8, fog: 0.26, weather: 'changing' },
    terrain: { biome: 'city', height: 0, seed: 21 },
    city: { blocks: 7, cars: 96, people: 320, height: 95 },
    spawn: [0, 1.2, 24],
    rules: { build: 'own', max_players: 32 },
    objects: [
      { kind: 'cylinder', pos: [0, 0.35, 0], size: [11, 0.5, 11], color: '#b9b2a2', material: 'stone' },
      { kind: 'cylinder', pos: [0, 2.4, 0], size: [1.2, 3.8, 1.2], color: '#d8d2c4', material: 'stone' },
      { kind: 'sphere', pos: [0, 5.2, 0], size: [2, 2, 2], color: '#ffcf70', material: 'glow' },
      ...[
        [-16, -10, 60, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'],
        [16, -10, -60, 'Stunt Yard', 'realm:stunts', '#ff5a3c'],
        [-17, 8, 100, 'Rain Street', 'realm:downtown', '#8fa3c0'],
        [17, 8, -100, 'Neon District', 'realm:neon', '#c04dff'],
      ].map(([x, z, ...rest]) => ({ ...gate(x, z, ...rest), pos: [x, 0.15, z] })),
      { kind: 'car', pos: [-3.5, 0.15, 27], rot: [0, 180, 0], color: '#b3121d' },
      { kind: 'car', pos: [3.5, 0.15, 27], rot: [0, 180, 0], color: '#0f4c9c' },
      ...[-1, 1].flatMap(k =>
        [-1, 1].map(j => scan('modular_street_seating', k * 9, j * 9, k * j * 45, [4.34, 0.95, 0.77], 0.15)),
      ),
      ...[
        [0, 1.4, 12],
        [-22, 1.4, 0],
        [22, 1.4, 0],
        [0, 1.4, -24],
      ].map(pos => ({ kind: 'orb', pos })),
    ],
  },
  stunts: {
    name: 'Stunt Yard',
    author: 'PeerRealms',
    description: 'Fast cars, ramps and things to knock over',
    sky: { time: 16.2, fog: 0.22, weather: 'clear' },
    terrain: { biome: 'city', size: 360, height: 10, seed: 12, flat: 100, water: -100 },
    spawn: [0, 1, 40],
    rules: { build: 'own', max_players: 32 },
    objects: [
      gate(-9, 44, 60, 'Rain Street', 'realm:downtown', '#8fa3c0'),
      gate(9, 44, -60, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'),
      ...[-9, -5.4, -1.8, 1.8, 5.4, 9].map((x, i) =>
        car(x, 30, 0, ['#b3121d', '#0f4c9c', '#d8dade', '#15181d', '#d99a0b', '#0d6b4f'][i]),
      ),
      // Two jumps facing each other, a crate wall, a long table top.
      up(0, -6, 0),
      up(0, -36, 180),
      ...wall(0, -62),
      ...wall(-31, -26),
      ...wall(31, -4),
      up(-45, 20, 0, [8, 3, 13]),
      box([-45, 1.5, 0], [8, 3, 27], '#d5d2cc', 'concrete'),
      up(-45, -20, 180, [8, 3, 13]),
      up(45, -10, 0, [7, 2.4, 9]),
      up(45, -44, 180, [7, 2.4, 9]),
      ...[-1, 1].flatMap(s =>
        [0, 1, 2, 3, 4, 5].map(i => scan('concrete_road_barrier_02', s * 22, 24 - i * 9, 90, [1.57, 1.11, 0.44])),
      ),
      ...[
        [-30, 60],
        [30, 60],
        [-70, 0],
        [70, 0],
        [-60, -70],
        [60, -70],
        [0, -85],
        [-22, 5],
        [22, 5],
      ].map(([x, z]) => lamp(x, z)),
      ...[
        [0, 4.6, -21],
        [45, 5.2, -27],
        [-45, 4.2, 0],
        [0, 1.2, -75],
        [-70, 1.2, -40],
        [70, 1.2, -40],
      ].map(pos => ({ kind: 'orb', pos })),
      { kind: 'ball', pos: [-14, 2, -48], size: [3, 3, 3], color: '#e8e2d2' },
      { kind: 'ball', pos: [14, 2, -48], size: [3, 3, 3], color: '#e0793a' },
      ...ring(70, 112, 170, tree),
    ],
  },
  downtown: {
    name: 'Rain Street',
    author: 'PeerRealms',
    description: 'A city block after the rain, built from photo scans',
    sky: { time: 19.6, fog: 0.5, weather: 'rain' },
    terrain: { biome: 'city', size: 200, height: 0, seed: 3, flat: 90, water: -100 },
    spawn: [0, 1, 22],
    rules: { build: 'own', max_players: 32 },
    objects: [
      car(1.5, 15, 0, '#b3121d'),
      car(-1.5, -24, 180, '#d8dade'),
      ...[-1, 1].map(k => box([k * 6.9, 0.06, -4], [3.4, 0.18, 84], '#c9c9c9', 'pavement')),
      ...[-1, 1].map(k => box([k * 5.15, 0.06, -4], [0.22, 0.24, 84], '#d5d2cc', 'concrete')),
      ...[...Array(11)].map((_, i) => box([0, -0.015, 28 - i * 6.4], [0.16, 0.06, 2.6], '#d8d2bc', 'plaster')),
      ...block(-1, 27, 14, 4, 11),
      ...block(-1, 12, 15, 6, 13),
      ...block(-1, -5, 18, 5, 10),
      ...block(-1, -22, 15, 8, 12),
      ...block(-1, -38, 16, 5, 15),
      ...block(1, 25, 17, 6, 14),
      ...block(1, 8, 16, 4, 16),
      ...block(1, -8, 15, 7, 17),
      ...block(1, -26, 20, 5, 18),
      ...block(1, -42, 12, 9, 19),
      box([0, 11, -52], [40, 22, 10], '#a89a90', 'brick'),
      ...[...Array(18)].map((_, i) =>
        box(
          [r2(-15 + (i % 9) * 3.7), 8 + Math.floor(i / 9) * 6, -46.9],
          [1.5, 2.2, 0.2],
          i % 4 ? '#10151c' : '#ffc27a',
          i % 4 ? 'metal' : 'glow',
        ),
      ),
      ...[20, 6, -8, -22, -36].flatMap((z, i) =>
        [-1, 1]
          .filter(k => (i + (k > 0 ? 1 : 0)) % 2 === 0 || i === 1)
          .map(k => ({
            kind: 'lamp',
            url: 'models/street_lamp_01.glb',
            pos: [k * 5.7, 0.15, z],
            rot: [0, k < 0 ? 90 : -90, 0],
            size: [0.9, 5.4, 0.5],
            color: '#ffc58a',
          })),
      ),
      scan('covered_car', -4, 13, 2, [1.79, 1.41, 4.38]),
      scan('covered_car', 4, -1, 181, [1.79, 1.41, 4.38]),
      scan('covered_car', -4.05, -16, -1, [1.79, 1.41, 4.38]),
      ...[-2.6, -0.9, 0.8, 2.5].map((x, i) =>
        scan('concrete_road_barrier_02', x, -33 + (i % 2) * 0.4, i * 4 - 5, [1.57, 1.11, 0.44]),
      ),
      scan('fire_hydrant', 5.9, 14, -90, [0.87, 0.8, 0.32], 0.15),
      scan('metal_trash_can', -7.6, 5.4, 90, [1.85, 0.91, 0.56], 0.15),
      scan('metal_trash_can', 7.6, -15.6, -90, [1.85, 0.91, 0.56], 0.15),
      scan('utility_box_02', 7.9, 17.6, -90, [0.92, 1.12, 0.43], 0.15),
      scan('utility_box_02', -8, -13, 90, [0.92, 1.12, 0.43], 0.15),
      scan('modular_street_seating', 7.3, 3, -90, [4.34, 0.95, 0.77], 0.15),
      scan('modular_street_seating', -7.2, 19, 90, [4.34, 0.95, 0.77], 0.15),
      scan('modular_fire_escape', -8, 12, 90, [0, 9.76, 0], 4.4),
      scan('modular_fire_escape', 8, -8, -90, [0, 9.76, 0], 4.4),
      scan('water_manhole_cover', 1.6, 16, 20, [0, 0, 0], -0.05),
      scan('water_manhole_cover', -1.8, -6, 70, [0, 0, 0], -0.05),
      ...[
        [-6.4, 8.6],
        [-6.7, 9.2],
        [6.6, -12],
      ].map(([x, z], i) => scan('old_tyre', x, z, i * 50, [0, 0.6, 0], 0.15)),
      ...[
        [6.8, -3.4],
        [7.4, -3.9],
        [-7.6, -2],
      ].map(([x, z], i) => scan('wooden_crate_01', x, z, i * 31, [0, 0.7, 0], 0.15)),
      scan('barrel_03', -7.7, -3.6, 0, [0.6, 0.9, 0.6], 0.15),
      scan('barrel_03', -7, -4.1, 40, [0.6, 0.9, 0.6], 0.15),
      ...[
        [2, 1.1, 8],
        [-2, 1.1, -10],
        [0, 1.1, -26],
      ].map(pos => ({ kind: 'orb', pos })),
      gate(0, 34, 0, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'),
      box([0, 3, 38], [22, 6, 1], '#b9b4ad', 'concrete'),
    ],
  },
  meadow: {
    name: 'Meadow Crossroads',
    author: 'PeerRealms',
    description: 'Six PeerGates, a village and a playground',
    sky: { time: 15.4, fog: 0.2, weather: 'changing' },
    terrain: { biome: 'meadow', size: 260, height: 16, seed: 42, flat: 34, water: -100 },
    spawn: [0, 1, 6],
    rules: { build: 'own', max_players: 32 },
    objects: [
      car(12, 14, 40),
      gate(17, 0, -90, 'Stunt Yard', 'realm:stunts', '#ff5a3c'),
      { kind: 'cylinder', pos: [0, 0.1, 0], size: [15, 0.2, 15], color: '#b9b2a2', material: 'stone' },
      { kind: 'cylinder', pos: [0, 0.45, 0], size: [4, 0.6, 4], color: '#cfc8b8', material: 'stone' },
      { kind: 'cylinder', pos: [0, 2.6, 0], size: [0.9, 4, 0.9], color: '#d8d2c4', material: 'stone' },
      { kind: 'sphere', pos: [0, 5.2, 0], size: [1.5, 1.5, 1.5], color: '#ffcf70', material: 'glow' },
      gate(-13, -9, 55, 'Tidepool Island', 'realm:island', '#22b8d6'),
      gate(-5, -15, 18, 'Neon District', 'realm:neon', '#c04dff'),
      gate(5, -15, -18, 'Amber Dunes', 'realm:desert', '#ff9a3c'),
      gate(13, -9, -55, 'Frostfall', 'realm:snow', '#8fd0ff'),
      gate(-17, 0, 90, 'Midtown', 'realm:city', '#8fa3c0'),
      lamp(-9, -13.5),
      lamp(0, -17),
      lamp(9, -13.5),
      lamp(-9, 6),
      lamp(9, 6),
      ...house(-21, 8, 70, '#e9dfcb', '#a4513a'),
      ...house(-19, 21, 130, '#d7e0dc', '#4d6b78'),
      ...house(-6, 26, 180, '#ead2b8', '#7a5a3a'),
      // Playground
      ...[
        [17, 6],
        [18.1, 6],
        [19.2, 6],
        [17.55, 6],
        [18.65, 6],
        [18.1, 6],
      ].map(([x, z], i) => ({ kind: 'crate', pos: [x, i < 3 ? 0.5 : i < 5 ? 1.5 : 2.5, z] })),
      { kind: 'ball', pos: [14, 1, 11], size: [1.4, 1.4, 1.4] },
      { kind: 'ball', pos: [21, 1, 13], size: [1, 1, 1], color: '#5aa9ff' },
      { kind: 'bounce', pos: [14, 0.15, 18], size: [2.6, 0.3, 2.6] },
      box([20, 6, 22], [6, 0.5, 6], '#c9a26b', 'wood'),
      ...[
        [17.4, 19.4],
        [22.6, 19.4],
        [17.4, 24.6],
        [22.6, 24.6],
      ].map(([x, z]) => ({
        kind: 'cylinder',
        pos: [x, 2.9, z],
        size: [0.4, 5.8, 0.4],
        color: '#8a6a4a',
        material: 'wood',
      })),
      { kind: 'ramp', pos: [24, 1, 12], size: [3, 2, 5] },
      ...[
        [20, 7.4, 22],
        [14, 6, 18],
        [24, 3, 10.5],
        [0, 7, 0],
        [-13, 1.2, 14],
        [12, 1.2, -2],
        [-12, 1.2, 0],
      ].map(pos => ({ kind: 'orb', pos })),
      { kind: 'sign', pos: [0, 1.6, 12], text: 'Build something here', rot: [0, 180, 0] },
      ...ring(120, 40, 122, tree),
      ...ring(36, 38, 120, rock),
    ],
  },
  island: {
    name: 'Tidepool Island',
    author: 'PeerRealms',
    description: 'Swim, climb and collect',
    sky: { time: 11, fog: 0.12 },
    terrain: { biome: 'island', size: 240, height: 11, seed: 9, flat: 16, water: 0 },
    spawn: [0, 3, 4],
    rules: { build: 'own', max_players: 32 },
    objects: [
      { ...gate(0, -10, 0, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'), pos: [0, null, -10] },
      { ...gate(9, -8, -35, 'Neon District', 'realm:neon', '#c04dff'), pos: [9, null, -8] },
      ...ring(60, 20, 62, tree),
      ...ring(26, 40, 84, rock),
      box([0, 0.35, 78], [4, 0.3, 26], '#a9805a', 'wood'),
      box([0, 0.35, 93], [10, 0.3, 8], '#a9805a', 'wood'),
      ...ring(10, 18, 70, (x, z) => ({ kind: 'orb', pos: [x, null, z], lift: 1.2 })),
      { kind: 'ball', pos: [5, 4, 8], size: [1.3, 1.3, 1.3], color: '#ffef5e' },
    ],
  },
  neon: {
    name: 'Neon District',
    author: 'PeerRealms',
    description: 'Rooftops after dark',
    sky: { time: 23, fog: 0.45 },
    terrain: { biome: 'neon', size: 220, height: 7, seed: 77, flat: 46, water: -100 },
    spawn: [0, 1, 12],
    rules: { build: 'own', max_players: 32 },
    objects: [
      car(4, 6, 0, '#15181d'),
      gate(0, -4, 0, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'),
      ...[-1, 1].flatMap(side =>
        [0, 1, 2, 3].flatMap(i => {
          const x = side * (16 + (i % 2) * 3),
            z = 22 - i * 16,
            h = [7, 12, 9, 15][(i + (side > 0 ? 1 : 0)) % 4]
          const c = ['#ff3fd0', '#35d6ff', '#9a5cff', '#ffb03a'][(i + (side > 0 ? 2 : 0)) % 4]
          return [
            box([x, h / 2, z], [9, h, 10], '#4a4470', 'stone'),
            box([x - side * 4.6, h - 0.4, z], [0.2, 0.25, 10], c, 'glow'),
            box([x - side * 4.6, 3.2, z], [0.2, 0.18, 8], c, 'glow'),
            ...[-3, 0, 3].map(d => box([x - side * 4.55, h * 0.55, z + d], [0.12, h * 0.5, 0.9], c, 'glow')),
          ]
        }),
      ),
      ...[
        [-10.5, 0.15, 14],
        [10.5, 0.15, -2],
        [-9.5, 0.15, -18],
      ].map(pos => ({ kind: 'bounce', pos, color: '#35ffd0' })),
      ...[
        [-16, 8.4, 22],
        [19, 9.4, 6],
        [-19, 13.4, 6],
        [16, 8.4, -10],
        [-16, 10.4, -10],
        [0, 1.2, -20],
      ].map(pos => ({ kind: 'orb', pos })),
      { kind: 'ramp', pos: [-7, 1.5, -26], size: [4, 3, 7], color: '#40386a', material: 'metal' },
      ...[-22, -8, 6, 20].flatMap(z => [lamp(-6, z, '#ff7be0'), lamp(6, z, '#6fe0ff')]),
      ...ring(40, 60, 104, tree),
    ],
  },
  desert: {
    name: 'Amber Dunes',
    author: 'PeerRealms',
    description: 'Old stones, long shadows',
    sky: { time: 16.6, fog: 0.3 },
    terrain: { biome: 'desert', size: 320, height: 15, seed: 5, flat: 26, water: -100 },
    spawn: [0, 1, 10],
    rules: { build: 'own', max_players: 32 },
    objects: [
      car(6, 8, 0, '#d99a0b'),
      car(-6, 8, 0),
      gate(0, -8, 0, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'),
      gate(12, -4, -50, 'Frostfall', 'realm:snow', '#8fd0ff'),
      ...[...Array(12)].flatMap((_, i) => {
        const a = (i / 12) * Math.PI * 2,
          x = r2(Math.cos(a) * 19),
          z = r2(Math.sin(a) * 19),
          h = [5, 5, 3.2, 5, 1.6, 5][i % 6]
        return [
          { kind: 'cylinder', pos: [x, h / 2, z], size: [1.3, h, 1.3], color: '#d9b88a', material: 'stone' },
          box([x, 0.2, z], [2, 0.4, 2], '#c9a674', 'stone'),
        ]
      }),
      ...[...Array(6)].map((_, i) =>
        box([-34, i * 1.2 + 0.6, 0], [22 - i * 3.6, 1.2, 22 - i * 3.6], '#d6b07c', 'stone'),
      ),
      { kind: 'orb', pos: [-34, 8.6, 0] },
      { kind: 'orb', pos: [19, 6, 0] },
      { kind: 'orb', pos: [0, 1.2, 18] },
      { kind: 'bounce', pos: [-21, 0.15, 3] },
      ...ring(55, 34, 150, tree),
      ...ring(40, 32, 150, rock),
    ],
  },
  snow: {
    name: 'Frostfall',
    author: 'PeerRealms',
    description: 'Quiet pines and sharp hills',
    sky: { time: 10, fog: 0.3, weather: 'snow' },
    terrain: { biome: 'snow', size: 280, height: 24, seed: 31, flat: 20, water: -100 },
    spawn: [0, 1, 8],
    rules: { build: 'own', max_players: 32 },
    objects: [
      car(6, 10, 30, '#0f4c9c'),
      gate(0, -9, 0, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'),
      gate(-11, -5, 50, 'Tidepool Island', 'realm:island', '#22b8d6'),
      ...house(12, 6, -70, '#8a6547', '#e8eef6'),
      ...[
        [4, 0.5, 2],
        [5.1, 0.5, 2],
        [4.5, 1.5, 2],
      ].map(pos => ({ kind: 'crate', pos })),
      ...ring(170, 24, 134, tree),
      ...ring(40, 26, 134, rock),
      ...ring(9, 14, 60, (x, z) => ({ kind: 'orb', pos: [x, null, z], lift: 1.2 })),
    ],
  },
  // Last, because the scattered trees of all Realms come from one row of random numbers.
  range: {
    name: 'Practice Range',
    author: 'PeerRealms',
    description: 'Try a pistol, a rifle and a bow on targets. Nobody gets hurt',
    sky: { time: 9, fog: 0.12, weather: 'clear' },
    terrain: { biome: 'meadow', size: 240, height: 18, seed: 27, flat: 64, water: -100 },
    spawn: [0, 1, LINE],
    rules: { build: 'own', max_players: 32, weapons: 'practice' },
    objects: [
      // Where people stand, and sand around it, at the hut and for the car.
      box([0, 0.02, LINE + 3.6], [11, 0.1, 10.6], '#ece6dc', 'pavement'),
      box([0, 0.07, LINE - 1.75], [11, 0.08, 0.18], YELLOW),
      stand(0, 4.5)('cylinder', [0, 0, 0], [28, 0.06, 28], SAND),
      stand(-16.5, 4)('cylinder', [0, 0, 0], [15, 0.05, 15], SAND),
      stand(17.5, -4)('cylinder', [0, 0, 0], [12, 0.05, 12], SAND),
      // No tall grass grows above a hill in the ground, even one that just reaches up to it.
      { kind: 'sphere', pos: [0, -50, LINE - 52], size: [50, 100, 112], color: GRASS[0], material: GRASS[1] },
      ...targets(),
      ...skittles(),
      ...toTake(),
      ...toOpen(),
      ...cover(),
      // Behind the line: a car with a track to drive away on, and the way out.
      { ...car(17.5, LINE + 4, -112, '#2f6fbd'), text: 'sedan' },
      stand(35, -11, -22)('box', [0, 0, 0], [36, 0.05, 4.4], SAND),
      gate(-10, LINE + 6, 120, 'Meadow Crossroads', 'realm:meadow', '#7fd05c'),
      // Trees on both sides, and a wood all around. Many trees near each other are slow. So those beside the lane stand
      // nearer and farther by turns, and in the wood each turns by the golden angle from the one before, as the seeds of
      // a sunflower do.
      ...both(side =>
        many(15, i => tree(r2(side * (range(26, 30) + (i % 2) * 9)), r2(LINE - 14 - i * 5.8 - range(0, 3)))),
      ),
      ...many(80, i => {
        const [angle, far] = [i * 2.4, Math.sqrt(74 ** 2 + ((110 ** 2 - 74 ** 2) * (i + 0.5)) / 80)]
        return tree(r2(Math.cos(angle) * far + range(-3, 3)), r2(Math.sin(angle) * far + range(-3, 3)))
      }),
    ],
  },
}

// Heights come from the Rust core itself, so things really stand on the ground.
initSync({ module: readFileSync(join(import.meta.dirname, '../web/core/peerrealms_core_bg.wasm')) })
for (const [id, w] of Object.entries(realms)) {
  const ground = new Client(JSON.stringify({ terrain: w.terrain, city: w.city }))
  w.objects = w.objects.flatMap(o => {
    const { lift = 0, ...rest } = o
    if (rest.pos[1] === null) {
      const y = ground.height_at(rest.pos[0], rest.pos[2])
      if (w.terrain.biome === 'island' && rest.kind === 'tree' && y < 1.6) return []
      const foot = rest.kind === 'rock' ? rest.size[1] * 0.3 : 0
      const sink = rest.kind === 'tree' ? -0.15 : 0
      rest.pos = [rest.pos[0], r2(Math.max(y, lift ? w.terrain.water : -999) + foot + lift + sink), rest.pos[2]]
    }
    return [rest]
  })
  writeFileSync(join(out, `${id}.json`), realmText({ peerrealms: 1, ...w }))
  console.log(id, w.objects.length, 'objects')
}
