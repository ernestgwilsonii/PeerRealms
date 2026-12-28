// @vitest-environment happy-dom
/** What people carry and put down. Whoever draws it relies on its size, on its places and on its parts. */
import * as THREE from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { ARROW, type ArmId, arrow, glow, material, model, sack, TIPS } from '../../../../web/src/game/arms/models.ts'
import { shade } from '../setup.ts'

type Spot = THREE.Vector3Tuple
const firearms = ['pistol', 'rifle'] as const
/** What one hand holds. The keg needs both arms. */
const inHand = [...firearms, 'bow', 'lamp'] as const
const ids = [...inHand, 'barrel'] as const

/** All that is drawn of a thing. What stays where it is comes first. */
function drawn(id: ArmId | 'arrow' | 'sack') {
  if (id === 'arrow') return [arrow()]
  if (id === 'sack') return [sack()]
  const { body, slide, magazine } = model(id)
  return [body, slide, magazine, id === 'lamp' ? glow() : undefined].filter(shape => shape !== undefined)
}

/** The triangles of a shape, and for each corner where the light thinks that it faces. */
function triangles({ index, attributes }: THREE.BufferGeometry) {
  const { position, normal } = attributes as Record<string, THREE.BufferAttribute>
  const at = (a: THREE.BufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, index?.getX(i) ?? i)
  return Array.from({ length: (index ?? position).count / 3 }, (_, n) => {
    const corners = [0, 1, 2].map(k => n * 3 + k)
    const [a, b, c] = corners.map(i => at(position, i))
    return { face: new THREE.Triangle(a, b, c), light: corners.map(i => at(normal, i)) }
  })
}

/** The box around some shapes. */
function boxAround(...shapes: THREE.BufferGeometry[]) {
  const box = new THREE.Box3()
  for (const shape of shapes)
    for (const { face } of triangles(shape)) box.expandByPoint(face.a).expandByPoint(face.b).expandByPoint(face.c)
  return box
}

/** How far it is from a place to the nearest surface. */
function distance(shape: THREE.BufferGeometry, place: Spot) {
  const [p, nearest] = [new THREE.Vector3(...place), new THREE.Vector3()]
  return Math.min(...triangles(shape).map(({ face }) => face.closestPointToPoint(p, nearest).distanceTo(p)))
}

/** What you see first when you look from a place in some direction: how far away it is, and whether it faces you. */
function look(shape: THREE.BufferGeometry, from: Spot, way: Spot, side: THREE.Side = THREE.DoubleSide) {
  const eye = new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...way).normalize())
  const [hit] = eye.intersectObject(new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ side })))
  return hit && { far: hit.distance, facing: hit.face!.normal.dot(eye.ray.direction) < 0 }
}

describe.each([...ids, 'arrow', 'sack'] as const)('the shapes of the %s', id => {
  test('fit the material that all of them share, and each other: the game makes one shape out of several', () => {
    for (const { attributes, index } of drawn(id)) {
      expect(index).not.toBeNull()
      const { count } = attributes.position
      const kinds = Object.entries(attributes).map(([name, a]) => [name, [a.itemSize, a.count]])
      const wanted = { position: [3, count], normal: [3, count], color: [3, count], feel: [2, count] }
      expect(Object.fromEntries(kinds)).toEqual(wanted)
      for (const { array } of Object.values(attributes)) expect(array.every(Number.isFinite)).toBe(true)
      for (const { array } of [attributes.color, attributes.feel]) expect(array.every(v => v >= 0 && v <= 1)).toBe(true)
    }
  })

  test('are lit on the side that you see', () => {
    const light = drawn(id)
      .flatMap(triangles)
      .flatMap(({ face, light }) => {
        const way = face.getNormal(new THREE.Vector3())
        return light.map(l => ({ long: l.length(), same: l.dot(way) }))
      })
    expect(Math.max(...light.map(({ long }) => Math.abs(long - 1)))).toBeLessThan(1e-4)
    expect(Math.min(...light.map(({ same }) => same))).toBeGreaterThan(0.5)
  })
})

describe('their size', () => {
  test.each([
    ['pistol', 1500],
    ['rifle', 2500],
    ['bow', 1500],
    ['lamp', 1200],
    ['barrel', 900],
    ['arrow', 200],
    ['sack', 500],
  ] as const)('the %s has no more than %i triangles: a phone draws one for everybody who has one', (id, most) => {
    expect(drawn(id).flatMap(triangles).length).toBeLessThanOrEqual(most)
  })

  test.each([
    ['pistol', 0.21, 'long', 'z'],
    ['pistol', 0.15, 'high', 'y'],
    ['rifle', 0.95, 'long', 'z'],
    ['bow', 1.45, 'high', 'y'],
    ['lamp', 0.3, 'high', 'y'],
    ['barrel', 0.48, 'high', 'y'],
    ['barrel', 0.36, 'across', 'x'],
    ['sack', 0.3, 'high', 'y'],
    ['sack', 0.26, 'across', 'x'],
  ] as const)('the %s is about %f metres %s', (id, metres, _, side) => {
    const size = boxAround(...drawn(id)).getSize(new THREE.Vector3())
    expect(Math.abs(size[side] / metres - 1)).toBeLessThan(0.05)
  })

  test('an arrow reaches from its nock at the origin to its point ahead', () => {
    const { min, max } = boxAround(arrow())
    expect(min.z).toBeCloseTo(0, 4)
    expect(max.z).toBeCloseTo(ARROW, 4)
    expect(look(arrow(), [0, 0, 2], [0, 0, -1]).far).toBeCloseTo(2 - ARROW, 4)
  })

  test('the keg is narrower at its ends, and both lids lie a little deeper than the rims around them', () => {
    const { body } = model('barrel')
    const reach = (up: number) => 1 - look(body, [1, up, 0], [-1, 0, 0]).far
    for (const end of [1, -1]) {
      expect(reach(end * 0.235)).toBeLessThan(reach(0) - 0.02)
      const [lid, rim] = [0.01, 0.142].map(x => 1 - look(body, [x, end, 0], [0, -end, 0]).far)
      expect(rim).toBeCloseTo(0.24, 3)
      expect(rim - lid).toBeGreaterThan(0.01)
      expect(rim - lid).toBeLessThan(0.03)
    }
  })

  test('the sack stands on the ground, right where somebody has put it', () => {
    const box = boxAround(sack())
    const { x, z } = box.getCenter(new THREE.Vector3())
    for (const off of [box.min.y, x, z]) expect(off).toBeCloseTo(0, 4)
  })
})

describe('where hands hold them', () => {
  test.each(inHand)('one hand closes around the %s at the origin', id => {
    // It is as far to the left side as to the right, and neither is further than fingers reach.
    const [left, right] = [1, -1].map(x => 1 - look(model(id).body, [x, 0, 0], [-x, 0, 0]).far)
    expect(left).toBeCloseTo(right, 3)
    expect(left).toBeGreaterThan(0.01)
    expect(left).toBeLessThan(0.02)
  })

  test.each(['pistol', 'rifle', 'lamp'] as const)('the other hand touches the %s', id => {
    const { body, support } = model(id)
    expect(distance(body, support)).toBeLessThan(0.03)
  })

  test('two arms go around the keg: its middle is at the origin, and the other hand lies on its left side', () => {
    const { body, support } = model('barrel')
    expect(boxAround(body).getCenter(new THREE.Vector3()).length()).toBeCloseTo(0, 4)
    expect(distance(body, support)).toBeLessThan(0.001)
    const [left, up, ahead] = support
    expect(left).toBeGreaterThan(0.17)
    expect(up).toBeLessThan(-0.03)
    expect(up).toBeGreaterThan(-0.1)
    expect(ahead).toBeCloseTo(0, 4)
  })

  test('the other hand is on the left of the pistol, and below the rifle, well ahead of the first', () => {
    expect(model('pistol').support[0]).toBeGreaterThan(0.01)
    const { body, support } = model('rifle')
    expect(support[2]).toBeGreaterThan(0.2)
    expect(look(body, [0, -1, support[2]], [0, 1, 0]).far).toBeGreaterThan(1 + support[1] - 0.001)
  })

  test('the other hand of an archer holds the string, which is tied to both limbs behind the grip', () => {
    const { body, support } = model('bow')
    const [top, bottom] = TIPS
    expect(top[1]).toBeGreaterThan(0.5)
    expect(bottom[1]).toBeLessThan(-0.5)
    for (const tip of TIPS) {
      expect(tip[2]).toBeLessThan(-0.1)
      expect(distance(body, tip)).toBeLessThan(0.01)
    }
    const string = new THREE.Line3(new THREE.Vector3(...top), new THREE.Vector3(...bottom))
    const hand = new THREE.Vector3(...support)
    expect(string.closestPointToPoint(hand, true, new THREE.Vector3()).distanceTo(hand)).toBeCloseTo(0, 4)
  })
})

describe('where the shot leaves', () => {
  test.each(firearms)('at the front end of the %s', id => {
    const { body, muzzle } = model(id)
    const [x, y, z] = muzzle
    expect(boxAround(...drawn(id)).max.z).toBeCloseTo(z, 3)
    expect(look(body, [x, y, 2], [0, 0, -1]).far).toBeCloseTo(2 - z, 3)
  })

  test('an arrow lies on the bow, and nothing is in its way', () => {
    const { body, muzzle, support } = model('bow')
    expect(look(body, muzzle, [0, -1, 0]).far).toBeLessThan(0.01)
    // The string is drawn by half a metre. The arrow is eight millimetres thick.
    const nock = new THREE.Vector3(...support).add(new THREE.Vector3(0, 0, -0.5))
    const way = new THREE.Vector3(...muzzle).sub(nock).toArray()
    for (const [x, y] of [
      [0, 0],
      [0.004, 0],
      [-0.004, 0],
      [0, 0.004],
      [0, -0.004],
    ])
      expect(look(body, [nock.x + x, nock.y + y, nock.z], way)).toBeUndefined()
  })
})

describe('the parts that move', () => {
  test('a slide and a magazine are there only where they belong', () => {
    const parts = ids.map(id => [id, !!model(id).slide, !!model(id).magazine])
    expect(parts).toEqual([
      ['pistol', true, true],
      ['rifle', true, true],
      ['bow', false, false],
      ['lamp', false, false],
      ['barrel', false, false],
    ])
  })

  test.each([...ids, 'sack'] as const)('without them there is no hole in the %s', id => {
    const shapes = drawn(id)
    const [body] = shapes
    for (const { min, max } of shapes.map(shape => boxAround(shape)))
      for (let i = 0; i < 400; i++) {
        // From all around, and each time through another place.
        const up = 1 - (2 * i + 1) / 400
        const way = new THREE.Vector3().setFromCylindricalCoords(Math.sqrt(1 - up * up), i * 2.4, up)
        const through = new THREE.Vector3(...[0.618, 0.755, 0.57].map(step => (i * step) % 1))
        const from = through.multiply(max.clone().sub(min)).add(min).addScaledVector(way, -3)
        const seen = look(body, from.toArray(), way.toArray())
        if (seen) expect(seen.facing, `seen from ${from.toArray()}`).toBe(true)
      }
  })

  test.each(firearms)('when the slide of the %s has moved, something is in its place', id => {
    const { x, y, z } = boxAround(model(id).slide!).getCenter(new THREE.Vector3())
    for (const side of [1, -1]) expect(look(model(id).body, [x + side, y, z], [-side, 0, 0])).toBeDefined()
  })
})

test('from every side you see the flame of the lamp, with the glass behind it', () => {
  const [x, y, z] = model('lamp').muzzle
  expect(boxAround(model('lamp').body).containsBox(boxAround(glow()))).toBe(true)
  for (let angle = 0; angle < 6; angle++) {
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
    // Faces that look away are not drawn. The glass is four centimetres from the middle, and the flame only one.
    const { far } = look(glow(), [x + sin, y, z + cos], [-sin, 0, -cos], THREE.FrontSide)
    expect(far).toBeGreaterThan(0.98)
    expect(far).toBeLessThan(1)
  }
})

test('the material takes its colours, how metallic it is and how rough from the shapes', () => {
  const { vertexColors, metalnessNode, roughnessNode } = material()
  expect(vertexColors).toBe(true)
  const feel = new THREE.Vector2(0.9, 0.3)
  const [metal, rough] = [metalnessNode, roughnessNode].map(node => shade(node, { feel } as never)[0])
  expect([metal, rough]).toEqual([0.9, 0.3])
})

test('nothing is built twice', () => {
  for (const make of [...ids.map(id => () => model(id)), arrow, glow, sack, material]) expect(make()).toBe(make())
})
