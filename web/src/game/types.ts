import type { Held } from './arms/held.ts'

export interface Thing {
  id: string
  kind: string
  pos: [number, number, number]
  rot?: [number, number, number]
  size?: [number, number, number]
  color?: string
  material?: string
  text?: string
  url?: string
  to?: string
  net?: number
}

export interface City {
  blocks: number
  block: number
  road: number
  height: number
  cars: number
  people: number
}

export interface RealmFile {
  name: string
  author: string
  description: string
  sky: { time: number; fog: number; tint: string; weather?: string }
  terrain: { size: number; height: number; seed: number; biome: string; water: number; flat: number }
  city?: City
  spawn: [number, number, number]
  /** `weapons` is "practice" where people can try some on targets, and "none" everywhere else. */
  rules: { build: string; max_players: number; weapons: string }
  objects: Thing[]
}

export interface PlayerInfo {
  id: number
  name: string
  color: string
  look?: string
  score: number
  holds: Held
}
