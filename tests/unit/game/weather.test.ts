// @vitest-environment happy-dom
import { isDeepStrictEqual } from 'node:util'
import { uniform } from 'three/tsl'
import * as THREE from 'three/webgpu'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { levels } from '../../../web/src/game/quality.ts'
import { air, forecast, Weather, WeatherSound } from '../../../web/src/game/weather.ts'
import { newRealm } from '../../../web/src/shared/new-realm.ts'
import { realmOf, shade, silentAudio } from './setup.ts'

/** Seconds on the clock when these tests begin: the start of a spell of weather. */
const NOON = 1_700_000_100
const SPELL = 300
const names = ['clear', 'cloudy', 'fog', 'rain', 'storm', 'snow']

const realm = (weather: string, biome = 'meadow', seed = 1) => realmOf({ sky: { weather }, terrain: { biome, seed } })
/** What the weather is called at this moment. Empty while it is changing into something else. */
const called = (r: ReturnType<typeof realm>, at: number) =>
  names.find(n => isDeepStrictEqual(forecast(realm(n), at), forecast(r, at))) ?? ''
/** The weather of the next hours, in the middle of each spell. */
const hours = (r: ReturnType<typeof realm>, spells = 200) =>
  Array.from({ length: spells }, (_, n) => called(r, NOON + (n + 0.5) * SPELL))

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/** Somebody who enters the realm at this moment and stays a while. */
function visitor(r: ReturnType<typeof realm>, at = NOON, eye = new THREE.Vector3()) {
  const weather = new Weather(r, levels.low, uniform(new THREE.Color()))
  const strikes: { at: number; delay: number; loud: number }[] = []
  weather.onThunder = (delay, loud) => strikes.push({ at: Date.now() / 1000, delay, loud })
  let frame = 0
  let brightest = 0
  const stay = (seconds: number, roof: () => boolean = () => false) => {
    for (const end = frame + seconds * 30; frame < end; frame++) {
      vi.setSystemTime((at + frame / 30) * 1000)
      weather.update(1 / 30, eye, roof)
      brightest = Math.max(brightest, air.flash.value)
    }
  }
  return {
    weather,
    strikes,
    stay,
    get brightest() {
      return brightest
    },
  }
}

describe('the forecast', () => {
  test('is the same for everybody at the same moment', () => {
    const [early, late] = [realm('changing'), realm('changing')]
    for (let s = 0; s < 3600; s += 5) {
      const seen = forecast(early, NOON + s)
      if (s > 3000) expect(forecast(late, NOON + s)).toEqual(seen)
    }
  })

  test('differs from realm to realm', () => {
    expect(hours(realm('changing', 'meadow', 1))).not.toEqual(hours(realm('changing', 'meadow', 2)))
  })

  test.each([
    ['meadow', ['clear', 'cloudy', 'fog', 'rain', 'storm']],
    ['city', ['clear', 'cloudy', 'fog', 'rain', 'storm']],
    ['desert', ['clear', 'cloudy', 'fog']],
    ['snow', ['clear', 'cloudy', 'fog', 'snow']],
  ])('changes in a %s realm between what fits there', (biome, fitting) => {
    expect([...new Set(hours(realm('changing', biome)))].sort()).toEqual(fitting)
  })

  test('changes little by little', () => {
    const r = realm('changing')
    let before = forecast(r, NOON)
    for (let s = 1; s < 40 * SPELL; s++) {
      const now = forecast(r, NOON + s)
      for (const [what, value] of Object.entries(now))
        expect(Math.abs(value - before[what as keyof typeof before])).toBeLessThan(0.04)
      before = now
    }
  })

  test('never changes when the realm has chosen its weather', () => {
    for (const name of names) expect(new Set(hours(realm(name), 20))).toEqual(new Set([name]))
    expect(new Set(hours(realmOf(), 20))).toEqual(new Set(['clear']))
  })
})

describe('lightning', () => {
  test('strikes at the same moment for everybody, and thunder follows', () => {
    const early = visitor(realm('storm'))
    early.stay(120)
    expect(early.brightest).toBeGreaterThan(0.8)
    expect(early.strikes.length).toBeGreaterThan(5)
    // Once for each flash, however long that is seen.
    for (const [i, { at }] of early.strikes.slice(1).entries()) expect(at - early.strikes[i].at).toBeGreaterThan(1)
    for (const { delay, loud } of early.strikes) {
      expect(delay).toBeGreaterThan(0.3)
      expect(loud).toBeGreaterThan(0.3)
      expect(loud).toBeLessThanOrEqual(1)
    }
    const late = visitor(realm('storm'), NOON + 60)
    late.stay(60)
    expect(late.strikes).toEqual(early.strikes.filter(s => s.at >= NOON + 60))
  })

  test('needs a storm', () => {
    const wet = visitor(realm('rain'))
    wet.stay(120)
    expect(wet.strikes).toEqual([])
    expect(wet.brightest).toBe(0)
  })
})

describe('in the realm', () => {
  test('the ground is wet or white from the moment you arrive, and dry again in the next realm', () => {
    visitor(realm('rain')).stay(0.1)
    expect([air.wet.value, air.white.value]).toEqual([1, 0])
    visitor(realm('snow')).stay(0.1)
    expect([air.wet.value, air.white.value]).toEqual([0, 1])
    visitor(realm('clear')).stay(0.1)
    expect([air.wet.value, air.white.value]).toEqual([0, 0])
  })

  test('a new city is dry, as clear weather should be', () => {
    visitor(realmOf(newRealm({ name: 'Mine', biome: 'city' }))).stay(0.1)
    expect(air.wet.value).toBe(0)
  })

  test('drops and flakes are only made where they can fall', () => {
    const made = (weather: string, biome?: string) => visitor(realm(weather, biome)).weather.group.children.length
    expect(['clear', 'cloudy', 'fog'].map(w => made(w))).toEqual([0, 0, 0])
    expect(['rain', 'storm', 'snow'].map(w => made(w))).toEqual([1, 1, 1])
    expect(['meadow', 'snow', 'desert'].map(biome => made('changing', biome))).toEqual([1, 1, 0])
  })

  test('drops are only drawn while it rains', () => {
    const r = realm('changing')
    const drops = (when: string) => {
      const { weather, stay } = visitor(r, NOON + (hours(r).indexOf(when) + 0.5) * SPELL)
      stay(0.1)
      return weather.group.children[0] as THREE.Mesh
    }
    expect(drops('clear').visible).toBe(false)
    expect(drops('rain').visible).toBe(true)
    expect(drops('storm').count).toBeGreaterThan(drops('rain').count)
  })

  test.each([
    ['flakes', 'snow', 0.25],
    ['drops', 'rain', 0.08],
  ])('%s stand out from the ground, also when hardly any light comes from the sky', (_, weather, least) => {
    const { group } = new Weather(realm(weather), levels.low, uniform(new THREE.Color(0x232c44)))
    const { colorNode } = (group.children[0] as THREE.Mesh).material as THREE.MeshBasicNodeMaterial
    expect(Math.min(...shade(colorNode))).toBeGreaterThan(least)
  })

  test('the wind carries drops and flakes on, and does not throw them when it changes', () => {
    for (const kind of ['rain', 'snow']) {
      const { weather, stay } = visitor(realm(kind))
      const { positionNode } = (weather.group.children[0] as THREE.Mesh).material as THREE.MeshBasicNodeMaterial
      const parts = new Set<unknown>()
      positionNode!.traverse(part => parts.add(part))
      expect(parts.has(air.blown), kind).toBe(true)
      const before = air.blown.value
      stay(10)
      // As far as this wind comes in ten seconds, whatever the clock says.
      expect(air.blown.value - before).toBeCloseTo(10 * air.wind.value)
    }
  })

  test('a roof keeps the rain off, and is looked for only a few times a second', () => {
    const { stay } = visitor(realm('rain'))
    const roof = vi.fn(() => true)
    stay(2, roof)
    expect(air.shelter.value).toBeGreaterThan(0.95)
    expect(roof.mock.calls.length).toBeLessThan(12)
    stay(2)
    expect(air.shelter.value).toBeLessThan(0.05)
  })
})

describe('what you hear', () => {
  /** How loud the rain and the wind are after a while in this weather. */
  const loudness = (weather: string, { roof = false, on = true } = {}) => {
    visitor(realm(weather)).stay(3, () => roof)
    const { context, heard } = silentAudio()
    new WeatherSound(context).update(on)
    const of = (filter: string) => heard().find(s => s.filter === filter)!.loud
    return { rain: of('highpass'), wind: of('lowpass') }
  }

  test('is rain and wind, softer under a roof', () => {
    expect(loudness('clear').rain).toBe(0)
    expect(loudness('storm').rain).toBeGreaterThan(loudness('rain').rain)
    expect(loudness('storm').wind).toBeGreaterThan(loudness('fog').wind)
    const [outside, inside] = [loudness('storm'), loudness('storm', { roof: true })]
    expect(inside.rain).toBeLessThan(outside.rain / 2)
    expect(inside.wind).toBeLessThan(outside.wind)
    expect(inside.rain).toBeGreaterThan(0)
  })

  test('is nothing when the sound is off', () => {
    expect(loudness('storm', { on: false })).toEqual({ rain: 0, wind: 0 })
  })

  test('is thunder some time after the flash', () => {
    const { context, heard } = silentAudio()
    const sound = new WeatherSound(context)
    const before = heard().length
    sound.thunder(1.5, 0.8)
    expect(heard().length).toBe(before + 1)
    expect(heard().at(-1)?.at).toBe(1.5)
  })
})
