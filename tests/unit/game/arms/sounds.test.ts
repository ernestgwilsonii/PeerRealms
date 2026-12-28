import { afterEach, describe, expect, test } from 'vitest'
import type { Fires } from '../../../../web/src/game/arms/held.ts'
import { ArmsSound, type Ground } from '../../../../web/src/game/arms/sounds.ts'

const weapons: Fires[] = ['pistol', 'rifle', 'bow']
const grounds: Ground[] = ['target', 'metal', 'wood', 'stone', 'ground']

type Act = (arms: ArmsSound) => unknown
/** Everything there is to hear. */
const everything: Act[] = [
  ...weapons.flatMap((what): Act[] => [
    arms => arms.fire(what),
    arms => arms.fire(what, 40, -0.5),
    arms => arms.load(what),
    arms => arms.take(what),
  ]),
  ...grounds.map(
    (on): Act =>
      arms =>
        arms.land(on, 20, 0.5),
  ),
  arms => arms.click(),
  arms => arms.take('lamp'),
  arms => {
    arms.take('barrel')
    arms.take('nothing')
  },
  arms => arms.draw(),
  arms => arms.draw(0),
  arms => arms.draw().stop(),
]

/** What a browser would have refused. `ArmsSound` never tells, so it is looked at after each test. */
const refused: string[] = []
afterEach(() => expect(refused.splice(0)).toEqual([]))
function must(ok: boolean, what: string) {
  if (ok) return
  refused.push(what)
  throw new Error(what)
}

/** A number that changes with time. */
class Knob {
  private numbers: number[] = []
  value: number

  constructor(value: number) {
    this.value = value
  }
  /** The highest it ever gets. */
  get most() {
    return this.numbers.length ? Math.max(...this.numbers) : this.value
  }
  setValueAtTime(value: number, at: number) {
    must(Number.isFinite(value) && at >= 0, `the value ${value} at ${at}`)
    this.numbers.push(value)
  }
  exponentialRampToValueAtTime(value: number, at: number) {
    must(value > 0, `an even fall to ${value}`)
    this.setValueAtTime(value, at)
  }
  setTargetAtTime(value: number, at: number) {
    this.setValueAtTime(value, at)
  }
}

/** Somebody who listens, in a browser that only writes down what it is told to play. It lacks what is `missing`. */
function ears(...missing: string[]) {
  const began = 100
  const played: any[] = []
  const node = (kind: string, more: object = {}) => {
    const n: any = {
      kind,
      ...more,
      connect(next: object) {
        n.to = next
        return next
      },
      start(at: number) {
        must(n.from === undefined && at >= context.currentTime, `a start at ${at}`)
        n.from = at
        played.push(n)
      },
      stop(at: number) {
        must(n.from !== undefined && at >= 0, `a stop at ${at}`)
        // What is over is over.
        if (!(n.until <= context.currentTime)) n.until = at
      },
    }
    return n
  }
  const context: any = {
    state: 'running',
    currentTime: began,
    sampleRate: 100,
    destination: node('speakers'),
    createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => node('source'),
    createOscillator: () => node('source', { frequency: new Knob(440) }),
    createGain: () => node('gain', { gain: new Knob(1) }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: new Knob(350), Q: new Knob(1) }),
    createStereoPanner: () => node('panner', { pan: new Knob(0) }),
    createDynamicsCompressor: () =>
      node('compressor', {
        threshold: new Knob(-24),
        knee: new Knob(30),
        ratio: new Knob(12),
        attack: new Knob(0.003),
        release: new Knob(0.25),
      }),
  }
  for (const what of missing) context[what] = undefined
  const arms = new ArmsSound(context)
  const opening = played.length

  /** Every wave and noise on its way to the speakers, with the times counted from the beginning. */
  const heard = (from = opening) =>
    played.slice(from).map(source => {
      const way: any[] = []
      for (let n = source.to; n; n = n.to) way.push(n)
      return {
        from: source.from - began,
        until: source.until - began,
        loud: way.reduce((loud, n) => loud * (n.gain?.most ?? 1), 1),
        pitch: source.frequency?.most ?? 0,
        side: way.find(n => n.kind === 'panner')?.pan.value ?? 0,
        /** Nothing higher than this comes through. */
        bright: Math.min(...way.filter(n => n.type === 'lowpass').map(n => n.frequency.most)),
        way: way.map(n => n.kind),
        /** The waves and noises of one sound come together before they get to all the others. */
        sound: way.at(-4),
      }
    })
  type Heard = ReturnType<typeof heard>
  return {
    arms,
    context,
    heard,
    opening: () => heard(0).slice(0, opening),
    /** What can still be heard, or is still to come. */
    left: () => heard().filter(({ until }) => until + began > context.currentTime),
    count: (some: Heard) => new Set(some.map(({ sound }) => sound)).size,
    wait(seconds: number) {
      context.currentTime += seconds
    },
  }
}

/** One sound as a whole. */
function hear(act: Act, ...missing: string[]) {
  const { arms, heard } = ears(...missing)
  act(arms)
  const all = heard()
  const most = (what: 'loud' | 'pitch' | 'bright' | 'until') => Math.max(...all.map(s => s[what]))
  return {
    all,
    from: Math.min(...all.map(s => s.from)),
    until: most('until'),
    loud: most('loud'),
    pitch: most('pitch'),
    bright: most('bright'),
    side: all[0]?.side,
  }
}

test('each sound ends by itself, and soon', () => {
  for (const act of everything) {
    const { all } = hear(act)
    expect(all.length).toBeGreaterThan(0)
    for (const { until } of all) {
      expect(until).toBeGreaterThan(0)
      expect(until).toBeLessThan(1.2)
    }
  }
})

test('all of them go through the same compressor, which is awake before the first one', () => {
  const { arms, heard, opening } = ears()
  for (const act of everything) act(arms)
  for (const { way } of heard()) expect(way.slice(-3)).toEqual(['gain', 'compressor', 'speakers'])
  const [wakes] = opening()
  expect(wakes.way).toContain('compressor')
  expect(wakes.until - wakes.from).toBeGreaterThan(0.2)
  expect(wakes.loud).toBeLessThan(0.001)
})

test('no two shots are quite alike', () => {
  for (const what of weapons) {
    const [one, other] = [hear(a => a.fire(what)), hear(a => a.fire(what))]
    expect(one.loud).not.toBe(other.loud)
    expect(one.pitch).not.toBe(other.pitch)
  }
})

describe('from far away', () => {
  const kinds: [string, (far: number, side?: number) => Act][] = [
    ...weapons.map((what): [string, any] => [
      what,
      (far: number, side?: number) => (a: ArmsSound) => a.fire(what, far, side),
    ]),
    ...grounds.map((on): [string, any] => [
      on,
      (far: number, side?: number) => (a: ArmsSound) => a.land(on, far, side),
    ]),
  ]

  test.each(kinds)('%s is quieter, duller and later', (_, at) => {
    const near = hear(at(0))
    for (const [closer, farther] of [
      [0, 20],
      [20, 60],
      [60, 149],
    ]) {
      const [a, b] = [hear(at(closer)), hear(at(farther))]
      expect(b.loud).toBeLessThan(a.loud)
      expect(b.bright).toBeLessThan(a.bright)
      // Sound needs a second for 340 metres.
      expect(b.from - near.from).toBeCloseTo(farther / 340, 3)
    }
  })

  test.each(kinds)('%s is not heard at all beyond 150 metres', (_, at) => {
    for (const far of [150, 1000, Infinity, Number.NaN]) expect(hear(at(far)).all).toEqual([])
  })

  test.each(kinds)('%s comes from the side where it is', (_, at) => {
    expect(hear(at(20, 1)).side).toBeGreaterThan(0.5)
    expect(hear(at(20, -1)).side).toBeLessThan(-0.5)
    expect(hear(at(20)).side).toBe(0)
    // Old browsers cannot do that. It is heard all the same.
    const { all, loud } = hear(at(20, 1), 'createStereoPanner')
    expect(all.length).toBeGreaterThan(0)
    expect(loud).toBeGreaterThan(0)
  })
})

describe('in a crowd', () => {
  test('so many are heard at once, and no more', () => {
    const { arms, left, count, wait } = ears()
    for (let i = 0; i < 100; i++) {
      arms.fire('rifle', i % 40, 0.5)
      arms.land('stone', i % 40)
    }
    // Those that made way fade out first.
    wait(0.06)
    expect(count(left())).toBe(24)
  })

  test('what is farther away makes way for what is near', () => {
    const { arms, heard, wait } = ears()
    for (let i = 0; i < 30; i++) arms.fire('rifle', 100)
    const far = heard().length
    arms.fire('pistol')
    const mine = heard().slice(far)
    expect(mine.length).toBeGreaterThan(0)
    for (let i = 0; i < 100; i++) arms.fire('rifle', 5)
    const near = heard()
    expect(near.length).toBeGreaterThan(far + mine.length)
    // None of them has cut yours short.
    expect(near.slice(far, far + mine.length)).toEqual(mine)
    wait(0.06)
    arms.fire('rifle', 100)
    expect(heard()).toHaveLength(near.length)
  })

  test('there is room again once they are over', () => {
    const { arms, heard, wait } = ears()
    for (let i = 0; i < 30; i++) arms.fire('rifle', 5)
    wait(1)
    const before = heard().length
    arms.fire('rifle', 100)
    expect(heard().length).toBeGreaterThan(before)
  })
})

describe('what hands do', () => {
  // The same moments as in hold.ts, where the hands move.
  test.each([
    ['pistol', [0.13, 0.62, 0.86]],
    ['rifle', [0.15, 0.7, 0.88]],
    ['bow', [0.4, 1]],
  ] as const)('loading the %s is heard when you see it', (what, moments) => {
    for (const seconds of [0.5, 1, 2.5]) {
      const starts = hear(a => a.load(what, seconds)).all.map(s => s.from)
      for (const moment of moments)
        expect(Math.min(...starts.map(at => Math.abs(at - moment * seconds)))).toBeLessThan(0.02)
      expect(Math.min(...starts)).toBeCloseTo(moments[0] * seconds, 1)
      expect(Math.max(...starts)).toBeCloseTo(moments.at(-1)! * seconds, 1)
    }
  })

  test('something else in them ends the loading', () => {
    for (const act of [(a: ArmsSound) => a.take('lamp'), (a: ArmsSound) => a.load('bow'), (a: ArmsSound) => a.draw()]) {
      const { arms, heard, wait } = ears()
      arms.load('pistol', 2)
      const loading = heard().length
      wait(0.5)
      act(arms)
      for (const { until } of heard().slice(0, loading)) expect(until).toBeLessThan(0.6)
    }
  })

  test('loading does not cut a click short, and a shot does not cut the loading short', () => {
    const { arms, heard, wait } = ears()
    arms.click()
    const clicks = heard()
    // What is empty is loaded in the same step.
    arms.load('bow', 1)
    const all = heard()
    expect(all.length).toBeGreaterThan(clicks.length)
    expect(all.slice(0, clicks.length)).toEqual(clicks)
    // A bow is being loaded again when its shot is heard, because that comes with the next picture.
    wait(0.02)
    arms.fire('bow')
    expect(heard().slice(0, all.length)).toEqual(all)
  })

  test('the string creaks until it is drawn, let go or fired', () => {
    expect(hear(a => a.draw(2)).until).toBeCloseTo(2, 1)
    for (const end of [(drawn: { stop(): void }) => drawn.stop(), (_: unknown, a: ArmsSound) => a.fire('bow')]) {
      const { arms, heard, wait } = ears()
      const drawn = arms.draw(2)
      wait(0.3)
      end(drawn, arms)
      expect(heard()[0].until).toBeCloseTo(0.35, 2)
    }
  })

  test('the string can be let go again and again, and ends once', () => {
    const { arms, heard, wait } = ears()
    const drawn = arms.draw(2)
    for (let i = 0; i < 60; i++) {
      wait(1 / 60)
      drawn.stop()
    }
    expect(heard()[0].until).toBeLessThan(0.1)
  })

  test('you hear what you take, but not when it is there already', () => {
    const { arms, heard, wait } = ears()
    const taken = (what: Parameters<ArmsSound['take']>[0]) => {
      const before = heard().length
      wait(1)
      arms.take(what)
      const all = heard().slice(before)
      return { sounds: all.length, lasts: Math.max(0, ...all.map(s => s.until)) - Math.min(...all.map(s => s.from)) }
    }
    expect(taken('nothing').sounds).toBe(0)
    expect(taken('pistol').sounds).toBeGreaterThan(0)
    expect(taken('pistol').sounds).toBe(0)
    const lamp = taken('lamp')
    // A lamp in your hand only ticks when it goes on or off.
    for (const what of ['light', 'lamp'] as const) {
      const turned = taken(what)
      expect(turned.sounds).toBeGreaterThan(0)
      expect(turned.lasts).toBeLessThan(lamp.lasts / 4)
    }
  })

  test('a barrel is heavy: it knocks when you lift it, and then it creaks', () => {
    const [barrel, pistol] = [hear(a => a.take('barrel')), hear(a => a.take('pistol'))]
    const wave = ({ all }: typeof barrel) => Math.max(...all.filter(s => s.pitch).map(s => s.loud))
    expect(wave(barrel)).toBeGreaterThan(wave(pistol) * 1.2)
    expect(barrel.pitch).toBeLessThan(pistol.pitch / 2)
    const [knock, creak] = [barrel.all[0], barrel.all.at(-1)!]
    expect(knock.from).toBeCloseTo(0, 1)
    expect(creak.from).toBeGreaterThan(knock.from + 0.04)
    expect(creak.until).toBeGreaterThan(knock.until + 0.1)
  })

  test.each(['nothing', 'pistol', 'lamp'] as const)(
    'a barrel thuds on the ground before anything else, then comes %s',
    next => {
      const { arms, heard, wait } = ears()
      arms.take('barrel')
      wait(1)
      const before = heard().length
      arms.take(next)
      const all = heard().slice(before)
      const thud = all.filter(s => s.from < 1.05)
      const rest = all.slice(thud.length)
      expect(all.slice(0, thud.length)).toEqual(thud)
      const loud = Math.max(...thud.map(s => s.loud))
      expect(rest.length).toBeGreaterThan(0)
      for (const s of rest) {
        expect(s.from).toBeGreaterThan(1.1)
        expect(s.loud).toBeLessThan(loud / 1.5)
      }
      // It lies there, whatever your hands do now.
      wait(0.02)
      arms.take('bow')
      expect(heard().slice(before, before + thud.length)).toEqual(thud)
    },
  )
})

describe('without sound', () => {
  test.each(['suspended', 'interrupted'])('nothing is kept for later while the browser is %s', state => {
    const { arms, context, heard, count } = ears()
    context.state = state
    for (const act of everything) act(arms)
    expect(heard()).toEqual([])
    context.state = 'running'
    arms.fire('pistol')
    expect(count(heard())).toBe(1)
  })

  test('a browser that is closed, or cannot do it, throws nothing at you', () => {
    const broken = new Proxy({}, { get: (_, what) => (what === 'state' ? 'running' : undefined) })
    const closed = ears()
    closed.context.state = 'closed'
    const late = ears()
    for (const what of ['createGain', 'createOscillator', 'createBufferSource']) late.context[what] = undefined
    for (const arms of [
      new ArmsSound(broken as BaseAudioContext),
      closed.arms,
      late.arms,
      ears('createDynamicsCompressor').arms,
    ])
      for (const act of everything) expect(() => act(arms)).not.toThrow()
    expect([...closed.heard(), ...late.heard()]).toEqual([])
  })
})
