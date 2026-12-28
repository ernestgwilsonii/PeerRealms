// @vitest-environment happy-dom
/** What is seen of the things in people's hands: in one piece, or in the parts that move, and what is put down. */
import * as THREE from 'three/webgpu'
import { describe, expect, test } from 'vitest'
import { Carried, laid } from '../../../../web/src/game/arms/carried.ts'
import { DRAWN, type Holding } from '../../../../web/src/game/arms/hold.ts'
import { ARROW, type ArmId, arrow, model, sack, TIPS } from '../../../../web/src/game/arms/models.ts'
import { Place } from '../../../../web/src/game/skeleton.ts'
import { shade } from '../setup.ts'

type Spot = THREE.Vector3Tuple
const at = (...spot: Spot) => new THREE.Vector3(...spot)
const ids = ['pistol', 'rifle', 'bow', 'lamp', 'barrel'] as const
/** So little of a movement that nobody sees it yet. */
const HARDLY = 1e-9

type State = [what: ArmId, doing?: Partial<Holding>, how?: { lit?: boolean; bare?: boolean }]
/** Whatever has parts that move, while they do. */
const moving: State[] = [
  ['pistol', { kick: 1 }],
  ['rifle', { kick: 1 }],
  ['bow', { draw: 1 }],
  ['lamp', {}, { lit: true }],
]
const everything: State[] = [...ids.map((id): State => [id]), ...moving]

/** Two hands. What they hold has its handle at the origin and points along +z. */
class Hands {
  readonly carried = new Carried()
  readonly place = new Place()
  /** Where the hand that loads has what it took out, from its place in the weapon, in centimetres. */
  readonly off = at(0, 0, 0)
  /** How far that hand has pulled the slide back, from 0 to 1. */
  racked = 0

  show(...[what, doing, how]: State | []) {
    this.carried.show(what && { what, up: 0, draw: 0, load: 0, kick: 0, own: 0, ...doing }, this, 0, how)
    return this
  }

  /** All that is drawn. Each of these is one call to the graphics card. */
  get seen() {
    const all: THREE.Mesh[] = []
    this.carried.group.updateMatrixWorld()
    this.carried.group.traverseVisible(o => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) all.push(o as THREE.Mesh)
    })
    return all
  }

  /** Where this part of it is, if it is drawn. */
  part(shape?: THREE.BufferGeometry) {
    return this.seen.find(({ geometry }) => geometry === shape)?.getWorldPosition(at(0, 0, 0))
  }

  /** What you see of the string at this height, from four sides: how far ahead it is, how thick and how wide. */
  string(up: number) {
    const string = this.seen.find(({ geometry }) => geometry !== model('bow').body && geometry !== arrow())!
    const look = (from: Spot, way: Spot) =>
      new THREE.Raycaster(at(...from), at(...way)).intersectObject(string)[0]?.point ?? at(NaN, NaN, NaN)
    // A little beside its middle, where two of its faces meet.
    const [behind, before] = [-3, 3].map(z => look([5e-4, up, z], [0, 0, -Math.sign(z)]).z)
    const ahead = (behind + before) / 2
    const [right, left] = [-3, 3].map(x => look([x, up, ahead + 5e-4], [-Math.sign(x), 0, 0]).x)
    return { ahead, thick: before - behind, wide: left - right }
  }
}

/** From where to where these reach, and how many corners their triangles have. */
function size(parts: THREE.Object3D[]) {
  const box = new THREE.Box3()
  let corners = 0
  for (const part of parts) {
    if (!(part instanceof THREE.Mesh)) continue
    box.expandByObject(part, true)
    corners += part.geometry.index!.count
  }
  return { from: box.min, to: box.max, corners }
}

describe('what is in their hands', () => {
  test.each(ids)('is one thing to draw while nothing on it moves (%s)', id => {
    const hands = new Hands()
    expect(hands.seen).toHaveLength(0)
    expect(hands.show(id).seen).toHaveLength(1)
    expect(hands.show().seen).toHaveLength(0)
  })

  test.each([
    ['pistol', { kick: HARDLY }, {}],
    ['rifle', { kick: HARDLY }, {}],
    ['bow', { draw: HARDLY }, {}],
    ['lamp', {}, { lit: true }],
  ] as const)('looks the same in the moment when its parts begin to move (%s)', (id, doing, how) => {
    const [whole, parts] = [new Hands().show(id), new Hands().show(id, doing, how)].map(hands => hands.seen)
    expect(parts.length).toBeGreaterThan(1)
    const [one, other] = [whole, parts].map(size)
    expect(other.corners).toBe(one.corners)
    expect(other.from.distanceTo(one.from)).toBeCloseTo(0, 5)
    expect(other.to.distanceTo(one.to)).toBeCloseTo(0, 5)
  })

  test('is there alone, however often they change it', () => {
    const hands = new Hands()
    for (const state of [...everything, ...everything])
      expect(size(hands.show(...state).seen)).toEqual(size(new Hands().show(...state).seen))
  })

  test.each(ids)('is where the hands are, and a shot leaves it at its muzzle, also before it is drawn (%s)', id => {
    // On a hill of ten metres, turned to the left, and pointing straight up.
    const who = new THREE.Group()
    who.position.set(5, 10.85, 2)
    who.rotation.y = Math.PI / 2
    const hands = new Hands()
    who.add(hands.carried.group)
    hands.place.at.set(-10, 140, 30)
    hands.place.turn.setFromAxisAngle(at(1, 0, 0), -Math.PI / 2)
    hands.carried.show({ what: id, up: 0, draw: 0, load: 0, kick: 0, own: 0 }, hands, 0.85)
    const muzzle = hands.carried.muzzle(at(0, 0, 0))
    const [handle] = hands.seen.map(mesh => mesh.getWorldPosition(at(0, 0, 0)))
    expect(handle.distanceTo(at(5.3, 11.4, 2.1))).toBeCloseTo(0)
    const [left, up, ahead] = model(id).muzzle
    expect(muzzle.distanceTo(handle.add(at(-up, ahead, -left)))).toBeCloseTo(0)
  })

  test('throws a shadow when that is wanted, and none otherwise', () => {
    const hands = new Hands()
    const shadows = () => {
      const parts = everything.flatMap(state => hands.show(...state).seen)
      return [...new Set(parts.filter(part => part instanceof THREE.Mesh).map(part => part.castShadow))]
    }
    expect(shadows()).toEqual([false])
    for (const on of [true, false, true]) {
      hands.carried.shadow = on
      expect(shadows()).toEqual([on])
    }
  })
})

describe.each([
  ['pistol', 'slide'],
  ['rifle', 'bolt'],
] as const)('the %s', (id, name) => {
  const { body, slide, magazine } = model(id)

  test(`throws its ${name} back by some centimetres with a shot, and has it in its place again after that`, () => {
    const hands = new Hands()
    const back = (kick: number) => -hands.show(id, { kick }).part(slide)!.z
    const far = back(1)
    expect(far).toBeGreaterThan(0.02)
    expect(far).toBeLessThan(0.08)
    expect(back(0.25)).toBeCloseTo(far / 2)
    expect(back(HARDLY)).toBeCloseTo(0)
    // Whoever loads pulls it back as far.
    for (const racked of [1, 0.5]) {
      hands.racked = racked
      expect(back(HARDLY)).toBeCloseTo(far * racked)
    }
  })

  test('is loaded by a hand that takes the magazine with it, and nothing else', () => {
    const hands = new Hands()
    hands.off.set(12, -30, -8)
    hands.show(id, { load: 0.4 })
    expect([body, slide, magazine].map(shape => hands.part(shape)!.toArray())).toEqual([
      [0, 0, 0],
      [0, 0, expect.closeTo(0)],
      [0.12, -0.3, -0.08].map(v => expect.closeTo(v)),
    ])
  })

  test('is one thing to draw when it is empty, too', () => {
    expect(new Hands().show(id, {}, { bare: true }).seen).toHaveLength(1)
  })
})

describe('the bow', () => {
  const [, height, slack] = model('bow').support
  /** How far it reaches ahead. An arrow makes a difference of half a metre. */
  const reach = (hands: Hands) => size(hands.seen).to.z

  test.each([0, 0.5, 1])(
    'has its string between its tips and the hand that draws it, and the arrow on it (%f)',
    draw => {
      const hands = new Hands().show('bow', { draw: draw || HARDLY })
      const drawn = slack - (draw * DRAWN) / 100
      for (const [, tip, back] of TIPS)
        for (const way of [0.01, 0.5, 0.99]) {
          const { ahead, thick, wide } = hands.string(THREE.MathUtils.lerp(tip, height, way))
          expect(ahead).toBeCloseTo(THREE.MathUtils.lerp(back, drawn, way), 3)
          for (const size of [thick, wide]) {
            expect(size).toBeGreaterThan(0.003)
            expect(size).toBeLessThan(0.008)
          }
        }
      const nock = hands.part(arrow())!
      expect(nock.distanceTo(at(0, height, drawn))).toBeLessThan(0.01)
      expect(reach(hands)).toBeCloseTo(nock.z + ARROW)
    },
  )

  test('has a string of its own for everybody', () => {
    const [ann, ben] = [new Hands().show('bow', { draw: 1 }), new Hands().show('bow', { draw: HARDLY })]
    expect(ann.string(height).ahead).toBeCloseTo(slack - DRAWN / 100, 3)
    expect(ben.string(height).ahead).toBeCloseTo(slack, 3)
  })

  test('has an arrow only while there is one, and the next one comes with the hand', () => {
    const hands = new Hands()
    expect(reach(hands.show('bow'))).toBeGreaterThan(0.5)
    expect(reach(hands.show('bow', {}, { bare: true }))).toBeLessThan(0.1)
    hands.off.set(15, -40, 10)
    expect(hands.show('bow', { load: 0.3 }, { bare: true }).part(arrow())).toBeUndefined()
    const nock = hands.show('bow', { load: 0.6 }, { bare: true }).part(arrow())!
    expect(nock.distanceTo(at(0.15, height - 0.4, slack + 0.1))).toBeLessThan(0.01)
    expect(reach(hands.show('bow'))).toBeGreaterThan(0.5)
  })
})

describe('a lamp', () => {
  /** What shines by itself, and the glow in the air around it. */
  const lights = (lamp: Hands) => ({
    shines: lamp.seen.map(({ material }) => (material as THREE.MeshStandardNodeMaterial).emissiveNode).filter(Boolean),
    glow: lamp.seen.find(o => o instanceof THREE.Sprite),
  })

  test('shines in a warm light while it is lit, and only then', () => {
    const lamp = new Hands().show('lamp', {}, { lit: true })
    const { shines, glow } = lights(lamp)
    expect(shines).toHaveLength(1)
    const [red, green, blue] = shade(shines[0], { color: 1 })
    expect(red).toBeGreaterThan(1)
    expect(red).toBeGreaterThan(green)
    expect(green).toBeGreaterThan(blue)
    expect(glow!.getWorldPosition(at(0, 0, 0)).distanceTo(at(...model('lamp').muzzle))).toBeLessThan(0.02)
    const off = lights(lamp.show('lamp'))
    expect([off.shines.length, !!off.glow]).toEqual([0, false])
  })

  test('has a round glow of that colour, which hides nothing and is seen in fog as well', () => {
    const material = lights(new Hands().show('lamp', {}, { lit: true })).glow!.material as any
    const [red, green, blue] = shade(material.colorNode)
    expect(red).toBeGreaterThan(green)
    expect(green).toBeGreaterThan(blue)
    /** How much there is of it at a place in its picture, before that is raised to a power. */
    const much = (x: number, y: number) => shade(material.opacityNode.aNode, { uv: at(x, y, 0.5) } as never)[0]
    expect([much(0.5, 0.5), much(1, 0.5), much(0, 0)]).toEqual([1, 0, 0])
    expect(material).toMatchObject({ transparent: true, depthWrite: false, fog: false })
  })
})

describe('what is put down', () => {
  const shape = (id: string) => laid(id).children[0] as THREE.Mesh
  const box = (id: string) => new THREE.Box3().setFromObject(laid(id), true)

  test.each([...ids, 'crown'])('is on the ground, and throws a shadow (%s)', id => {
    expect(box(id).min.y).toBeCloseTo(0, 5)
    expect(shape(id).castShadow).toBe(true)
  })

  test('lies there if it is a weapon, and stands if it can', () => {
    for (const id of ['pistol', 'rifle', 'bow']) expect(box(id).max.y).toBeLessThan(0.15)
    for (const id of ['lamp', 'barrel'] as const) {
      const { from, to } = size(new Hands().show(id).seen)
      expect(box(id).max.y).toBeCloseTo(to.y - from.y)
    }
  })

  test('is in a sack if nobody can have it in their hands', () => {
    for (const id of ['crown', 'key', 'rounds']) expect(shape(id).geometry.id).toBe(sack().id)
  })
})

describe('five people with the same thing', () => {
  test('share its shapes and its surface', () => {
    for (const state of everything) {
      const [first, ...others] = Array.from({ length: 5 }, () => new Hands().show(...state).seen)
      for (const [i, { geometry, material }] of first.entries())
        for (const other of others) {
          expect(other[i].material === material).toBe(true)
          // Each string goes to where the hand of its archer is.
          if (state[0] !== 'bow' || i !== 1) expect(other[i].geometry === geometry).toBe(true)
        }
    }
  })

  test('keep it when one of them goes', () => {
    const [ann, ben] = [new Hands(), new Hands()]
    const lost: string[] = []
    for (const state of everything) {
      ann.show(...state)
      for (const { geometry, material } of ben.show(...state).seen)
        for (const shared of [geometry, material] as THREE.EventDispatcher<{ dispose: object }>[])
          shared.addEventListener('dispose', () => lost.push(state[0]))
    }
    ann.carried.dispose()
    expect(lost).toEqual([])
  })

  test('leave nothing behind, neither in the realm nor on the graphics card', () => {
    const hands = new Hands()
    const realm = new THREE.Scene().add(hands.carried.group)
    const left = new Set<unknown>()
    const watch = (thing: THREE.EventDispatcher<{ dispose: object }>) => {
      left.add(thing)
      thing.addEventListener('dispose', () => left.delete(thing))
    }
    for (const state of everything) for (const part of hands.show(...state).seen) watch(part as never)
    watch(hands.show('bow', { draw: 1 }).seen[1].geometry as never)
    expect(left.size).toBeGreaterThan(15)
    hands.carried.dispose()
    expect([realm.children.length, left.size]).toEqual([0, 0])
  })
})

test('the glow of a lamp is light, and throws no shadow', () => {
  const lamp = new Hands()
  lamp.carried.shadow = true
  const parts = lamp.show('lamp', {}, { lit: true }).seen
  const shadows = (glow: boolean) => parts.filter(p => p instanceof THREE.Sprite === glow).map(p => p.castShadow)
  expect([shadows(true), new Set(shadows(false))]).toEqual([[false], new Set([true])])
})
