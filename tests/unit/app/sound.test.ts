// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { $ } from '../../../web/src/app/dom.ts'
import { audible, Sound } from '../../../web/src/app/sound.ts'
import { EngineSound } from '../../../web/src/game/engine-sound.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { WeatherSound } from '../../../web/src/game/weather.ts'
import { openPage, speakers } from './setup.ts'

const box = () => $<HTMLInputElement>('sound')

beforeEach(openPage)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('rain and engines', () => {
  test.each(['pointerup', 'keydown'])('start with your first %s, because browsers wait for that', event => {
    const { resume } = speakers()
    const rain = vi.spyOn(WeatherSound.prototype, 'update')
    const engines = vi.spyOn(EngineSound.prototype, 'update')
    const sound = new Sound()
    const s = { objects: { cars: new Map() } } as Session
    const listen = () => {
      sound.weather()
      sound.engines(s, 0, false)
      return [rain.mock.calls.length, engines.mock.calls.length]
    }
    expect(listen()).toEqual([0, 0])
    dispatchEvent(new Event(event))
    expect(resume).toHaveBeenCalled()
    expect(listen()).toEqual([1, 1])
  })

  test('are heard while you play', () => {
    $('home').hidden = true
    expect(audible()).toBe(true)
  })

  test('rest while the start page is open', () => {
    expect(audible()).toBe(false)
  })

  test('rest while the tab is hidden', () => {
    $('home').hidden = true
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    expect(audible()).toBe(false)
  })

  test('rest when you have switched sound off', () => {
    $('home').hidden = true
    box().checked = false
    expect(audible()).toBe(false)
  })
})

test('weapons are heard after your first touch, and rest when the rain does', () => {
  speakers()
  $('home').hidden = true
  const sound = new Sound()
  expect(sound.weapons).toBeUndefined()
  dispatchEvent(new Event('pointerup'))
  expect(sound.weapons).toBeDefined()
  box().checked = false
  expect(sound.weapons).toBeUndefined()
})

test('a horn is two notes, softer from afar, and not heard from very far', () => {
  speakers()
  const sound = new Sound()
  const tone = vi.spyOn(sound, 'tone')
  const heard = (far: number) => {
    tone.mockClear()
    sound.horn(far)
    return tone.mock.calls.map(([hz, , , loud]) => [hz, loud])
  }
  expect(heard(2)).toEqual([
    [392, 1],
    [494, 1],
  ])
  expect(heard(24).map(([, loud]) => loud)).toEqual([0.25, 0.25])
  expect(heard(150)).toEqual([])
})

describe('notes', () => {
  test('play when sound is on, and not when it is off', () => {
    const { notes } = speakers()
    const sound = new Sound()
    sound.tone(880, 0.5, 0.25)
    box().checked = false
    sound.tone(220, 0.5)
    expect(notes).toEqual([{ hz: 880, from: 2.25, to: 2.75 }])
  })

  test('thunder rolls when sound is on, and not when it is off', () => {
    speakers()
    const thunder = vi.spyOn(WeatherSound.prototype, 'thunder')
    const sound = new Sound()
    dispatchEvent(new Event('keydown'))
    sound.thunder(1, 0.5)
    box().checked = false
    sound.thunder(2, 0.5)
    expect(thunder.mock.calls).toEqual([[1, 0.5]])
  })

  test('a browser without sound plays on in silence', () => {
    const sound = new Sound()
    expect(() => {
      sound.tone(880, 0.1)
      sound.thunder(1, 1)
      sound.weather()
    }).not.toThrow()
  })
})
