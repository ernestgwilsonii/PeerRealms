/**
 * What people still hold when they get into a car, out of it, or go back to the start does nothing there. A held key
 * must not drive off with the car, nor the trigger of a weapon become a pedal, not even while the answer of a host that
 * is far away is on its way.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { arm } from '../armed.mjs'
import { Fingers, phone } from '../fingers.mjs'
import { LT, Pad, RT, X } from '../pad.mjs'

/** So many milliseconds for each way, as from one continent to another. */
const delay = 70

/**
 * Runs in the page, for a second and a half. How far the car goes, and what whoever leaves it does: how far they are
 * from its left side in the end, and how high they jump. In metres.
 */
async function goesOn({ id, ground }) {
  const { session } = peerrealms
  const { group } = session.objects.cars.get(id)
  const parked = group.position.clone()
  let [drives, jumps] = [0, 0]
  for (const end = performance.now() + 1500; performance.now() < end; await new Promise(requestAnimationFrame)) {
    drives = Math.max(drives, Math.hypot(group.position.x - parked.x, group.position.z - parked.z))
    if (!session.driving) jumps = Math.max(jumps, session.position.y - ground)
  }
  const beside = group.localToWorld(parked.set(-1.7, 0, 0))
  return { drives, jumps, walks: Math.hypot(session.position.x - beside.x, session.position.z - beside.z) }
}

export default async function held({ check, join }) {
  /** What both of them do, with the car of this name. */
  const rider = async (player, id) => {
    const { page } = player
    const [, ground] = (await player.look()).place
    const speed = metres => player.sees(metres => peerrealms.session.driving?.speed > metres, metres, 4000)
    const car = () => page.evaluate(id => peerrealms.session.objects.cars.get(id).group.position.toArray(), id)
    /** Does this, and says whether they are in that seat then, and what went on by itself. -1 is on foot. */
    const does = async (what, seat) => {
      const goes = page.evaluate(goesOn, { id, ground })
      await what()
      const there = await player.sees(seat => (peerrealms.session.driving?.seat ?? -1) === seat, seat)
      return { there, ...(await goes) }
    }
    return {
      speed,
      stands: () => player.sees(() => Math.abs(peerrealms.session.driving?.speed) < 0.05),
      /** Goes there, and is still walking when they are near enough. `walk` begins, and nobody ends it. */
      async comes(walk) {
        const [x, , z] = await car()
        await player.faces(x, z)
        await walk()
        for (let i = 0; i < 400 && (await player.faces(x, z)) > 3; i++) await wait(16)
        await player.sees(() => peerrealms.play.interact.choice.current?.id.startsWith('sit:'), undefined, 1000)
      },
      async faces() {
        const [x, , z] = await car()
        await player.faces(x, z)
        await wait(200)
      },
      async getsIn(how, what, press) {
        const { there, drives } = await does(press, 0)
        check(`${how}: gets into the car with ${what}`, there)
        check(`${how}: and it stays where it is`, drives < 0.02, drives)
      },
      async getsOut(how, what, press) {
        const { there, walks, jumps } = await does(press, -1)
        check(`${how}: gets out with ${what}`, there)
        check(`${how}: and stands there`, walks < 0.1 && jumps < 0.1, [walks, jumps])
      },
    }
  }

  const ann = await join('Ann', 'realm:practice-held', { viewport: { width: 960, height: 540 }, delay })
  check('a computer far away from the host enters', await ann.arrives('Practice Ground'))
  const { page } = ann
  const { keyboard } = page
  await ann.respawns(0)
  await ann.sees(() => peerrealms.session.ping)
  const ping = await page.evaluate(() => peerrealms.session.ping)
  check('an answer takes a while', ping > 2 * delay, ping)
  const byKeys = await rider(ann, 'car')
  const uses = () => keyboard.press('KeyE')

  await byKeys.comes(() => keyboard.down('KeyW'))
  await byKeys.getsIn('keys', 'W down', uses)
  await keyboard.up('KeyW')
  await keyboard.down('KeyW')
  check('keys: until W is pressed anew', await byKeys.speed(3))
  await keyboard.up('KeyW')
  for (const [key, what] of [
    ['KeyS', 'the brake down'],
    ['Space', 'the handbrake down, which is a jump on foot'],
  ]) {
    await keyboard.down(key)
    await byKeys.stands()
    await wait(300)
    await byKeys.getsOut('keys', what, uses)
    await keyboard.up(key)
    await byKeys.faces()
    await uses()
    await ann.sees(() => peerrealms.session.driving)
    await keyboard.down('KeyW')
    await byKeys.speed(3)
    await keyboard.up('KeyW')
  }

  // A passenger who holds W, and moves over when the driver has gone.
  await keyboard.down('Space')
  await byKeys.stands()
  await keyboard.up('Space')
  const moves = seat => page.evaluate(seat => peerrealms.play.interact.change(seat), seat)
  await moves(1)
  await ann.sees(() => peerrealms.session.driving?.seat === 1)
  await keyboard.down('KeyW')
  await wait(300)
  await byKeys.getsIn('keys', 'W down from the seat beside it', () => moves(0))
  await keyboard.press('Backspace')
  await ann.sees(() => !peerrealms.session.driving)
  await wait(300)
  const start = await ann.look()
  await wait(700)
  const stood = await ann.look()
  check('keys: back at the start they stand as well', String(start.place) === String(stood.place), stood.place)
  await keyboard.up('KeyW')

  // The trigger of a weapon is the pedal of a car.
  await arm(ann)
  await ann.sees(() => peerrealms.controls.intents.can('weapons'))
  await page.evaluate(() => {
    hands.targets = () => []
  })
  const pad = await Pad.plug(ann)
  const shots = () => page.evaluate(() => hands.shots.length)
  await byKeys.comes(() => pad.stick(0, 0, -1))
  await pad.down(RT)
  await wait(200)
  const fired = await shots()
  check('a gamepad: its trigger fires', fired > 0, fired)
  await byKeys.getsIn('a gamepad', 'the trigger and the stick held', () => pad.press(X))
  await pad.stick(0, 0, 0)
  await pad.up(RT)
  await pad.down(RT)
  check('a gamepad: until it is pulled anew, and then it drives', await byKeys.speed(3))
  await pad.up(RT)
  await pad.down(LT)
  await byKeys.stands()
  await pad.up(LT)
  await pad.down(RT)
  await pad.press(X)
  check('a gamepad: gets out with the pedal down', await ann.sees(() => !peerrealms.session.driving))
  await wait(600)
  check('a gamepad: and that fires nothing', (await shots()) === fired, [fired, await shots()])
  await pad.up(RT)
  await pad.down(RT)
  await wait(200)
  await pad.up(RT)
  check('a gamepad: until it is pulled anew', (await shots()) > fired)

  const ben = await join('Ben', 'realm:practice-held', { ...phone(390, 844), delay })
  check('a phone far away from the host enters', await ben.arrives('Practice Ground'))
  const fingers = await Fingers.of(ben)
  await fingers.hold(390, 844, { top: 47, bottom: 34 })
  await ben.respawns(Math.PI)
  const [STICK, PEDAL] = [1, 2]
  const byThumbs = await rider(ben, 'sports')
  for (const hands of /** @type {const} */ (['two', 'one'])) {
    const single = hands === 'one'
    const how = single ? 'one thumb' : 'two thumbs'
    await ben.page.evaluate(hands => peerrealms.controls.preferences.change({ hands }), hands)
    await wait(200)
    await byThumbs.comes(() => fingers.push(STICK, 0, 1))
    await byThumbs.getsIn(how, 'the stick pushed', () => fingers.tap('#use'))
    await fingers.lift(STICK)
    // With one thumb the stick does the pedals as well.
    const presses = (pedal, forward) =>
      single ? fingers.push(STICK, 0, forward) : fingers.middle(pedal).then(at => fingers.put(PEDAL, at))
    const lifts = () => fingers.lift(single ? STICK : PEDAL)
    await presses('#gas', 1)
    check(`${how}: until it is pressed anew`, await byThumbs.speed(3))
    await lifts()
    await presses('#brake', -1)
    await byThumbs.stands()
    await wait(300)
    await byThumbs.getsOut(how, 'the brake down', () => fingers.tap('#exit'))
    const low = await ben.page.evaluate(() => peerrealms.session.client.stance() & 2)
    check(`${how}: and nothing under that thumb is pressed`, !low && (await ben.look()).place[1] < 1)
    await lifts()
  }
}
