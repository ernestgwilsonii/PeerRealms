/**
 * Everything that the game offers, done with nothing but thumbs, the keyboard or a gamepad, or with a single hand. It
 * goes through the game's own list, so whatever is added there has to be within reach of all of them.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { actionIds, actions } from '../../web/src/input/actions.ts'
import { arm, fights, sorts } from './armed.mjs'
import { Keys } from './hands.mjs'

/** What only a key does: on a Mac, and one for each quick slot. Others have Crouch, and the list of quick slots. */
const onlyKeys = id => /^slot\d/.test(id)
const onlyMac = id => id === 'duckWhile'
/** These go on until they are done once more, and the others only for those who cannot keep them pressed. */
const twice = ['duck', 'eyes', 'look']
const switches = ['aim', 'boost']
/** For these they get up, are put somewhere else, or walk away. */
const upright = ['jump', 'sprint', 'duck', 'respawn', 'auto']
const gestures = ['wave', 'dance', 'cheer', 'yes', 'no', 'clap']
/** Runs in the page: what one can see of all this. */
const see = () => {
  const { controls, builder, session } = peerrealms
  const { yaw, pitch, zoom, told, intents, alone, stance, trigger } = controls
  const on = document.querySelector('dialog[open]')
  return {
    ...told,
    /** The last step in which they went anywhere, since `steps` was emptied. */
    went: steps.findLast(({ x, z }) => x || z) ?? told,
    yaw,
    pitch,
    zoom,
    context: intents.context,
    /** What is switched on. */
    fast: stance.fast,
    aims: trigger.aims,
    looks: alone.stride.looks,
    boosts: alone.cruise.boosts,
    /** How fast their car goes by itself. */
    keep: alone.cruise.keep,
    height: session.position.y,
    shots: globalThis.hands?.shots.length,
    window: on?.querySelector('h2')?.textContent ?? '',
    writes: document.activeElement?.id === 'chat-text',
    piece: builder.piece.name,
    turn: builder.turn,
    crouches: !!(session.client.stance() & 2),
    /** What everybody sees their figure do, as a number. */
    figure: session.client.view(performance.now(), 0)[4],
    /** What the Host was sent, and what the armoury was asked for. */
    sent: [...sent],
    asked: (globalThis.hands?.asked ?? []).map(({ action, count, slot }) => [action, count, slot].join('')),
  }
}
/** Whether exactly this has been added to it, and once. */
const adds = (what, one) => (before, after) => String(after[what]) === String([...before[what], one])
/** The windows and lists that these open, by what is written at their top. */
const opens = {
  invite: /^Invite people to /,
  settings: /^Settings$/,
  more: /^Actions$/,
  choose: /^What do you want to do\?$/,
  seat: /^Seats$/,
  pieces: /^What do you want to build\?$/,
  inventory: /^What you carry$/,
  slots: /^What do you want in your hands\?$/,
  mode: /^How should it fire\?$/,
}
/** How one sees that each of the others does something, and not only that its key arrives. */
const shows = {
  menu: (_, after) => after.context === 'menu' && !after.window,
  chat: (_, after) => after.writes,
  recenter: (_, after) => after.pitch === -0.1,
  look: (before, after) => before.looks !== after.looks,
  duck: (before, after) => before.crouches !== after.crouches,
  sprint: (before, after) => before.fast !== after.fast,
  aim: (before, after) => before.aims !== after.aims,
  boost: (before, after) => before.boosts !== after.boosts,
  jump: (before, after) => after.height > before.height + 0.3,
  fire: (before, after) => after.shots > before.shots,
  turnRound: (before, after) => Math.abs(after.yaw - before.yaw) > 3.1,
  go: (_, after) => after.keep > 0,
  reverse: (_, after) => after.keep < 0,
  eyes: (before, after) => (before.zoom === 0) !== (after.zoom === 0),
  nearer: (before, after) => after.zoom < before.zoom,
  farther: (before, after) => after.zoom > before.zoom,
  turnPiece: (before, after) => after.turn === (before.turn + 45) % 360,
  previousPiece: (before, after) => after.piece !== before.piece,
  nextPiece: (before, after) => after.piece !== before.piece,
  horn: adds('sent', 'horn'),
  respawn: adds('sent', 'respawn'),
  reload: adds('asked', 'reload'),
  secondary: adds('asked', 'secondary'),
  previousWeapon: adds('asked', 'weapon-1'),
  nextWeapon: adds('asked', 'weapon1'),
  ...Object.fromEntries(
    gestures.map((id, i) => [
      id,
      (before, after) => adds('sent', 'emote')(before, after) && after.figure === (after.crouches ? 20 : 10) + i,
    ]),
  ),
  ...Object.fromEntries(actionIds.filter(onlyKeys).map(id => [id, adds('asked', `equip${id.slice(4)}`)])),
}
/** Whoever adds an action has to say above what one sees of it. */
const works = (id, before, after) => (opens[id] ? opens[id].test(after.window) : !!shows[id]?.(before, after))

/** `Hand` is one of those in hands.mjs and one-hand.mjs, and `ground` a practice ground that nobody else plays on. */
export async function everything({ check, join, picture }, Hand, ground) {
  const player = await join('Kay', ground, Hand.screen)
  const { page } = player
  const hand = new Hand(player)
  await hand.begins()
  check('into the practice ground', await player.arrives('Practice Ground'))
  // From now on they remember what the Host is sent. The next Realm has the same kind of session.
  await page.evaluate(() => {
    globalThis.sent = []
    const { prototype } = peerrealms.session.constructor
    const { send } = prototype
    prototype.send = function (message) {
      if (message.t !== 'ping') sent.push(message.t)
      return send.call(this, message)
    }
    // And what the simulation is told in every single step.
    globalThis.steps = []
    const { controls } = peerrealms
    const { read } = controls
    controls.read = (...all) => {
      steps.push(read.apply(controls, all))
      return steps.at(-1)
    }
  })
  const now = () => page.evaluate(see)
  /** The game knows it at once. Who looks at the screen for a button has to wait for the picture. */
  const draws = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const comes = async context => {
    const come = await player.sees(c => peerrealms.controls.intents.context === c, context, 3000)
    await draws()
    return come
  }
  const done = new Set()
  const doneLow = new Set()

  const goes = (id, before, { went: { x, z, buttons }, yaw, pitch }) =>
    ({
      forward: z < -0.7,
      back: z > 0.7,
      left: x < -0.7,
      right: x > 0.7,
      slow: z < -0.1 && z > -0.7,
      sprint: z < -0.7 && (buttons & 2) > 0,
      gas: z < -0.1,
      brake: z > 0.1,
      steerLeft: x < -0.1,
      steerRight: x > 0.1,
      turnLeft: yaw > before.yaw + 0.05,
      turnRight: yaw < before.yaw - 0.05,
      lookUp: pitch > before.pitch + 0.05,
      lookDown: pitch < before.pitch - 0.05,
    })[id]

  /** Pushes that way, and says whether that is what happens. */
  const pushed = async id => {
    await page.evaluate(() => void steps.splice(0))
    const before = await now()
    await hand.start(id)
    let ok = false
    for (let i = 0; i < 12 && !ok; i++) {
      await wait(50)
      ok = goes(id, before, await now())
    }
    await hand.stop(id)
    return ok
  }

  /** Holds it for a moment, and says whether the game holds it meanwhile, and lets go with them. */
  const held = async id => {
    const holds = () => page.evaluate(id => peerrealms.controls.intents.holds(id), id)
    await hand.start(id)
    await wait(80)
    const during = await holds()
    await hand.stop(id)
    await wait(80)
    return during && !(await holds())
  }

  /** Does it, comes back from wherever that leads, and says whether one has seen what it is for. */
  const tried = async id => {
    // Or looking straight ahead would change nothing.
    await page.evaluate(() => {
      peerrealms.controls.pitch = 0.2
    })
    const before = await now()
    await hand.does(id)
    let after = await now()
    for (let i = 0; i < 20 && !works(id, before, after); i++) {
      await wait(50)
      after = await now()
    }
    const ok = works(id, before, after)
    for (let i = 0; i < 4 && (await now()).context !== before.context; i++) {
      await hand.back()
      await wait(120)
    }
    return ok
  }

  /** Does everything that works here and that is not done yet, and says what went wrong. */
  const all = async (context, done, later) => {
    const able = await page.evaluate(
      all => all.filter(a => peerrealms.controls.intents.can(a)),
      [...new Set(actionIds.flatMap(id => actions[id].needs ?? []))],
    )
    const here = actionIds.filter(id => {
      const { in: where, needs } = actions[id]
      return where.includes(context) && (!needs || able.includes(needs))
    })
    const wrong = []
    for (const id of here) {
      if (done.has(id) || later.includes(id) || onlyMac(id) || (onlyKeys(id) && Hand !== Keys)) continue
      if (hand.cannot(id)) continue
      done.add(id)
      const { crouches } = await now()
      try {
        const does = hand.pushes(id) ? pushed : actions[id].kind === 'hold' && hand.canHold(id) ? held : tried
        const again = twice.includes(id) || (does === tried && switches.includes(id))
        if (!(await does(id)) || (again && !(await does(id)))) wrong.push(id)
        else if (crouches && !(await now()).crouches) wrong.push(`${id}: they got up`)
        if (context === 'driver') await hand.parks()
      } catch (e) {
        wrong.push(`${id}: ${e.message.split('\n')[0]}`)
      }
    }
    return wrong
  }

  /** Does everything that works here and that they have not done yet, except these. */
  const round = async (context, ...later) => {
    check(`now they are "${context}"`, await comes(context), (await now()).context)
    const wrong = await all(context, done, later)
    check(`everything works in "${context}"`, !wrong.length, wrong.length ? wrong : `${done.size} so far`)
  }

  /** And all of that once more while they crouch, except these. */
  const crouched = async (context, ...later) => {
    await hand.does('duck')
    const down = await player.sees(() => peerrealms.session.client.stance() & 2)
    const wrong = await all(context, doneLow, [...later, ...upright])
    check(`and crouched as well`, down && !wrong.length, wrong.length ? wrong : `${doneLow.size} so far`)
    await hand.does('duck')
    await player.sees(() => !(peerrealms.session.client.stance() & 2))
  }

  // Away from the PeerGate, or they would walk into it.
  await player.respawns(Math.PI)
  await round('foot', 'auto', 'choose', 'interact', 'build')
  await crouched('foot', 'choose', 'interact', 'build')
  await player.respawns(Math.PI)
  await hand.does('auto')
  const alone = await player.pace()
  if (hand.single) await hand.stopsWalking()
  else {
    await hand.start('back')
    await wait(200)
    await hand.stop('back')
  }
  await player.stands()
  check('they walk on by themselves until they stop it', alone > 4 && !(await now()).z, alone)
  done.add('auto')

  // Nothing of this makes them stop.
  await player.respawns(Math.PI)
  await hand.walksOn()
  await wait(300)
  const floor = await page.evaluate(() => peerrealms.session.position.y)
  const walk = await player.pace(20)
  await hand.start('jump')
  const jumps = await player.sees(y => peerrealms.session.position.y > y + 1, floor, 1500)
  await hand.stop('jump')
  await player.sees(y => peerrealms.session.position.y < y + 0.02, floor)
  const landed = await player.pace(20)
  check('they jump while they walk', walk > 4 && jumps && Math.abs(landed - walk) < 0.4, [walk, landed])
  // A single thumb crouches with the list of all actions, and stands still for that.
  if (!hand.single) {
    await hand.does('duck')
    await player.sees(() => peerrealms.session.client.stance() & 2)
    await player.pace(10)
    const low = await player.pace(20)
    await hand.does('duck')
    await player.sees(() => !(peerrealms.session.client.stance() & 2))
    await player.pace(10)
    const tall = await player.pace(20)
    const same = Math.abs(low - walk / 2) < 0.4 && Math.abs(tall - walk) < 0.4
    check('and crouch, which is half as fast', same, [walk, low, tall])
  }
  await hand.stopsWalking()
  for (const id of ['jump', 'sprint']) {
    await hand.does('duck')
    await player.sees(() => peerrealms.session.client.stance() & 2)
    await hand.start(id)
    const up = await player.sees(() => !(peerrealms.session.client.stance() & 2), undefined, 2000)
    await hand.stop(id)
    // Nobody should get up because they push a stick a little too far.
    const stays = id === 'sprint' && hand.rims
    check(`crouched, they ${stays ? 'stay low at the rim' : `get up for ${id}`}`, up === !stays)
    if (stays) await hand.does('duck')
    await player.stands()
  }

  // Nobody can build where people arrive.
  await hand.goes(-6, 7, 0.5)
  await player.faces(-6, 12)
  await page.evaluate(() => {
    peerrealms.controls.pitch = -0.5
  })
  const { things } = await player.look()
  const there = more => player.sees(n => peerrealms.session.objects.things.size === n, things + more, 3000)
  await hand.does('build')
  await comes('build')
  for (const how of ['standing', 'crouched']) {
    if (how === 'crouched') await hand.does('duck')
    // The view takes a moment to follow them down, and shows another place until then.
    await wait(500)
    await hand.does('place')
    check(`${how}, they place a piece`, await there(1))
    // Nobody can point at it before it is drawn.
    await wait(200)
    await hand.does('remove')
    check('and remove it again', await there(0))
  }
  await hand.does('duck')
  for (const id of ['place', 'remove']) for (const list of [done, doneLow]) list.add(id)
  await round('build', 'choose', 'interact', 'build')
  await crouched('build', 'choose', 'interact', 'build')
  await hand.does('build')
  check('they stop building', await comes('foot'))

  await hand.goes(9, 3, 0.8)
  await player.faces(9, 0)
  await player.sees(() => peerrealms.play.interact.choice.current)
  await round('foot', 'interact', 'build')
  await crouched('foot', 'interact', 'build')
  await hand.does('duck')
  await hand.does('interact')
  await comes('driver')
  const stops = () => player.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 5000)
  if (hand.single) {
    // Nobody has to steer for that, nor to hold anything. It comes first, so that all the rest leads away from the
    // PeerGate: they would drive through it.
    const heading = () => page.evaluate(() => peerrealms.session.driving.heading)
    const was = await heading()
    await hand.does('turnRound')
    const round = await player.sees(was => Math.cos(peerrealms.session.driving.heading - was) < -0.9, was, 12_000)
    await hand.parks()
    await stops()
    check('the car turns round by itself', round, [was, await heading()])
  }
  await round('driver', 'exit')
  const ways = ['turnLeft', 'turnRight', 'lookUp', 'lookDown']
  const blind = []
  for (const id of ways) if (!hand.cannot(id) && !(await pushed(id))) blind.push(id)
  check('they look around in the car', !blind.length, blind)
  await hand.does('exit')
  check('out of the car, and upright', (await comes('foot')) && !(await now()).crouches)

  // There is room before the next one and behind it, wherever the first is now. With one hand, no car hits anything.
  await hand.goes(6.5, 9, 0.6)
  await player.faces(9, 9)
  // The page looks ten times a second for what is within reach, and some hands here are faster than that.
  await player.sees(() => peerrealms.play.interact.choice.current?.id.startsWith('sit:'))
  await hand.does('interact')
  check('and into another one', await comes('driver'))
  const speed = () => page.evaluate(() => peerrealms.session.driving.speed)
  await hand.start('gas')
  await player.sees(() => peerrealms.session.driving.speed > 4, undefined, 4000)
  await hand.stop('gas')
  await hand.start('brake')
  await stops()
  await wait(600)
  const stopped = await speed()
  await hand.stop('brake')
  await wait(100)
  await hand.start('brake')
  const reverses = await player.sees(() => peerrealms.session.driving.speed < -1.5, undefined, 4000)
  await hand.stop('brake')
  check('Brake stops it, and only the next press drives backwards', Math.abs(stopped) < 0.1 && reverses, stopped)
  await hand.parks()
  await stops()
  await hand.does('seat')
  await hand.chooses('#sheet .lines button[data-id="1"]')
  await round('passenger', 'exit')
  await hand.does('respawn')
  check('back at the start from inside a car', await comes('foot'))
  await player.stands()

  await hand.goes(0, -9.4, 0.5)
  await player.faces(0, -12)
  await player.sees(() => peerrealms.play.interact.choice.current)
  await hand.does('interact')
  check('through a PeerGate', await player.arrives('The Other Side'))
  for (const id of ['build', 'interact', 'exit']) for (const list of [done, doneLow]) list.add(id)

  // Where there are weapons and things, some keys and buttons do something else.
  await arm(player)
  await player.sees(() => peerrealms.controls.intents.can('weapons'))
  await draws()
  await round('foot', 'drop')
  await crouched('foot', 'drop')
  await page.evaluate(() => {
    hands.looks = 'carry:barrel'
  })
  await player.sees(() => peerrealms.play.interact.choice.current?.id === 'carry:barrel')
  await hand.does('interact')
  await player.sees(() => hands.carried)
  await hand.does('drop')
  check('what they carry can be put down', await player.sees(() => !hands.carried))
  done.add('drop')
  // Now Fire stands where Drop was. Who presses that at once has only tapped Drop twice, and the game knows it.
  await wait(500)

  const left = actionIds.filter(
    id => !done.has(id) && actions[id].group !== 'Lists' && !onlyMac(id) && !hand.cannot(id),
  )
  const more = left.filter(id => !onlyKeys(id) || Hand === Keys)
  check('nothing is left that they cannot do', !more.length, more.length ? more : `${done.size} actions`)

  await fights(check, player, hand)
  await sorts(check, player, hand, picture)
}
