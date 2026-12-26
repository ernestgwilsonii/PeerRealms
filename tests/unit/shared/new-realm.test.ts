import { describe, expect, it, vi } from 'vitest'
import { changes } from '../../../cli/lib/realm-check.mjs'
import { biomes, isBiome, type NewRealm, newRealm, slugify } from '../../../web/src/shared/new-realm.ts'
import { core } from '../../helpers/core.ts'

describe('slugify, which turns a name into a file name', () => {
  it.each([
    ["Ann's Place!", 'ann-s-place'],
    ['  --Room 101--  ', 'room-101'],
    ['Café Zürich', 'cafe-zurich'],
    ['Élan & Cie', 'elan-cie'],
    ['Straße nach Łódź', 'strasse-nach-lodz'],
    ['Smørrebrød på Ærø', 'smorrebrod-pa-aero'],
    ['İstanbul ışığı', 'istanbul-isigi'],
    // The same letter as one character and as a letter with an accent after it.
    ['\u00e9t\u00e9', 'ete'],
    ['e\u0301te\u0301', 'ete'],
  ])('%s becomes %s', (name, slug) => expect(slugify(name)).toBe(slug))

  it.each(['', '!!!', '🚀✨', '東京', '-'])('leaves nothing of "%s"', name => expect(slugify(name)).toBe(''))

  it('keeps a very long name short, without a loose hyphen where it was cut', () => {
    expect(slugify('a'.repeat(1000))).toBe('a'.repeat(40))
    expect(slugify('My really long name', 10)).toBe('my-really')
  })
})

it('knows the biomes, and nothing else', () => {
  expect(biomes.every(isBiome)).toBe(true)
  for (const other of ['', 'Meadow', 'jungle', 'toString']) expect(isBiome(other)).toBe(false)
})

describe('a new realm', () => {
  const gate = { to: 'realm:meadow', text: 'Meadow Crossroads' }
  /** With the highest seed that it would choose by itself. */
  const make = (wishes: Partial<NewRealm>) => newRealm({ name: 'Test', seed: 999_999, ...wishes })

  it.each(biomes)('in %s is a file the core accepts as it is', biome => {
    const file = make({ name: 'Café Zürich 東京 🚀', author: 'Ann', biome, gate })
    expect(changes(JSON.stringify(file))).toEqual([])
    expect(file.terrain.biome).toBe(biome)
  })

  it.each(biomes)('in %s has everything standing on the ground', biome => {
    const file = make({ biome, gate })
    const ground = new core.Client(JSON.stringify(file))
    const above = file.objects.map(({ id, pos: [x, y, z] }) => [id, +(y - ground.height_at(x, z)).toFixed(2)])
    expect(Object.fromEntries(above)).toEqual({ welcome: 1.6, lamp1: 0, lamp2: 0, crate1: 0.5, crate2: 1.5, gate: 0 })
    const [x, y, z] = file.spawn
    expect(y).toBeGreaterThan(ground.height_at(x, z))
  })

  it.each([
    ['a very long name', 'x'.repeat(5000), 'x'.repeat(40)],
    ['emoji, without cutting one in half', '🚀'.repeat(50), '🚀'.repeat(40)],
    ['a name of two lines', ' Ann \r\nBob\u0000 ', 'Ann Bob'],
  ])('keeps %s as the core would', (_, typed, kept) => {
    const file = make({ name: typed, author: typed })
    expect([file.name, file.author]).toEqual([kept, kept])
    expect(changes(JSON.stringify(file))).toEqual([])
  })

  it('leads to another realm only when asked', () => {
    const gates = (wishes: Partial<NewRealm>) => make(wishes).objects.filter(o => o.kind === 'peergate')
    expect(gates({})).toEqual([])
    expect(gates({ gate })).toMatchObject([gate])
  })

  it('lets everybody build, and take away what they have built, but nothing else', () => {
    const file = make({})
    const host = new core.Host(JSON.stringify(file))
    const [ann, ben] = ['Ann', 'Ben'].map(name => host.join(name, name, '', '', false))
    host.step()
    for (const who of [ann, ben]) {
      const client = new core.Client(JSON.stringify(file))
      client.on_snapshot(host.snapshot(who), 0)
      host.on_input(who, client.step(0, -1, 0, 0)) // nobody can build before their first step
    }
    /** What the host says when somebody asks for this. */
    const ask = (who: number, what: object) => {
      host.drain()
      host.on_message(who, JSON.stringify(what))
      const [, answer] = host.drain() // [for whom, what]
      return JSON.parse(answer)
    }
    const [x, y, z] = file.spawn
    const built = ask(ann, { t: 'place', obj: { kind: 'box', pos: [x, y, z - 6] } })
    expect(built).toMatchObject({ t: 'add', obj: { kind: 'box' } })
    const { id } = built.obj
    for (const theirs of [id, 'welcome', 'crate1'])
      expect(ask(ben, { t: 'remove', id: theirs }).text).toBe('You can only remove things you built')
    expect(ask(ann, { t: 'remove', id })).toEqual({ t: 'del', id })
  })

  it('has hills of its own, unless a seed says which', () => {
    const seed = () => newRealm({ name: 'Test' }).terrain.seed
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.1).mockReturnValueOnce(0.2)
    expect(seed()).not.toBe(seed())
    random.mockRestore()
    expect(make({ seed: 0 }).terrain.seed).toBe(0)
  })
})
