// @vitest-environment happy-dom
/** What leaves a weapon: where it is in each picture, what it leaves behind, and that the game does not stutter. */
import { cameraPosition, instanceIndex, positionLocal } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { describe, expect, test, vi } from 'vitest'
import { Effects, type Flight } from '../../../../web/src/game/arms/effects.ts'
import { ARROW, arrow, material } from '../../../../web/src/game/arms/models.ts'
import { cameraAt } from '../setup.ts'

type Spot = THREE.Vector3Tuple
const at = (...spot: Spot) => new THREE.Vector3(...spot)
const FRAME = 1 / 60
const MARKS = 60
const HEIGHT = 716
/** From the middle of a room to a wall 14 m further north. */
const muzzle = at(0, 1.5, 0)
const wall = at(1, 2, -14)
const far = muzzle.distanceTo(wall)
const toWall: Omit<Flight, 'what'> = { from: muzzle, to: wall, normal: at(0, 0, 1) }

const steps: Record<string, (a: number, b: number, c: number) => number> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '>=': (a, b) => Number(a >= b),
  max: Math.max,
  floor: Math.floor,
  fract: a => a - Math.floor(a),
  clamp: (a, least, most) => Math.min(Math.max(a, least), most),
  mix: (a, b, k) => a * (1 - k) + b * k,
  smoothstep: (from, to, a) => THREE.MathUtils.smoothstep(a, from, to),
  oneMinus: a => 1 - a,
}
/** What a shader makes of these numbers. Knows only the steps that a mark needs, and all noise is 0. */
function solve(node: any, known: Map<unknown, number[]>): number[] {
  const value = known.get(node) ?? known.get(node.type === 'AttributeNode' && node.getAttributeName())
  if (value) return value
  if (node.isTextureNode) return [0]
  if (node.type === 'ConvertNode') return solve(node.node, known)
  if (node.value !== undefined) return node.value.toArray?.() ?? [node.value]
  if (node.type === 'SplitNode') {
    const all = solve(node.node, known)
    return [...node.components].map(one => all['xyzw'.indexOf(one)])
  }
  const parts = [node.aNode, node.bNode, node.cNode].filter(Boolean).map(part => solve(part, known))
  const step = node.op ?? node.method
  if (step === 'length') return [Math.hypot(...parts[0])]
  if (step === 'distance') return [Math.hypot(...parts[0].map((a, i) => a - parts[1][i]))]
  return parts[0].map((_, i) => steps[step](...(parts.map(part => part[i] ?? part[0]) as [number, number, number])))
}

/** Effects that somebody watches. Unless told otherwise they stand beside the way of the shots. */
function stage(camera = cameraAt(12, 1.7, -7, Math.PI / 2)) {
  const effects = new Effects()
  const meshes = effects.group.children as THREE.InstancedMesh[]
  const [fires, dust, marks, arrows] = meshes
  const matrices = (mesh: THREE.InstancedMesh) =>
    Array.from({ length: mesh.count }, (_, i) => new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, i * 16))
  const how = (i: number, of = fires) => new THREE.Vector4().fromBufferAttribute(of.geometry.attributes.how as never, i)
  const look = marks.material as THREE.MeshStandardNodeMaterial
  /** Each mark is there twice. These are the whole ones that are still there. */
  const stamps = () =>
    matrices(marks)
      .slice(0, MARKS)
      .map((m, i) => ({ m, i }))
      .filter(({ m }) => m.determinant())
  /** Where a mark is seen, how wide it is there, and how wide it really is. */
  function spot(i: number) {
    const m = matrices(marks)[i]
    const [one, two] = [at(-0.5, -0.5, 0), at(0.5, 0.5, 0)].map(corner => {
      const known = new Map<unknown, number[]>([
        [positionLocal, corner.applyMatrix4(m).toArray()],
        [cameraPosition, camera.position.toArray()],
        ['how', how(i, marks).toArray()],
      ])
      return at(...(solve(look.positionNode, known) as Spot))
    })
    const real = at(0, 0, 0).setFromMatrixColumn(m, 0).length()
    return { middle: one.clone().add(two).multiplyScalar(0.5), wide: one.distanceTo(two) / Math.SQRT2, real }
  }
  return {
    effects,
    meshes,
    fires,
    dust,
    marks,
    arrows,
    matrices,
    /** The next picture, or so many. */
    pass(times = 1, dt = FRAME) {
      for (let i = 0; i < times; i++) effects.update(dt, camera, HEIGHT)
    },
    /** From where to where each bullet glows, and how wide it is at both ends. */
    streaks: () =>
      matrices(fires)
        .map((m, i) => ({ m, how: how(i) }))
        .filter(({ how }) => how.z >= 1 && how.w > 0)
        .map(({ m, how }) => ({
          tail: at(0, 0, 0).applyMatrix4(m),
          head: at(0, 1, 0).applyMatrix4(m),
          wide: [how.x, how.y].map(share => share * at(0, 0, 0).setFromMatrixColumn(m, 0).length()),
        })),
    flashes: () => matrices(fires).filter((_, i) => how(i).z === 0),
    /** Where each arrow has its nock and its point. */
    flying: () => matrices(arrows).map(m => [at(0, 0, 0).applyMatrix4(m), at(0, 0, ARROW).applyMatrix4(m)]),
    spot,
    spots: () => stamps().map(({ i }) => spot(i)),
    /** The colour of a mark at this place, from its middle, 0, to its side, 1, and how much of it you see. */
    paint(copy: number, x: number) {
      const known = new Map<unknown, number[]>([
        ['uv', [0.5 + x / 2, 0.5]],
        ['how', how(copy, marks).toArray()],
        [instanceIndex, [copy]],
      ])
      const [[red], [seen]] = [look.colorNode, look.opacityNode].map(node => solve(node, known))
      return { red, seen }
    },
    stamps,
    counts: () => ({ fires: fires.count, dust: dust.count, marks: stamps().length, arrows: arrows.count }),
    numbers: () => [
      ...meshes.flatMap(mesh => matrices(mesh).flatMap(m => m.elements)),
      ...[fires, dust, marks].flatMap(mesh => matrices(mesh).flatMap((_, i) => how(i, mesh).toArray())),
    ],
  }
}
type Stage = ReturnType<typeof stage>

const places = ({ stamps }: Stage) => stamps().map(({ m }) => at(0, 0, 0).setFromMatrixPosition(m))
/** Whether something of this shot is still there. */
const near = (all: THREE.Vector3[], spot: THREE.Vector3) => all.some(one => one.distanceTo(spot) < 0.1)

describe.each(['pistol', 'rifle'] as const)('the bullet of a %s', what => {
  test('flies from the muzzle to its end, fast but not at once, and never past it', () => {
    const s = stage()
    s.effects.fire({ what, ...toWall })
    s.pass()
    expect(s.streaks()[0].tail.distanceTo(muzzle)).toBeCloseTo(0)
    const first = s.streaks()[0].head.distanceTo(muzzle)
    expect(first / FRAME).toBeGreaterThan(110)
    expect(first / FRAME).toBeLessThan(150)
    let [from, to, pictures] = [0, first, 1]
    for (s.pass(); s.streaks().length; s.pass()) {
      const [{ tail, head }] = s.streaks()
      const [a, b] = [tail, head].map(end => end.distanceTo(muzzle))
      // Neither beside the way nor past its end.
      for (const end of [tail, head]) expect(end.distanceTo(muzzle) + end.distanceTo(wall)).toBeCloseTo(far)
      expect(a).toBeGreaterThan(from - 1e-4)
      expect(b).toBeGreaterThan(to - 1e-4)
      ;[from, to] = [a, b]
      pictures++
    }
    expect(to).toBeCloseTo(far)
    expect(pictures).toBeGreaterThan(5)
    expect(pictures).toBeLessThan(15)
  })

  test('is seen three times also at point blank and after a long picture, and so is the flash', () => {
    for (const [end, dt] of [
      [at(0, 1.5, -0.4), FRAME],
      [wall, 0.25],
    ] as const) {
      const s = stage()
      s.effects.fire({ what, from: muzzle, to: end, normal: at(0, 0, 1) })
      const seen = [0, 0]
      for (let i = 0; i < 60; i++) {
        s.pass(1, dt)
        seen[0] += s.streaks().length
        seen[1] += s.flashes().length
      }
      expect(seen[0]).toBe(3)
      expect(seen[1]).toBeGreaterThanOrEqual(2)
    }
  })

  test('is wide enough to be seen on a phone, however far it is, and also when it flies straight away from you', () => {
    const camera = cameraAt(0, 1.7, 0)
    const pixels = (metres: number, distance: number) =>
      ((metres / distance) * camera.projectionMatrix.elements[5] * HEIGHT) / 2
    const s = stage(camera)
    s.effects.fire({ what, from: at(0, 1.7, -1), to: at(0, 1.7, -99) })
    s.pass()
    for (; s.streaks()[0]?.head.z > -90; s.pass()) {
      const [{ tail, head, wide }] = s.streaks()
      expect(pixels(wide[0], -tail.z)).toBeGreaterThan(3)
      expect(pixels(wide[1], -head.z)).toBeGreaterThan(3)
      const [low, high] = [tail, head].map(end => end.clone().project(camera))
      expect((Math.hypot(high.x - low.x, high.y - low.y) * HEIGHT) / 2).toBeGreaterThan(3)
    }
  })

  test('leaves dust and a mark, and only the mark stays', () => {
    const s = stage()
    s.effects.fire({ what, ...toWall })
    s.pass(4)
    expect(s.counts()).toMatchObject({ dust: 0, marks: 0 })
    s.pass(8)
    expect(s.dust.count).toBeGreaterThan(3)
    expect(near(places(s), wall)).toBe(true)
    s.pass(120)
    expect(s.counts()).toEqual({ fires: 0, dust: 0, marks: 1, arrows: 0 })
  })
})

describe('an arrow', () => {
  test('points where it flies, in a slight arc', () => {
    const s = stage()
    s.effects.fire({ what: 'bow', ...toWall })
    s.pass()
    let [[, before]] = s.flying()
    let highest = 0
    for (let i = 0; i < 16; i++) {
      s.pass()
      const [[nock, point]] = s.flying()
      const way = point.clone().sub(before)
      expect(way.length() / FRAME).toBeCloseTo(45, -1)
      expect(way.angleTo(point.clone().sub(nock))).toBeLessThan(0.02)
      const line = new THREE.Line3(muzzle, wall)
      highest = Math.max(highest, point.y - line.closestPointToPoint(point, true, at(0, 0, 0)).y)
      before = point
    }
    expect(highest).toBeGreaterThan(0.05)
    expect(highest).toBeLessThan(0.5)
    expect(s.flashes()).toEqual([])
  })

  test('stays where it hits, a little way in, and trembles only for a moment', () => {
    const s = stage()
    s.effects.fire({ what: 'bow', ...toWall })
    s.pass(Math.ceil(far / 45 / FRAME))
    const [[nock, point]] = s.flying()
    expect(point.distanceTo(wall)).toBeCloseTo(0.08)
    expect(wall.z - point.z).toBeGreaterThan(0.07)
    s.pass(3)
    expect(s.flying()[0][0].distanceTo(nock)).toBeGreaterThan(0.001)
    expect(s.flying()[0][1].distanceTo(point)).toBeCloseTo(0)
    s.pass(90)
    const [calm] = s.flying()
    expect(calm[1].clone().sub(calm[0]).angleTo(point.clone().sub(nock))).toBeLessThan(0.001)
    s.pass(3600)
    expect(s.flying()).toEqual([calm])
    expect(s.counts()).toEqual({ fires: 0, dust: 0, marks: 1, arrows: 1 })
  })

  test('falls off what can move', () => {
    const s = stage()
    s.effects.fire({ what: 'bow', ...toWall, moves: true })
    s.pass(Math.ceil(far / 45 / FRAME) + 15)
    expect(s.flying()[0][1].y).toBeLessThan(wall.y)
    s.pass(60)
    expect(s.counts()).toEqual({ fires: 0, dust: 0, marks: 0, arrows: 0 })
  })
})

test.each(['pistol', 'rifle', 'bow'] as const)('the %s says once that it has hit, and when', what => {
  const s = stage()
  const land = vi.fn()
  s.effects.fire({ what, ...toWall, land })
  const pictures = Math.ceil(far / { pistol: 125, rifle: 145, bow: 45 }[what] / FRAME)
  s.pass(pictures - 1)
  expect(land).not.toHaveBeenCalled()
  s.pass()
  expect(land).toHaveBeenCalledOnce()
  s.pass(600)
  expect(land).toHaveBeenCalledOnce()
})

test('whoever hears that a shot has landed can fire the next', () => {
  const s = stage()
  const second = vi.fn()
  s.effects.fire({ what: 'rifle', ...toWall, land: () => s.effects.fire({ what: 'bow', ...toWall, land: second }) })
  s.pass(60)
  expect(second).toHaveBeenCalledOnce()
})

test('a mark lies flat on any surface, a little in front of it', () => {
  const s = stage()
  const ways: Spot[] = [
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [-1, 0, 0],
    [0.3, 0.9, -0.4],
    [-2, -5, 1],
  ]
  for (const [i, way] of ways.entries()) {
    const to = at(i, 0, 0)
    s.effects.fire({ what: 'pistol', from: to.clone().add(at(...way)), to, normal: at(...way) })
    s.pass(60)
  }
  const marks = s.stamps()
  expect(marks).toHaveLength(ways.length)
  for (const { m, i } of marks) {
    const normal = at(...ways[i]).normalize()
    const [x, y, z] = [0, 1, 2].map(n => at(0, 0, 0).setFromMatrixColumn(m, n))
    expect(z.angleTo(normal)).toBeLessThan(1e-3)
    for (const side of [x, y]) {
      expect(Math.abs(side.dot(normal))).toBeLessThan(1e-6)
      expect(side.length()).toBeGreaterThan(0.15)
      expect(side.length()).toBeLessThan(0.3)
    }
    // Its front, or nobody would see it.
    expect(x.cross(y).dot(normal)).toBeGreaterThan(0)
    const lifted = at(0, 0, 0)
      .setFromMatrixPosition(m)
      .sub(at(i, 0, 0))
    expect(lifted.dot(normal)).toBeGreaterThan(0)
    expect(lifted.length()).toBeLessThan(0.01)
  }
})

test('a mark is a dark hole with a bright rim, and all holes lie on top of all rims', () => {
  const s = stage()
  for (let i = 0; i < 70; i++) s.effects.fire({ what: 'rifle', ...toWall, to: at(i / 10, 2, -14) })
  s.pass(60)
  // The graphics card draws one after the other.
  expect(s.marks.count).toBe(2 * MARKS)
  const all = s.matrices(s.marks)
  expect(all.slice(MARKS)).toEqual(all.slice(0, MARKS))
  for (const i of [0, 30, MARKS - 1]) {
    expect(s.paint(i, 0).seen).toBe(1)
    expect(s.paint(i, 0).red).toBeLessThan(0.02)
    expect(s.paint(i, 0.6).red).toBeGreaterThan(0.8)
    expect(s.paint(i, 0.6).seen).toBeGreaterThan(0.9)
    expect(s.paint(i, 0.9).seen).toBe(0)
    const hole = i + MARKS
    expect(s.paint(hole, 0)).toEqual(s.paint(i, 0))
    expect(s.paint(hole, 0.6).seen).toBe(0)
  }
})

/** Somebody with an upright phone, so far away from the wall. */
function phone(far: number, aims = false) {
  const camera = cameraAt(wall.x, wall.y, wall.z + far)
  Object.assign(camera, { fov: 78, zoom: aims ? 1.7 : 1 }).updateProjectionMatrix()
  return { camera, pixels: (metres: number) => ((metres / far) * camera.projectionMatrix.elements[5] * HEIGHT) / 2 }
}

test('a mark can be seen on a phone from far away, and from close by it is as large as it is', () => {
  for (const [far, aims] of [
    [2, false],
    [10, false],
    [20, false],
    [35, false],
    [35, true],
    [60, true],
  ] as const) {
    const { camera, pixels } = phone(far, aims)
    const s = stage(camera)
    s.effects.fire({ what: 'rifle', ...toWall })
    s.pass(60)
    const [{ middle, wide, real }] = s.spots()
    // Nine pixels, or more if it is close enough. It is drawn a little closer to you, and smaller by as much.
    const right = Math.max(9, pixels(real)) * 0.998
    expect(pixels(wide)).toBeGreaterThan(right * 0.998)
    expect(pixels(wide)).toBeLessThan(right * 1.002)
    expect(middle.distanceTo(wall)).toBeLessThan(0.01 + far * 0.0021)
  }
})

test('a mark never becomes more than four times as large as it is', () => {
  const s = stage(phone(100).camera)
  for (const what of ['rifle', 'bow'] as const) s.effects.fire({ what, ...toWall })
  s.pass(60)
  expect(s.spots()).toHaveLength(2)
  for (const { wide, real } of s.spots()) expect(wide / real).toBeCloseTo(4 * 0.998)
})

describe('beside an edge', () => {
  /** Whether there is a wall at this place, 14 m further north. The shots land at 1, 2. */
  type Wall = (x: number, y: number) => boolean
  /** With how many times its size a mark lies on it at last: on average at least that, and never more than that. */
  const walls: [string, Wall, least: number, most: number][] = [
    ['a wall without an edge', () => true, 3.9, 4],
    ['the edge of a wall', x => x < 1.02, 3.9, 4],
    ['another edge of it', (_, y) => y > 1.85, 3.9, 4],
    ['a corner', (x, y) => x < 1.1 && y < 2.05, 3, 4],
    ['a disc', (x, y) => Math.hypot(x - 0.6, y - 1.8) < 0.55, 3, 4],
    ['a plank', (_, y) => Math.abs(y - 1.85) < 0.235, 1.75, 3],
    ['a post', x => Math.abs(x - 1) < 0.08, 0.99, 1],
    ['the tip of a post', (x, y) => Math.abs(x - 1) < 0.08 && y < 2.03, 0.99, 1],
  ]
  /** How far a hole in the middle of a card sticks out where there is no wall. */
  function over(there: Wall, { x, y }: THREE.Vector3, radius: number) {
    const ways = Array.from({ length: 32 }, (_, i) => [Math.cos((i * Math.PI) / 16), Math.sin((i * Math.PI) / 16)])
    const out = ways.map(([cos, sin]) => {
      let far = radius
      while (far > 0 && !there(x + cos * far, y + sin * far)) far -= 0.005
      return radius - far
    })
    return Math.max(...out)
  }

  test.each(walls)('of %s marks grow as far as there is room, and none hangs in the air', (_, there, least, most) => {
    const solid = vi.fn<NonNullable<Flight['solid']>>(
      ({ x, y, z }, way, far) => there(x, y) && way.z < -0.99 && z > -14 && z - far < -14,
    )
    const { camera } = phone(100)
    const s = stage(camera)
    const shots = 40
    for (let i = 0; i < shots; i++) s.effects.fire({ what: 'rifle', ...toWall, solid })
    s.pass(60)
    const asked = solid.mock.calls.length
    expect(asked).toBeLessThanOrEqual(shots * 72)
    // Each is a little different, so a few of them find less room.
    const grown = s.spots().map(({ wide, real }) => wide / real)
    expect(grown.reduce((sum, one) => sum + one) / shots).toBeGreaterThan(least)
    expect(Math.max(...grown)).toBeLessThan(most * 1.01)
    for (const far of [100, 60, 40, 30, 20, 5]) {
      camera.position.z = wall.z + far
      s.pass()
      for (const { middle, wide, real } of s.spots()) {
        // No farther than with its real size right at the edge.
        expect(over(there, middle, 0.36 * wide)).toBeLessThan(0.115)
        if (far === 5) expect([wide / real, middle.distanceTo(wall)].map(Math.round)).toEqual([1, 0])
      }
    }
    // It looks for room when a shot lands, and never again.
    expect(solid).toHaveBeenCalledTimes(asked)
  })

  test('a mark does not look for room for ever', () => {
    let asked = 0
    // Wherever it goes, half of its rim is in the air.
    const s = stage(phone(100).camera)
    s.effects.fire({ what: 'rifle', ...toWall, solid: () => asked++ % 8 < 4 })
    s.pass(60)
    expect(asked).toBeLessThanOrEqual(72)
    const [{ middle, wide, real }] = s.spots()
    expect(wide / real).toBeCloseTo(0.998)
    expect(middle.distanceTo(wall)).toBeLessThan(0.3)
  })
})

describe('when a surface vanishes', () => {
  test('its mark and its arrow go with it, and all others stay', () => {
    const s = stage()
    let there = true
    const shots = [wall, at(3, 2, -14), at(-3, 2, -14), at(-1, 1, -14)]
    for (const [i, to] of shots.entries())
      s.effects.fire({ what: i % 2 ? 'rifle' : 'bow', ...toWall, to, there: () => i > 1 || there })
    s.pass(200)
    for (const to of shots) expect(near(places(s), to)).toBe(true)
    expect(s.arrows.count).toBe(2)
    there = false
    s.pass(20)
    expect(shots.map(to => near(places(s), to))).toEqual([false, false, true, true])
    expect(Math.min(...s.flying().map(([, point]) => point.y))).toBeLessThan(wall.y)
    s.pass(60)
    expect(s.flying()).toHaveLength(1)
    expect(near([s.flying()[0][1]], shots[2])).toBe(true)
    there = true
    s.pass(60)
    expect(shots.map(to => near(places(s), to))).toEqual([false, false, true, true])
  })

  test('while something is on its way there, there is no mark, not even for one picture', () => {
    const s = stage()
    const land = vi.fn()
    for (const what of ['rifle', 'bow'] as const) s.effects.fire({ what, ...toWall, there: () => false, land })
    for (let i = 0; i < 120; i++) {
      s.pass()
      expect(s.counts().marks).toBe(0)
    }
    expect(land).toHaveBeenCalledTimes(2)
    expect(s.counts()).toEqual({ fires: 0, dust: 0, marks: 0, arrows: 0 })
  })

  test('a newer mark in the place of an old one stays', () => {
    const s = stage()
    let there = true
    s.effects.fire({ what: 'rifle', ...toWall, there: () => there })
    s.pass(30)
    for (let i = 0; i < 60; i++) s.effects.fire({ what: 'rifle', ...toWall, to: at(i / 10 - 3, 1, -14) })
    s.pass(30)
    there = false
    s.pass(60)
    expect(s.counts().marks).toBe(MARKS)
  })

  test('it finds out soon, but does not ask in every picture', () => {
    const s = stage()
    const asked = vi.fn(() => true)
    s.effects.fire({ what: 'rifle', ...toWall, there: asked })
    s.pass(20)
    asked.mockClear()
    s.pass(60)
    expect(asked.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(asked.mock.calls.length).toBeLessThanOrEqual(5)
  })
})

test('dust has the colour of what is hit', () => {
  const s = stage()
  const colour = (dust?: string) => {
    s.effects.fire({ what: 'pistol', from: at(0, 1, 0), to: at(0, 1, -1), normal: at(0, 0, 1), dust })
    s.pass(3)
    const [r, , b] = s.dust.instanceColor!.array
    s.pass(120)
    return r / b
  }
  expect(colour('#e04a3a')).toBeGreaterThan(1.3 * colour('#3a4ae0'))
  expect(colour()).toBeGreaterThan(1)
})

test('nothing stays where nothing is hit, and nothing stays on what can move', () => {
  const s = stage()
  const land = vi.fn()
  for (const what of ['pistol', 'rifle', 'bow'] as const) {
    s.effects.fire({ what, ...toWall, normal: undefined, land })
    s.effects.fire({ what, ...toWall, moves: true, land })
  }
  s.pass(300)
  expect(land).toHaveBeenCalledTimes(6)
  expect(s.counts()).toEqual({ fires: 0, dust: 0, marks: 0, arrows: 0 })
})

test('the last 60 marks and the last 20 arrows stay', () => {
  const s = stage()
  const spot = (i: number) => at((i % 10) - 5, 1 + Math.floor(i / 10), -14)
  for (let i = 0; i < 90; i++) {
    s.effects.fire({ what: 'bow', from: muzzle, to: spot(i), normal: at(0, 0, 1) })
    s.pass(30)
  }
  expect(s.counts()).toMatchObject({ marks: MARKS, arrows: 20 })
  const points = s.flying().map(([, point]) => point)
  for (let i = 0; i < 90; i++) {
    expect(near(places(s), spot(i))).toBe(i >= 30)
    expect(near(points, spot(i))).toBe(i >= 70)
  }
})

test('sixteen people can shoot at once, and every shot arrives once', () => {
  const s = stage()
  const lands: ReturnType<typeof vi.fn>[] = []
  for (let picture = 0; picture < 240; picture++) {
    for (let who = 0; who < 16; who++) {
      const land = vi.fn()
      lands.push(land)
      const what = (['rifle', 'rifle', 'pistol', 'bow'] as const)[who % 4]
      s.effects.fire({ what, from: at(who, 1.5, 0), to: at(who, 1.5, -90), normal: at(0, 0, 1), land })
    }
    s.pass()
    for (const mesh of s.meshes) expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count)
  }
  s.pass(300)
  expect(lands.every(land => land.mock.calls.length === 1)).toBe(true)
  expect(s.counts()).toEqual({ fires: 0, dust: 0, marks: MARKS, arrows: 20 })
})

test('all that the graphics card needs is there from the start', () => {
  const s = stage()
  const made = () =>
    s.meshes.map(({ uuid, geometry, material, instanceMatrix, instanceColor }) => {
      const parts = Object.values(geometry.attributes).map(({ array }) => array)
      return [
        uuid,
        geometry.uuid,
        material,
        (material as THREE.Material).version,
        instanceMatrix.array,
        instanceColor?.array,
        ...parts,
      ]
    })
  // One copy of each that is too small to see, so that the first picture makes them ready.
  const matrix = new THREE.Matrix4()
  expect(s.meshes.map(mesh => mesh.count)).toEqual([1, 1, 1, 1])
  for (const mesh of s.meshes)
    for (let i = 0; i < mesh.instanceMatrix.count; i++) {
      mesh.getMatrixAt(i, matrix)
      expect(matrix.getMaxScaleOnAxis()).toBe(0)
    }
  expect(s.spot(0).wide).toBe(0)
  const before = made()
  s.pass()
  // And no draw calls for nothing.
  expect(s.meshes.map(mesh => mesh.count)).toEqual([0, 0, 0, 0])
  for (const what of ['pistol', 'rifle', 'bow'] as const) s.effects.fire({ what, ...toWall })
  for (let i = 0; i < 60; i++) {
    s.pass()
    expect(s.effects.group.children).toEqual(s.meshes)
  }
  for (const [i, parts] of made().entries()) for (const [k, part] of parts.entries()) expect(part).toBe(before[i][k])
  expect(s.meshes.length).toBeLessThanOrEqual(6)
  for (const mesh of s.meshes) expect([mesh.visible, mesh.frustumCulled, mesh.castShadow]).toEqual([true, false, false])
})

test('broken shots do no harm', () => {
  const s = stage()
  const land = vi.fn()
  for (const what of ['pistol', 'rifle', 'bow'] as const) {
    s.effects.fire({ what, from: muzzle, to: muzzle, normal: at(0, 1, 0), land })
    s.effects.fire({ what, from: muzzle, to: muzzle })
    s.effects.fire({ what, ...toWall, normal: at(0, 0, 0) })
    s.effects.fire({ what, ...toWall, normal: at(Number.NaN, 0, 1) })
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 1e200, 1e30])
      s.effects.fire({ what, ...toWall, to: at(bad, 0, 0) })
  }
  for (let i = 0; i < 200; i++) {
    s.effects.update(i ? FRAME : 0, cameraAt(0, 1.5, 0), i % 2 ? HEIGHT : 0)
    expect(s.numbers().every(Number.isFinite)).toBe(true)
  }
  expect(land).toHaveBeenCalledTimes(3)
  expect(s.counts()).toEqual({ fires: 0, dust: 0, marks: 3, arrows: 1 })
})

test('whoever fires can use their places again', () => {
  const s = stage()
  const [from, to, normal] = [muzzle.clone(), wall.clone(), at(0, 0, 1)]
  s.effects.fire({ what: 'rifle', from, to, normal })
  for (const spot of [from, to, normal]) spot.set(50, 50, 50)
  s.pass()
  expect(s.streaks()[0].tail.distanceTo(muzzle)).toBeCloseTo(0)
  s.pass(30)
  expect(near(places(s), wall)).toBe(true)
})

test('it frees what is its own, but not the arrow in the hands of others', () => {
  const s = stage()
  const freed = vi.fn()
  const own = s.meshes
    .filter(mesh => mesh !== s.arrows)
    .flatMap(mesh => [mesh.geometry, mesh.material as THREE.Material])
  for (const part of [...own, ...s.meshes, arrow(), material()])
    (part as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', ({ target }) => freed(target))
  s.effects.dispose()
  expect(freed.mock.calls.flat()).toEqual(expect.arrayContaining([...own, ...s.meshes]))
  expect(freed).toHaveBeenCalledTimes(own.length + s.meshes.length)
})
