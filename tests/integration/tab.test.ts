// @vitest-environment happy-dom
/** A realm that runs in a browser tab, and a visitor from another process, over real WebRTC. */
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { RTCPeerConnection } from '../../host/lib/webrtc.mjs'
import { TabHost } from '../../web/src/net/tab-host.ts'
import '../helpers/core.ts'
import { ownNetwork } from '../helpers/network.ts'
import { start } from '../helpers/processes.ts'
import { StandInWorker } from '../helpers/worker.ts'

beforeEach(() => {
  vi.stubGlobal('RTCPeerConnection', RTCPeerConnection)
  vi.stubGlobal('Worker', StandInWorker)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

test('a visitor is known by their connection, whatever they say, and removes only what they built', async () => {
  const { net, close } = await ownNetwork()
  onTestFinished(close)
  const sign = { id: 'sign', kind: 'sign', pos: [3, 1, 0] }
  const land = { name: 'Here', terrain: { height: 0 }, rules: { build: 'own' }, objects: [sign] }
  const host = new TabHost('test', JSON.stringify(land), () => {})
  onTestFinished(() => host.close())
  host.sit({ name: 'Ann', color: '#ff8800', key: '' }) // It closes when nobody is left.
  const visitor = start('tests/helpers/visit.mjs', [net.relays[0], await host.open(net)])
  onTestFinished(visitor.stop)
  expect(await visitor.message()).toEqual({ own: 'del', theirs: 'note' })
})
