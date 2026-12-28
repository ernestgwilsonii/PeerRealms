/**
 * What a host can tell us. A host may be a stranger's computer, so nothing it says is used before `read`
 * has seen it: what makes no sense is dropped, and every field that remains has the right type and length.
 * Realms and objects stay JSON, for the core to clean with the rules in crates/core/src/manifest.rs.
 */
import { clean_text } from '../../core/peerrealms_core.js'
import { type Held, heldFrom } from './arms/held.ts'
import type { PlayerInfo } from './types.ts'

export type FromHost =
  | {
      t: 'welcome'
      id: number
      realm: string
      players: PlayerInfo[]
      orbsDown: string[]
      canBuild: boolean
      /** What the host understands besides the oldest messages. Empty when it is an older one. */
      can: string[]
    }
  | { t: 'join'; p: PlayerInfo }
  | { t: 'leave'; id: number }
  | { t: 'chat'; id: number; text: string }
  | { t: 'note'; text: string }
  | { t: 'add'; obj: string }
  | { t: 'del'; id: string }
  | { t: 'orb'; id: string; up: boolean; by: number; score: number }
  | { t: 'pong'; at: number }
  /** To a question of ours that had this number. `why` when the answer is no. */
  | { t: 'answer'; request: number; why?: Refusal }
  /** Somebody in this car, by its slot, sounds the horn. */
  | { t: 'horn'; car: number }
  /** What somebody has in their hands now, and where a shot of theirs has ended. */
  | { t: 'hold'; id: number; what: Held }
  | { t: 'shot'; id: number; at: [x: number, y: number, z: number] }
  | { t: 'reload' | 'bye'; text: string }

/** Why a host says no. */
const refusals = ['taken', 'far', 'moving', 'blocked', 'gone'] as const
export type Refusal = (typeof refusals)[number]

const number = (v: unknown) => (Number.isFinite(v) ? (v as number) : 0)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** JSON again. Something nested too deeply to write down is of no use to the core either. */
function written(v: unknown) {
  try {
    return JSON.stringify(v) ?? ''
  } catch {
    return ''
  }
}

/** Cleaned as an honest host would have done. However long it is, the core only has to look at the start. */
const words = (v: unknown, most: number) => (typeof v === 'string' ? clean_text(v.slice(0, most * 4), most) : '')

function player(v: unknown): PlayerInfo | undefined {
  const { id, name, color, look, score, holds } = (v ?? {}) as Record<string, unknown>
  if (!Number.isInteger(id)) return
  return {
    id: id as number,
    name: words(name, 20) || `Guest ${id}`,
    color: typeof color === 'string' && /^#[\da-f]{6}$/i.test(color) ? color : '#4f8cff',
    look: words(look, 32),
    score: number(score),
    holds: heldFrom(holds),
  }
}

/** One message, or nothing when it is not one we know. Never throws. */
export function read(json: string): FromHost | undefined {
  let m: Record<string, unknown> | null
  try {
    m = JSON.parse(json)
  } catch {
    return
  }
  switch (m?.t) {
    case 'welcome':
      return {
        t: m.t,
        id: number(m.id),
        realm: written(m.realm),
        players: list(m.players).flatMap(p => player(p) ?? []),
        orbsDown: list(m.orbsDown).filter(id => typeof id === 'string'),
        canBuild: m.canBuild === true,
        can: list(m.can).filter(what => typeof what === 'string'),
      }
    case 'join': {
      const p = player(m.p)
      return p && { t: m.t, p }
    }
    case 'leave':
      return { t: m.t, id: number(m.id) }
    case 'chat': {
      const text = words(m.text, 200)
      return text ? { t: m.t, id: number(m.id), text } : undefined
    }
    case 'note': {
      const text = words(m.text, 200)
      return text ? { t: m.t, text } : undefined
    }
    case 'add':
      return { t: m.t, obj: written(m.obj) }
    case 'del':
      return typeof m.id === 'string' ? { t: m.t, id: m.id } : undefined
    case 'orb':
      return typeof m.id === 'string'
        ? { t: m.t, id: m.id, up: !!m.up, by: number(m.by), score: number(m.score) }
        : undefined
    case 'pong':
      return Number.isFinite(m.at) ? { t: m.t, at: m.at as number } : undefined
    case 'answer': {
      const { ok, why } = m
      const answer = { t: m.t, request: number(m.request) } as const
      // A reason that we do not know, from a newer host, still means no.
      return ok === true ? answer : { ...answer, why: refusals.find(r => r === why) ?? 'gone' }
    }
    case 'horn':
      return { t: m.t, car: number(m.car) }
    case 'hold':
      return { t: m.t, id: number(m.id), what: heldFrom(m.what) }
    case 'shot': {
      const [x, y, z] = list(m.at)
      return [x, y, z].every(Number.isFinite)
        ? { t: m.t, id: number(m.id), at: [x, y, z] as [number, number, number] }
        : undefined
    }
    case 'reload':
      return { t: m.t, text: words(m.text, 200) || 'This realm was updated' }
    case 'bye':
      return { t: m.t, text: words(m.text, 200) || 'The host closed this realm' }
  }
}
