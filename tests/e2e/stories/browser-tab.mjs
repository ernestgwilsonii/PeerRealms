/** Somebody makes a realm in a browser tab. A stranger joins it directly, builds a PeerGate and travels both ways. */
import { setTimeout as wait } from 'node:timers/promises'

export default async function browserTab({ site, check, join, picture }) {
  const hana = await join('Hana')
  await hana.sees(() => document.querySelectorAll('.realm').length > 0)
  await hana.page.fill('#new-name', 'Hana Land')
  await hana.page.selectOption('#new-biome', 'island')
  await hana.page.click('#create button')
  check('a new realm opens in the tab', await hana.arrives('Hana Land'))
  await hana.sees(() => peerrealms.address?.startsWith('p2p:'), undefined, 20_000)
  const address = await hana.page.evaluate(() => peerrealms.address)
  check('it gets a peer-to-peer address', address.startsWith('p2p:'), address)

  await wait(1500)
  const start = Date.now()
  const gus = await join('Gus', address)
  check('a stranger joins it directly', await gus.arrives('Hana Land'), `${Date.now() - start} ms, with the page`)
  await wait(800)
  const there = await gus.look()
  check('both are there', there.players === 2 && (await hana.look()).players === 2, there)
  check('the guest is not on a server', there.address.startsWith('p2p:'))

  await gus.page.bringToFront()
  const [x, y, z] = there.place
  const gate = { kind: 'peergate', pos: [x + 5, y - 0.87, z - 5], size: [3, 4, 0.4], rot: [0, -45, 0] }
  const to = `${new URL('ws/meadow', site).href.replace(/^http/, 'ws')}`
  await gus.say({ t: 'place', obj: { ...gate, text: 'To the server', to } })
  const gateIsUp = () => [...peerrealms.session.objects.gates.values()].some(g => g.title === 'To the server')
  check('the host sees the PeerGate that a guest builds', await hana.sees(gateIsUp))
  check('it leads to a realm on a server', await gus.walksThrough('To the server', 'Meadow Crossroads'))
  await gus.turn(Math.PI)
  await wait(300)
  check('and back into the tab', await gus.walksThrough('back', 'Hana Land'), await gus.look())
  await wait(700)
  await picture(gus, 'browser-tab')

  await hana.page.bringToFront()
  check('the host can go through it too', await hana.walksThrough('To the server', 'Meadow Crossroads'))
  await wait(1000)
  const alone = await gus.look()
  check('and the guest stays in the realm', alone.address === address && alone.players === 1, alone)
  await hana.turn(Math.PI)
  await wait(300)
  await hana.walksThrough('back', 'Hana Land')
  check('where they meet again', await gus.sees(() => peerrealms.session.players.size === 2), await gus.look())

  const { things } = await hana.look()
  await hana.page.reload()
  const back = await hana.arrives('Hana Land')
  check('the realm is still there when its owner loads the page again', back && (await hana.look()).things === things)
  check('and guests come back by themselves', await gus.arrives('Hana Land'))
  const tab = await hana.opensTab(address)
  check('a second tab of the owner is a visit', (await tab.arrives('Hana Land')) && (await tab.look()).players === 3)

  await tab.page.close()
  await hana.page.close()
  const told = () => document.getElementById('fade').classList.contains('on') || !document.getElementById('home').hidden
  check('guests are told when the host leaves', await gus.sees(told, undefined, 30_000))
}
