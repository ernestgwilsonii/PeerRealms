/** What this browser remembers: who you are, where you have been, and the realms you made here. */
import type { RealmFile } from '../game/types.ts'
import type { Hello } from '../net/link.ts'

/** Used when the browser will not store: a private window, blocked cookies, a full disk. Lasts as long as the tab. */
const unsaved = new Map<string, string>()

export const store = {
  /** Empty when there is nothing under this name. */
  get(k: string) {
    try {
      return unsaved.get(k) ?? localStorage.getItem(k) ?? ''
    } catch {
      return ''
    }
  },
  /** False when it will be gone with this tab. */
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v)
      unsaved.delete(k)
      return true
    } catch {
      unsaved.set(k, v)
      return false
    }
  },
  remove(k: string) {
    unsaved.delete(k)
    try {
      localStorage.removeItem(k)
    } catch {
      /* it was never stored */
    }
  },
  keys() {
    let stored: string[] = []
    try {
      stored = Object.keys(localStorage)
    } catch {
      /* only what this tab knows */
    }
    return [...new Set([...stored, ...unsaved.keys()])]
  },
}

/** What was saved as JSON, or undefined when it is missing or broken. */
function parsed(k: string): unknown {
  try {
    return JSON.parse(store.get(k))
  } catch {
    return undefined
  }
}

/** `n` random bytes, written as hex. */
export const random = (n: number) =>
  [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('')

const colors = ['#4f8cff', '#ff6b5e', '#2fbf8f', '#f2a93b', '#b06bff', '#ff7ac0']

/** A new visitor gets a colour. */
export function settle() {
  if (!store.get('color')) store.set('color', colors[Math.floor(Math.random() * colors.length)])
}

/** The private key that tells a server which things you built. No two servers get the same, or one could pose as you. */
export function keyFor(server: string) {
  const name = `key:${server}`
  if (!store.get(name)) store.set(name, random(16))
  return store.get(name)
}

export type Visitor = Omit<Hello, 'key'>

/** What we tell a realm about you. Keeps the name and colour for your next visit. */
export function introduce(name: string, color: string): Visitor {
  name = name.trim()
  store.set('name', name)
  store.set('color', color)
  return { name, look: store.get('look'), color, admin: store.get('admin') }
}

export interface Place {
  address: string
  name: string
  /** Those named in the link that led there. Its host waits at them. */
  relays?: string[]
}

/** Realms you have been to, newest first. */
export function visited(): Place[] {
  const list = parsed('visited')
  return Array.isArray(list) ? list.filter(p => typeof p?.address === 'string' && typeof p.name === 'string') : []
}

export function remember({ address, name, relays }: Place) {
  const others = visited().filter(p => p.address !== address)
  store.set('visited', JSON.stringify([{ address, name, relays }, ...others].slice(0, 20)))
}

const SAVED = 'realm-file:'
/** The file of a realm made in this browser, or empty. */
export const savedRealm = (slug: string) => store.get(SAVED + slug)
/** False when the browser has no room for it. */
export const saveRealm = (slug: string, json: string) => store.set(SAVED + slug, json)

/**
 * Keeps the other tabs of this browser out of a realm while this one has it open: each would save its own version over
 * the other's. Gives a way to let go of it, or nothing when another tab was first.
 */
export function claim(slug: string): Promise<(() => void) | undefined> {
  // Without https there are no locks.
  if (!navigator.locks) return Promise.resolve(() => {})
  return new Promise(answer => {
    const hold = () => new Promise<void>(letGo => answer(letGo))
    // A tab that closes just now needs a moment to let go, and on a busy computer some seconds.
    navigator.locks.request(SAVED + slug, { signal: AbortSignal.timeout(5000) }, hold).catch(() => answer(undefined))
  })
}

/** Every realm made in this browser. One with a broken file is listed too, so it can still be saved and mended. */
export function savedRealms() {
  return store
    .keys()
    .filter(k => k.startsWith(SAVED))
    .map(k => {
      const slug = k.slice(SAVED.length)
      const file = parsed(k) as Partial<RealmFile> | null | undefined
      return { slug, name: file?.name ?? slug, biome: file?.terrain?.biome ?? '' }
    })
}
