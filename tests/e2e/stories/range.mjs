/**
 * Practice Range, where everybody has weapons. Fay plays on a phone and tries all there is. Kim stands beside her at a
 * computer and has to see the same: the weapon in Fay's hands, her shots, and the marks that they leave. Whether marks
 * can be seen is checked in the picture itself.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'

const RANGE = 'Practice Range'
/** In front of all the tables. From here nothing is in the way to any of them. */
const middle = [0, 45]

export default async function range({ check, join, picture }) {
  const fay = await join('Fay', 'realm:range', phone(402, 716))
  const kim = await join('Kim', 'realm:range')
  check('a phone and a computer come to the range', (await fay.arrives(RANGE)) && (await kim.arrives(RANGE)))
  const { page } = fay
  const fingers = await Fingers.of(fay)
  await fingers.hold(402, 716)

  /** Where the first thing is whose id begins with this word. */
  const placeOf = word =>
    page.evaluate(word => {
      const things = [...peerrealms.session.objects.things.values()]
      return things.find(({ id }) => id.startsWith(word)).pos
    }, word)
  const target = await placeOf('target12')
  /** Walks up to this thing, and looks at it. */
  const goes = async id => {
    const [x, , z] = await placeOf(id)
    await fingers.walk(...middle, 1)
    const [right, back] = [middle[0] - x, middle[1] - z]
    const far = Math.hypot(right, back) / 1.5
    await fingers.walk(x + right / far, z + back / far, 0.4)
    await fay.faces(x, z)
  }
  /** Whether Kim's page draws this in Fay's hands, and nothing else. */
  const inHands = what =>
    kim.sees(what => {
      const { avatars } = /** @type {any} */ (peerrealms.session)
      const arms = [...avatars.values()][0]?.arms
      if (!arms) return false
      const drawn = arms.carried.group.children.filter(thing => thing.visible)
      return what ? arms.what === what && drawn.length === 1 : !arms.what && !drawn.length
    }, what)
  /** Fay looks at this place. The camera goes along, so it takes some tries. */
  const aims = async at => {
    for (let i = 0; i < 4; i++) {
      await page.evaluate(([x, y, z]) => {
        const { camera, controls } = peerrealms
        const [dx, dy, dz] = [x - camera.position.x, y - camera.position.y, z - camera.position.z]
        controls.yaw = Math.atan2(-dx, -dz)
        controls.pitch = Math.atan2(dy, Math.hypot(dx, dz))
      }, at)
      await wait(150)
    }
  }
  const counts = () =>
    page.evaluate(() => {
      const { hits, shots } = /** @type {any} */ (peerrealms.controls.mechanics)
      return [hits, shots.length]
    })
  const fires = async (times = 1) => {
    for (let i = 0; i < times; i++) {
      await fingers.tap('#main')
      await wait(200)
    }
  }
  /** Whether this thing is where the realm has it, on somebody's page. */
  const shows = (player, id) => player.page.evaluate(id => peerrealms.session.objects.shows(id), id)

  // What everybody sees.
  check('the button says Fire', await fay.says('main', 'Fire'))
  check(
    'and the weapon has its name and its rounds',
    await fay.sees(() => /Pistol\s*12\/60/.test(document.getElementById('item').textContent)),
  )
  check('Kim sees a pistol in the hands of Fay', await inHands('pistol'))
  check('and so does Fay herself', await page.evaluate(() => peerrealms.session.self.armed))

  // Marks, in the picture of both. Kim goes near the target, and out of the way.
  await kim.hold(['d'], 700)
  await aims(target)
  await kim.films([0, 1.7, 36.9], target)
  await wait(400)
  /** Only what is around the crosshair. The people breathe, and the clouds move. */
  const views = [
    [fay, 25],
    [kim, 60],
  ].map(([player, far]) => {
    const { width, height } = player.page.viewportSize()
    return [player, { x: width / 2 - far, y: height / 2 - far, width: 2 * far, height: 2 * far }]
  })
  const pictures = async () => {
    // The dust settles meanwhile, and the crosshair stops telling of the hit.
    await wait(1800)
    return Promise.all(views.map(([player, clip]) => player.page.screenshot({ clip })))
  }
  const changes = (before, after) => Promise.all(views.map(([player], i) => player.changed(before[i], after[i])))
  const shown = [await pictures(), await pictures()]
  await fires(4)
  shown.push(await pictures())
  const [still, marked] = [await changes(shown[0], shown[1]), await changes(shown[1], shown[2])]
  check('four shots at the target are four hits', String(await counts()) === '4,4', await counts())
  for (const [i, who] of ['Fay sees their marks on the phone', 'Kim sees them on the target'].entries())
    check(who, marked[i] > 0.01 && marked[i] > 5 * still[i], [still[i], marked[i]])
  await picture(fay, 'range-phone')
  await picture(kim, 'range-target')

  // Another weapon.
  await fingers.tap('#next')
  check('Kim sees the rifle', await inHands('rifle'))
  const steps = () => page.evaluate(() => peerrealms.controls.told.step)
  const [, shot] = await counts()
  const trigger = await fingers.middle('#main')
  const first = await steps()
  await fingers.put(3, trigger)
  const down = await steps()
  await wait(600)
  const up = await steps()
  await fingers.lift(3)
  const last = await steps()
  await wait(300)
  const [hits, shots] = await counts()
  const many = shots - shot
  // One shot in six steps. She pressed at least from `down` to `up`, and at most from `first` to `last`.
  const [least, most] = [(up - down) / 6 - 1, (last - first) / 6 + 1]
  check('it fires for as long as she presses', many >= least && many <= most, [many, least, most])
  await fingers.tap('#third')
  check('and she reads how many of them have hit', await fay.hears(`Hits: ${hits} of ${shots}`))
  await fingers.tap('#next')
  check('Kim sees the bow', await inHands('bow'))
  await aims(target)
  await fingers.put(3, await fingers.middle('#main'))
  await wait(900)
  check('she draws it for as long as she presses', await page.evaluate(() => peerrealms.session.self.doing.draw === 1))
  check('and no arrow flies yet', (await counts())[1] === shots)
  await fingers.lift(3)
  await wait(700)
  check('it flies when she lets go, and hits', String(await counts()) === String([hits + 1, shots + 1]), await counts())

  // A crate falls, for both of them, and stands up again.
  const crate = await page.evaluate(() => {
    const { things } = peerrealms.session.objects
    const crates = [...things.values()].filter(thing => thing.kind === 'crate' && Math.abs(thing.pos[0]) < 0.5)
    return { id: crates[0].id, pos: crates[0].pos }
  })
  const moved = (player, far) =>
    player.sees(
      ([{ id, pos }, far]) => {
        const { where } = /** @type {any} */ (peerrealms.session.objects)
        const [{ item }] = where.get(id)
        const { elements: e } = item.matrix
        const gone = Math.hypot(e[12] - pos[0], e[13] - pos[1], e[14] - pos[2])
        return far ? gone > far : gone < 0.1
      },
      [crate, far],
      far ? 4000 : 20_000,
    )
  await fingers.tap('#next')
  await inHands('pistol')
  await aims(crate.pos)
  await fires(3)
  check('a crate that is hit falls, and both see it', (await moved(fay, 0.25)) && (await moved(kim, 0.25)))
  const stands = moved(fay, 0)

  // Crouched, all of it works as well.
  await fingers.tap('#duck')
  await aims(target)
  const [low] = await counts()
  await fires(2)
  await wait(400)
  check('crouched, she hits as well', (await counts())[0] === low + 2, await counts())
  check(
    'and Kim sees her low, with the pistol in her hands',
    (await inHands('pistol')) &&
      (await kim.page.evaluate(() => peerrealms.session.client.view(performance.now(), 1)[11] === 7)),
  )
  await fingers.tap('#duck')

  // A lamp that she takes is gone from the table for her, and still there for the others.
  await goes('lamp')
  check('the lamp can be picked up', await fay.says('use', 'Pick up oil lamp'))
  await fingers.tap('#use')
  await wait(300)
  check('it is gone from the table for her alone', !(await shows(fay, 'lamp')) && (await shows(kim, 'lamp')))
  await fingers.tap('#bag')
  await fingers.tap('#sheet .tabs button:text-is("Things")')
  for (const line of ['lamp', 'equip']) await fingers.tap(`#sheet .lines button[data-id="${line}"]`)
  for (let i = 0; i < 3 && (await page.locator('#sheet').isVisible()); i++) await fingers.tap('#sheet header button')
  check('Kim sees it in her hands', await inHands('lamp'))
  await wait(300)
  await fingers.tap('#main')
  check('a tap lights it', await fay.hears('The lamp is on'))
  check(
    'Kim sees that, too',
    await kim.sees(() => [...peerrealms.session.players.values()].some(p => p.holds === 'light')),
  )
  await picture(kim, 'range-lamp')

  // The hatch needs the key.
  await goes('key')
  check('the key can be picked up', await fay.says('use', 'Pick up cellar key'))
  await fingers.tap('#use')
  await goes('door')
  check('then the hatch can be opened', await fay.says('use', 'Open door'))
  await fingers.tap('#use')
  await wait(300)
  check('and is open', !(await shows(fay, 'door')) && (await shows(kim, 'door')))

  // The chest opens, and what is in it can be hers.
  await goes('chest')
  check('the chest can be opened', await fay.says('use', 'Open chest'))
  await fingers.tap('#use')
  await wait(300)
  check('its lid is up for her alone', !(await shows(fay, 'lid')) && (await shows(kim, 'lid')))
  check('and she sees the gems', (await shows(fay, 'gem1')) && (await shows(fay, 'gem5')))

  // Something heavy takes both arms.
  await goes('barrel')
  check('the barrel can be carried', await fay.says('use', 'Carry barrel'))
  await fingers.tap('#use')
  check('Kim sees it in both arms of hers', await inHands('barrel'))
  check('and the button to fire puts it down now', await fay.says('main', 'Drop'))
  await picture(kim, 'range-barrel')
  await fingers.tap('#main')
  check('she can put it down', (await inHands('lamp')) && (await fay.says('main', 'Use')))

  check('meanwhile the crate stands on its board again', await stands)

  // Where nobody has weapons, she has none either.
  const gate = await page.evaluate(() => [...peerrealms.session.objects.gates.keys()][0])
  const { to } = await page.evaluate(gate => peerrealms.session.objects.things.get(gate), gate)
  check('there is a way back to the others', !!to, to)
  await page.evaluate(to => {
    location.hash = to
  }, to)
  check(
    'beyond it nobody holds anything',
    await fay.sees(
      () =>
        peerrealms.session?.realm?.name !== 'Practice Range' &&
        !peerrealms.controls.mechanics &&
        document.getElementById('main').hidden,
      undefined,
      30_000,
    ),
  )
  check('and Kim sees that Fay has gone', await kim.sees(() => peerrealms.session.players.size === 1))
}
