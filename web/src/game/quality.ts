/** Picks sensible settings per device, then keeps the frame rate by adjusting resolution. */
import { lookup } from './lookup.ts'

export interface Quality {
  name: 'low' | 'medium' | 'high'
  maxPixelRatio: number
  shadow: number
  grass: number
  grassRadius: number
  lamps: number
  post: boolean
  detail: boolean
  avatarShadows: number
}

export const levels: Record<Quality['name'], Quality> = {
  low: {
    name: 'low',
    maxPixelRatio: 1,
    shadow: 1024,
    grass: 5000,
    grassRadius: 20,
    lamps: 2,
    post: false,
    detail: false,
    avatarShadows: 2,
  },
  medium: {
    name: 'medium',
    maxPixelRatio: 1.5,
    shadow: 1536,
    grass: 16000,
    grassRadius: 28,
    lamps: 4,
    post: false,
    detail: true,
    avatarShadows: 6,
  },
  high: {
    name: 'high',
    maxPixelRatio: 2,
    shadow: 2048,
    grass: 70000,
    grassRadius: 48,
    lamps: 8,
    post: true,
    detail: true,
    avatarShadows: 24,
  },
}

export const isTouch = matchMedia('(pointer: coarse)').matches

/** The first of these that is a level, or else a guess from what the browser tells about the device. */
export function pickQuality(...wanted: string[]): Quality {
  const known = wanted.map(name => lookup(levels, name)).find(level => level)
  if (known) return { ...known }
  if (!isTouch) return { ...levels.high }
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 6
  return memory <= 3 || (navigator.hardwareConcurrency <= 4 && memory < 6) ? { ...levels.low } : { ...levels.medium }
}

/** Lowers or raises render resolution to hold the target frame time. */
export class Resolution {
  scale = 1
  fps = 60
  private times: number[] = []
  private wait = 0
  private slow = 0
  /** For so many groups of frames in a row it has been too slow by now. */
  private late = 0
  /** How long it waits after a step down, in groups of frames. Longer each time that a step up was too much. */
  private patience = 8
  private raised = false
  /** Even a reduced resolution cannot hold 40 fps. */
  onTooSlow: () => void = () => {}
  private max: number
  private apply: (pixelRatio: number) => void
  constructor(max: number, apply: (pixelRatio: number) => void) {
    this.max = Math.min(devicePixelRatio, max)
    this.apply = apply
    this.apply(this.max)
  }
  limit(max: number) {
    this.max = Math.min(devicePixelRatio, max)
    this.scale = Math.max(this.scale, 0.75)
    this.apply(this.max * this.scale)
  }
  frame(ms: number) {
    if (ms > 250) return // tab was hidden
    this.times.push(ms)
    if (this.times.length < 45) return
    const sorted = this.times.sort((a, b) => a - b)
    const median = sorted[22]
    this.fps = Math.round(1000 / (sorted.reduce((a, b) => a + b) / sorted.length))
    this.times = []
    this.slow = median > 25 && this.scale < 0.75 ? this.slow + 1 : 0
    if (this.slow >= 3) {
      this.slow = 0
      this.onTooSlow()
    }
    const old = this.scale
    // Each change can be seen and takes a moment itself. So not for something that is over soon, such as arriving.
    this.late = median > 19.5 ? this.late + 1 : 0
    if (this.late > 1) {
      // A device at its limit should not go up and down all the time.
      if (this.raised) this.patience = Math.min(64, this.patience * 2)
      this.raised = false
      this.scale = Math.max(0.5, this.scale * 0.88)
      this.wait = this.patience
    } else if (median < 17.2 && this.scale < 1 && --this.wait < 0) {
      this.raised = true
      this.scale = Math.min(1, this.scale * 1.08)
      this.wait = 4
    }
    if (old !== this.scale) this.apply(this.max * this.scale)
  }
}
