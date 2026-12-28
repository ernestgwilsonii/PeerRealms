/**
 * Weapons, a bag, a door and things that lie on top of each other, played with thumbs, with a gamepad and at a
 * computer. This is about the controls: nothing of it stands in the realm. The story `range` is about what people see.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { arm } from '../armed.mjs'
import { Fingers, phone } from '../fingers.mjs'
import { fits, zoomed } from '../layout.mjs'
import { LB, LT, Pad, RB, RT, VIEW } from '../pad.mjs'
import { apart } from '../player.mjs'

const [STICK, LOOK, THIRD] = [1, 2, 3]

export default async function armoury({ check, join, picture }) {
  const fay = await join('Fay', 'realm:practice-armoury', phone(390, 844))
  check('a phone enters the practice ground', await fay.arrives('Practice Ground'))
  const { page } = fay
  const fingers = await Fingers.of(fay)
  await fingers.hold(390, 844, { top: 47, bottom: 34 })
  const none = await page.evaluate(() => ['main', 'second', 'bag'].every(id => document.getElementById(id).hidden))
  check('a realm without weapons has no buttons for them', none)
  await arm(fay)
  check('one with weapons has', await fay.says('main', 'Fire'))
  await fits(check, fingers, 'with weapons')
  // On a tablet with a keyboard each button also says which key does the same.
  await page.keyboard.press('KeyZ')
  check('after a key, the buttons name the keys', (await page.locator('#main').innerText()).endsWith('F'))
  await fits(check, fingers, 'with weapons and a keyboard')

  const place = async () => (await fay.look()).place
  const view = () => page.evaluate(() => peerrealms.controls.yaw)
  const context = () => page.evaluate(() => peerrealms.controls.intents.context)
  const shots = () => page.evaluate(() => hands.shots.length)
  const weapon = () => page.evaluate(() => hands.weapon)
  const thing = id => page.evaluate(id => hands.bag.find(t => t.id === id)?.count ?? 0, id)
  /** How many shots until it is over. */
  const fired = async what => {
    const before = await shots()
    await what()
    await wait(250)
    return (await shots()) - before
  }
  /** Asks for something that no button of theirs is for, as the page would. */
  const asks = what =>
    page.evaluate(what => hands.ask({ request: -Math.random(), revision: hands.revision, ...what }), what)
  const steps = () => page.evaluate(() => peerrealms.controls.told.step)
  /** Puts this weapon in their hands, however many others are between, and fills it. */
  const holds = async id => {
    for (let i = 0; i < 3 && (await weapon()).id !== id; i++) await asks({ action: 'weapon', count: 1 })
    await page.evaluate(id => hands.loaded.set(id, { pistol: 12, rifle: 30, bow: 1 }[id]), id)
    await wait(80)
  }

  // Two thumbs walk, aim and fire.
  await fay.respawns(Math.PI)
  await fingers.push(STICK, 0.8, 0)
  await wait(200)
  const [start, ahead] = [await place(), await view()]
  const fire = await fingers.middle('#main')
  const one = await fired(async () => {
    await fingers.put(LOOK, fire)
    await fingers.drag(LOOK, -90, -20, 900)
    await fingers.lift(LOOK)
  })
  const [went, turned] = [apart(start, await place()), (await view()) - ahead]
  check('one press of a pistol is one shot, however long', one === 1, one)
  check('and the same thumb aims while the other one walks', went > 2.5 && turned > 0.4, [went, turned])
  await holds('rifle')
  const { ammo } = await weapon()
  const at = []
  const many = await fired(async () => {
    at.push(await steps())
    await fingers.put(LOOK, fire)
    at.push(await steps())
    await fingers.drag(LOOK, 60, 0, 700)
    at.push(await steps())
    await fingers.lift(LOOK)
    at.push(await steps())
  })
  const [first, down, up, last] = at
  // One shot in six steps, until it is empty. You pressed at least from `down` to `up`, and at most from `first` to `last`.
  const [least, most] = [Math.min(ammo, (up - down) / 6 - 1), (last - first) / 6 + 1]
  check('a rifle fires for as long as you press', many >= least && many <= most, [many, least, most])
  check('and each shot takes one round', (await weapon()).ammo === ammo - many, [ammo, many, await weapon()])
  await fingers.lift(STICK)

  // Looking around never fires.
  await holds('rifle')
  const [x, y] = fire
  const swept = await fired(async () => {
    await fingers.put(LOOK, [x, y - 220])
    await fingers.drag(LOOK, 0, 240, 400)
    await fingers.drag(LOOK, 0, -240, 400)
    await fingers.lift(LOOK)
  })
  check('a thumb that looks around and comes across Fire does not fire', swept === 0, swept)
  await fingers.put(LOOK, [x, y - 220])
  await fingers.drag(LOOK, -20, 0)
  // The browser tells of the last move with the next picture.
  await wait(100)
  const looked = await view()
  const pulled = await fired(async () => {
    await fingers.put(THIRD, fire)
    await fingers.drag(THIRD, -40, 0, 500)
  })
  check('while one finger looks, another one on Fire only fires', pulled > 2 && (await view()) === looked, pulled)
  await fingers.drag(LOOK, -40, 0)
  await wait(100)
  check('and the first one goes on looking', (await view()) > looked + 0.15)
  await fingers.lift(THIRD, LOOK)

  // The phone takes the finger away.
  await holds('rifle')
  const interrupted = await fired(async () => {
    await fingers.put(LOOK, fire)
    await wait(200)
    await fingers.lose()
  })
  const after = await fired(() => wait(500))
  check('a call ends the fire', interrupted > 0 && after === 0, [interrupted, after])
  await holds('bow')
  const lost = await fired(async () => {
    await fingers.put(LOOK, fire)
    await wait(300)
    await fingers.lose()
  })
  check('and a drawn bow that is interrupted does not shoot', lost === 0, lost)
  const drawn = await fired(async () => {
    await fingers.put(LOOK, fire)
    await wait(300)
    await fingers.lift(LOOK)
  })
  check('one that you let go of does', drawn === 1, drawn)
  check('it is empty, and the button says so', await fay.says('main', 'Empty'))
  const empty = await fired(() => fingers.tap('#main'))
  check('nothing comes out of it', empty === 0 && (await page.evaluate(() => hands.clicks)) > 0, empty)
  await fingers.tap('#third')
  check('Reload loads it', await fay.says('main', 'Loading'))
  check('and it is ready again', await fay.says('main', 'Fire'))

  // Aim, the way it fires, and another weapon while the trigger is held.
  await holds('rifle')
  await fingers.tap('#second')
  const aimed = await fired(() => fingers.tap('#main'))
  check('Aim stays on after a tap', aimed > 0 && (await page.evaluate(() => hands.shots.at(-1).aimed)))
  await fingers.tap('#second')
  await fingers.tap('#item')
  await fingers.tap('#sheet .tabs >> text=Rifle')
  await fingers.tap('#sheet >> text=single')
  await wait(200)
  const single = await fired(async () => {
    await fingers.put(LOOK, fire)
    await wait(700)
    await fingers.lift(LOOK)
  })
  check('the list changes the way it fires', single === 1, [single, await weapon()])
  await holds('pistol')
  await fingers.put(LOOK, fire)
  await wait(150)
  const switched = await fired(async () => {
    await fingers.tap('#next')
    await wait(600)
  })
  check('a held trigger does not fire the next weapon', switched === 0, [switched, await weapon()])
  await fingers.lift(LOOK)
  const anew = await fired(() => fingers.tap('#main'))
  check('a new press does', anew === 1, anew)
  const mine = await page.evaluate(() => hands.asked.length)
  await fingers.tap('#previous')
  check('one tap is one request', (await page.evaluate(() => hands.asked.length)) === mine + 1)

  // Exactly the thing that the button named.
  const open = () => page.evaluate(() => realm.open)
  const looksAt = id => page.evaluate(id => (hands.looks = id), id)
  await looksAt('open:door')
  check('a locked door says so', await fay.says('use', 'Locked'))
  await fingers.tap('#use')
  check('and stays shut', (await fay.hears('Locked')) && !(await open()))
  await looksAt('take:lamp')
  check('of two things in one place, the button names one', await fay.says('use', 'Pick up oil lamp'))
  await fingers.put(THIRD, await fingers.middle('#use'))
  await looksAt('take:key')
  await fay.says('use', 'Pick up cellar key')
  await fingers.lift(THIRD)
  await wait(200)
  const nothing = (await thing('lamp')) + (await thing('key'))
  check('if it changes while you press, nothing is picked up', nothing === 0, nothing)
  await fingers.tap('#choose')
  await picture(fay, 'armoury-choose')
  await fingers.tap('#sheet >> text=Pick up oil lamp')
  await wait(200)
  check('the list picks up the one you choose', (await thing('lamp')) === 1 && (await thing('key')) === 0)
  await looksAt('take:key')
  await fay.says('use', 'Pick up cellar key')
  await fingers.tap('#use')
  await wait(200)
  check('and the button the other one', (await thing('key')) === 1)
  await looksAt('open:door')
  await fay.says('use', 'Open door')
  await fingers.tap('#use')
  await looksAt('close:door')
  check('with the key the door opens', (await fay.says('use', 'Close door')) && (await open()))
  await fingers.tap('#use')
  await looksAt('open:door')
  check('and closes', (await fay.says('use', 'Open door')) && !(await open()))

  // The host answers late: the button waits, and nothing is asked twice.
  await page.evaluate(() => {
    hands.slow = true
  })
  const asked = await page.evaluate(() => hands.asked.length)
  await fingers.tap('#use')
  const waits = await page.evaluate(() => document.getElementById('use').getAttribute('aria-busy'))
  await fingers.tap('#use')
  await fingers.tap('#use')
  const twice = (await page.evaluate(() => hands.asked.length)) - asked
  check('three taps on a slow network are one request, and the button shows that it waits', twice === 1 && waits, twice)
  await page.evaluate(() => {
    hands.slow = false
    hands.answer()
  })
  await wait(200)
  await looksAt('take:crown')
  await fay.says('use', 'Pick up old crown')
  await page.evaluate(() => {
    // Somebody else takes it, and the news of that has not come here yet.
    const seen = hands.targets()
    hands.targets = () => seen
    realm.player('Ann').ask({ request: 1, revision: 1, action: 'reach', id: 'take:crown' })
  })
  await fingers.tap('#use')
  check('whoever comes second is told', await fay.hears('Somebody else was faster'))
  check('and gets nothing', (await thing('crown')) === 0)
  await page.evaluate(() => {
    delete hands.targets
    realm.ground.push({ id: 'crown', name: 'old crown', group: 'Things', count: 1, valuable: true })
  })
  await fay.says('use', 'Pick up old crown')
  await fingers.tap('#use')
  await wait(200)
  check('if it is still there it is theirs', (await thing('crown')) === 1)

  // The bag, opened while they walk and fire.
  await holds('rifle')
  await asks({ action: 'weapon', count: 0 })
  await asks({ action: 'mode', mode: 'automatic' })
  await fay.respawns(Math.PI)
  await fingers.push(STICK, 0, 0.8)
  await fingers.put(LOOK, fire)
  await wait(400)
  await fingers.tap('#bag')
  check('the bag opens while both thumbs are busy', (await context()) === 'inventory')
  await wait(100)
  const stood = await place()
  const quiet = await fired(async () => {
    await fingers.move(STICK, await fingers.stick(0, 1))
    await fingers.drag(LOOK, -40, 0)
    await wait(300)
  })
  check('behind it nobody walks or fires', quiet === 0 && apart(stood, await place()) < 0.05, quiet)
  await fingers.lift(STICK, LOOK)
  await picture(fay, 'armoury-bag')
  const list = page.locator('#sheet .lines')
  await fingers.tap('#sheet .tabs >> text=Supplies')
  const apples = page.locator('#sheet .lines button', { hasText: 'apples' })
  const box = await list.boundingBox()
  await fingers.put(LOOK, [box.x + 80, box.y + box.height - 10])
  await fingers.drag(LOOK, 0, -60)
  await fingers.lift(LOOK)
  await wait(200)
  const still = await page.locator('#sheet h2').innerText()
  check('scrolling chooses nothing', still === 'What you carry', still)
  const does = async command => {
    await fingers.tap(`#sheet .lines button[data-id="${command}"]`)
    await wait(150)
  }
  await fingers.tap('#sheet .lines button[data-id=apples]')
  await does('use')
  check('Use eats one apple', (await thing('apples')) === 5, await thing('apples'))
  await fingers.tap('#sheet .lines button[data-id=apples]')
  await does('split')
  const small = await page.evaluate(zoomed)
  check('nor does the one for how many make an iPhone zoom in', !small.length, small)
  await page.fill('#dialog input', '2')
  await picture(fay, 'armoury-split')
  await fingers.tap('#dialog button.main')
  await wait(200)
  check(
    'Split makes two piles, and none is lost',
    (await apples.allInnerTexts()).length === 2 && (await thing('apples')) === 3,
  )
  await fingers.tap('#sheet .tabs >> text=Things')
  await fingers.tap('#sheet .lines button[data-id=crown]')
  await does('drop')
  check('something precious is not dropped without a question', await page.locator('#dialog').isVisible())
  await fingers.tap('#dialog >> text=Cancel')
  await wait(150)
  check('Cancel keeps it', (await thing('crown')) === 1)
  await does('drop')
  await fingers.tap('#dialog button.main')
  await wait(200)
  const ground = await page.evaluate(() => realm.ground.filter(t => t.id === 'crown').length)
  check('a yes drops it, once', (await thing('crown')) === 0 && ground === 1, ground)
  await fingers.tap('#sheet .tabs >> text=Weapons')
  await fingers.tap('#sheet .lines button[data-id=pistol]')
  await does('equip')
  check('a weapon can be taken in the hands there', (await weapon()).id === 'pistol')
  await fingers.tap('#sheet header button')
  await wait(150)
  check('Close leads back to the game', (await context()) === 'foot')
  const calm = await fired(() => wait(300))
  check('and nothing of all that fires', calm === 0, calm)

  // Something that is no weapon has a word of its own on the same button, and nothing to aim or to load.
  await fingers.tap('#bag')
  await fingers.tap('#sheet .tabs >> text=Things')
  await fingers.tap('#sheet .lines button[data-id=lamp]')
  await does('equip')
  await fingers.tap('#sheet header button')
  const [aims, loads] = [await page.locator('#second').isVisible(), await page.locator('#third').isVisible()]
  check('a lamp in the hands says Use', (await fay.says('main', 'Use')) && !aims && !loads, [aims, loads])
  const shines = []
  const dark = await fired(async () => {
    for (let i = 0; i < 2; i++) {
      await fingers.tap('#main')
      shines.push(await page.evaluate(() => hands.lit))
    }
  })
  check('each tap uses it once', String(shines) === 'true,false' && !dark, [shines, dark])
  await fingers.tap('#next')
  check('and the arrows lead back to the weapons', await fay.says('main', 'Fire'))

  // Holding something heavy.
  await looksAt('carry:barrel')
  await fay.says('use', 'Carry barrel')
  await fingers.tap('#use')
  check('what you carry can be put down', await fay.says('main', 'Drop'))
  await fingers.tap('#main')
  check('and lies there again', await fay.says('use', 'Carry barrel'))

  // A gamepad that is unplugged in the middle of it.
  let pad = await Pad.plug(fay)
  await pad.press(RB)
  await wait(100)
  check('the shoulder button takes the next weapon', (await weapon()).id === 'rifle', await weapon())
  const burst = await fired(async () => {
    await pad.down(RT)
    await wait(400)
  })
  await pad.unplug()
  const gone = await fired(() => wait(400))
  check('without its gamepad a rifle falls silent', burst > 0 && gone === 0, [burst, gone])
  pad = await Pad.plug(fay)
  await pad.down(RT)
  const again = await fired(() => wait(400))
  check('and fires when it is back and pulled anew', again > 3, again)
  await pad.up(RT)
  await pad.down(LT)
  await pad.press(RT)
  check('the left trigger aims while you hold it', await page.evaluate(() => hands.shots.at(-1).aimed))
  await pad.up(LT)
  await pad.press(LB)
  await wait(100)
  check('the other shoulder button goes back', (await weapon()).id === 'pistol', await weapon())
  await pad.press(VIEW)
  check('View opens the bag', (await context()) === 'inventory')
  await pad.press(VIEW)
  await fingers.tap('#sheet header button')
  await fingers.tap('#jump')
  check('one touch, and there are buttons for thumbs again', await page.locator('#jump').isVisible())
  await pad.unplug()

  // At a computer.
  const kim = await join('Kim', 'realm:practice-armoury')
  check('a computer comes, too', await kim.arrives('Practice Ground'))
  await arm(kim)
  const { mouse, keyboard } = kim.page
  const kims = () => kim.page.evaluate(() => [hands.shots.length, hands.weapon?.id])
  await kim.says('grab', 'Click to look around with the mouse')
  await mouse.click(480, 270)
  await kim.sees(() => peerrealms.controls.mouse.state === 'locked')
  await wait(200)
  check('the click that gives the mouse to the game does not fire', (await kims())[0] === 0, await kims())
  await mouse.down()
  await wait(100)
  await mouse.up()
  await kim.sees(() => hands.shots.length > 0)
  await wait(300)
  check('the next one does, once', (await kims())[0] === 1, await kims())
  await mouse.wheel(0, 100)
  await wait(200)
  check('the wheel takes the next weapon', (await kims())[1] === 'rifle', await kims())
  await mouse.down()
  await wait(300)
  await kim.page.evaluate(() => document.exitPointerLock())
  await kim.sees(() => peerrealms.controls.mouse.state !== 'locked')
  const [silent] = await kims()
  await wait(400)
  check('losing the mouse ends the fire', (await kims())[0] === silent, [silent, await kims()])
  await mouse.up()
  await wait(1400)
  await kim.page.click('#resume')
  await kim.sees(() => peerrealms.controls.mouse.state === 'locked')
  check('and the way back does not fire either', (await kims())[0] === silent, await kims())
  await keyboard.press('KeyI')
  check('I opens the bag', await kim.sees(() => !!document.querySelector('#sheet[open]')))
  await kim.sees(() => peerrealms.controls.mouse.state !== 'locked')
  await mouse.move(480, 300)
  await mouse.wheel(0, 300)
  await wait(200)
  check('there the wheel scrolls, and changes no weapon', (await kims())[1] === 'rifle', await kims())
  await keyboard.press('Escape')
  await kim.sees(() => peerrealms.controls.intents.context === 'foot')
  await keyboard.press('Digit1')
  await wait(200)
  check('1 takes what is in the first quick slot', (await kims())[1] === 'pistol', await kims())
  await kim.types('KeyT', 'f1 2 r')
  await wait(200)
  check('typing neither fires nor changes anything', String(await kims()) === `${silent},pistol`, await kims())
}
