/**
 * Two people in one Realm, each in a browser of their own. They wave to each other, in target/wave.png:
 *
 *   node .claude/skills/run-peerrealms/scripts/wave.mjs [site]
 *
 * The site is the one of `npm start` if you name none. It may have a central server or not. Without one the two meet
 * through the internet, or through a relay of your own that PEERREALMS_RELAY names.
 */
import '../../../../cli/lib/settings.mjs'
import { serverPort } from '../../../../cli/lib/ports.mjs'
import { Player } from '../../../../tests/e2e/player.mjs'
import { needSite } from '../../../../tools/browser.mjs'

const start = process.argv[2] ?? `http://localhost:${serverPort()}/`
await needSite(start)
const site = new URL('?quality=medium', start).href
// A central server answers with its list of Realms. Without one the page itself comes back.
const answer = await fetch(new URL('api/realms', site))
const hasServer = await answer.json().then(Array.isArray, () => false)

const ann = await Player.open(site, 'Ann', 'realm:meadow')
let bob
try {
  await ann.arrives('Meadow Crossroads')
  // Without a central server the Realm runs in Ann's tab. Bob needs its address, which takes a moment to come.
  if (!hasServer) await ann.sees(() => peerrealms.address.startsWith('p2p:'), undefined, 20_000)
  bob = await Player.open(site, 'Bob', await ann.page.evaluate(() => peerrealms.address))
  await bob.arrives('Meadow Crossroads')
  if (!(await bob.sees(() => peerrealms.session?.players.size === 2)))
    throw new Error(`Bob did not get to Ann. His page says: ${await bob.page.textContent('#error')}`)

  // They arrive close together, so Ann steps aside. Then they turn to each other.
  await ann.hold(['KeyW', 'KeyD'], 500)
  const [[ax, y, az], [bx, , bz]] = [(await ann.look()).place, (await bob.look()).place]
  await ann.turn(Math.atan2(ax - bx, az - bz))
  await bob.turn(Math.atan2(bx - ax, bz - az))
  // The camera of Bob's page looks at both from the side, the one where nothing is in the way.
  const middle = [(ax + bx) / 2, y, (az + bz) / 2]
  const [dx, dz] = [(az - bz) * 1.2, (bx - ax) * 1.2]
  const isFree = await bob.page.evaluate(
    ([x, y, z, dx, dz]) => !peerrealms.session.client.ray(x, y, z, dx, 1, dz, 1).length,
    [...middle, dx, dz],
  )
  const side = isFree ? 1 : -1
  await bob.films([middle[0] + side * dx, y + 1, middle[2] + side * dz], middle)

  // An arm takes a second to go up. Others do not see a wave that is made in the moment of stopping, so if need be
  // they wave again.
  const bothWave = () => {
    const { avatars, self } = /** @type {any} */ (peerrealms.session)
    return [self, ...avatars.values()].every(a => a.current === 'Wave' && a.actions.get('Wave').time > 1)
  }
  for (let times = 0; times < 5; times++) {
    for (const { page } of [ann, bob]) await page.keyboard.press('Digit1')
    if (await bob.sees(bothWave, undefined, 3000)) break
  }
  await bob.page.screenshot({ path: 'target/wave.png' })
  console.log({ hasServer, errors: [...ann.errors, ...bob.errors] })
} finally {
  await bob?.browser.close()
  await ann.browser.close()
}
