// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { PeerGate } from '../../../web/src/game/peergate.ts'
import type { Thing } from '../../../web/src/game/types.ts'
import { shade, standIns, used } from './setup.ts'

beforeEach(standIns)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const gate = (more: Partial<Thing> = {}) =>
  new PeerGate({ id: 'g', kind: 'peergate', pos: [10, 0, -20], size: [3, 4, 0.4], ...more })
type Place = [number, number, number]

describe('stepping through a PeerGate', () => {
  /** Places are seen from the foot of the gate: sideways, up, and towards you. */
  const through = (g: PeerGate, from: Place, to: Place) => {
    const [a, b] = [from, to].map(p => new THREE.Vector3(...p).add(new THREE.Vector3(...g.thing.pos)))
    return g.crossed(a, b)
  }

  test('works from both sides, straight or at an angle', () => {
    expect(through(gate(), [0, 0.9, 0.5], [0, 0.9, -0.5])).toBe(true)
    expect(through(gate(), [0, 0.9, -0.5], [0, 0.9, 0.5])).toBe(true)
    expect(through(gate(), [-2, 0.9, 1], [1, 0.9, -1])).toBe(true)
  })

  test('works at the speed of a fast car', () => {
    expect(through(gate(), [0.5, 0.9, 6], [0.5, 0.9, -6])).toBe(true)
  })

  test('happens as soon as you touch the light', () => {
    expect(through(gate(), [0, 0.9, 0.4], [0, 0.9, 0.3])).toBe(false)
    expect(through(gate(), [0, 0.9, 0.3], [0, 0.9, 0.2])).toBe(true)
  })

  test('does not happen beside it, above it, or in front of it', () => {
    expect(through(gate(), [1.6, 0.9, 0.5], [1.6, 0.9, -0.5])).toBe(false)
    expect(through(gate(), [-1.6, 0.9, 0.5], [-1.6, 0.9, -0.5])).toBe(false)
    expect(through(gate(), [0, 4.9, 0.5], [0, 4.9, -0.5])).toBe(false)
    expect(through(gate(), [0, 0.9, 3], [0, 0.9, 2])).toBe(false)
  })

  test('follows the size and the direction of the gate', () => {
    const wide = gate({ size: [8, 5, 0.4] })
    expect(through(wide, [3.5, 0.9, 0.5], [3.5, 0.9, -0.5])).toBe(true)
    const turned = gate({ rot: [0, 90, 0] })
    expect(through(turned, [0.5, 0.9, 1.2], [-0.5, 0.9, 1.2])).toBe(true)
    expect(through(turned, [1, 0.9, 0.5], [1, 0.9, -0.5])).toBe(false)
  })

  test('works for a gate without a size of its own', () => {
    expect(through(gate({ size: undefined }), [1.4, 0.9, 0.5], [1.4, 0.9, -0.5])).toBe(true)
  })
})

test('its ring shines when somebody answers on the other side, and goes out when nobody does', () => {
  const g = gate()
  const ring = (g.group.children[0] as THREE.Mesh).material as THREE.MeshStandardNodeMaterial
  const light = (state: PeerGate['state']) => {
    g.set(state)
    return Math.max(...shade(ring.emissiveNode))
  }
  const idle = light('idle')
  expect(light('open')).toBeGreaterThan(idle * 1.5)
  expect(light('closed')).toBeLessThan(idle / 10)
})

describe('the sign above it', () => {
  test('says where it leads, and whether anybody is there', () => {
    const g = gate({ text: 'Garden' })
    g.set('checking')
    g.set('open')
    g.set('closed')
    expect(used('fillText')).toEqual(['Garden', 'Garden · connecting…', 'Garden', 'Garden · offline'])
    expect(g.group.children.filter(c => c instanceof THREE.Sprite)).toHaveLength(1)
  })

  test('has a name even when its maker gave none', () => {
    expect(gate().title).toBe('PeerGate')
  })
})
