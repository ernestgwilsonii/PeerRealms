// @vitest-environment happy-dom
/** Holding things, with the real characters and their real moves: where the thing is, and what their hands do. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import * as THREE from 'three/webgpu'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { DRAWN, Hold, type Holding } from '../../../../web/src/game/arms/hold.ts'
import { type ArmId, model } from '../../../../web/src/game/arms/models.ts'
import { type Person, person } from '../../../../web/src/game/avatars.ts'
import { Crouch } from '../../../../web/src/game/crouch.ts'
import { gltf } from '../../../../web/src/game/gltf.ts'
import { STEEPEST } from '../../../../web/src/input/axes.ts'
import { root } from '../../../helpers/core.ts'
import { standIns } from '../setup.ts'

const people: Person[] = JSON.parse(readFileSync(join(root, 'web/public/people/people.json'), 'utf8'))
/** All women have the same bones and moves, and so have all men. */
const [woman, man] = ['women', 'men'].map(moves => people.find(p => p.moves === moves)!.id)

beforeAll(async () => {
  await standIns()
  // Pictures need a browser, and change nothing about the bodies. This takes the place of what loads them.
  gltf.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }) as never)
  vi.mocked(gltf.loadAsync).mockImplementation(url => {
    const { buffer, byteOffset, byteLength } = readFileSync(join(root, 'web/public', url))
    return gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer, '')
  })
})

type Side = 'R' | 'L'
type Spot = THREE.Vector3Tuple
type Body = Awaited<ReturnType<typeof person>>
/** What else somebody does: a move and how many seconds they are into it, whether they duck, and where they look. */
interface Moment {
  move?: string
  at?: number
  duck?: boolean
  /** To the left of where their hips point, and up, in radians. */
  aside?: number
  pitch?: number
  /** How far they have taken it out, from 0 to 1. */
  out?: number
}

const { radToDeg } = THREE.MathUtils
/** Where somebody looks. */
const looks = ({ aside = 0, pitch = 0 }: Moment) =>
  new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - pitch, aside)

/** Somebody at the origin, whose hips point along z. Places are in metres. */
class Someone {
  hold: Hold
  private body: THREE.Object3D
  private crouch: Crouch
  private mixer: THREE.AnimationMixer
  private clips: Body['moves']

  constructor({ root, moves }: Body) {
    this.body = clone(root)
    this.hold = new Hold(this.body)
    this.crouch = new Crouch(this.body)
    this.mixer = new THREE.AnimationMixer(this.body)
    this.clips = moves
  }

  /** One picture of them with nothing in their hands. */
  moves({ move = 'Idle', at = 0, duck = false }: Moment = {}) {
    this.hold.undo()
    this.crouch.undo()
    this.mixer.stopAllAction()
    this.mixer.clipAction(this.clips.get(move)!.clip).play()
    this.mixer.setTime(at)
    if (duck) this.crouch.bend(1, move === 'Idle' ? 0 : 1)
    this.body.updateMatrixWorld()
    return this
  }

  /** One picture of them in the order of the game: the move, ducking, and then what they hold. */
  holds(what: ArmId, how: Partial<Holding> = {}, moment: Moment = {}) {
    this.moves(moment)
    const { aside = 0, pitch = 0, out = 1 } = moment
    this.hold.pose(out, { what, up: 0, draw: 0, load: 0, kick: 0, own: 0, ...how }, aside, pitch)
    this.body.updateMatrixWorld()
    return this
  }

  bone = (name: string) => this.body.getObjectByName(`Bip01${name}`)!
  /** Where the joint is that this bone turns in. */
  at = (name: string) => new THREE.Vector3().setFromMatrixPosition(this.bone(name).matrixWorld)
  /** Between their eyes. */
  eyes = () => this.at('_REye').lerp(this.at('_LEye'), 0.5)
  /** Shoulder, elbow and wrist. */
  arm = (side: Side) => ['UpperArm', 'Forearm', 'Hand'].map(part => this.at(`_${side}_${part}`))

  /** Every bone, as numbers. */
  bones() {
    const all: number[] = []
    this.body.traverse(o => {
      if (o.name.startsWith('Bip01')) all.push(...o.position.toArray(), ...o.quaternion.toArray())
    })
    return all
  }

  /** Where all their joints are, down to the finger tips. */
  joints() {
    const all: THREE.Vector3[] = []
    this.body.traverse(o => {
      if (o.name.startsWith('Bip01')) all.push(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld))
    })
    return all
  }

  /** The middle of a closed hand: between the joints of its four fingers. */
  fist(side: Side) {
    const joints = [1, 2, 3, 4].flatMap(f => ['', 1, 2].map(j => this.at(`_${side}_Finger${f}${j}`)))
    return joints.reduce((sum, joint) => sum.add(joint)).divideScalar(joints.length)
  }

  /** How long an arm is, and how much of that is between shoulder and wrist. At 1 it is straight. */
  reach(side: Side) {
    const [shoulder, elbow, wrist] = this.arm(side)
    const long = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist)
    return { long, straight: shoulder.distanceTo(wrist) / long }
  }

  /** Where a place on the thing is. */
  on(place: Spot) {
    const { at, turn } = this.hold.place
    return new THREE.Vector3(...place).applyQuaternion(turn).addScaledVector(at, 0.01)
  }

  /** Where the thing points. */
  points = () => looks({}).applyQuaternion(this.hold.place.turn)

  /** How far to the left and up from the middle of their own picture they see a place on the thing, in degrees. */
  sees(place: Spot, { aside = 0, pitch = 0 }: Moment = {}) {
    const picture = new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, aside, 0, 'YXZ'))
    const { x, y, z } = this.on(place).addScaledVector(this.hold.eyes, -0.01).applyQuaternion(picture.invert())
    return { left: radToDeg(Math.atan2(x, z)), high: radToDeg(Math.atan2(y, Math.hypot(x, z))) }
  }

  /** How far a finger is bent in the two joints next to the hand, in radians. The thumb is 0. */
  bent(side: Side, finger: number) {
    const joints = ['Hand', ...['', 1, 2].map(j => `Finger${finger}${j}`)].map(part => this.at(`_${side}_${part}`))
    const [hand, first, second] = joints.slice(1).map((joint, i) => joint.clone().sub(joints[i]))
    return hand.angleTo(first) + first.angleTo(second)
  }

  /** How far a bone is turned around its own length, in radians. */
  twist(name: string) {
    const { x, w } = this.bone(name).quaternion
    return 2 * Math.atan(x / w)
  }
}

/** Where each hand belongs on a thing, the leading one first. The string of a bow goes back as it is drawn. */
function places(what: ArmId, draw = 0): [Side, Spot][] {
  const [x, y, z] = model(what).support
  const handle: Spot = [0, 0, 0]
  if (what === 'lamp') return [['R', handle]]
  if (what === 'bow')
    return [
      ['L', handle],
      ['R', [x, y, z - (draw * DRAWN) / 100]],
    ]
  return [
    ['R', what === 'barrel' ? [-x, y, z] : handle],
    ['L', [x, y, z]],
  ]
}

const ways: [string, ArmId, Partial<Holding>][] = [
  ['a ready pistol', 'pistol', {}],
  ['an aimed pistol', 'pistol', { up: 1 }],
  ['a pistol that fires', 'pistol', { up: 1, kick: 1 }],
  ['a ready rifle', 'rifle', {}],
  ['an aimed rifle', 'rifle', { up: 1 }],
  ['a ready bow', 'bow', {}],
  ['an aimed bow', 'bow', { up: 1 }],
  ['a half drawn bow', 'bow', { up: 1, draw: 0.5 }],
  ['a drawn bow', 'bow', { up: 1, draw: 1 }],
  ['a lamp', 'lamp', {}],
  ['a raised lamp', 'lamp', { up: 1 }],
  ['a keg', 'barrel', {}],
]
const weapons = ['pistol', 'rifle', 'bow'] as const
/** Standing, some moments of a step and of running, and ducked. */
const moments: Moment[] = [
  {},
  ...[0, 0.3, 0.6, 0.9].map(at => ({ move: 'Walk', at })),
  ...[0, 0.2, 0.4, 0.6].map(at => ({ move: 'Run', at })),
  { duck: true },
  ...[0, 0.3, 0.6, 0.9].map(at => ({ move: 'Walk', at, duck: true })),
]
/** All of them, while they look ahead and to both sides, and up and down as far as this. */
const views = (...pitches: number[]) =>
  moments.flatMap(m => [-1.1, 0, 1.1].flatMap(aside => pitches.map(pitch => ({ ...m, aside, pitch }))))

/** Loading, from the first moment to the last one. */
function film(who: Someone, what: ArmId, how: Partial<Holding> = {}, moment: Moment = {}) {
  const side = what === 'bow' ? 'R' : 'L'
  return Array.from({ length: 199 }, (_, i) => {
    const load = (i + 1) / 200
    const hand = who.holds(what, { ...how, load }, moment).fist(side)
    const { place, off, racked } = who.hold
    return {
      load,
      hand,
      hip: hand.distanceTo(who.at(`_${side}_Thigh`)),
      /** The hand, and how far what it brings is from its place. Both are seen from the weapon. */
      there: hand
        .clone()
        .sub(who.on([0, 0, 0]))
        .applyQuaternion(place.turn.clone().invert()),
      off: off.clone().divideScalar(100),
      racked,
    }
  })
}

describe.each([
  ['a woman', woman],
  ['a man', man],
])('%s', (_, look) => {
  let who: Someone
  beforeEach(async () => {
    who = new Someone(await person(look))
  })

  test.each(ways)('has their hands on %s wherever they look, also while they walk, run or duck', (_, what, how) => {
    for (const view of views(-1.4, -0.7, 0, 0.35)) {
      who.holds(what, how, view)
      for (const [side, place] of places(what, how.draw)) {
        // An arm that is too short leaves the hand a little farther back on the thing. On a keg, hands are open.
        const near = who.reach(side).straight > 0.999 ? 0.14 : what === 'barrel' ? 0.06 : 0.04
        expect(who.fist(side).distanceTo(who.on(place))).toBeLessThan(near)
      }
    }
  })

  test('has a hand on the string of a bow that they aim, but do not draw yet', () => {
    for (const duck of [false, true]) {
      who.holds('bow', { up: 1 }, { duck })
      expect(who.fist('R').distanceTo(who.on(model('bow').support))).toBeLessThan(0.04)
    }
  })

  test('closes their fingers around it, the first one only loosely when it is at a trigger', () => {
    for (const [name, what, how] of ways) {
      const hands = places(what).map(([side]) => side)
      const all = () => hands.map(side => [0, 1, 2, 3, 4].map(finger => who.bent(side, finger)))
      const [open, closed] = [who.moves() && all(), who.holds(what, how) && all()]
      for (const [i, hand] of closed.entries())
        for (const [f, bent] of hand.entries()) expect(bent - open[i][f], name).toBeGreaterThan(0.4)
      if (what !== 'pistol' && what !== 'rifle') continue
      const [, first, ...others] = closed[0]
      expect(Math.min(...others) - first, name).toBeGreaterThan(0.5)
    }
  })

  test('opens a hand a little for what it brings, and never bends a thumb across it', () => {
    for (const what of weapons) {
      const [held, brings] = [0, 0.4].map(load => {
        who.holds(what, { load })
        return [0, 1, 2, 3, 4].map(finger => who.bent(what === 'bow' ? 'R' : 'L', finger))
      })
      for (const finger of [1, 2, 3, 4]) expect(held[finger] - brings[finger]).toBeGreaterThan(0.1)
      expect(brings[0]).toBeLessThan(2)
    }
  })

  test.each(weapons)('aims a %s exactly where they look, close below their eyes', what => {
    for (const view of views(-STEEPEST, -0.7, 0, 0.7, STEEPEST)) {
      who.holds(what, { up: 1 }, view)
      expect(radToDeg(who.points().angleTo(looks(view)))).toBeLessThan(1)
      if (view.pitch) continue
      const below = who.eyes().y - who.on(model(what).muzzle).y
      expect(below).toBeGreaterThan(0.05)
      expect(below).toBeLessThan(0.15)
    }
  })

  test.each(weapons)('holds a %s low until it is needed, and raises it evenly', what => {
    const below = [0, 0.25, 0.5, 0.75, 1].map(up => who.holds(what, { up }).eyes().y - who.on([0, 0, 0]).y)
    expect(below[0]).toBeGreaterThan(0.25)
    const steps = below.slice(1).map((now, i) => below[i] - now)
    expect(Math.min(...steps)).toBeGreaterThan(0.02)
    expect(Math.max(...steps)).toBeLessThan(2 * Math.min(...steps))
  })

  test('points a pistol and a rifle up until they aim, also when they look down a little', () => {
    for (const what of ['pistol', 'rifle'] as const)
      for (const view of views(-0.7, 0, 0.35)) expect(who.holds(what, {}, view).points().y).toBeGreaterThan(0.2)
  })

  test('turns their face to where they look, all the way aside and most of the way up', () => {
    for (const [name, what, how] of ways)
      for (const view of views(-0.7, 0.7)) {
        const before = who.moves(view).bone('_Head').getWorldQuaternion(new THREE.Quaternion())
        const after = who.holds(what, how, view).bone('_Head').getWorldQuaternion(new THREE.Quaternion())
        const face = looks({}).applyQuaternion(after.multiply(before.invert()))
        expect(Math.atan2(face.x, face.z), name).toBeCloseTo(view.aside)
        const part = Math.asin(face.y) / view.pitch
        expect(part, name).toBeGreaterThan(0.6)
        expect(part, name).toBeLessThan(1)
      }
  })

  test('leans back a little to look up, and forward to look down', () => {
    const [down, level, up] = [-0.7, 0, 0.7].map(pitch => who.holds('pistol', { up: 1 }, { pitch }).at('_Neck').z)
    for (const lean of [down - level, level - up]) {
      expect(lean).toBeGreaterThan(0.04)
      expect(lean).toBeLessThan(0.12)
    }
  })

  test('has the left shoulder ahead to aim a rifle, and more so to draw a bow', () => {
    for (const aside of [-1.1, 0, 1.1]) {
      const [pistol, rifle, bow] = weapons.map(what => {
        who.holds(what, { up: 1, draw: what === 'bow' ? 1 : 0 }, { aside })
        return who.arm('L')[0].sub(who.arm('R')[0]).dot(looks({ aside }))
      })
      expect(Math.abs(pistol)).toBeLessThan(0.1)
      expect(rifle).toBeGreaterThan(0.15)
      expect(bow).toBeGreaterThan(rifle + 0.05)
    }
  })

  test('knows how far their chest is turned from where they look, also while they take something out', () => {
    for (const [name, what, how] of ways)
      for (const aside of [-1.1, 0, 1.1]) {
        const turned = (out: number) => {
          const [left, right] = (['L', 'R'] as const).map(side => who.holds(what, how, { aside, out }).arm(side)[0])
          return Math.atan2(right.z - left.z, left.x - right.x) - aside * out
        }
        for (const out of [0.5, 1]) {
          const more = turned(out) - turned(0)
          expect(Math.abs(who.holds(what, how, { aside, out }).hold.chest - more), name).toBeLessThan(0.1)
        }
      }
  })

  test('bends their elbows to the outside', () => {
    for (const [name, what, how] of ways)
      for (const view of views(-0.7, 0, 0.35)) {
        who.holds(what, how, view)
        for (const [side] of places(what)) {
          const [shoulder, elbow, wrist] = who.arm(side)
          const between = new THREE.Line3(shoulder, wrist).closestPointToPoint(elbow, false, new THREE.Vector3())
          const outside = looks({ aside: view.aside + (side === 'L' ? Math.PI / 2 : -Math.PI / 2) })
          expect(elbow.sub(between).dot(outside), name).toBeGreaterThan(-0.05)
        }
      }
  })

  test('leaves their legs to the move, so that their feet stay where they stand', () => {
    const feet = () => ['_L_Foot', '_R_Foot'].map(who.at)
    for (const [name, what, how] of ways)
      for (const view of views(-0.7, 0, 0.7)) {
        const before = who.moves(view) && feet()
        who.holds(what, how, view)
        for (const [i, foot] of feet().entries()) expect(foot.distanceTo(before[i]), name).toBeLessThan(0.01)
      }
  })

  test('keeps the elbow at the string of a bow on its side while they walk, jog or run, wherever they look', () => {
    for (const [name, what, how] of ways)
      for (const move of ['Walk', 'Jog', 'Run'])
        for (const pitch of [-0.7, 0, 0.7, 1]) {
          if (what !== 'bow') continue
          const elbow = (i: number) => who.holds(what, how, { move, at: i / 60, pitch }).arm('R')[1]
          for (let i = 1; i < 45; i++) expect(elbow(i).distanceTo(elbow(i - 1)), `${name}: ${move}`).toBeLessThan(0.1)
        }
  })

  test('never turns a forearm over from one picture to the next', () => {
    const slowly: [string, (t: number) => Someone][] = [
      ...weapons.flatMap((what): [string, (t: number) => Someone][] => [
        [`raises a ${what}`, up => who.holds(what, { up })],
        [`looks up with a ${what}`, t => who.holds(what, { up: 1 }, { pitch: 2 * t - 1 })],
        [`loads a ${what}`, load => who.holds(what, { load })],
        [`jogs with a ${what}`, at => who.holds(what, {}, { move: 'Jog', at })],
        [`runs with a ${what}`, at => who.holds(what, {}, { move: 'Run', at })],
      ]),
      ['draws a bow', draw => who.holds('bow', { up: 1, draw })],
      ['looks up with a drawn bow', t => who.holds('bow', { up: 1, draw: 1 }, { pitch: 2 * t - 1 })],
    ]
    const wrong: string[] = []
    for (const [name, picture] of slowly) {
      let before: THREE.Quaternion[] | undefined
      for (let i = 0; i < 200; i++) {
        picture(i / 200)
        const now = ['R', 'L'].map(side => who.bone(`_${side}_Forearm`).getWorldQuaternion(new THREE.Quaternion()))
        if (before?.some((turn, j) => turn.angleTo(now[j]) > 1)) wrong.push(`${name}: ${i / 200}`)
        before = now
      }
    }
    expect(wrong).toEqual([])
  })

  test('never wrings the skin of an arm: elbow and wrist share what a hand has to turn', () => {
    for (const [name, what, how] of ways)
      for (const view of views(-0.7, 0, 0.35)) {
        who.holds(what, how, view)
        for (const [side] of places(what)) {
          const [elbow, wrist] = ['Forearm', 'Hand'].map(part => who.twist(`_${side}_${part}`))
          // In the moves only the wrist is turned, by about 80 degrees. What is more than that, they share.
          expect(wrist - (side === 'R' ? 1.4 : -1.4), name).toBeCloseTo(elbow, 5)
          // Half a turn would close the skin like the paper of a sweet.
          expect(Math.abs(elbow), name).toBeLessThan(0.4 * Math.PI)
        }
      }
  })

  test('draws the string of a bow back to their face', () => {
    const [half, whole] = [0.5, 1].map(draw => who.holds('bow', { up: 1, draw }).on([0, 0, 0]).z - who.fist('R').z)
    expect(whole - half).toBeCloseTo(DRAWN / 200)
    expect(who.fist('R').distanceTo(who.eyes())).toBeLessThan(0.15)
  })

  test('feels a shot of a pistol, less one of a rifle, and none of a bow', () => {
    for (const view of [{}, { aside: 1.1, pitch: 0.7 }]) {
      const [pistol, rifle, bow] = weapons.map(what => {
        const [rest, half, shot] = [0, 0.5, 1].map(kick => {
          who.holds(what, { up: 1, kick }, view)
          return { back: -who.on([0, 0, 0]).dot(looks(view)), up: radToDeg(Math.asin(who.points().y)) }
        })
        // It comes to rest evenly.
        expect(half.back).toBeCloseTo((rest.back + shot.back) / 2, 4)
        expect(half.up).toBeCloseTo((rest.up + shot.up) / 2, 0)
        return { back: shot.back - rest.back, up: shot.up - rest.up }
      })
      expect(pistol.back).toBeGreaterThan(rifle.back)
      expect(rifle.back).toBeGreaterThan(0.01)
      expect(pistol.up).toBeGreaterThan(5)
      expect(rifle.up).toBeGreaterThan(1)
      expect(rifle.up).toBeLessThan(3)
      for (const still of [bow.back, bow.up]) expect(still).toBeCloseTo(0, 5)
    }
  })

  test('keeps a lamp and a keg upright wherever they look, and has the left arm free with a lamp', () => {
    const left = () =>
      ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger1'].map(part => who.bone(`_L_${part}`).quaternion.toArray())
    for (const view of views(-0.7, 0, 0.7)) {
      const free = who.moves(view) && left()
      for (const [name, what, how] of ways) {
        if (what !== 'lamp' && what !== 'barrel') continue
        who.holds(what, how, view)
        expect(new THREE.Vector3(0, 1, 0).applyQuaternion(who.hold.place.turn).y, name).toBeCloseTo(1, 5)
        if (what === 'lamp') expect(left()).toEqual(free)
      }
    }
  })

  test('sees from between the eyes of their body, and can tell which head is in the way there', () => {
    for (const view of views(0)) {
      const eyes = who.holds('lamp', {}, view).eyes()
      expect(eyes.distanceTo(who.hold.eyes.clone().divideScalar(100))).toBeLessThan(0.04)
    }
    expect(who.hold.head).toBe(who.bone('_Head'))
  })

  test.each(weapons)('sees the end of a %s at the same place of their own picture wherever they look', what => {
    for (const up of [0.5, 1]) {
      const { left, high } = who.holds(what, { up, own: 1 }).sees(model(what).muzzle)
      expect(Math.abs(high)).toBeLessThan(30) // in the picture, which is 68 degrees high
      for (const view of views(-0.7, 0, 0.7)) {
        const seen = who.holds(what, { up, own: 1 }, view).sees(model(what).muzzle, view)
        expect(Math.abs(seen.left - left)).toBeLessThan(10)
        expect(Math.abs(seen.high - high)).toBeLessThan(10)
      }
    }
  })

  test('sees what they aim nearer to the middle of their own picture, but not while they load it', () => {
    for (const what of ['pistol', 'rifle'] as const)
      for (const aside of [0, 1.1]) {
        const right = (how: Partial<Holding>) => -who.holds(what, how, { aside }).sees([0, 0, 0], { aside }).left
        expect(right({ up: 1, own: 1 })).toBeLessThan(right({ up: 1 }) * 0.6)
        expect(right({ up: 1, own: 1 })).toBeGreaterThan(1)
        expect(right({ own: 1 })).toBeCloseTo(right({}))
        expect(right({ up: 1, own: 1, load: 0.5 })).toBeCloseTo(right({ up: 1, load: 0.5 }))
      }
  })

  test('takes everything out without letting go of it, and begins where the move has their hands', () => {
    for (const [name, what, how] of ways)
      for (const moment of moments) {
        const view = { ...moment, aside: 1.1, pitch: 0.35 }
        const before = who.moves(view).joints()
        who.holds(what, how, { ...view, out: 0 })
        for (const [i, joint] of who.joints().entries()) expect(joint.distanceTo(before[i]), name).toBeLessThan(0.002)
        const [[side, place]] = places(what)
        for (const out of [0, 0.25, 0.5, 0.75]) {
          who.holds(what, how, { ...view, out })
          expect(who.fist(side).distanceTo(who.on(place)), name).toBeLessThan(0.06)
        }
      }
  })

  test('takes everything out without throwing an elbow about', () => {
    for (const [name, what, how] of ways)
      for (const pitch of [0, 0.7])
        for (const [side] of places(what)) {
          const elbow = (i: number) => who.holds(what, how, { pitch, out: i / 200 }).arm(side)[1]
          for (let i = 1; i <= 200; i++) expect(elbow(i).distanceTo(elbow(i - 1)), name).toBeLessThan(0.05)
        }
  })

  test.each(weapons)('takes a hand from the %s to the hip and back to load it, and never jumps', what => {
    for (const up of [0, 1])
      for (const duck of [false, true]) {
        const hand = who.holds(what, { up }, { duck }).fist(what === 'bow' ? 'R' : 'L')
        const all = film(who, what, { up }, { duck })
        expect(Math.min(...all.map(({ hip }) => hip))).toBeLessThan(0.27)
        for (const end of [all[0], all.at(-1)!]) {
          expect(end.hand.distanceTo(hand)).toBeLessThan(0.003)
          expect(end.hip).toBeGreaterThan(0.5)
        }
        for (const [i, now] of all.slice(1).entries()) expect(now.hand.distanceTo(all[i].hand)).toBeLessThan(0.04)
      }
  })

  test.each(weapons)(
    'gets what a %s needs from the side of their hip, not from their belly or behind their back',
    what => {
      const [name, side] = what === 'bow' ? ['_R_Thigh', -1] : ['_L_Thigh', 1]
      for (const duck of [false, true]) {
        const { hand } = film(who, what, {}, { duck }).reduce((a, b) => (b.hip < a.hip ? b : a))
        const { x, z } = hand.sub(who.at(name))
        expect(x * side).toBeGreaterThan(0.05)
        expect(Math.abs(z)).toBeLessThan(0.12)
      }
    },
  )

  test('has the magazine and the arrow in the hand that brings them', () => {
    const nock = new THREE.Vector3(...model('bow').support)
    for (const what of weapons) {
      const magazine = model(what).magazine?.attributes.position as THREE.BufferAttribute | undefined
      const place = magazine ? new THREE.Box3().setFromBufferAttribute(magazine) : new THREE.Box3(nock, nock)
      for (const { off, there } of film(who, what))
        if (off.length()) expect(place.distanceToPoint(there.clone().sub(off)), what).toBeLessThan(0.04)
    }
  })

  test.each(weapons)('lowers the %s that they aim while they load it', what => {
    const [before, half, after] = [0, 0.5, 0.999].map(load => who.holds(what, { up: 1, load }).on([0, 0, 0]).y)
    expect(before - half).toBeGreaterThan(0.05)
    expect(after).toBeCloseTo(before)
  })

  test.each(['pistol', 'rifle'] as const)('changes the magazine of a %s, and then its slide goes back', what => {
    const all = film(who, what)
    const gone = all.filter(({ off }) => off.length() > 0)
    for (const [i, { off }] of gone.entries()) {
      expect(off.distanceTo(gone[i - 1]?.off ?? new THREE.Vector3())).toBeLessThan(0.04)
      expect(off.y).toBeLessThan(0) // out of it downwards, and not through it
    }
    expect(gone.at(-1)!.off.length()).toBeLessThan(0.01)
    expect(Math.max(...gone.map(({ off }) => off.length()))).toBeGreaterThan(0.3)

    const back = all.filter(({ racked }) => racked > 0)
    expect(back[0].load).toBeGreaterThan(gone.at(-1)!.load)
    expect(back[0].racked).toBeLessThan(0.1)
    expect(back.at(-1)!.racked).toBe(1)
    for (const [i, { racked }] of back.slice(1).entries()) expect(racked).toBeGreaterThanOrEqual(back[i].racked)
    expect(all.at(-1)!.racked).toBe(0)
  })

  test('pulls the slide of a pistol back from above, with the elbow out to the side', () => {
    const back = film(who, 'pistol').filter(({ racked }) => racked > 0)
    for (const { there } of back) expect(there.y).toBeGreaterThan(0.06)
    expect(back[0].there.z - back.at(-1)!.there.z).toBeGreaterThan(0.03)
    const [shoulder, elbow, wrist] = who.holds('pistol', { load: 0.8 }).arm('L')
    const between = new THREE.Line3(shoulder, wrist).closestPointToPoint(elbow, false, new THREE.Vector3())
    expect(elbow.x - between.x).toBeGreaterThan(0.1)
    expect(elbow.y - between.y).toBeGreaterThan(-0.1)
  })

  test('takes the next arrow from the hip and puts it onto the string', () => {
    const all = film(who, 'bow')
    const brought = all.filter(({ off }) => off.length() > 0)
    expect(brought[0].hip).toBeLessThan(0.3)
    expect(brought.at(-1)).toBe(all.at(-1))
    expect(all.at(-1)!.off.length()).toBeLessThan(0.01)
    for (const { racked } of all) expect(racked).toBe(0)
  })

  test('stays in one piece, also when they look straight up, straight down or behind them', () => {
    const arms = () => (['R', 'L'] as const).map(side => who.reach(side))
    const before = who.moves() && arms()
    const everywhere = [-Math.PI, -2, 0, 2, Math.PI].flatMap(aside =>
      [-Math.PI / 2, -1, 0, 1, Math.PI / 2].map(pitch => ({ aside, pitch })),
    )
    const all = [{}, { up: 1, kick: 1 }, { up: 1, draw: 1 }, { up: 1, own: 1 }, { load: 0.3 }, { up: 1, load: 0.8 }]
    let short = 0
    for (const what of [...weapons, 'lamp', 'barrel'] as const)
      for (const how of all)
        for (const view of everywhere)
          for (const out of [0.5, 1]) {
            who.holds(what, how, { ...view, out })
            const { place, eyes, off, racked } = who.hold
            const numbers = [...who.bones(), ...place.at, ...place.turn, ...eyes, ...off, racked]
            expect(numbers.every(Number.isFinite)).toBe(true)
            for (const [i, { long, straight }] of arms().entries()) {
              expect(Math.abs(long - before[i].long)).toBeLessThan(0.002)
              if (straight > 0.999) short++
            }
          }
    expect(short).toBeGreaterThan(100) // Many times it is out of their reach.
  })

  test('has every bone exactly where it was once it is undone', () => {
    for (const [name, what, how] of ways)
      for (const moment of moments) {
        const before = who.moves(moment).bones()
        who.holds(what, how, { ...moment, aside: 1.1, pitch: 0.35 })
        expect(who.bones(), name).not.toEqual(before)
        who.hold.undo()
        expect(who.bones(), name).toEqual(before)
      }
  })
})

test('whoever has longer arms holds everything farther away', async () => {
  const both = [new Someone(await person(woman)), new Someone(await person(man))]
  const [hers, his] = both.map(who => who.moves().reach('R').long)
  expect(his / hers).toBeGreaterThan(1.1)
  for (const [name, what, how] of ways) {
    const [near, far] = both.map(who =>
      who
        .holds(what, how)
        .eyes()
        .distanceTo(who.on([0, 0, 0])),
    )
    expect(far / near, name).toBeCloseTo(his / hers, 1)
  }
})

test('a body without all of these bones is left alone', async () => {
  const { root, moves } = await person(woman)
  const body = clone(root)
  body.getObjectByName('Bip01_L_Finger42')!.removeFromParent()
  const who = new Someone({ root: body, moves })
  const before = who.bones()
  who.hold.pose(1, { what: 'pistol', up: 1, draw: 0, load: 0, kick: 0, own: 0 }, 0, 0)
  expect(who.bones()).toEqual(before)
  who.hold.undo()
  expect(who.bones()).toEqual(before)
})
