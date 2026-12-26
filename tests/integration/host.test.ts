/** Realms hosted on this computer, and visitors from other processes: the real scripts, over real WebRTC. */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createUserIdentity } from '@trystero-p2p/nostr'
import { joinRoom } from '@trystero-p2p/ws-relay'
import { beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import { loadIdentity } from '../../host/lib/identity.mjs'
import { loadNetwork } from '../../host/lib/network.mjs'
import { RTCPeerConnection as NodeConnection } from '../../host/lib/webrtc.mjs'
import type { Link } from '../../web/src/net/link.ts'
import { connectP2p, defaultNetwork, listenP2p, p2pAddress, publicLink } from '../../web/src/net/p2p.ts'
import { root } from '../helpers/core.ts'
import { start } from '../helpers/processes.ts'
import { soon } from '../helpers/soon.ts'
import { Visitor } from '../helpers/visitor.ts'

const ann = { name: 'Ann', color: '#ff8800', key: '' }
const land = (name: string) => JSON.stringify({ name, terrain: { height: 0 }, rules: { build: 'everyone' } })

let relay: string
beforeAll(async () => {
  const script = start('host/relay.mjs', ['0'], { BIND: '127.0.0.1' })
  await soon(() => expect(script.said).toContain('signalling relay on ws://'))
  relay = `ws://127.0.0.1:${/:(\d+)\s/.exec(script.said)![1]}`
  return script.stop
})

/** A computer of its own: a home folder, and a folder of realm files. Both are gone after the test. */
function computer(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), 'peerrealms-host-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const [home, realms] = [join(folder, 'home'), join(folder, 'realms')]
  mkdirSync(realms)
  const file = (name: string) => join(realms, `${name}.json`)
  for (const name in files) writeFileSync(file(name), files[name])
  const run = (names: string[], meetAt = relay) => {
    const env = { PEERREALMS_HOME: home, PEERREALMS_DIR: realms, PEERREALMS_RELAY: meetAt }
    const script = start('host/host.mjs', names, env)
    onTestFinished(script.stop)
    return script
  }
  return {
    home,
    realms,
    file,
    run,
    /** Runs the host until its realms are open. */
    async open(...names: string[]) {
      const script = run(names)
      const { addresses } = (await script.message()) as { addresses: string[] }
      return { script, addresses }
    },
  }
}

const network = () => ({ ...defaultNetwork, relays: [relay], iceServers: [] })
const rtc = NodeConnection as unknown as typeof RTCPeerConnection

/** A visitor in this process, who has been let in. */
async function visit(address: string) {
  const link = await connectP2p(address, ann, network(), 15_000, rtc)
  onTestFinished(() => link.close())
  const visitor = new Visitor(link)
  await soon(() => expect(visitor.told('welcome')).toBeDefined())
  return visitor
}

/** Steps inside and puts up a sign. */
async function build(visitor: Visitor, text: string) {
  await soon(() => {
    visitor.walk()
    visitor.build(text)
    expect(visitor.told('add')).toBeDefined()
  })
}

/** Sends test players, each a process of its own. */
function bots(address: string, count: number, seconds: number) {
  const script = start('host/bots.mjs', [address, `${count}`, `${seconds}`], { PEERREALMS_RELAY: relay })
  onTestFinished(script.stop)
  return script
}

test('two strangers meet in a realm hosted on this computer', async () => {
  const pc = computer({})
  copyFileSync(join(root, 'realms/meadow.json'), pc.file('meadow'))
  const { script, addresses } = await pc.open('meadow')
  await soon(() => expect(script.said).toContain('or by building a PeerGate to it.'))
  expect(script.said).toContain(`[meadow] open at  ${addresses[0]}\n`)

  const players = bots(addresses[0], 2, 4)
  expect(await players.ended, players.said).toBe(0)
  const reports = [...players.said.matchAll(/^ok {3}(.*)$/gm)].map(line => JSON.parse(line[1]))
  expect(reports).toMatchObject(Array(2).fill({ realm: 'Meadow Crossroads', others: 1, closed: '' }))
  expect(script.said).toContain('[meadow] 2 connected')
})

test('a realm far too big for one WebRTC message can be visited', async () => {
  const pc = computer({})
  copyFileSync(join(root, 'realms/downtown.json'), pc.file('downtown'))
  const { addresses } = await pc.open('downtown')
  const { realm } = (await visit(addresses[0])).told('welcome')
  expect(JSON.stringify(realm).length).toBeGreaterThan(100_000)
})

test('several realms open together, each at an address of its own', async () => {
  const pc = computer({ one: land('One'), two: land('Two') })
  // Asking for the same one twice is no reason to stop.
  const { addresses } = await pc.open('one', 'two', 'one')
  expect(addresses).toHaveLength(2)
  expect((await visit(addresses[1])).told('welcome').realm.name).toBe('Two')
})

test('addresses stay the same after a restart, and belong to one computer', async () => {
  const pc = computer({ land: land('Here') })
  const first = await pc.open('land')
  await first.script.stop()
  const second = await pc.open('land')
  expect(second.addresses).toEqual(first.addresses)
  expect((await computer({ land: land('There') }).open('land')).addresses).not.toEqual(first.addresses)
})

test('editing the file moves everyone to the new version, and a broken edit keeps the old one', async () => {
  const pc = computer({ land: land('First') })
  const { script, addresses } = await pc.open('land')
  const before = await visit(addresses[0])
  expect(before.told('welcome').realm.name).toBe('First')

  writeFileSync(pc.file('land'), land('Second'))
  await soon(() => expect(before.told('reload')).toBeDefined())
  await soon(() => expect(before.closed).not.toBe(''))
  const after = await visit(addresses[0])
  expect(after.told('welcome').realm.name).toBe('Second')

  writeFileSync(pc.file('land'), '{ "name": "Third", ')
  await soon(() => expect(script.said).toContain('[land] keeping the old version'))
  const snapshots = after.snapshots.length
  await soon(() => expect(after.snapshots.length).toBeGreaterThan(snapshots + 5))
  expect(after.told('reload')).toBeUndefined()
})

test('what a visitor builds ends up in the realm file', async () => {
  const pc = computer({ land: land('Here') })
  const { addresses } = await pc.open('land')
  await build(await visit(addresses[0]), 'hello from far away')
  await soon(() => expect(readFileSync(pc.file('land'), 'utf8')).toContain('hello from far away'))
})

test('a host that is asked to stop saves and says goodbye first', async () => {
  const pc = computer({ land: land('Here') })
  const { script, addresses } = await pc.open('land')
  const visitor = await visit(addresses[0])
  await build(visitor, 'just in time')
  await script.stop()
  expect(await script.ended).toBe(0)
  expect(readFileSync(pc.file('land'), 'utf8')).toContain('just in time')
  await soon(() => expect(visitor.told('bye')).toBeDefined())
  expect(script.said).not.toContain('No relay can be reached')
  // Cut off while it still optimises the core, Node crashes on Windows.
  expect(script.said).toContain('(ended by itself)')
})

test('walking up to a PeerGate and visiting the same realm at once: the visit gets there', async () => {
  const pc = computer({ land: land('Here') })
  const { addresses } = await pc.open('land')
  const gate = visit(addresses[0]).catch(e => e.message)
  const visitor = await visit(addresses[0])
  expect(await gate).toBe('Another visit to this realm took over')
  expect(visitor.told('welcome').players).toHaveLength(1)
})

test('visitors who arrive together do not connect to each other', async () => {
  const seen: string[] = []
  class Watched extends rtc {
    constructor(config?: RTCConfiguration) {
      super(config)
      this.addEventListener('connectionstatechange', () => seen.push(this.connectionState))
    }
  }
  // Nobody is home, so all they could find is each other.
  const address = p2pAddress('land', (await createUserIdentity()).userId)
  bots(address, 2, 1)
  await expect(connectP2p(address, ann, network(), 6000, Watched)).rejects.toThrow('That realm is not online')
  expect(seen).not.toContain('connected')
})

test('somebody who waits at the door with a key of their own is not taken for the host, and keeps nobody from it', async () => {
  const pc = computer({ land: land('Here') })
  const { userId } = await loadIdentity(pc.home)
  const impostor = joinRoom(
    {
      appId: defaultNetwork.appId,
      identity: await createUserIdentity(),
      passive: true,
      relayConfig: { urls: [relay] },
      rtcConfig: { iceServers: [] },
      rtcPolyfill: rtc,
    },
    `land.${userId}`,
  )
  onTestFinished(() => impostor.leave())
  const heard: unknown[] = []
  impostor.makeAction('signal').onMessage(message => void heard.push(message))
  const met = new Promise(done => impostor.onPeerJoin(done))

  const player = bots(p2pAddress('land', userId), 1, 1)
  await met
  await pc.open('land')
  await player.ended
  expect(heard).toEqual([])
  expect(player.said).toContain('"realm":"Here"')
})

test('a visitor is known by their connection, whatever they say, and removes only what they built', async () => {
  const sign = { id: 'sign', kind: 'sign', pos: [3, 1, 0] }
  const own = { name: 'Here', terrain: { height: 0 }, rules: { build: 'own' }, objects: [sign] }
  const { addresses } = await computer({ land: JSON.stringify(own) }).open('land')
  const visitor = start('tests/helpers/visit.mjs', [relay, addresses[0]])
  onTestFinished(visitor.stop)
  expect(await visitor.message()).toEqual({ own: 'del', theirs: 'note' })
})

test('networks that allow no direct connection are blamed for it, and not the host', async () => {
  /** Accepts only ways through a TURN relay, and there is none. */
  class Blocked extends rtc {
    constructor(config?: RTCConfiguration) {
      super({ ...config, iceTransportPolicy: 'relay' })
    }
  }
  const { addresses } = await computer({ land: land('Here') }).open('land')
  const visit = connectP2p(addresses[0], ann, network(), 6000, Blocked)
  await expect(visit).rejects.toThrow('Found the realm, but the networks blocked a direct connection')
})

test('nobody arrives in a realm that closes while they are on their way in', async () => {
  const arrived: Link[] = []
  const nearly = Promise.withResolvers<RTCPeerConnection>()
  /** Tells us when a visitor's own connection is being made. */
  class Watched extends rtc {
    createDataChannel(label: string, options?: RTCDataChannelInit) {
      if (label === 'main') {
        this.addEventListener('connectionstatechange', () => {
          if (this.connectionState === 'connecting') nearly.resolve(this)
        })
      }
      return super.createDataChannel(label, options)
    }
  }
  const door = await listenP2p('land', await createUserIdentity(), link => arrived.push(link), network(), Watched)
  bots(door.address, 1, 1)
  const connection = await nearly.promise
  await door.close()
  expect(connection.connectionState).toBe('closed')
  expect(arrived).toEqual([])
})

// A copy of this project may do without a page that everybody can open.
test.skipIf(!loadNetwork().page)('a host prints a link to send, which names the relay where it waits', async () => {
  const relay = 'wss://relay.example'
  const script = computer({ land: land('Here') }).run(['land'], relay)
  const { address } = (await script.message()) as { address: string }
  await soon(() => expect(script.said).toContain('Anyone can visit by opening a link.'))
  const link = await publicLink({ ...loadNetwork(), relays: [relay] }, address)
  expect(script.said).toContain(`[land] open at  ${address}\n[land] link     ${link}\n`)
})

test('a host says when nobody can find its realms', async () => {
  const lonely = computer({ land: land('Here') }).run(['land'], 'ws://127.0.0.1:1')
  const found = computer({ land: land('There') }).run(['land'])
  const warning = 'No relay can be reached'
  await soon(() => expect(lonely.said).toContain(warning))
  expect(found.said).toContain('open at')
  expect(found.said).not.toContain(warning)
})

describe('a host that cannot start says why in one line, and stops', () => {
  /** Runs the host to its end. Gives what it said, without what Node itself may have to say. */
  async function fail(pc: ReturnType<typeof computer>, name: string) {
    const script = pc.run([name])
    expect(await script.ended).toBe(1)
    return script.said.split('\n').filter(line => line && !/^\(|Warning/.test(line))
  }

  test.each(['nowhere', '../secret', 'Land'])('no such realm: %s', async name => {
    const pc = computer({ land: land('Here') })
    writeFileSync(join(pc.realms, '../secret.json'), land('Secret'))
    expect(await fail(pc, name)).toEqual([`No realm called "${name}" in ${pc.realms}. These are there: land`])
    expect(existsSync(pc.home)).toBe(false)
  })

  test('a file that is not valid JSON', async () => {
    const pc = computer({ broken: '{ "name": "Broken", ' })
    const said = await fail(pc, 'broken')
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(`${pc.file('broken')} is not a realm: `)
  })

  test('an identity that does not work, which is left alone', async () => {
    const pc = computer({ land: land('Here') })
    mkdirSync(pc.home)
    writeFileSync(join(pc.home, 'identity.key'), 'spilled coffee')
    const said = await fail(pc, 'land')
    expect(said).toHaveLength(1)
    expect(said[0]).toContain(`Cannot use the identity in ${join(pc.home, 'identity.key')}`)
    expect(readFileSync(join(pc.home, 'identity.key'), 'utf8')).toBe('spilled coffee')
  })
})
