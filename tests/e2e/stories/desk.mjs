/** Somebody plays with mouse and keyboard, loses the mouse, gets it back, and types while the game goes on. */
import { setTimeout as wait } from 'node:timers/promises'
import { apart } from '../player.mjs'

export default async function desk({ check, join }) {
  const kim = await join('Kim', 'realm:practice-desk')
  check('a computer enters the practice ground', await kim.arrives('Practice Ground'))
  const { page } = kim
  const { keyboard, mouse } = page
  const place = async () => (await kim.look()).place
  const view = () => page.evaluate(() => [peerrealms.controls.yaw, peerrealms.controls.pitch])
  const state = () => page.evaluate(() => peerrealms.controls.mouse.state)
  const locked = () => kim.sees(() => peerrealms.controls.mouse.state === 'locked')
  const free = () => kim.sees(() => peerrealms.controls.mouse.state !== 'locked')
  const moves = (x, y) => mouse.move(480 + x, 270 + y, { steps: 8 })
  /** Chrome gives the mouse back only some time after somebody has pressed Esc. */
  const patience = () => wait(1400)

  // It says how to begin, and a click does it.
  check('the page says how to look around', await kim.says('grab', 'Click to look around with the mouse'))
  await moves(0, 0)
  await mouse.click(480, 270)
  check('a click gives the mouse to the game', await locked())
  const [yaw, pitch] = await view()
  await moves(100, 0)
  const [right] = await view()
  check('to the right turns right', right < yaw - 0.05, [yaw, right])
  await moves(100, 60)
  const [, down] = await view()
  check('and down looks down', down < pitch - 0.02, [pitch, down])

  // A quick turn may take no longer than two or three pictures of a busy computer. The browser tells of it in one go.
  const browser = await page.context().newCDPSession(page)
  const sweeps = async busy => {
    await mouse.move(40, 330)
    await wait(200)
    const [from] = await view()
    const works = page.evaluate(busy => {
      for (const end = performance.now() + busy; performance.now() < end; );
    }, busy)
    const told = []
    for (let x = 60; x < 940; x += 22) {
      told.push(browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 330 }))
      if (!busy) await wait(8)
    }
    await Promise.all([works, ...told])
    await wait(200)
    return from - (await view())[0]
  }
  const [slow, quick] = [await sweeps(0), await sweeps(250)]
  check('a quick turn on a busy computer goes as far', slow > 1 && Math.abs(quick / slow - 1) < 0.01, [slow, quick])

  // Round the PeerGate with D, while the mouse keeps it in the middle.
  await kim.respawns(0)
  let at = 0
  let worst = 0
  const from = []
  await moves(0, 0)
  await page.evaluate(() => peerrealms.controls.reborn(0))
  await keyboard.down('KeyD')
  for (let i = 0; i < 60; i++) {
    const { off, way } = await kim.gate()
    if (i > 5) worst = Math.max(worst, Math.abs(off))
    from.push(way)
    at -= off * 400
    await mouse.move(480 + at, 270 + (i % 20 < 10 ? 20 : -20))
    await wait(30)
  }
  await keyboard.up('KeyD')
  const round = Math.max(...from) - Math.min(...from)
  check('D and the mouse go round the PeerGate', round > 0.7 && worst < 0.3, [round, worst])

  // A key that stays down repeats itself. That is not many presses.
  await kim.respawns(Math.PI)
  const jumps = page.evaluate(async () => {
    let [count, up] = [0, false]
    for (const end = performance.now() + 2200; performance.now() < end; await new Promise(requestAnimationFrame)) {
      const now = peerrealms.session.position.y > 1.2
      if (now && !up) count++
      up = now
    }
    return count
  })
  await keyboard.down('Space')
  for (let i = 0; i < 40; i++) {
    await keyboard.down('Space')
    await wait(40)
  }
  await keyboard.up('Space')
  check('Space held down jumps once', (await jumps) === 1, await jumps)
  const start = await place()
  const [before] = await view()
  await keyboard.down('ArrowRight')
  await wait(500)
  await keyboard.up('ArrowRight')
  const [after] = await view()
  check('the arrow keys look around and walk nowhere', after < before - 0.3 && apart(start, await place()) < 0.02)
  await keyboard.press('KeyC')
  check('C crouches', await kim.sees(() => peerrealms.session.client.stance() & 2))
  await keyboard.press('KeyC')
  check('and gets up again', await kim.sees(() => !(peerrealms.session.client.stance() & 2)))

  // The chat takes all keys, and gives everything back.
  await keyboard.down('KeyW')
  await wait(200)
  await kim.types('KeyT', 'asd e f 1 m')
  const said = () => kim.sees(() => document.getElementById('log').textContent.includes('Kim: asd e f 1 m'))
  check('what you type is said, and nothing of it is done', (await said()) && (await kim.seat()) === -1)
  await wait(300)
  const stood = await place()
  await wait(400)
  check('W from before the chat does not walk on', apart(stood, await place()) < 0.02)
  await keyboard.up('KeyW')
  check('the mouse belongs to the game again', await locked(), await state())

  // Esc is for the browser: it frees the mouse, and the menu opens.
  await page.evaluate(() => document.exitPointerLock())
  const menu = await kim.sees(() => !document.getElementById('home').hidden)
  check('whoever loses the mouse sees the menu, with a way back', menu && (await page.locator('#resume').isVisible()))
  await keyboard.down('KeyW')
  await wait(300)
  check('behind the menu nobody walks', apart(stood, await place()) < 0.05)
  await keyboard.up('KeyW')
  await patience()
  await page.click('#resume')
  check('"Back to" gives the mouse to the game again', await locked())

  // Lists free the mouse and give it back.
  await kim.respawns(0)
  await keyboard.press('KeyM')
  check('M opens the menu', await kim.sees(() => !document.getElementById('home').hidden))
  check('and frees the mouse', await free())
  await patience()
  await keyboard.press('KeyM')
  check('M closes it', await kim.sees(() => document.getElementById('home').hidden))
  check('and the mouse is back', await locked(), await state())

  // Another window is in front while W is down. The key goes up without us.
  await kim.respawns(Math.PI)
  await keyboard.down('KeyW')
  await wait(200)
  await browser.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const other = await page.context().newPage()
  await other.bringToFront()
  await kim.sees(() => !document.hasFocus())
  await wait(300)
  const left = await place()
  await wait(400)
  check('in another window, nobody walks on here', apart(left, await place()) < 0.02)
  await other.close()
  await page.bringToFront()
  await browser.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await wait(400)
  check('nor after coming back', apart(left, await place()) < 0.02)
  await keyboard.up('KeyW')
  if (await page.locator('#resume').isVisible()) await page.click('#resume')
}
