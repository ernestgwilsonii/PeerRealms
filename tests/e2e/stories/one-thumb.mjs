/**
 * Somebody has one hand for everything, and says so on the start page: which hand it is, and how they want to get about.
 * From then on a single finger does it all, in the right lower corner of the phone or in the left one. All the rest that
 * the game offers is in the stories one-stick, one-arrows and one-tap.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { phone } from '../fingers.mjs'
import { cramped, fits } from '../layout.mjs'
import { OneArrows, OneStick, OneTap, REST } from '../one-hand.mjs'
import { apart } from '../player.mjs'

const upright = [390, 844, { top: 47, bottom: 34 }]
const REALM = 'realm:practice-one-thumb'

/**
 * Runs in the page: the buttons that are too far away for a thumb, in millimetres. The phone lies in the hand on this
 * side, so the thumb begins at its edge, 12 mm above the lower one. An iPhone has 6.04 points in a millimetre.
 */
const beyond = hand => {
  const { places } = peerrealms.controls.layout
  // Seldom needed, and all of it is in the list of all actions as well.
  const far = ['menu', 'map', 'item']
  const [x, y] = [hand === 'left' ? 0 : innerWidth, innerHeight - 12 * 6.04]
  return Object.entries(places)
    .filter(([slot]) => !far.includes(slot))
    .map(([slot, r]) => [slot, Math.round(Math.hypot(r.x + r.w / 2 - x, r.y + r.h / 2 - y) / 6.04)])
    .filter(([, way]) => Number(way) > 70)
}

/** Runs in the page: where the car with this name is now. */
const placeOf = id => [...peerrealms.session.objects.cars].find(([name]) => name === id)[1].group.position.toArray()

/** Runs in the page: the buttons that lie on what the game says. */
const covered = () => {
  const words = document.getElementById('hint').getBoundingClientRect()
  return [...document.querySelectorAll('#pads button')]
    .filter(b => b.checkVisibility())
    .filter(b => {
      const r = b.getBoundingClientRect()
      return r.left < words.right && words.left < r.right && r.top < words.bottom && words.top < r.bottom
    })
    .map(b => b.textContent)
}

export default async function oneThumb({ site, check, join, picture }) {
  const una = await join('Una', '', phone(390, 844))
  const { page } = una
  const wishes = () => page.evaluate(() => peerrealms.controls.preferences.now)
  const only = () => page.evaluate(() => peerrealms.controls.preferences.only)
  await una.sees(() => document.querySelector('#hand fieldset'))
  check('two hands are the usual, until somebody says something else', (await only()) === undefined)
  // The same finger as in the game: it can do one thing at a time.
  const hand = new OneStick(una)
  await hand.begins()
  const { fingers } = hand
  await page.evaluate(() => peerrealms.controls.preferences.setHands('two', 'upright'))
  await fingers.hold(...upright)
  const says = async (...answers) => {
    for (const answer of answers) {
      await wait(REST)
      await fingers.tap(`#hand label:has(span:text-is("${answer}"))`)
    }
  }
  await says('One hand', 'Left hand', 'Arrows')
  const { one } = await wishes()
  check('the start page asks which hand, and how you want to move', (await only()) === 'left' && one.moves === 'arrows')
  await says('Right hand', 'Stick')
  const small = await page.evaluate(cramped, '#home')
  check('and all of it is big enough for a thumb', !small.length, small)
  await picture(una, 'one-thumb-start')

  await una.goes(site, REALM)
  await page.reload()
  check('they enter the practice ground', await una.arrives('Practice Ground'))
  const layout = () => page.evaluate(() => peerrealms.controls.layout)
  const kept = await wishes()
  check('and the game still knows', (await layout()).alone === 'stick' && kept.one.hand === 'right', kept.one)
  check('it explains how it goes', await una.hears('Push the stick up to walk, to the side to turn'))
  const under = await page.evaluate(covered)
  check('and no button lies on these words', !under.length, under)
  await picture(una, 'one-thumb')

  const ways = { stick: OneStick, arrows: OneArrows, tap: OneTap }
  for (const [moves, Hand] of Object.entries(ways)) {
    const hand = new Hand(una)
    hand.fingers = fingers
    for (const side of ['left', 'right']) {
      const name = `${moves}, ${side} hand`
      await page.evaluate(one => peerrealms.controls.preferences.changeOne(one), { moves, hand: side })
      await wait(150)
      const far = await page.evaluate(beyond, side)
      check(`${name}: the thumb reaches everything`, !far.length, far)
      await una.respawns(Math.PI)
      const from = (await una.look()).place
      await hand.start('forward')
      await wait(500)
      await hand.stop('forward')
      await una.stands()
      const way = apart(from, (await una.look()).place)
      check(`${name}: it walks`, way > 1.5, way)
    }
    await fits(check, fingers, `${moves}, on foot`)
    await hand.does('build')
    await fits(check, fingers, `${moves}, building`)
    await hand.does('build')
    await una.respawns(Math.PI)
    // Wherever the last one has left it.
    const [x, , z] = await page.evaluate(placeOf, 'car')
    await hand.goes(x, z + 3.2, 0.8)
    await una.faces(x, z)
    await una.sees(() => peerrealms.play.interact.choice.current?.id.startsWith('sit:'))
    await hand.does('interact')
    check(`${moves}: into a car`, await una.sees(() => peerrealms.session.driving?.seat === 0))
    await fits(check, fingers, `${moves}, in a car`)

    // Nobody holds anything here, and nobody stops first.
    await hand.start('gas')
    await una.sees(() => peerrealms.session.driving.speed > 4.5)
    await hand.stop('gas')
    await wait(700)
    const speed = await page.evaluate(() => peerrealms.session.driving?.speed ?? 0)
    check(`${moves}: the car goes on by itself`, speed > 4, speed)
    await hand.does('exit')
    check(`${moves}: Get out stops it first`, await una.sees(() => !peerrealms.session.driving))
    await una.stands()
  }

  // Whatever goes on by itself ends with everything that gives the thumb something else to do.
  await page.evaluate(() => peerrealms.controls.preferences.changeOne({ moves: 'stick', hand: 'right' }))
  const ends = async (why, what) => {
    await una.respawns(Math.PI)
    await hand.does('auto')
    const on = (await una.pace(20)) > 4
    await what()
    await una.stands()
    const { goes } = await hand.state()
    check(`walking on ends with ${why}`, on && !goes && (await una.pace(30)) < 0.05)
  }
  await ends('Stop', () => hand.stopsWalking())
  await ends('the stick, pulled', async () => {
    await hand.start('back')
    await wait(200)
    await hand.stop('back')
  })
  await ends('a list', async () => {
    await hand.lists()
    await hand.back()
  })
  await ends('the menu', async () => {
    await hand.does('menu')
    await hand.back()
  })
  await ends('another app', () => page.evaluate(() => dispatchEvent(new Event('blur'))))
  await ends('the phone on its side', async () => {
    await fingers.hold(844, 390, { left: 59, bottom: 21 })
    check('sideways one hand has everything as well', (await layout()).alone === 'stick')
    await fingers.hold(...upright)
  })

  await una.respawns()
  await hand.goes(0, -6, 0.5)
  await una.faces(0, -12)
  await hand.does('auto')
  check('they walk on through a PeerGate', await una.arrives('The Other Side'))
  check('and stand there', !(await hand.state()).goes && (await una.pace(30)) < 0.05)

  // Somebody else takes the phone, with both hands.
  await hand.does('menu')
  await says('Two hands')
  await fingers.tap('#resume')
  await wait(200)
  const both = await layout()
  check('with two hands all is as it always was', !both.alone && both.side === 'left' && (await only()) === undefined)
}
