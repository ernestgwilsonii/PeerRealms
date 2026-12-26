import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadNetwork, watchRelays } from '../../../host/lib/network.mjs'
import { defaultNetwork } from '../../../web/src/net/p2p.ts'
import { root } from '../../helpers/core.ts'

let folder: string
let file: string
beforeEach(() => {
  vi.stubEnv('PEERREALMS_RELAY', undefined)
  folder = mkdtempSync(join(tmpdir(), 'peerrealms-network-'))
  file = join(folder, 'network.json')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true, force: true })
})

test('hosts and test players use the settings of the web page', () => {
  expect(loadNetwork()).toMatchObject(JSON.parse(readFileSync(join(root, 'web/public/network.json'), 'utf8')))
})

test('a relay listed in the settings is used, and what they leave out stays as usual', () => {
  writeFileSync(file, '{ "relays": ["wss://relay.example"] }')
  expect(loadNetwork(file)).toEqual({ ...defaultNetwork, relays: ['wss://relay.example'] })
})

test('PEERREALMS_RELAY takes the place of the relays in the settings', () => {
  writeFileSync(file, '{ "relays": ["wss://relay.example"], "appId": "ours" }')
  vi.stubEnv('PEERREALMS_RELAY', 'ws://192.168.1.5:7790')
  expect(loadNetwork(file)).toMatchObject({ relays: ['ws://192.168.1.5:7790'], appId: 'ours' })
})

test('settings with a mistake are refused in one line that names the file', () => {
  writeFileSync(file, '{ "relays": [, }')
  expect(() => loadNetwork(file)).toThrow(`Cannot use the network settings in ${file}: `)
  expect(() => loadNetwork(file)).not.toThrow('\n')
})

test('whoever hosts hears once that nobody can find them, and once that it is over', () => {
  vi.useFakeTimers()
  const said: string[] = []
  let online = true
  const timer = watchRelays(
    () => online,
    (text: string) => said.push(text),
  )
  for (const now of [true, false, true]) {
    online = now
    vi.advanceTimersByTime(20_000)
  }
  expect(said).toEqual([expect.stringMatching('No relay can be reached'), expect.stringMatching('can be found')])
  clearInterval(timer)
  vi.useRealTimers()
})
