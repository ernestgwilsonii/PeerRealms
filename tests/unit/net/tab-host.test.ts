// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { type Network, parseP2p } from '../../../web/src/net/p2p.ts'
import { isOurs, TabHost } from '../../../web/src/net/tab-host.ts'
import '../../helpers/core.ts'
import { ownNetwork } from '../../helpers/network.ts'
import { Visitor } from '../../helpers/visitor.ts'
import { StandInWorker } from '../../helpers/worker.ts'

const ann = { name: 'Ann', color: '#ff8800', look: 'Female_Adult_01', key: '' }
// Only the host may build here, so it shows who that is.
const land = JSON.stringify({ name: 'Test', terrain: { height: 0 }, rules: { build: 'host' } })

let hosts: TabHost[]
function open(room = 'test', onSave: (json: string) => void = () => {}) {
  const host = new TabHost(room, land, onSave)
  hosts.push(host)
  return host
}

beforeEach(() => {
  hosts = []
  localStorage.clear()
  vi.stubGlobal('Worker', StandInWorker)
})
afterEach(() => {
  for (const host of hosts) host.close()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('your own seat', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  test('you are in your own realm at once, as its host', async () => {
    const visitor = new Visitor(open().sit(ann))
    await vi.advanceTimersByTimeAsync(1)
    const { id, realm, players, canBuild } = visitor.told('welcome')
    expect(realm.name).toBe('Test')
    expect(players).toMatchObject([{ id, name: 'Ann' }])
    expect(canBuild).toBe(true)
  })

  test('the realm keeps running by itself, until you close it', async () => {
    const host = open()
    const visitor = new Visitor(host.sit(ann))
    await vi.advanceTimersByTimeAsync(1000)
    expect(visitor.snapshots.length).toBeGreaterThan(15)
    host.close()
    await vi.advanceTimersByTimeAsync(1000)
    expect(visitor.told('bye')).toBeDefined()
    expect(vi.getTimerCount()).toBe(0)
  })

  test('the realm keeps its speed while its tab is hidden', async () => {
    // A browser slows down every timer of a hidden page, but not those of a worker. So nothing else may keep time:
    // with a worker that does nothing, the realm stands still.
    vi.stubGlobal('Worker', vi.mockObject(StandInWorker))
    const visitor = new Visitor(open().sit(ann))
    await vi.advanceTimersByTimeAsync(1000)
    expect(visitor.told('welcome')).toBeDefined()
    expect(visitor.snapshots).toEqual([])
  })

  test('what you build there is part of the realm: a visitor cannot pose as its builder, wherever it runs next', async () => {
    let file = ''
    const host = open('test', json => {
      file = json
    })
    const you = new Visitor(host.sit(ann))
    await vi.advanceTimersByTimeAsync(100)
    you.walk()
    await vi.advanceTimersByTimeAsync(100)
    you.build('mine')
    await vi.advanceTimersByTimeAsync(2000)
    // The file remembers a builder by a fingerprint of their key. Nobody's needs no key to match it.
    expect(JSON.parse(file).objects).toMatchObject([{ text: 'mine' }])
    expect(JSON.parse(file).objects[0].by).toBeUndefined()
  })

  test.each([
    ['leave the realm', (host: TabHost) => host.close()],
    ['close the browser tab', () => window.dispatchEvent(new Event('pagehide'))],
  ])('what you built is saved, even if you %s right after', async (_, end) => {
    const saved: string[] = []
    const host = open('test', json => saved.push(json))
    const visitor = new Visitor(host.sit(ann))
    await vi.advanceTimersByTimeAsync(100)
    visitor.walk()
    await vi.advanceTimersByTimeAsync(100)
    visitor.build('mine')
    await vi.advanceTimersByTimeAsync(100)
    expect(saved).toEqual([])
    end(host)
    expect(saved.map(json => JSON.parse(json).objects[0].text)).toEqual(['mine'])
  })
})

describe('open to the network', () => {
  let net: Network
  beforeAll(async () => {
    const network = await ownNetwork()
    net = network.net
    return network.close
  })

  const identityIn = (address: string) => parseP2p(address)?.host

  test('friends can keep your address: it is the same after a reload', async () => {
    const before = open()
    const address = await before.open(net)
    expect(parseP2p(address)?.room).toBe('test')
    expect(before.address).toBe(address)
    before.close()
    expect(await open().open(net)).toBe(address)
  })

  test('this browser knows its own addresses, and no others', async () => {
    const address = await open().open(net)
    expect(await isOurs(address)).toBe(true)
    // Whatever the realm is called: whether it is there is another question.
    expect(await isOurs(address.replace('test', 'other'))).toBe(true)
    expect(await isOurs('p2p:test~AbCdEfGhIjKlMnOpQrStUv')).toBe(false)
    expect(await isOurs('realm:test')).toBe(false)
  })

  test('a page without https says what it needs', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    await expect(open().open(net)).rejects.toThrow('https')
    expect(await isOurs('p2p:test~AbCdEfGhIjKlMnOpQrStUv')).toBe(false)
  })

  test('all your realms share one identity', async () => {
    const [one, two] = [await open('one').open(net), await open('two').open(net)]
    expect(one).not.toBe(two)
    expect(identityIn(one)).toBe(identityIn(two))
  })

  test('a broken saved identity is replaced, and the new one is kept', async () => {
    localStorage.setItem('host-identity', 'not a key')
    const before = open()
    const address = await before.open(net)
    expect(identityIn(address)).toHaveLength(22)
    before.close()
    expect(await open().open(net)).toBe(address)
  })

  test('works in a browser that will not store anything', async () => {
    const refuse = () => {
      throw new DOMException('Access is denied for this document.', 'SecurityError')
    }
    vi.stubGlobal('localStorage', new Proxy({} as Storage, { get: refuse }))
    expect(identityIn(await open().open(net))).toHaveLength(22)
  })

  test('asking twice at the same time gives one address', async () => {
    const host = open()
    const [one, two] = await Promise.all([host.open(net), host.open(net)])
    expect(two).toBe(one)
    expect(await host.open(net)).toBe(one)
  })

  test('closing while it is still opening leaves nothing open', async () => {
    const left = open()
    const opening = left.open(net)
    left.close()
    const address = await opening
    // The same realm can only be opened again once the first has let go of it.
    expect(await open().open(net)).toBe(address)
  })

  test('after a failure you can try again', async () => {
    const host = open()
    await expect(host.open({ ...net, appId: '' })).rejects.toThrow()
    expect(await host.open(net)).toMatch(/^p2p:test~/)
  })
})
