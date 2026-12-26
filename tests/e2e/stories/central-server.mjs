/** Two people meet on the central server, walk, build and talk, and one leaves through a PeerGate. */
import { setTimeout as wait } from 'node:timers/promises'
import { apart } from '../player.mjs'

export default async function centralServer({ check, join, picture }) {
  const ann = await join('Ann', 'realm:meadow')
  const bob = await join('Bob', 'realm:meadow')
  const meadow = 'Meadow Crossroads'
  check('two browsers enter the same realm', (await ann.arrives(meadow)) && (await bob.arrives(meadow)))
  await wait(500)
  const { place: start, players } = await ann.look()
  check('they see each other', players === 2 && (await bob.look()).players === 2)

  await ann.turn(-Math.PI / 2)
  await ann.hold(['KeyW', 'ShiftLeft'], 1500)
  await wait(500)
  const { place: end } = await ann.look()
  check('the keyboard makes one run', apart(start, end) > 6, [start, end])
  const seen = await bob.page.evaluate(() => {
    // After my own place comes everybody else: 7 to 9 is where the only other one is.
    const view = peerrealms.session.client.view(performance.now(), 1)
    return [view[7], view[8], view[9]]
  })
  check('the other sees them where they are', apart(seen, end) < 1.5, seen)

  const { things } = await bob.look()
  const [x, y, z] = end
  await ann.say({ t: 'place', obj: { kind: 'box', pos: [x + 3, y + 1, z], size: [2, 2, 2], color: '#ff0000' } })
  await wait(500)
  check('a block built by one appears for the other', (await bob.look()).things === things + 1)
  await ann.page.click('#b-build')
  await wait(300)
  await ann.page.evaluate(() => {
    peerrealms.controls.pitch = -0.5
  })
  await wait(200)
  await ann.page.click('#tools >> text=Place')
  await wait(400)
  check('the build bar places a block', (await bob.look()).things === things + 2)
  await picture(ann, 'build')

  const hears = (player, line) => player.sees(line => document.getElementById('log').textContent.includes(line), line)
  await ann.types('Enter', 'hello bob')
  check('Enter opens the chat, and what you type arrives', await hears(bob, 'Ann: hello bob'))
  await bob.types('KeyT', 'hello ann')
  check('so does T, without typing one', await hears(ann, 'Bob: hello ann'))

  await bob.page.bringToFront()
  const left = Date.now()
  const arrived = await bob.walksThrough('Tidepool Island', 'Tidepool Island')
  check('walking through a PeerGate changes the realm', arrived, `${Date.now() - left} ms`)
  await wait(700)
  await picture(bob, 'island')
  check('a way back is waiting', await bob.page.evaluate(() => peerrealms.session.objects.gates.has('back')))
  check('the realm they left has noticed', (await ann.look()).players === 1)
}
