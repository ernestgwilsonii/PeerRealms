/**
 * Regenerates the example realms: node tools/make-realms.mjs [folder]
 * Realms are plain JSON; this is just a pencil.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { realmsDir, realmText } from '../cli/lib/realm-files.mjs'
import { Client, initSync } from '../web/core/peerrealms_core.js'

const out = process.argv[2] ?? realmsDir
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
      { kind: 'car', pos: [-4, 0.15, 27], rot: [0, 180, 0], color: '#b3121d' },
      { kind: 'car', pos: [4, 0.15, 27], rot: [0, 180, 0], color: '#0f4c9c' },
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
      { kind: 'sign', pos: [0, 1.6, 12], text: 'Press B to build', rot: [0, 180, 0] },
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
