/**
 * A browser that never gives the mouse to the game. The relative of Safari that Playwright has is like that by itself, and
 * the others are made to say no. Dragging, the arrow keys, F and X have to do:
 * ENGINE=webkit npm run test:e2e -- no-mouse
 */
import { setTimeout as wait } from 'node:timers/promises'

const [x, y] = [480, 270]

export default async function noMouse({ check, join, picture }) {
  const ivo = await join('Ivo', 'realm:practice-no-mouse')
  check('a computer enters the practice ground', await ivo.arrives('Practice Ground'))
  const { page } = ivo
  const { keyboard, mouse } = page
  const view = () => page.evaluate(() => [peerrealms.controls.yaw, peerrealms.controls.pitch])
  const things = n => ivo.sees(n => peerrealms.session.objects.things.size === n, n)
  await page.evaluate(() => {
    document.getElementById('play').requestPointerLock = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await mouse.click(x, y)
  check(
    'the page says what works instead',
    await ivo.sees(() => document.getElementById('grab').textContent.includes('drag to look')),
  )
  await picture(ivo, 'no-mouse')
  /** Whether the note about the mouse is there, and which of the others it covers. */
  const note = () =>
    page.evaluate(() => {
      const box = id => {
        const at = document.getElementById(id)
        const seen = at.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        return seen && at.getBoundingClientRect()
      }
      const grab = box('grab')
      const covers = ({ left, right, top, bottom }) =>
        left < grab.right && right > grab.left && top < grab.bottom && bottom > grab.top
      const others = ['hint', 'palette', 'target', 'state', 'where', 'actions', 'chat']
      return { there: !!grab, covers: grab ? others.filter(id => box(id) && covers(box(id))) : [] }
    })

  const [yaw, pitch] = await view()
  await mouse.move(x, y)
  await mouse.down()
  await mouse.move(x + 100, y - 60, { steps: 10 })
  await wait(100)
  const [right, up] = await view()
  check('dragging to the right turns right, and up looks up', right < yaw - 0.3 && up > pitch + 0.2, [
    yaw,
    right,
    pitch,
    up,
  ])
  await mouse.up()
  await mouse.move(x - 100, y, { steps: 10 })
  await wait(100)
  check('without the button nothing turns', String(await view()) === String([right, up]))

  // Round the PeerGate with D, while dragging keeps it in the middle.
  await ivo.respawns(0)
  await mouse.move(x, y)
  await mouse.down()
  await keyboard.down('KeyD')
  let at = 0
  let worst = 0
  const from = []
  for (let i = 0; i < 60; i++) {
    const { off, way } = await ivo.gate()
    if (i > 5) worst = Math.max(worst, Math.abs(off))
    from.push(way)
    at -= off * 172
    await mouse.move(x + at, y + (i % 20 < 10 ? 10 : -10))
    await wait(30)
  }
  await mouse.up()
  await keyboard.up('KeyD')
  const round = Math.max(...from) - Math.min(...from)
  check('D and dragging go round the PeerGate', round > 0.7 && worst < 0.3, [round, worst])
  await ivo.stands()

  await keyboard.press('Escape')
  check('Esc opens the menu', await ivo.sees(() => !document.getElementById('home').hidden))
  await page.click('#resume')
  const [before] = await view()
  await keyboard.down('ArrowRight')
  await ivo.pace(30)
  await keyboard.up('ArrowRight')
  const [after] = await view()
  check('the arrow keys look around after it', after < before - 0.3, [before, after])

  const { things: there } = await ivo.look()
  await keyboard.press('KeyB')
  await wait(200)
  const notes = [await note()]
  await ivo.sees(() => !document.getElementById('hint').classList.contains('on'), undefined, 12_000)
  await wait(300)
  notes.push(await note())
  await picture(ivo, 'no-mouse-builds')
  check('the note about it covers nothing while they build', notes[1].there && !notes.some(n => n.covers.length), notes)
  await ivo.faces(0, 5)
  await page.evaluate(() => {
    peerrealms.controls.pitch = -0.4
  })
  await wait(200)
  await mouse.click(x, y)
  await wait(300)
  check('a click places nothing by accident', await things(there))
  await keyboard.press('KeyF')
  check('F places what you build', await things(there + 1))
  // Nobody can point at it before it is drawn.
  await wait(200)
  await keyboard.press('KeyX')
  check('and X takes it away', await things(there))
  await keyboard.press('KeyB')
}
