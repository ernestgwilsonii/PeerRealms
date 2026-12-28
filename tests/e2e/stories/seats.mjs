/** Two people want one seat, a request arrives twice, and somebody drops out while they walk. */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'
import { apart } from '../player.mjs'

const [STICK, LOOK] = [1, 2]

export default async function seats({ check, join, picture }) {
  const ann = await join('Ann', 'realm:practice-seats')
  const ben = await join('Ben', 'realm:practice-seats', phone(390, 844))
  const both = [ann, ben]
  const ground = 'Practice Ground'
  check('a computer and a phone enter one realm', (await ann.arrives(ground)) && (await ben.arrives(ground)))
  const fingers = await Fingers.of(ben)
  await fingers.hold(390, 844, { top: 47, bottom: 34 })
  const { keyboard } = ann.page
  const place = async player => (await player.look()).place
  /** Where somebody sees the only other person. */
  const other = player =>
    player.page.evaluate(() => {
      const view = peerrealms.session.client.view(performance.now(), 1)
      return [view[7], view[8], view[9]]
    })
  /** Walks there with the keys, while the test turns the view. */
  const walks = async (x, z, near) => {
    await keyboard.down('KeyW')
    for (let i = 0; i < 200 && (await ann.faces(x, z)) > near; i++) await wait(25)
    await keyboard.up('KeyW')
    await wait(200)
  }
  /** One on each side of the car. */
  const meet = async () => {
    await ann.respawns(0)
    await ben.respawns(0)
    await Promise.all([walks(9, 3.2, 0.8), fingers.walk(6.4, 0, 0.5)])
    await Promise.all([ann.faces(9, 0), ben.faces(9, 0)])
    return (await ann.says('use', 'Enter driver seat E')) && (await ben.says('use', 'Enter driver seat'))
  }

  // Ben's page has not heard yet that Ann sits there. That is how it is on a slow network.
  check('both could drive', await meet())
  await ben.page.evaluate(() => {
    peerrealms.play.interact.update = () => {}
  })
  await keyboard.press('KeyE')
  check('the first one gets the seat', await ann.sees(() => peerrealms.session.driving?.seat === 0))
  await fingers.tap('#use')
  check('the second one is told why not', await ben.hears('Somebody is sitting there already'))
  check('and stays on foot', (await ben.seat()) === -1)
  await ben.page.evaluate(() => {
    delete peerrealms.play.interact.update
  })
  check('and then the button offers another seat', await ben.says('use', 'Enter passenger seat'))
  await fingers.tap('#use')
  check('which they get', await ben.sees(() => peerrealms.session.driving?.seat === 1))
  await picture(ben, 'seats')
  await fingers.tap('#seat')
  await wait(200)
  const driver = ben.page.locator('#sheet button', { hasText: 'Driver seat' })
  check('the driver seat is taken in the list, too', (await driver.innerText()).includes('Somebody is sitting there'))
  await fingers.tap('#sheet header button')

  // A passenger holds the stick while the driver gets out: nobody drives then.
  await fingers.push(STICK, 0, 1)
  await keyboard.press('KeyE')
  check('the driver gets out', await ann.sees(() => !peerrealms.session.driving))
  const parked = await place(ben)
  await wait(500)
  check('the passenger does not become the driver', (await ben.seat()) === 1 && apart(parked, await place(ben)) < 0.1)
  await fingers.lift(STICK)
  await fingers.tap('#exit')
  await ben.sees(() => !peerrealms.session.driving)

  // At the very same moment, as near as two browsers on one computer can get.
  for (let i = 0; i < 3; i++) {
    check('once more, both could drive', await meet())
    const at = Date.now() + 400
    const goes = player =>
      player.page.evaluate(async at => {
        await new Promise(done => setTimeout(done, at - Date.now()))
        peerrealms.play.interact.act()
      }, at)
    await Promise.all(both.map(goes))
    await wait(500)
    const sits = await Promise.all(both.map(player => player.seat()))
    check('one of them drives, and only one', sits.filter(seat => seat === 0).length === 1, sits)
    check('the other one is on foot', sits.filter(seat => seat === -1).length === 1, sits)
    for (const player of both) await player.say({ t: 'use' })
    await wait(400)
    for (const player of both) if ((await player.seat()) >= 0) await player.say({ t: 'use' })
    await wait(300)
  }

  // The network may deliver a message twice, and late.
  await meet()
  const slot = await ann.page.evaluate(() => peerrealms.session.client.cars_near()[0])
  const sits = { t: 'sit', car: slot, seat: 0, request: 9001 }
  const out = { t: 'out', car: slot, request: 9002 }
  await ann.say(sits)
  await ann.say(sits)
  await wait(300)
  check('a request that comes twice is done once', (await ann.seat()) === 0)
  await ann.say(out)
  await wait(300)
  await ann.say({ ...sits, request: 9003 })
  await wait(300)
  await ann.say(out)
  await wait(300)
  const stays = [await ann.seat()]
  await ann.say(sits)
  await wait(300)
  stays.push(await ann.seat())
  check('and one that comes late does nothing any more', String(stays) === '0,0', stays)
  await ann.say({ ...out, request: 9004 })
  check('a new one does', await ann.sees(() => !peerrealms.session.driving))

  // Ann's computer hangs while she walks: no word from her for two seconds.
  await ann.respawns(Math.PI)
  await keyboard.down('KeyW')
  await wait(600)
  const hangs = ann.page.evaluate(() => {
    for (const end = performance.now() + 2000; performance.now() < end; );
  })
  // They stop after about 0.6 seconds. On a busy computer it takes longer until Ben sees that.
  await wait(1000)
  const stood = await other(ben)
  await wait(600)
  const still = apart(stood, await other(ben))
  check('somebody who is not heard of any more stands still for the others', still < 0.1, still)
  await hangs
  const [before] = [await place(ann)]
  check('and goes on from there', apart(before, stood) < 6, [stood, before])
  await keyboard.up('KeyW')

  // Ben's connection breaks while he walks.
  await ben.respawns(Math.PI)
  await fingers.push(STICK, 0, 0.8)
  await wait(400)
  await ben.page.evaluate(() => {
    globalThis.old = peerrealms.session
    peerrealms.session.link.close()
  })
  check('a broken connection is not the end', await ben.arrives(ground))
  await ben.sees(() => peerrealms.session !== old && peerrealms.controls.enabled)
  await wait(300)
  const back = await place(ben)
  await wait(400)
  check('a stick from before does not walk on', apart(back, await place(ben)) < 0.05, back)
  await fingers.push(STICK, 0, 0)
  await wait(60)
  await fingers.push(STICK, 0, 0.8)
  await wait(500)
  check('until it was in its middle once', apart(back, await place(ben)) > 0.8)
  check('and nobody is there twice', (await ann.look()).players === 2, (await ann.look()).players)

  // And then Ben is gone, still walking.
  await fingers.put(LOOK, [300, 300])
  await ben.browser.close()
  const alone = () => peerrealms.session.players.size === 1
  check('whoever closes the page is gone for the others', await ann.sees(alone, undefined, 15_000))
}
