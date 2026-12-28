/** What you hear of weapons: shots, where they end, and what hands do. It is all made from plain waves and noise. */
import type { Fires, Held } from './held.ts'

export type Ground = 'target' | 'metal' | 'wood' | 'stone' | 'ground'

/** A value on its way: where it starts, and what it has come to after so many milliseconds. */
type Way = [start: number, ...then: [after: number, value: number][]]

/** One layer of a sound: a wave, or noise through a filter. Its pitch moves, and it is over when its loudness is. */
interface Layer {
  wave?: OscillatorType
  filter?: BiquadFilterType
  /** How little the filter lets through beside its pitch. */
  narrow?: number
  hz: Way
  loud: Way
}
const wave = (form: OscillatorType, hz: Way, loud: Way): Layer => ({ wave: form, hz, loud })
const noise = (filter: BiquadFilterType, hz: Way, loud: Way, narrow = 1): Layer => ({ filter, narrow, hz, loud })
/** In seconds. */
const lasts = ({ loud: [, ...then] }: Layer) => then.at(-1)![0] / 1000

/** Little knocks one after the other, no two of them alike: crumbs that fall, wood that creaks. */
function knocks(from: number, to: number, times: number, loud: number, fade = 1): [number, number][] {
  const gaps = Array.from({ length: Math.max(1, times) }, () => 0.3 + Math.random())
  const whole = gaps.reduce((a, b) => a + b, 0)
  let at = from
  return gaps.flatMap((gap, i): [number, number][] => {
    const start = at
    at += (gap / whole) * (to - from)
    const high = loud * (0.4 + Math.random() * 0.6) * fade ** (i / gaps.length)
    return [
      [start, 0],
      [start + (at - start) * 0.05, high],
      [start + (at - start) * 0.9, 0],
    ]
  })
}

const shots: Record<Fires, Layer[]> = {
  pistol: [
    // Crack, body and tail in one: noise that gets duller while it fades.
    noise('lowpass', [12000, [12, 4500], [60, 1700], [380, 500]], [1, [12, 0.6], [60, 0.22], [180, 0.03], [380, 0]], 3),
    // The push of the air.
    wave('triangle', [1400, [12, 260], [50, 130]], [0.9, [20, 0.35], [60, 0]]),
  ],
  // Ten in a second, so each has to be over soon.
  rifle: [
    noise('lowpass', [15000, [8, 7000], [35, 2700], [190, 800]], [1, [8, 0.5], [35, 0.18], [80, 0.04], [190, 0]], 3),
    wave('triangle', [2200, [10, 480], [30, 260]], [0.7, [15, 0.2], [35, 0]]),
  ],
  bow: [
    // The string snaps back, then the arrow leaves.
    noise('bandpass', [2600, [30, 900], [90, 2100], [380, 600]], [1.5, [30, 0.1], [90, 0.32], [380, 0]]),
    wave('triangle', [190, [150, 145]], [0.5, [150, 0]]),
    wave('triangle', [560, [80, 450]], [0.65, [80, 0]]),
  ],
}

const ends: Record<Ground, Layer[]> = {
  // An octave and a fifth above it ring along: everybody hears that this was right.
  target: [
    noise('bandpass', [2500, [12, 1500]], [1, [12, 0]]),
    wave('triangle', [820, [10, 784], [110, 780]], [1.3, [110, 0]]),
    wave('sine', [1568, [300, 1567]], [0.32, [300, 0]]),
    wave('sine', [2352, [400, 2350]], [0.24, [400, 0]]),
  ],
  metal: [
    noise('highpass', [3000], [0.5, [10, 0]]),
    wave('sine', [1870, [300, 1860]], [0.3, [300, 0]]),
    wave('sine', [2960, [180, 2950]], [0.2, [180, 0]]),
  ],
  wood: [
    noise('lowpass', [3000, [30, 600]], [0.6, [30, 0]]),
    wave('sine', [430, [90, 370]], [0.9, [90, 0]]),
    wave('triangle', [980, [45, 900]], [0.4, [45, 0]]),
  ],
  // Other crumbs each time.
  get stone() {
    return [
      noise('bandpass', [3600, [280, 2600]], [1, [14, 0], ...knocks(25, 280, 9, 0.35, 0.1)]),
      wave('triangle', [1500, [30, 1000]], [0.5, [30, 0]]),
    ]
  },
  ground: [
    noise('lowpass', [2200, [50, 800], [180, 350]], [1, [50, 0.18], [180, 0]], 2),
    wave('sine', [300, [110, 120]], [0.6, [110, 0]]),
  ],
}

/** Something small and hard, of metal. */
const tick = [
  noise('bandpass', [3400, [10, 2600]], [1.6, [10, 0]], 2.5),
  wave('triangle', [1750, [25, 1700]], [0.45, [25, 0]]),
]
const slip = noise('bandpass', [1500, [140, 1000]], [0, [60, 0.45], [140, 0]])
const cloth = noise('bandpass', [1300, [60, 2200], [180, 1100]], [0, [50, 0.16], [180, 0]], 0.7)
const tap = (hz: number) => wave('triangle', [hz, [50, hz * 0.92]], [0.25, [50, 0]])

/** What hands do, and when: after so large a part of the time that it takes. */
type Step = [when: number, ...Layer[]]
/** The old magazine comes out, the new one is in, and the slide or the bolt snaps forward. */
const magazine = (out: number, into: number, snap: number): Step[] => [
  [out, ...tick, slip],
  [into - 0.1, slip],
  [into, noise('bandpass', [2400, [60, 900]], [0.9, [60, 0]]), wave('triangle', [430, [70, 330]], [0.5, [70, 0]])],
  [
    snap,
    noise('bandpass', [2800, [70, 1500]], [0.9, [10, 0.1], [16, 0.35], [70, 0]]),
    wave('triangle', [1240, [70, 1200]], [0.3, [70, 0]]),
    wave('triangle', [520, [50, 420]], [0.4, [50, 0]]),
  ],
]
/** The hands move at the same moments, in hold.ts. */
const loading: Record<Fires, Step[]> = {
  pistol: magazine(0.13, 0.62, 0.86),
  rifle: magazine(0.15, 0.7, 0.88),
  // An arrow comes out of the quiver, and onto the string.
  bow: [
    [0.4, noise('bandpass', [1900, [200, 3000], [380, 1600]], [0, [60, 0.25], [130, 0.06], [220, 0.3], [380, 0]])],
    [1, noise('bandpass', [2600, [20, 1600]], [0.6, [20, 0]]), wave('triangle', [900, [35, 760]], [0.4, [35, 0]])],
  ],
}

/** A keg of heavy wood knocks when it is lifted, and creaks when it hangs in your arms. */
const lift = (): Step[] => [
  [
    0,
    noise('lowpass', [1500, [40, 500]], [0.35, [40, 0]], 2),
    wave('sine', [250, [130, 225]], [0.35, [130, 0]]),
    wave('triangle', [410, [100, 380]], [0.45, [100, 0]]),
  ],
  [0.08, noise('bandpass', [480, [320, 760]], [0, ...knocks(0, 320, 10, 5, 0.4)], 6)],
]
/** And this is how it gets back to the ground. */
const thud = [
  noise('lowpass', [1400, [40, 550], [150, 300]], [0.7, [40, 0.14], [150, 0]], 2),
  wave('sine', [180, [160, 85]], [0.45, [160, 0]]),
  wave('triangle', [420, [110, 320]], [0.45, [110, 0]]),
]

/** What something light sounds like when a hand closes around it. */
const feels: Partial<Record<Held, number>> = { pistol: 1500, rifle: 820, bow: 520, lamp: 2400, light: 2400 }
const lamp = (what: Held) => what === 'lamp' || what === 'light'
/** What hands do to get this, after what they had before. */
function taking(what: Held, before: Held): Step[] {
  if (what === 'barrel') return lift()
  if (lamp(what) && lamp(before)) return [[0, ...tick]]
  // A keg has to be out of the way first.
  const free = before === 'barrel' ? 0.15 : 0
  const steps: Step[] = [[free, cloth]]
  const hz = feels[what]
  if (hz) steps.push([free + 0.2, tap(hz)])
  return steps
}

/** Farther than this you hear nothing, in metres. */
const FARTHEST = 150
/** So many sounds at once, at most. */
const MOST = 24
/** As good as nothing. A curve that falls evenly to the ear never gets to zero. */
const SILENT = 0.0005

interface Voice {
  /** How loud it is where you are, from 0 to 1. */
  loud: number
  /** When it is over. */
  until: number
  stop(): void
}

/** No sound is fine, an error is not. */
function quietly<T>(work: () => T) {
  try {
    return work()
  } catch {
    return undefined
  }
}

const vary = (by: number) => 1 + (Math.random() * 2 - 1) * by

function follow(knob: AudioParam, [start, ...then]: Way, at: number, times = 1) {
  knob.setValueAtTime(Math.max(SILENT, start * times), at)
  for (const [after, value] of then)
    knob.exponentialRampToValueAtTime(Math.max(SILENT, value * times), at + after / 1000)
}

export class ArmsSound {
  private audio: BaseAudioContext
  private bus?: AudioNode
  private hiss?: AudioBuffer
  private voices: Voice[] = []
  /** What your hands are doing. */
  private busy: Voice[] = []
  /** The bow is being drawn. */
  private string?: Voice
  private held: Held = 'nothing'

  constructor(audio: BaseAudioContext) {
    this.audio = audio
    this.bus = quietly(() => this.open())
  }

  /** Somebody fires, so many metres away, and so far to the right of where you look (-1 left, 1 right). */
  fire(what: Fires, far = 0, side = 0) {
    // Only the string: the hands may be loading again already.
    if (!far) this.string?.stop()
    this.play(shots[what], { far, side })
  }

  /** A shot ends there. A target is heard from farther away, because people wait for it. */
  land(on: Ground, far = 0, side = 0) {
    const target = on === 'target'
    // Several rings at once have to be in tune.
    this.play(ends[on], { far, side, carries: target ? 50 : 20, apart: target ? 0.01 : 0.05 })
  }

  /** The trigger of an empty weapon. */
  click() {
    this.play(tick)
    this.play(tick, { after: 0.03, pitch: 0.75 })
  }

  /** Loading: it takes so many seconds, and you hear what the hands do when you see it. */
  load(what: Fires, seconds = 1) {
    // The parts of a rifle are larger.
    this.handle(loading[what], seconds, what === 'rifle' ? 0.75 : 1)
  }

  /** The string of the bow is drawn, over so many seconds. `stop` lets it go without a shot. */
  draw(seconds = 0.6) {
    const long = seconds * 1000
    this.handle([[0, noise('bandpass', [520, [long, 1150]], [0, ...knocks(0, long, seconds * 26, 1.6, 2)], 7)]])
    const [string] = this.busy
    this.string = string
    return { stop: () => string?.stop() }
  }

  /** Something else in your hands now. */
  take(what: Held) {
    const before = this.held
    if (what === before) return
    this.held = what
    // Nothing that hands do now cuts this short.
    if (before === 'barrel') this.play(thud)
    this.handle(taking(what, before))
  }

  /** Hands do one thing at a time: what they did before is cut short. */
  private handle(steps: Step[], seconds = 1, pitch = 1) {
    for (const voice of this.busy.splice(0)) voice.stop()
    for (const [when, ...layers] of steps) {
      const voice = this.play(layers, { after: when * seconds, pitch })
      if (voice) this.busy.push(voice)
    }
  }

  /** All of it goes through here, and is turned down together when many fire at once. It would crackle otherwise. */
  private open() {
    const { audio } = this
    this.hiss = audio.createBuffer(1, audio.sampleRate, audio.sampleRate)
    const d = this.hiss.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const bus = audio.createGain()
    const together = audio.createDynamicsCompressor()
    // Your own shot gets to about a third of what a loudspeaker can do.
    bus.gain.value = 0.11
    together.threshold.value = -15
    together.knee.value = 10
    together.ratio.value = 8
    together.attack.value = 0.001
    together.release.value = 0.15
    bus.connect(together).connect(audio.destination)
    // A new one lets hardly anything through until it has worked for a moment. This is too soft to hear, and wakes it.
    this.start(wave('sine', [440], [SILENT, [300, SILENT]]), bus, audio.currentTime, 1)
    return bus
  }

  private play(layers: Layer[], { far = 0, side = 0, after = 0, carries = 16, apart = 0.05, pitch = 1 } = {}) {
    const { audio } = this
    // What is started while the browser holds back all sound would come out later, all at once.
    if (!this.bus || audio.state !== 'running' || !(far < FARTHEST)) return
    const loud = (carries / (carries + far)) * (1 - (far / FARTHEST) ** 2)
    if (!this.room(loud)) return
    return quietly(() => {
      // A little later than now, or the browser, which works ahead, would swallow the beginning.
      const at = audio.currentTime + 0.01 + after + far / 340
      const { from, out } = this.way(loud, far, side)
      const high = pitch * vary(apart)
      const sources = layers.map(layer => this.start(layer, from, at, high))
      const voice: Voice = {
        loud,
        until: at + Math.max(...layers.map(lasts)),
        stop: () =>
          quietly(() => {
            const now = audio.currentTime
            // Asked again and again, it would never end.
            if (voice.until <= now) return
            voice.until = now
            out.gain.setTargetAtTime(0, now, 0.01)
            for (const source of sources) source.stop(now + 0.05)
          }),
      }
      this.voices.push(voice)
      return voice
    })
  }

  /** From where it is to your ears it gets quieter, and duller, and comes from one side. */
  private way(loud: number, far: number, side: number) {
    const { audio } = this
    const out = audio.createGain()
    out.gain.value = loud * vary(0.1)
    const path: AudioNode[] = [out, this.bus!]
    if (side && audio.createStereoPanner) {
      const pan = audio.createStereoPanner()
      // Not all the way: the other ear hears it too.
      pan.pan.value = side * 0.8
      path.splice(1, 0, pan)
    }
    if (far) {
      const dull = audio.createBiquadFilter()
      dull.frequency.value = 20000 / (1 + far / 10)
      path.unshift(dull)
    }
    path.reduce((from, to) => from.connect(to))
    return { from: path[0], out }
  }

  /** When there are too many, the quietest makes way, and the oldest of those. What is quieter still is left out. */
  private room(loud: number) {
    this.voices = this.voices.filter(voice => voice.until > this.audio.currentTime)
    if (this.voices.length < MOST) return true
    const least = this.voices.reduce((a, b) => (b.loud < a.loud ? b : a))
    if (least.loud > loud) return false
    least.stop()
    this.voices.splice(this.voices.indexOf(least), 1)
    return true
  }

  /** Every layer knows when to stop, and is gone afterwards. */
  private start(layer: Layer, to: AudioNode, at: number, pitch: number) {
    const { audio } = this
    const until = at + lasts(layer)
    const gain = audio.createGain()
    let source: OscillatorNode | AudioBufferSourceNode
    if (layer.filter) {
      const filter = audio.createBiquadFilter()
      filter.type = layer.filter
      filter.Q.value = layer.narrow!
      follow(filter.frequency, layer.hz, at, pitch)
      source = audio.createBufferSource()
      source.buffer = this.hiss!
      source.loop = true
      source.connect(filter).connect(gain)
    } else {
      source = audio.createOscillator()
      source.type = layer.wave!
      follow(source.frequency, layer.hz, at, pitch)
      source.connect(gain)
    }
    follow(gain.gain, layer.loud, at)
    gain.connect(to)
    source.onended = () => gain.disconnect()
    // Noise begins anywhere in its second. A wave does not care.
    source.start(at, Math.random())
    source.stop(until)
    return source
  }
}
