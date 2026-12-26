// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  claim,
  introduce,
  keyFor,
  random,
  remember,
  savedRealm,
  savedRealms,
  saveRealm,
  settle,
  store,
  visited,
} from '../../../web/src/app/store.ts'
import { locks } from './setup.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const k of store.keys()) store.remove(k)
})

const garden = { address: 'wss://far.example/ws/garden', name: 'Garden' }
const plaza = { address: 'wss://far.example/ws/plaza', name: 'Plaza' }

describe('realms you have been to', () => {
  test('the newest comes first, and none is listed twice', () => {
    remember(garden)
    remember(plaza)
    remember({ ...garden, name: 'Garden, now with a pond' })
    expect(visited()).toEqual([{ ...garden, name: 'Garden, now with a pond' }, plaza])
  })

  test('the oldest are forgotten after twenty', () => {
    for (let i = 1; i <= 23; i++) remember({ address: `realm:r${i}`, name: `Realm ${i}` })
    expect(visited()).toHaveLength(20)
    expect(visited()[0].name).toBe('Realm 23')
    expect(visited()[19].name).toBe('Realm 4')
  })

  test.each(['', 'not json', 'null', '42', '{}', '[null, 5, {"address": 1, "name": "x"}, {"address": "realm:x"}]'])(
    'a broken list counts as empty, and mends itself: %s',
    broken => {
      localStorage.setItem('visited', broken)
      expect(visited()).toEqual([])
      remember(garden)
      expect(visited()).toEqual([garden])
    },
  )

  test('one broken entry does not hide the others', () => {
    localStorage.setItem('visited', JSON.stringify([null, plaza]))
    expect(visited()).toEqual([plaza])
  })
})

describe('realms made in this browser', () => {
  test('are listed with their name and kind of land', () => {
    expect(saveRealm('diary-1a2b', '{"name":"Diary","terrain":{"biome":"snow"}}')).toBe(true)
    expect(savedRealms()).toEqual([{ slug: 'diary-1a2b', name: 'Diary', biome: 'snow' }])
    expect(savedRealm('diary-1a2b')).toContain('Diary')
  })

  test.each(['{"name": oops', 'null', '[]'])('one with a broken file can still be found: %s', broken => {
    saveRealm('diary-1a2b', broken)
    expect(savedRealms()).toEqual([{ slug: 'diary-1a2b', name: 'diary-1a2b', biome: '' }])
  })
})

describe('who you are', () => {
  test('a new visitor gets a colour, and keeps it', () => {
    settle()
    const color = store.get('color')
    expect(color).toMatch(/^#[0-9a-f]{6}$/)
    settle()
    expect(store.get('color')).toBe(color)
  })

  test('each server knows you by a key of its own, always the same', () => {
    const [one, two] = [keyFor('one.example'), keyFor('two.example')]
    expect(one).toMatch(/^[0-9a-f]{32}$/)
    expect(two).not.toBe(one)
    expect(keyFor('one.example')).toBe(one)
    expect(introduce('Ann', '#ff0000')).not.toHaveProperty('key')
  })

  test('not every new visitor has the same colour', () => {
    const newcomer = (chance: number) => {
      store.remove('color')
      vi.spyOn(Math, 'random').mockReturnValue(chance)
      settle()
      return store.get('color')
    }
    expect(newcomer(0)).not.toBe(newcomer(0.99))
  })

  test('your name and colour are there again next time', () => {
    expect(introduce('  Ann ', '#ff0000')).toMatchObject({ name: 'Ann', color: '#ff0000' })
    expect(localStorage.getItem('name')).toBe('Ann')
    expect(localStorage.getItem('color')).toBe('#ff0000')
  })

  test('random ids keep their zeros', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(bytes => {
      ;(bytes as Uint8Array).set([0, 10])
      return bytes
    })
    expect(random(2)).toBe('000a')
  })
})

describe('a browser that will not store', () => {
  /** What browsers do when site data is blocked: even looking at localStorage is an error. */
  const block = () =>
    vi.stubGlobal(
      'localStorage',
      new Proxy({} as Storage, {
        get: () => {
          throw new DOMException('Access is denied for this document.', 'SecurityError')
        },
        ownKeys: () => {
          throw new DOMException('Access is denied for this document.', 'SecurityError')
        },
      }),
    )

  test('everything works until the tab is closed', () => {
    block()
    expect(store.get('name')).toBe('')
    settle()
    expect(introduce('Ann', '#ff0000')).toMatchObject({ name: 'Ann', color: '#ff0000' })
    expect(keyFor('one.example')).toBe(keyFor('one.example'))
    remember(garden)
    expect(visited()).toEqual([garden])
    expect(saveRealm('diary-1a2b', '{"name":"Diary"}')).toBe(false)
    expect(savedRealm('diary-1a2b')).toBe('{"name":"Diary"}')
    expect(savedRealms().map(r => r.name)).toEqual(['Diary'])
    store.remove('visited')
    expect(visited()).toEqual([])
  })

  test('a full disk does not bring back what was there before', () => {
    store.set('name', 'Ann')
    const disk = localStorage
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => disk.getItem(k),
      removeItem: (k: string) => disk.removeItem(k),
      setItem: () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      },
    })
    store.set('name', 'Bob')
    expect(disk.getItem('name')).toBe('Ann')
    expect(store.get('name')).toBe('Bob')
    store.remove('name')
    expect(store.get('name')).toBe('')
    store.set('name', 'Bob')
    // There is room again.
    vi.unstubAllGlobals()
    store.set('name', 'Cat')
    expect(store.get('name')).toBe('Cat')
    expect(localStorage.getItem('name')).toBe('Cat')
  })
})

describe('one tab at a time has a realm open that was made here', () => {
  afterEach(() => Reflect.deleteProperty(navigator, 'locks'))

  test('the next one gets it as soon as the first lets go', async () => {
    locks()
    const letGo = await claim('diary')
    expect(letGo).toBeTypeOf('function')
    expect(await claim('diary')).toBeUndefined()
    // Other realms are free.
    expect(await claim('garden')).toBeTypeOf('function')
    letGo!()
    await vi.waitFor(async () => expect(await claim('diary')).toBeTypeOf('function'))
  })

  test('without https, browsers cannot tell, and nobody is kept out', async () => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    expect(await claim('diary')).toBeTypeOf('function')
    expect(await claim('diary')).toBeTypeOf('function')
  })
})
