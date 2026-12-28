/** What people carry, shaped in code: pistol, rifle, bow and arrow, lamp and keg. And a sack for what they put down. */
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { attribute } from 'three/tsl'
import * as THREE from 'three/webgpu'

/** In metres. Seen by whoever holds it, x is to the left, y is up and z is ahead. */
type Spot = THREE.Vector3Tuple

export interface Arm {
  /** What stays where it is, as one shape. */
  body: THREE.BufferGeometry
  /** What jumps back when it fires (along -z): the slide of the pistol, the bolt with its handle on the rifle. */
  slide?: THREE.BufferGeometry
  /** What is taken out to load it, in its place in the weapon. */
  magazine?: THREE.BufferGeometry
  /** Where the shot leaves it. The light of the lamp comes from there. */
  muzzle: Spot
  /**
   * Where the other hand holds it. On the bow that is the string, before it is drawn, on the lamp the little wheel that
   * turns its flame up, and on the keg its left side.
   */
  support: Spot
}
export type ArmId = 'pistol' | 'rifle' | 'bow' | 'lamp' | 'barrel'

// From here on all shapes are in millimetres, until `whole` makes metres of them. Muzzles and supports are in metres.

/** A surface: its colour, how metallic it is and how rough. */
type Look = [colour: string, metal: number, rough: number]
/** A surface that is not the same everywhere: how much there is of the second look at a place that faces this way. */
type Blend = [Look, Look, (at: THREE.Vector3, way: THREE.Vector3) => number]

const STEEL: Look = ['#7d8794', 0.9, 0.36]
const DARK: Look = ['#2c3643', 0.7, 0.42]
const DEEP: Look = ['#10141a', 0.2, 0.6]
const BRIGHT: Look = ['#b9c2cb', 0.95, 0.24]
const BRASS: Look = ['#c8892a', 0.9, 0.28]
const WALNUT: Look = ['#6d3513', 0, 0.42]
const GRAIN: Look = ['#3f1b09', 0, 0.5]
const SAND: Look = ['#cdb27c', 0, 0.7]
const RED: Look = ['#8a1c10', 0, 0.45]
const ORANGE: Look = ['#ff4a0a', 0, 0.4]
const WHITE: Look = ['#f4f1e6', 0, 0.5]
/** Darker streaks in the wood, by how far a place is to the left, across the grain and along it. */
const streaks = (left: number, across: number, along: number) =>
  0.5 + 0.5 * Math.sin(across * 0.31 + left * 0.47 + 2.5 * Math.sin(along * 0.012 + across * 0.05))
/** Its grain runs from behind to ahead. */
const WOOD: Blend = [WALNUT, GRAIN, ({ x, y, z }) => streaks(x, y, z)]
/** Its grain runs up. */
const UPRIGHT: Blend = [WALNUT, GRAIN, ({ x, y, z }) => streaks(x, z, y)]

/** Edges stay sharp when their two sides differ by more than 50 degrees. */
const SHARP = Math.cos((50 / 180) * Math.PI)

/** A triangle: where it faces, how large it is, and how large all is that lies in the same direction. */
interface Face {
  way: THREE.Vector3
  area: number
  flat: number
  corners: Corner[]
}
/** One corner of a triangle, and all the corners that meet in that place: whose they are, and how wide. */
interface Corner {
  p: THREE.Vector3
  meet: { face: Face; angle: number }[]
}

/**
 * One part of a model: a shape with its look, turned and then moved to its place. Where an edge is not sharp, the
 * larger side has more to say about the light: a narrow chamfer looks round, and the large face beside it stays flat.
 */
function part(look: Look | Blend, shape: THREE.BufferGeometry, at: Spot = [0, 0, 0], turn: Spot = [0, 0, 0]) {
  const { position } = (shape.index ? shape.toNonIndexed() : shape).attributes
  const faces: Face[] = []
  const places = new Map<string, Corner['meet']>()
  for (let i = 0; i < position.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, i + k))
    const triangle = new THREE.Triangle(a, b, c)
    const face: Face = { way: triangle.getNormal(new THREE.Vector3()), area: triangle.getArea(), flat: 0, corners: [] }
    // At its tips a round shape has triangles without any size.
    if (face.area < 1e-4) continue
    for (const [p, q, r] of [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ]) {
      const place = [p.x, p.y, p.z].map(v => Math.round(v * 100)).join()
      const meet = places.get(place) ?? []
      meet.push({ face, angle: q.clone().sub(p).angleTo(r.clone().sub(p)) })
      places.set(place, meet)
      face.corners.push({ p, meet })
    }
    faces.push(face)
  }
  for (const face of faces) for (const other of faces) if (other.way.dot(face.way) > 0.9999) face.flat += other.area

  const [one, other, much] = typeof look[0] === 'string' ? [look as Look, look as Look, () => 0] : (look as Blend)
  const [from, to] = [one, other].map(([colour, ...feel]) => [...new THREE.Color(colour), ...feel])
  const values: Record<string, number[]> = { position: [], normal: [], color: [], feel: [] }
  for (const { way, corners } of faces)
    for (const { p, meet } of corners) {
      const normal = new THREE.Vector3()
      for (const { face, angle } of meet)
        if (face.way.dot(way) > SHARP) normal.addScaledVector(face.way, angle * face.flat ** 2)
      normal.normalize()
      const k = THREE.MathUtils.clamp(much(p, normal), 0, 1)
      const [red, green, blue, metal, rough] = from.map((v, i) => THREE.MathUtils.lerp(v, to[i], k))
      values.position.push(p.x, p.y, p.z)
      values.normal.push(normal.x, normal.y, normal.z)
      values.color.push(red, green, blue)
      values.feel.push(metal, rough)
    }
  const made = new THREE.BufferGeometry()
  for (const name in values)
    made.setAttribute(name, new THREE.Float32BufferAttribute(values[name], name === 'feel' ? 2 : 3))
  made.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2])
  return made.translate(...at)
}
/** All parts as one shape, in metres. */
const whole = (...parts: THREE.BufferGeometry[]) =>
  mergeVertices(mergeGeometries(parts)!.scale(0.001, 0.001, 0.001), 1e-5)

/** Places with spaces between them, each a few numbers. The line bends smoothly if it has more pieces than places. */
function line(text: string, pieces = 1) {
  const stops = text.match(/\S+/g)!.map(place => place.split(',').map(Number))
  const curve = new THREE.CubicInterpolant(
    Float32Array.from(stops.keys()),
    Float32Array.from(stops.flat()),
    stops[0].length,
    new Float32Array(stops[0].length),
  )
  return Array.from({ length: (stops.length - 1) * pieces + 1 }, (_, i) => [...curve.evaluate(i / pieces)])
}

/** A closed body out of rings that follow each other, all with as many places: its skin, and a lid at both ends. */
function skin(rings: THREE.Vector3[][]) {
  const sides = rings.slice(1).flatMap((next, i) =>
    next.flatMap((_, k) => {
      const n = (k + 1) % next.length
      const [a, b, c, d] = [rings[i][k], rings[i][n], next[n], next[k]]
      return [a, b, c, a, c, d]
    }),
  )
  const lid = (ring: THREE.Vector3[]) => ring.slice(2).flatMap((p, k) => [ring[0], ring[k + 1], p])
  return new THREE.BufferGeometry().setFromPoints([...lid(rings[0]).reverse(), ...sides, ...lid(rings.at(-1)!)])
}
/** A place on a ring that lies level. */
const around = (far: number, angle: number, up: number) => new THREE.Vector3().setFromCylindricalCoords(far, angle, up)

/**
 * A body along a line in the middle plane. Each place says how far ahead and up it is, how thick the body is there, how
 * wide, and how far to the left. `cut` is taken off the long edges, in so many steps.
 */
function along(stops: number[][], cut: number, steps = 1) {
  const rings = stops.map(([ahead, up, thick, wide, left = 0], i) => {
    const [from, to] = [stops[i - 1] ?? stops[i], stops[i + 1] ?? stops[i]]
    const way = new THREE.Vector2(to[0] - from[0], to[1] - from[1]).normalize()
    const [w, h] = [wide / 2, thick / 2]
    const c = Math.min(cut, w, h)
    return Array.from({ length: 4 * (steps + 1) }, (_, k) => {
      const quarter = Math.floor(k / (steps + 1))
      const angle = ((quarter + (k % (steps + 1)) / steps) * Math.PI) / 2
      const x = (quarter % 3 ? -1 : 1) * (w - c) + c * Math.cos(angle)
      const y = (quarter < 2 ? 1 : -1) * (h - c) + c * Math.sin(angle)
      return new THREE.Vector3(left + x, up + y * way.x, ahead - y * way.y)
    })
  })
  return skin(rings)
}

/** A block, with all its edges cut if you like. */
function block(wide: number, high: number, long: number, cut = 0) {
  if (!cut) return new THREE.BoxGeometry(wide, high, long)
  const at = (ahead: number, less: number) => [ahead, 0, high - 2 * less, wide - 2 * less]
  const end = long / 2
  return along([at(-end, cut), at(cut - end, 0), at(end - cut, 0), at(end, cut)], cut)
}

/** Something flat, seen from the side: its outline, how wide it is, and what is cut off its edges. */
function plate(outline: string, wide: number, cut: number) {
  const shape = new THREE.Shape(line(outline).map(([ahead, up]) => new THREE.Vector2(ahead, up)))
  const bevel = { bevelEnabled: cut > 0, bevelThickness: cut, bevelSize: cut, bevelOffset: -cut, bevelSegments: 1 }
  return new THREE.ExtrudeGeometry(shape, { depth: wide - 2 * cut, ...bevel })
    .translate(0, 0, cut - wide / 2)
    .rotateY(-Math.PI / 2)
}

/** Something round that stands upright: how high each place is, and how far from the middle. */
const turned = (outline: string, sides = 12) =>
  new THREE.LatheGeometry(
    line(outline).map(([up, far]) => new THREE.Vector2(far, up)),
    sides,
  )
/** The same, lying down, so that it points ahead. */
const tube = (outline: string, sides = 12) => turned(outline, sides).rotateX(Math.PI / 2)
/** A pin that goes through from one side to the other. */
const pin = (radius: number, wide: number, sides = 8) =>
  new THREE.CylinderGeometry(radius, radius, wide, sides).rotateZ(Math.PI / 2)
/** A round face that looks ahead. */
const disc = (radius: number, sides = 10) => new THREE.CircleGeometry(radius, sides)

/** The grip of the pistol leans back, with all that is in it. In radians. */
const lean = (shape: THREE.BufferGeometry) => shape.rotateX(0.28)

const pistol = (): Arm => ({
  body: whole(
    // The barrel.
    part(BRIGHT, tube('0,0 0,7 143,7 146,5.5 146,0'), [0, 66, 0]),
    part(DEEP, disc(4), [0, 66, 146.1]),
    // The frame, and the grip. Its wooden sides have more corners than they need, for the grain.
    part(DARK, plate('-47,52 -47,41 -36,32 -28,24 32,24 37,32 44,36 114,36 123,42 123,52', 25, 2.5)),
    part(DARK, along(line('-30,44,18,24 -50,46,12,21 -62,49,6,15 -66,50,3,11'), 3)),
    lean(part(DARK, along(line('1,-57,50,27 1,-50,50,28 0,-30,47,28 -1,-5,47,28 0,14,46,27 1,34,47,26'), 8, 2))),
    lean(part(WOOD, plate('-17,-49 15,-49 19,-44 19,-20 19,0 19,16 13,27 -13,27 -19,16 -19,0 -19,-20 -19,-44', 33, 3))),
    lean(part(BRASS, pin(3, 34), [0, -40, 0])),
    lean(part(BRASS, pin(3, 34), [0, 18, 0])),
    lean(part(DEEP, block(22, 1, 36), [0, -57, 1])),
    // The trigger and its guard.
    part(DARK, along(line('20,6,4.5,11 34,1,4.5,11 54,0,4.5,11 70,6,4.5,11 77,20,4.5,11 77,38,4.5,11', 2), 1.3)),
    part(BRIGHT, along(line('55,38,8,7 51,27,6,7 52,18,5,7 57,10,3,7', 2), 1.5)),
    // The hammer, the levers, and the rail below the barrel.
    part(STEEL, plate('-46,54 -58,62 -66,72 -61,77 -52,70 -44,66', 7, 1.5)),
    part(BRIGHT, block(27.5, 4, 15), [0, 46.5, -34], [0.2, 0, 0]),
    part(BRIGHT, block(3, 4.5, 28, 1), [13, 46, 40]),
    part(BRIGHT, pin(3.5, 27.5), [0, 22, 27]),
    ...[78, 90, 102].map(z => part(DEEP, block(21, 3, 5), [0, 35.5, z])),
  ),
  slide: whole(
    part(STEEL, plate('-50,50 -51,74 -47,79 128,79 139,70 139,54 135,50', 26, 4)),
    // Grooves for the fingers, and the opening where the empty case flies out: on the right.
    ...[-44, -38, -32, -26, -20, 108, 114, 120].map(z => part(DARK, block(26.8, 18, 2.4), [0, 64, z], [-0.12, 0, 0])),
    part(DEEP, along(line('20,71,16.4,19,-3.9 62,71,16.4,19,-3.9'), 4)),
    part(BRIGHT, along(line('22,71,16.8,19.4,-3.9 60,71,16.8,19.4,-3.9'), 4)),
    // The end of the spring, below the barrel.
    part(DEEP, disc(4.5), [0, 56, 139.2]),
    // The sights: orange ahead, and two white dots behind.
    part(DARK, plate('108,78 124,86 128,86 130,78', 5, 1)),
    part(ORANGE, block(3.4, 3.4, 9), [0, 83.6, 118], [-0.4, 0, 0]),
    ...[-7, 7].flatMap(x => [
      part(DARK, block(8, 8, 9, 1), [x, 82, -40]),
      part(WHITE, block(3.4, 3.4, 1), [x, 82.6, -44.6]),
    ]),
  ),
  magazine: whole(
    lean(part(STEEL, along(line('0,-58,34,21 0,34,34,21'), 3))),
    lean(part(BRASS, block(29, 6, 53, 2), [0, -61, 1])),
    lean(part(BRASS, tube('-14,0 -14,4.6 6,4.6 14,2 15,0', 8), [0, 38, 0])),
  ),
  muzzle: [0, 0.066, 0.146],
  support: [0.0165, -0.01, 0],
})

const rifle = (): Arm => ({
  body: whole(
    // The stock in one piece, from the shoulder to below the barrel, and the grip that grows out of it.
    part(
      WOOD,
      along(
        line(`-318,1,121,40 -306,1,121,41 -240,14,97,41 -170,26,75,39 -135,31,62,37 -105,32,50,36 -70,32,41,35
          -30,34,38,36 10,40,40,40 60,43,42,45 180,44,43,46 290,49,38,44 350,54,30,38 372,56,22,30`),
        14,
        2,
      ),
    ),
    part(WOOD, along(line('8,34,94,31 5,24,66,34 1,8,49,35 -3,-14,44,35 -9,-34,45,35 -14,-50,49,37'), 13, 2)),
    part(BRASS, along(line('-14,-50,48,36 -15,-53,48,36'), 13, 2)),
    part(DEEP, along(line('-15,-53,50,38 -17,-59,48,36'), 13, 2)),
    // White and red at its end, where it rests on the shoulder.
    part(WHITE, along(line('-318,1,122,41 -322,1,122,41'), 14, 2)),
    part(RED, along(line('-322,1,122,41 -333,1,120,40 -337,1,112,33'), 14, 2)),
    part(DEEP, along(line('372,56,23,31 382,56,23,31 388,56,15,23'), 9)),
    part(GRAIN, plate('205,38 215,56 325,60 334,52 322,42 215,33', 47.4, 1)),
    part(BRASS, pin(9, 42.6, 12), [0, 14, -245]),
    // The receiver: closed behind and ahead, and open between, where the bolt shows.
    part(DARK, along(line('-14,68,20,37 216,68,20,37'), 4)),
    part(DEEP, block(24, 2, 94), [0, 78, 104]),
    part(DARK, tube('-16,0 -16,16 -13,19 55,19 57,17 57,0'), [0, 80, 0]),
    part(DARK, tube('150,0 150,17 152,19 214,19 220,15 220,0'), [0, 80, 0]),
    // The barrel.
    part(DARK, tube('215,0 215,15 260,12 570,9.5 570,0'), [0, 80, 0]),
    part(STEEL, tube('566,0 566,11 569,13 622,13 625,11 625,0'), [0, 80, 0]),
    ...[580, 592, 604].map(z => part(DEEP, block(26.4, 9, 5), [0, 80, z])),
    part(DEEP, disc(6), [0, 80, 625.1]),
    part(DARK, plate('534,88 550,103 556,103 560,88', 5, 0)),
    part(ORANGE, block(3.6, 3.6, 7), [0, 103.5, 552]),
    // The trigger, its guard, and the frame around the magazine.
    part(DARK, along(line('18,10,5,13 28,-6,5,13 44,-12,5,13 60,-8,5,13 69,6,5,13 71,26,5,13', 2), 0)),
    part(BRIGHT, along(line('52,26,8,7 48,15,6,7 49,6,5,7 54,-2,3,7', 2), 0)),
    part(DARK, block(37, 6, 84, 2), [0, 22.5, 109]),
    // The scope on its two feet.
    part(
      DARK,
      tube('-68,0 -68,16 -72,17 -72,19 -69,20 -34,20 -14,14 150,14 172,25 212,25 215,24 215,21 210,20 210,0'),
      [0, 124, 0],
    ),
    ...[8, 136].flatMap(z => [
      part(STEEL, block(17, 30, 14), [0, 106, z]),
      part(STEEL, tube(`${z - 7},0 ${z - 7},16.5 ${z + 7},16.5 ${z + 7},0`), [0, 124, 0]),
    ]),
    part(STEEL, turned('0,0 0,10 21,10 23,8 23,0', 10), [0, 126, 72]),
    part(STEEL, turned('0,0 0,10 21,10 23,8 23,0', 10), [-2, 124, 72], [0, 0, Math.PI / 2]),
    part(['#2a7fc0', 0.3, 0.06], disc(20, 12), [0, 124, 210.2]),
    part(['#8fd6ff', 0.1, 0.06], disc(16, 12), [0, 124, -68.2], [0, Math.PI, 0]),
  ),
  slide: whole(
    part(BRIGHT, tube('-46,0 -46,9 -42,13 -14,13 -14,11 150,11 150,0'), [0, 80, 0]),
    part(BRIGHT, turned('0,0 0,5 44,4 46,9 54,11 62,9 66,0', 8), [0, 80, -26], [0.25, 0, 1.95]),
  ),
  magazine: whole(
    part(DARK, along(line('107,44,60,25 109,14,60,25 115,-20,60,25 123,-50,60,25'), 3)),
    ...[-12, 8].map(z =>
      part(STEEL, along(line(`${109 + z},12,5,26.4 ${115 + z},-20,5,26.4 ${122 + z},-46,5,26.4`), 1)),
    ),
    part(BRASS, along(line('122.5,-48,66,30 124.4,-55,66,30'), 4)),
    part(BRASS, tube('-26,0 -26,5.5 8,5.5 14,3.5 27,1 28,0', 8), [0, 47, 107]),
  ),
  muzzle: [0, 0.08, 0.625],
  support: [0, 0.028, 0.27],
})

/** The middle of the bow, a little above the hand. From there both halves are the same. */
const MIDDLE = 25
/** How far behind the hand the string is, and how far from the middle it leaves the limbs. */
const STRING = { back: -187, end: 618 }
/** Light wood towards the one who holds it, and dark wood ahead. */
const LIMB: Blend = [['#a85f1c', 0, 0.3], ['#43190a', 0, 0.3], (_, way) => (way.z > 0.5 ? 1 : 0)]

const bow = (): Arm => ({
  body: whole(
    ...[1, -1].flatMap(up => {
      const limb = (text: string, pieces = 1) =>
        line(text, pieces).map(([ahead, far, ...size]) => [ahead, MIDDLE + up * far, ...size])
      return [
        part(
          LIMB,
          along(
            limb(
              `6,180,14,40 0,214,19,46 -22,287,16,45 -62,373,14,41 -114,462,13,36 -157,541,12,30.5 -176,599,11,26
              -178,637,11,22.5 -161,676,10,18.5 -120,711,8,14`,
              2,
            ),
            3,
          ),
        ),
        // Red thread around both its ends, and a white tip.
        part(RED, along(limb('1,212,23,49 -5,234,22.5,48.5'), 0)),
        part(RED, along(limb('-169.5,660,13.5,23 -160,676,13,22'), 0)),
        part(WHITE, along(limb('-132,702,13,18 -118,714,12,17 -106,721,9,13'), 3)),
        // The last bit of the string, which lies on the limb. The rest moves, so it is not in here.
        part(SAND, along(limb('-187,618,4,4 -184,642,4,4 -172,667,4,4'), 0)),
      ]
    }),
    // The handle. Above the hand its left side is cut away for the arrow, which rests on the step.
    part(
      UPRIGHT,
      along(
        line(`5,-172,22,48,0 9,-140,33,46,0 11,-105,44,41,0 8,-75,48,36,0 4,-52,46,32,0 1,-20,43,29,0 0,10,42,29,0
          3,34,45,31,0 11,46,60,42,0 11,57,62,43,0 11,58.5,60,23,-10 14,105,52,23,-10 14,150,44,26,-9 11,184,33,42,-2
          6,218,22,48,0`),
        9,
        2,
      ),
    ),
    // The leather around it, where the hand is, with ridges.
    part(
      ['#3b1c10', 0, 0.75],
      along(
        Array.from({ length: 9 }, (_, i) => [1, 38 - i * 10, i % 2 ? 50 : 47, i % 2 ? 35 : 32.5]),
        6,
      ),
    ),
    part(BRASS, pin(5, 25.6), [-9.6, 122, 14]),
  ),
  muzzle: [0.0065, 0.065, 0.04],
  support: [0, 0.065, STRING.back / 1000],
})
/** The tips of the bow's limbs, where the string is tied: top and bottom, when it is not drawn. */
export const TIPS: readonly [Spot, Spot] = [
  [0, (MIDDLE + STRING.end) / 1000, STRING.back / 1000],
  [0, (MIDDLE - STRING.end) / 1000, STRING.back / 1000],
]

const lamp = (): Arm => ({
  body: whole(
    // The ring, the cap, and the tank for the oil.
    part(BRASS, new THREE.TorusGeometry(26, 4, 5, 14).scale(1.2, 1, 1), [0, -26, 0]),
    part(BRASS, turned('-108,0 -108,48 -104,54 -100,54 -84,30 -78,26 -64,24 -60,27 -56,27 -50,12 -48,0', 14)),
    part(DEEP, turned('-76,25.9 -67,25.1', 14)),
    part(BRASS, turned('-292,0 -292,56 -288,60 -280,60 -276,57 -276,50', 14)),
    part(RED, turned('-280,54 -272,58 -246,58 -234,50', 14)),
    part(BRASS, turned('-236,46 -236,50 -232,52 -226,52 -222,44 -222,0', 14)),
    // Bars around the glass.
    ...[45, 135, 225, 315].map(angle => {
      const [x, z] = [Math.sin, Math.cos].map(f => 48 * f((angle * Math.PI) / 180))
      return part(BRASS, turned('-230,2.6 -104,2.6', 6), [x, 0, z])
    }),
    part(BRASS, new THREE.TorusGeometry(47, 2.2, 4, 14), [0, -166, 0], [Math.PI / 2, 0, 0]),
    // The wheel for the wick, and the burner.
    part(BRASS, turned('0,4 14,4 14,8 22,8 22,0', 8), [50, -258, 0], [0, 0, -Math.PI / 2]),
    part(BRASS, turned('-223,20 -214,18 -210,9 -200,8 -200,0', 8)),
  ),
  muzzle: [0, -0.17, 0],
  support: [0.068, -0.258, 0],
})

/** The keg has so many staves, and each takes this angle. */
const STAVES = 16
const STAVE = (2 * Math.PI) / STAVES
/**
 * Every stave has a shade of its own, so that you can make them out from far away, and darker streaks. The gaps between
 * them are dark, and so are the walls around the lids.
 */
const OAK: Blend = [
  ['#a8662b', 0, 0.55],
  ['#55300f', 0, 0.7],
  ({ x, y, z }, way) => {
    const turn = Math.atan2(x, z) / STAVE
    if (Math.abs(way.y) > 0.7) return 0.1
    if (Math.abs(turn - Math.round(turn)) < 0.01) return 1
    return 0.3 + 0.2 * Math.sin(Math.floor(turn) * 2.2) + 0.12 * Math.sin(turn * 5.3 + y * 0.012)
  },
]
const IRON: Look = ['#35363a', 0.6, 0.5]

const barrel = (): Arm => ({
  body: whole(
    // From the lower lid out over its rim, up the staves, and over the other rim to the upper lid. Each place says how
    // high it is, how far from the middle, and which part of a stave the gap beside it takes.
    part(
      OAK,
      skin(
        line(`-222,134,0 -240,136,0 -240,150,0.04 -120,173,0.04 0,180,0.04 120,173,0.04 240,150,0.04 240,136,0
          222,134,0`).map(([up, far, gap]) =>
          Array.from({ length: STAVES }, (_, i) => {
            const edge = far / Math.cos((0.5 - gap) * STAVE)
            return [
              around(gap ? far - 3 : edge, i * STAVE, up),
              around(edge, (i + gap) * STAVE, up),
              around(edge, (i + 1 - gap) * STAVE, up),
            ]
          }).flat(),
        ),
      ),
    ),
    // Lines between the boards of the lids.
    ...[1, -1].flatMap(up =>
      [-80, -27, 27, 80].map(x => {
        const board = new THREE.PlaneGeometry(4, 2 * Math.sqrt(137 ** 2 - x ** 2))
        return part(DEEP, board, [x, up * 222.5, 0], [(-up * Math.PI) / 2, 0, 0])
      }),
    ),
    // The hoops.
    part(IRON, turned('103,172 103,181 137,177 137,168', STAVES)),
    part(IRON, turned('-137,168 -137,177 -103,181 -103,172', STAVES)),
    // Turned so that a hand lies on the middle of a stave, and not on a gap.
  ).rotateY(STAVE / 2),
  muzzle: [0, 0, 0],
  support: [0.1765, -0.06, 0],
})

/** Made when somebody needs it for the first time, and the same one after that. */
function once<T>(make: () => T) {
  let made: T | undefined
  return () => (made ??= make())
}
const models = { pistol: once(pistol), rifle: once(rifle), bow: once(bow), lamp: once(lamp), barrel: once(barrel) }
export const model = (id: ArmId): Arm => models[id]()

/**
 * The part of the lamp that glows when it is on: its flame and glass. Not in `body`. The glass has only an inner side.
 * So a material that leaves out the backs of faces, as most do, shows the flame, though nothing here is transparent.
 */
export const glow = once(() =>
  whole(
    part(
      [['#ffe08a', 0, 0.6], ['#ff7a12', 0, 0.6], ({ y }) => Math.abs(y + 184) / 34],
      turned('-204,0 -198,8 -184,12 -168,7 -146,0', 8),
    ),
    part(
      [['#e6ecec', 0, 0.1], ['#7f979c', 0, 0.1], ({ y }) => Math.abs(y + 180) / 70],
      turned('-108,28 -134,33 -172,40 -206,38 -222,30', 14),
    ),
  ),
)

/** How long an arrow is. */
export const ARROW = 0.75
/** An arrow: its nock is at the origin, and its point ahead along +z. */
export const arrow = once(() =>
  whole(
    part(SAND, tube('10,0 10,4 712,4 712,0', 6)),
    part(ORANGE, tube('0,0 0,5 16,5 18,0', 6)),
    part(WHITE, tube('134,0 134,4.8 150,4.8 150,0', 6)),
    part(BRIGHT, tube('706,0 706,6 722,6.5 750,0', 8)),
    // Three feathers. The odd one points to the left, away from the bow.
    ...[-90, 30, 150].map(angle => {
      const feather = plate('26,3 18,22 26,28 60,26 100,17 130,3', 1.6, 0)
      return part(angle < 0 ? ['#ffd21a', 0, 0.6] : ORANGE, feather, [0, 0, 0], [0, 0, (angle * Math.PI) / 180])
    }),
  ),
)

/** Cloth, darker in its folds, which are deeper further up. */
const CLOTH: Blend = [
  ['#a5733a', 0, 0.9],
  ['#553617', 0, 0.95],
  ({ x, y, z }) => (y / 300) * (0.5 + 0.5 * Math.cos(8 * Math.atan2(x, z))),
]
/** A small sack that stands on the ground: anything small that somebody has put down. */
export const sack = once(() =>
  whole(
    // From the ground up over its belly and through the string to the frill, and back down inside. Each place says how
    // high it is, how far from the middle, and how deep the folds are. Where it has folds it is also a little oval, and
    // its rim is not level: otherwise you would see a star from above.
    part(
      CLOTH,
      skin(
        line(`0,98,0 14,123,0.03 60,133,0.02 115,127,0.03 165,99,0.08 203,56,0.16 226,27,0.1 250,40,0.18
          298,60,0.2 290,42,0.2 252,14,0`).map(([up, far, fold]) =>
          Array.from({ length: 16 }, (_, i) => {
            const angle = (i * Math.PI) / 8
            const out = 1 + fold * ((i % 2 ? 1 : -1) + 0.7 * Math.cos(2 * angle))
            return around(far * out, angle, up + 12 * fold * Math.sin(3 * angle))
          }),
        ),
      ),
    ),
    // The string, its knot and its two ends.
    part(SAND, new THREE.TorusGeometry(31, 6, 4, 12), [0, 226, 0], [Math.PI / 2, 0, 0]),
    part(SAND, block(20, 15, 12), [0, 225, 36]),
    ...[1, -1].map(side =>
      part(SAND, along(line(`36,224,6,6,${side * 5} 61,205,6,6,${side * 13} 96,172,6,6,${side * 19}`), 0)),
    ),
  ),
)

/** One material for all of them: every vertex brings its colour, and how metallic and how rough it is. */
export const material = once(() => {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true })
  const feel = attribute('feel', 'vec2') as any
  m.metalnessNode = feel.x
  m.roughnessNode = feel.y
  return m
})
