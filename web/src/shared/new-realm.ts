/** What a brand new realm starts with. Used by the start page and by `npm run realms -- new`. */

export const biomes = ['meadow', 'island', 'desert', 'snow', 'neon', 'city'] as const
export type Biome = (typeof biomes)[number]

export const isBiome = (s: string): s is Biome => (biomes as readonly string[]).includes(s)

/** Letters that are not simply another letter with an accent. */
const spelled: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' }

/** "Ann's Café!" becomes "ann-s-cafe": safe as a file name and in an address. Empty when nothing usable is left. */
export function slugify(name: string, max = 40) {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, c => spelled[c] ?? '-')
    .replace(/-+/g, '-')
    .slice(0, max)
    .replace(/^-|-$/g, '')
}

/** A name as the core keeps it, so that a new file is already what it will be read as. */
const tidy = (name: string) => [...name.replace(/\p{Cc}/gu, '')].slice(0, 40).join('').trim()

export interface NewRealm {
  name: string
  author?: string
  biome?: Biome
  /** Decides the shape of the hills. Random when left out. */
  seed?: number
  /** Adds a PeerGate to this address, such as "realm:meadow". */
  gate?: { to: string; text: string }
}

export function newRealm({
  name,
  author = '',
  biome = 'meadow',
  seed = Math.floor(Math.random() * 1e6),
  gate,
}: NewRealm) {
  const title = tidy(name)
  const night = biome === 'neon'
  const island = biome === 'island'
  /** Height of the level middle, where everything stands. An island rises out of the water. */
  const y = island ? 2.6 : 0
  return {
    peerrealms: 1,
    name: title,
    author: tidy(author),
    description: '',
    sky: { time: night ? 23 : 15.5, fog: 0.25 },
    terrain: { biome, size: 240, height: night ? 8 : 12, seed, flat: 22, water: island ? 0 : -100 },
    spawn: [0, y + 1, 6],
    rules: { build: 'own', max_players: 32, weapons: 'none' },
    objects: [
      { id: 'welcome', kind: 'sign', pos: [-5, y + 1.6, -6], rot: [0, 25, 0], text: `Welcome to ${title}` },
      { id: 'lamp1', kind: 'lamp', pos: [-3, y, -8] },
      { id: 'lamp2', kind: 'lamp', pos: [3, y, -8] },
      { id: 'crate1', kind: 'crate', pos: [5, y + 0.5, -3] },
      { id: 'crate2', kind: 'crate', pos: [5, y + 1.5, -3] },
      ...(gate
        ? [{ id: 'gate', kind: 'peergate', pos: [0, y, -9], text: gate.text, to: gate.to, color: '#7fd05c' }]
        : []),
    ],
  }
}
