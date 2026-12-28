/**
 * Somebody at a computer wants other keys: one in place of another, one that has something else to do, one more, none.
 * They have to work, to stand on the buttons, to last, and to go back to the usual ones. Safari's relative plays it, too.
 */
import { setTimeout as wait } from 'node:timers/promises'

export default async function ownKeys({ check, join, picture }) {
  const kit = await join('Kit', 'realm:practice-own-keys')
  check('a computer enters the practice ground', await kit.arrives('Practice Ground'))
  const { page } = kit
  const { keyboard } = page
  const opens = async () => {
    await keyboard.press('KeyM')
    await page.click('#b-controls')
    await page.click('#settings nav button:text-is("Keyboard and mouse")')
  }
  const closes = async () => {
    await keyboard.press('Escape')
    await keyboard.press('KeyM')
    await kit.sees(() => document.getElementById('home').hidden)
  }
  const line = (label, key) => page.locator(`#settings button[aria-label^="${label}: ${key}"]`)
  /** Whether these keys come to stand beside it. */
  const reads = (label, ...keys) =>
    kit.sees(
      ([label, keys]) => {
        const there = document.querySelectorAll(`#settings button[aria-label^="${label}:"]`)
        return [...there].map(b => b.textContent).join() === keys
      },
      [label, [...keys, '+'].join()],
      2000,
    )
  /** Presses the button for this key, and then what should be there instead. */
  const swaps = async (label, key, ...pressed) => {
    await line(label, key).click()
    for (const next of pressed) await keyboard.press(next)
    await kit.sees(() => !document.querySelector('#dialog[open]'))
  }
  const jumps = async key => {
    await kit.respawns(Math.PI)
    await keyboard.press(key)
    const jumped = await kit.sees(() => peerrealms.session.position.y > 1.2, undefined, 700)
    await wait(700)
    return jumped
  }
  const ducked = yes => kit.sees(yes => peerrealms.play.body.ducked === yes, yes, 1000)

  await opens()
  await swaps('Jump', 'Space', 'KeyK')
  check('another key for jumping', await reads('Jump', 'K'))
  await swaps('Jump', 'K', 'Escape')
  check('Esc leaves everything as it is', await reads('Jump', 'K'))
  await line('Jump', 'K').click()
  await keyboard.press('F2')
  const no = await page.locator('#dialog [role=status]').innerText()
  await keyboard.press('Escape')
  check('a key of the browser will not do, and it says so', no.includes('belongs to the browser'), no)
  await swaps('Crouch', 'C', 'KeyE')
  await reads('Crouch', 'E')
  const lost = await page.locator('#settings .note').innerText()
  const why = 'E does "Crouch" now, and nothing is left for "Do what the button says".'
  check('a key does one thing, and the page says what has none any more', lost === why, lost)
  await swaps('Do what the button says', 'add one more', 'KeyG')
  await swaps('Jump', 'add one more', 'KeyL')
  check('or one more', await reads('Jump', 'K', 'L'))
  await swaps('Jump', 'L', 'Delete')
  check('and away again', await reads('Jump', 'K'))
  await page.check('#settings fieldset:has-text("Sprint") label:has-text("on and off") input')
  // Chromium draws what has just come into sight one picture later.
  await wait(100)
  await picture(kit, 'own-keys')
  await closes()

  const plays = async when => {
    check(`${when}, K jumps and Space does not`, (await jumps('KeyK')) && !(await jumps('Space')))
    await kit.respawns(Math.PI)
    await keyboard.press('KeyE')
    const low = await ducked(true)
    await keyboard.press('KeyE')
    check(`${when}, E crouches`, low && (await ducked(false)))
    await keyboard.down('KeyW')
    await kit.pace(20)
    const walks = await kit.pace(30)
    await keyboard.press('ShiftLeft')
    await wait(300)
    const sprints = await kit.pace(30)
    await keyboard.up('KeyW')
    await kit.stands()
    check(`${when}, one press of Shift sprints`, walks < 5.5 && sprints > 8, [walks, sprints])
  }
  await plays('back in the game')
  await kit.respawns(0)
  await keyboard.down('KeyW')
  await kit.sees(() => document.getElementById('use').checkVisibility())
  await keyboard.up('KeyW')
  const key = await page.locator('#use kbd').innerText()
  check('the button at the PeerGate names the new key', key === 'G', key)
  await page.reload()
  check('after loading the page again', await kit.arrives('Practice Ground'))
  await plays('later')

  await opens()
  await page.click('#settings >> text=Reset keyboard and mouse')
  const usual = [await reads('Jump', 'Space'), await reads('Crouch', 'C'), await reads('Do what the button says', 'E')]
  check('Reset brings the usual keys back', !usual.includes(false), usual)
  await closes()
  check('and Space jumps', await jumps('Space'))
}
