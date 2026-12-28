/** Everything you hear. It is all made from plain waves and noise, so there is nothing to download. */
import { ArmsSound } from '../game/arms/sounds.ts'
import { EngineSound } from '../game/engine-sound.ts'
import type { Session } from '../game/session.ts'
import { WeatherSound } from '../game/weather.ts'
import { $ } from './dom.ts'

const wanted = () => $<HTMLInputElement>('sound').checked

/** Rain and engines rest while the start page is open or the tab is hidden. */
export const audible = () => wanted() && !document.hidden && !!$('home').hidden

export class Sound {
  private audio?: AudioContext
  private outdoors?: WeatherSound
  private motors?: EngineSound
  private arms?: ArmsSound

  constructor() {
    // Browsers only allow sound after a touch or key press.
    for (const e of ['pointerup', 'keydown']) addEventListener(e, () => this.wake())
  }

  private wake() {
    try {
      this.audio ??= new AudioContext()
      if (this.audio.state !== 'running') void this.audio.resume()
      this.outdoors ??= new WeatherSound(this.audio)
      this.motors ??= new EngineSound(this.audio)
      this.arms ??= new ArmsSound(this.audio)
    } catch {
      /* no sound is fine */
    }
  }

  /** A single note that fades away. */
  tone(hz: number, seconds: number, delay = 0, loud = 1) {
    if (!wanted()) return
    try {
      this.audio ??= new AudioContext()
      const o = this.audio.createOscillator()
      const g = this.audio.createGain()
      const at = this.audio.currentTime + delay
      o.frequency.value = hz
      g.gain.setValueAtTime(0.09 * loud, at)
      g.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
      o.connect(g).connect(this.audio.destination)
      o.start(at)
      o.stop(at + seconds)
    } catch {
      /* no sound is fine */
    }
  }

  /** A car's horn, `far` metres away. */
  horn(far: number) {
    const loud = Math.min(1, 6 / Math.max(6, far))
    if (loud < 0.05) return
    for (const hz of [392, 494]) this.tone(hz, 0.5, 0, loud)
  }

  /** The sounds of weapons, when they can be heard. */
  get weapons() {
    return audible() ? this.arms : undefined
  }

  thunder(delay: number, loud: number) {
    if (wanted()) this.outdoors?.thunder(delay, loud)
  }

  /** Rain and wind change slowly: a few times a second is enough. */
  weather() {
    this.outdoors?.update(audible())
  }

  /** Your engine, and whoever drives past. Every frame. */
  engines(s: Session, yaw: number, gas: boolean) {
    this.motors?.update(audible(), s.objects.mine, s.objects.cars.values(), s.position, yaw, gas)
  }
}
