/** How the land of each biome looks. */
import { lookup } from './lookup.ts'

export interface Biome {
  /** A photo of the ground, made brighter by `gain` and tinted with two colours in patches. */
  ground: string
  gain?: number
  tint: number
  tint2: number
  rock: number
  /** Foot and tip of the grass. No grass grows where this is missing. */
  grass?: [number, number]
  water: number
}

export const biomes: Record<string, Biome> = {
  meadow: {
    ground: 'grass',
    tint: 0x9fc06a,
    tint2: 0xc5cf86,
    rock: 0xffffff,
    grass: [0x2c4d14, 0x7f9f35],
    water: 0x1c6a78,
  },
  island: {
    ground: 'grass',
    tint: 0x9ccc74,
    tint2: 0xd3da8a,
    rock: 0xe8dcc8,
    grass: [0x2a5a1c, 0x72b03a],
    water: 0x0a86a0,
  },
  desert: { ground: 'sand', gain: 2.3, tint: 0xffd9a0, tint2: 0xf2b777, rock: 0xffb98a, water: 0x2a8f8a },
  snow: { ground: 'snow', tint: 0xffffff, tint2: 0xdfeaff, rock: 0xaab4c4, water: 0x2f6f94 },
  city: { ground: 'asphalt', gain: 1.5, tint: 0xb9bcc4, tint2: 0x8d929c, rock: 0xffffff, water: 0x2a4a5a },
  neon: { ground: 'rock', tint: 0x2b2350, tint2: 0x1a2550, rock: 0x3a2a66, water: 0x5a1fb0 },
}

/** The biome a Realm file names, or a meadow when there is no such thing. */
export const biomeOf = (name: string) => lookup(biomes, name) ?? biomes.meadow
