/** Somebody plays with a gamepad alone: walks, drives, goes through all windows, and gives the buttons other jobs. */
import { setTimeout as wait } from 'node:timers/promises'
import { A, B, LB, LT, MENU, Pad, RB, RT, VIEW, X, Y } from '../pad.mjs'

/** One that no browser knows: other numbers for everything, and sticks that count the wrong way round. */
const strange = {
  id: 'Generic USB Joystick (Vendor: 0079 Product: 0006)',
  mapping: '',
  buttons: [2, 1, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11, 15, 14, 13, 12],
  axes: [2, -3, 0, -1],
}

export default async function gamepad({ check, join, picture }) {
  const max = await join('Max', 'realm:practice-gamepad')
  check('a computer enters the practice ground', await max.arrives('Practice Ground'))
  const { page } = max
  const { keyboard } = page
  const view = () => page.evaluate(() => [peerrealms.controls.yaw, peerrealms.controls.pitch])
  const device = () => page.evaluate(() => peerrealms.controls.using.device)
  const context = () => page.evaluate(() => peerrealms.controls.intents.context)
  const words = what => page.locator(what).innerText()
  const speed = () => page.evaluate(() => peerrealms.session.driving?.speed ?? 0)
  const walks = () => max.pace()
  const told = () => page.evaluate(() => peerrealms.controls.told)

  // It is there, but the player uses the keys.
  await keyboard.press('KeyC')
  await keyboard.press('KeyC')
  let pad = await Pad.plug(max)
  await pad.stick(0, 0.22, 0)
  await pad.stick(1, 0.2, 0.1)
  const before = await view()
  const drift = await walks()
  const still = drift < 0.05 && String(before) === String(await view())
  check('sticks that do not quite rest do nothing while you use the keys', still && (await device()) === 'keys', drift)
  await pad.stick(0, 0, 0)
  await pad.stick(1, 0, 0)

  // Walking and looking.
  await max.respawns(Math.PI)
  await pad.stick(0, 0, -0.5)
  await wait(300)
  const half = await walks()
  await pad.stick(0, 0, -1)
  await wait(300)
  const full = await walks()
  check('the left stick walks, at any speed', half > 1 && half < full - 1 && full < 5.5, [half, full])
  check('and the page names the buttons of the gamepad now', (await device()) === 'pad')
  await pad.stick(0, 0, 0)
  await max.respawns(Math.PI)
  await pad.stick(0, 1, -1)
  await wait(300)
  const corner = await walks()
  check('no faster in the corner of the stick', Math.abs(corner - full) < 0.2, [full, corner])
  await pad.stick(0, 0, 0)
  await max.respawns(0)
  const from = []
  let worst = 0
  await pad.stick(0, 0.8, 0)
  for (let i = 0; i < 70; i++) {
    const { off, way } = await max.gate()
    if (i > 15) worst = Math.max(worst, Math.abs(off))
    from.push(way)
    await pad.stick(1, Math.max(-1, Math.min(1, -off * 5)), i % 20 < 10 ? 0.3 : -0.3)
    await wait(30)
  }
  await pad.stick(0, 0, 0)
  await pad.stick(1, 0, 0)
  const round = Math.max(...from) - Math.min(...from)
  check('two sticks go round the PeerGate and keep it in view', round > 0.6 && worst < 0.35, [round, worst])

  await max.respawns(Math.PI)
  const jumped = () => max.sees(() => peerrealms.session.position.y > 1.3, undefined, 700)
  await pad.down(A)
  check('A jumps', await jumped())
  await wait(1200)
  check('and once only, while you hold it', !(await jumped()))
  await pad.up(A)
  await pad.press(B)
  check('B crouches', await max.sees(() => peerrealms.session.client.stance() & 2))
  await pad.press(B)

  // Driving.
  /** Walks there with the stick, while the test turns the view. */
  const goes = async (x, z, near) => {
    for (let i = 0; i < 300 && (await max.faces(x, z)) > near; i++) {
      await pad.stick(0, 0, -1)
      await wait(25)
    }
    await pad.stick(0, 0, 0)
    await wait(200)
  }
  await goes(9, 3, 0.8)
  await max.faces(9, 0)
  await wait(200)
  const says = await words('#use')
  check('next to a car, the page says which button gets you in', /^Enter driver seat\s*X$/.test(says), says)
  await pad.press(X)
  check('X gets in', await max.sees(() => peerrealms.session.driving?.seat === 0))
  const { heading } = await page.evaluate(() => peerrealms.session.driving)
  await pad.down(RT, 0.5)
  await wait(700)
  const gently = await speed()
  await pad.down(RT, 1)
  // To the left, where nothing is in the way.
  await pad.stick(0, -0.6, 0)
  await wait(700)
  const quickly = await speed()
  const turned = await page.evaluate(() => peerrealms.session.driving.heading)
  check('the right trigger drives, as hard as you pull it', gently > 0.5 && quickly > gently + 1, [gently, quickly])
  check('and the left stick steers', Math.sin(turned - heading) > 0.15, [heading, turned])
  await pad.stick(0, 0, 0)
  await pad.up(RT)
  await pad.press(Y)
  check('Y sounds the horn', await page.evaluate(() => peerrealms.play.last.id === 'horn'))
  await pad.down(RT, 1)
  await wait(300)
  const driving = await told()
  await pad.unplug()
  const rolling = await told()
  check('when its battery is empty, the car gets no more gas', driving.z < -0.9 && !rolling.z, [driving, rolling])
  await Pad.plug(max)
  await pad.down(LT)
  await max.sees(() => Math.abs(peerrealms.session.driving.speed) < 0.1, undefined, 5000)
  await wait(500)
  check('the left trigger stops it, and no more than that', Math.abs(await speed()) < 0.1, await speed())
  await pad.up(LT)
  await pad.press(X)
  check('X gets out', await max.sees(() => !peerrealms.session.driving))

  // Every window, without a mouse.
  await pad.press(VIEW)
  check('View opens the list of actions', (await context()) === 'inventory' && (await words('#sheet h2')) === 'Actions')
  await picture(max, 'gamepad-list')
  await pad.choose('#sheet button:has-text("Wave")')
  const waved = await page.evaluate(() => peerrealms.play.last.id === 'wave' && !document.querySelector('#sheet[open]'))
  check('the cross goes through it, and A chooses', waved)
  await pad.press(MENU)
  check('Menu opens the menu', (await context()) === 'menu')
  await pad.choose('#b-controls')
  check('and from there the settings', await page.locator('#settings').isVisible())
  const tab = () => words('#settings nav [aria-pressed=true]')
  const first = await tab()
  await pad.press(RB)
  const second = await tab()
  await pad.press(LB)
  check('the shoulder buttons turn the pages', first !== second && (await tab()) === first, [first, second])
  while ((await tab()) !== 'Controller') await pad.press(RB)
  await picture(max, 'gamepad-settings')
  await pad.choose('#settings button[aria-label^="Jump: A"]')
  await pad.press(RB)
  const jump = await page.locator('#settings button[aria-label^="Jump:"]').first().innerText()
  check('any button can jump', jump === 'RB', jump)
  await pad.goTo('#settings .slide input')
  const dead = () => page.evaluate(() => peerrealms.controls.preferences.now.dead)
  const usual = await dead()
  await pad.press(15)
  check('the cross moves a slider', (await dead()) > usual, [usual, await dead()])
  await pad.press(B)
  await pad.press(B)
  check('B goes back to the game', (await context()) === 'foot')
  await pad.press(A)
  check('A does not jump any more', !(await jumped()))
  await pad.press(RB)
  check('but RB does', await jumped())
  await wait(1000)

  // Through the PeerGate, and further in another realm.
  await max.respawns(0)
  await goes(0, -8.5, 0.5)
  await max.faces(0, -12)
  await wait(300)
  await pad.press(X)
  check('X travels through a PeerGate', await max.arrives('The Other Side'))
  await wait(500)
  await pad.stick(0, 0, -1)
  await wait(300)
  check('and there you walk on', (await walks()) > 3)

  // Its battery is empty.
  await pad.unplug()
  await wait(200)
  check('without the gamepad you stand', (await walks()) < 0.05)
  // Away from the PeerGate that leads back.
  await max.respawns(Math.PI)
  pad = await Pad.plug(max, { at: [0, -1] })
  check('and stand still when it comes back with a stick that is held', (await walks()) < 0.05)
  await pad.stick(0, 0, 0)
  await wait(100)
  await pad.stick(0, 0, -1)
  await wait(200)
  check('until you push it anew', (await walks()) > 3)
  await pad.stick(0, 0, 0)
  await keyboard.press('KeyC')
  await keyboard.press('KeyC')
  check('one key, and the page names keys again', (await device()) === 'keys')
  await pad.unplug()

  // One that no browser knows.
  pad = await Pad.plug(max, strange)
  await pad.press(A)
  check('a strange gamepad does nothing by accident', !(await jumped()))
  check('and the page says what to do', await max.hears('does not know this controller'))
  await keyboard.press('KeyM')
  await page.click('#b-controls')
  await page.click('#settings nav >> text=Controller')
  await page.click('#settings >> text=Set up this controller')
  const asks = () => page.locator('#dialog [role=status]').innerText({ timeout: 2000 })
  const asksFor = i =>
    max.sees(i => document.querySelector('#dialog [role=status]').textContent.startsWith(i), `${i} of`)
  for (let i = 0; i < 4; i++) {
    await asksFor(i + 1)
    // A push counts only from where the stick rests, and the page takes its time to be sure of that.
    await wait(400)
    await pad.stick(i >> 1, i % 2 ? 0 : 1, i % 2 ? 1 : 0)
    await asksFor(i + 2)
    await pad.stick(i >> 1, 0, 0)
  }
  check('it asks for the sticks first, then for each button', (await asks()).startsWith('5 of 20'), await asks())
  for (let i = 0; i < 16; i++) {
    await wait(100)
    await pad.press(i)
  }
  check('that was all', await max.sees(() => !document.querySelector('#dialog[open]')))
  await pad.press(B)
  await pad.press(B)
  check('now it leads out of the window', (await context()) === 'foot')
  await max.respawns(0)
  const [ahead] = await view()
  await pad.stick(1, 1, 0)
  await wait(300)
  await pad.stick(1, 0, 0)
  const [aside] = await view()
  await pad.stick(0, 0, -1)
  await wait(300)
  const pace = await walks()
  check('and walks and looks like any other', pace > 3 && aside < ahead - 0.2, [pace, ahead, aside])
  await pad.stick(0, 0, 0)
}
