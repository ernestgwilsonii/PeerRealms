// @vitest-environment happy-dom
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { BuildBar } from '../../../web/src/app/build-bar.ts'
import { $ } from '../../../web/src/app/dom.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import { Builder, palette } from '../../../web/src/game/build.ts'
import { openPage } from './setup.ts'

let builder: Builder
let bar: BuildBar
const travel = {} as Travel
const camera = new THREE.PerspectiveCamera()

beforeEach(() => {
  openPage()
  travel.session = { canBuild: true } as Travel['session']
  builder = new Builder()
  bar = new BuildBar(builder, travel, camera)
})
afterEach(() => vi.restoreAllMocks())

const buttons = () => [...$('pieces').querySelectorAll('button')]
const marked = () => buttons().filter(b => b.getAttribute('aria-pressed') === 'true')
const press = (name: string) => [...$('tools').querySelectorAll('button')].find(b => b.textContent === name)!.click()

test('the bar comes up with build mode, and goes with it', () => {
  bar.set(true)
  expect([bar.on, builder.on]).toEqual([true, true])
  expect($('palette').hidden).toBe(false)
  expect($('b-build').getAttribute('aria-pressed')).toBe('true')
  // The chat makes room for the bar.
  expect($('hud').classList.contains('building')).toBe(true)
  bar.set(false)
  expect($('hud').classList.contains('building')).toBe(false)
  expect([bar.on, builder.on]).toEqual([false, false])
  expect($('palette').hidden).toBe(true)
  expect($('b-build').getAttribute('aria-pressed')).toBe('false')
})

test.each([
  ['the realm does not let you', { canBuild: false }],
  ['you are in no realm', undefined],
])('you cannot build while %s', (_, session) => {
  bar.set(true)
  travel.session = session as Travel['session']
  bar.set(true)
  expect(builder.on).toBe(false)
  expect($('palette').hidden).toBe(true)
})

test('the piece you choose is the one you build with, and is marked', () => {
  expect(buttons()).toHaveLength(palette.length)
  expect(marked()).toEqual([buttons()[0]])
  const gate = palette.findIndex(p => p.kind === 'peergate')
  buttons()[gate].click()
  expect(builder.piece).toBe(palette[gate])
  expect(marked()).toEqual([buttons()[gate]])
})

test('keys and gamepads go through the pieces one by one, and round at both ends', () => {
  const names = [1, 1, -1, -1, -1, -1, 1, 1].map(by => {
    bar.step(by)
    expect(marked()).toEqual([buttons()[palette.indexOf(bar.piece)]])
    return bar.piece.name
  })
  expect(names).toEqual(['Wall', 'Brick', 'Wall', 'Block', 'PeerGate', 'Sign', 'PeerGate', 'Block'])
})

test('the bar goes along with them, because half of the pieces are out of sight', () => {
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
  bar.step(-1)
  expect(scroll.mock.contexts).toEqual(marked())
})

test('colour and direction go to the builder too', () => {
  const color = $('tools').querySelector('input')!
  color.value = '#ff0000'
  color.dispatchEvent(new Event('input'))
  expect(builder.color).toBe('#ff0000')
  press('Turn')
  expect(builder.turn).toBe(45)
  for (let i = 0; i < 7; i++) press('Turn')
  expect(builder.turn).toBe(0)
})

test('the field shows the colour you build with, also when that was chosen elsewhere', () => {
  const color = $('tools').querySelector('input')!
  expect([color.value, bar.color]).toEqual([builder.color, builder.color])
  bar.color = '#00ff00'
  expect([color.value, builder.color, bar.color]).toEqual(['#00ff00', '#00ff00', '#00ff00'])
})

test('Place and Remove mean the realm you are in, and nothing between two realms', () => {
  const place = vi.spyOn(builder, 'place').mockResolvedValue()
  const remove = vi.spyOn(builder, 'remove').mockReturnValue()
  const both = () => {
    press('Place')
    press('Remove')
  }
  both()
  expect(place).toHaveBeenCalledExactlyOnceWith(travel.session)
  expect(remove).toHaveBeenCalledExactlyOnceWith(travel.session, camera)
  travel.session = undefined
  both()
  expect([place, remove].map(f => f.mock.calls.length)).toEqual([1, 1])
})
