// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { beforeEach, expect, test } from 'vitest'
import { BuildBar } from '../../../web/src/app/build-bar.ts'
import { $ } from '../../../web/src/app/dom.ts'
import { hint } from '../../../web/src/app/hud.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import { Builder, palette } from '../../../web/src/game/build.ts'
import { openPage } from './setup.ts'

let builder: Builder
let bar: BuildBar
const travel = {} as Travel

beforeEach(() => {
  openPage()
  travel.session = { canBuild: true } as Travel['session']
  builder = new Builder()
  bar = new BuildBar(builder, travel, new THREE.PerspectiveCamera())
})

const buttons = () => [...$('pieces').querySelectorAll('button')]

test('the bar comes up with build mode, and goes with it', () => {
  bar.set(true)
  expect(builder.on).toBe(true)
  expect($('palette').hidden).toBe(false)
  expect($('b-build').getAttribute('aria-pressed')).toBe('true')
  // Phones make room for the bar.
  expect($('hud').classList.contains('building')).toBe(true)
  expect($('hint').textContent).toMatch(/^Choose a piece · click to aim.*Esc frees the mouse$/)
  hint('something else')
  bar.set(false)
  expect($('hud').classList.contains('building')).toBe(false)
  expect($('hint').textContent).toBe('something else')
  expect(builder.on).toBe(false)
  expect($('palette').hidden).toBe(true)
  expect($('b-build').getAttribute('aria-pressed')).toBe('false')
})

test('you cannot build where the realm does not let you', () => {
  travel.session!.canBuild = false
  bar.set(true)
  expect(builder.on).toBe(false)
  expect($('palette').hidden).toBe(true)
})

test('the piece you choose is the one you build with, and is marked', () => {
  expect(buttons()).toHaveLength(palette.length)
  const pressed = () => buttons().filter(b => b.getAttribute('aria-pressed') === 'true')
  expect(pressed()).toEqual([buttons()[0]])
  const gate = palette.findIndex(p => p.kind === 'peergate')
  buttons()[gate].click()
  expect(builder.piece).toBe(palette[gate])
  expect(pressed()).toEqual([buttons()[gate]])
})

test('colour and direction go to the builder too', () => {
  const color = $('tools').querySelector('input')!
  color.value = '#ff0000'
  color.dispatchEvent(new Event('input'))
  expect(builder.color).toBe('#ff0000')
  const [turn] = $('tools').querySelectorAll('button')
  turn.click()
  expect(builder.turn).toBe(45)
  for (let i = 0; i < 7; i++) turn.click()
  expect(builder.turn).toBe(0)
})
