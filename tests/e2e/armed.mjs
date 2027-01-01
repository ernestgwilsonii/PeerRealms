/**
 * Weapons, a bag, a door and things that lie on top of each other, all of them within reach of each other. No Realm is
 * built that way, so the page gets the armoury of the Practice Range without the range: `realm`, and `hands` for whoever
 * plays in this window. What people see of it is the story `range`.
 */
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import { apart } from './player.mjs'

const source = stripTypeScriptTypes(readFileSync(new URL('../../web/src/practice/armoury.ts', import.meta.url), 'utf8'))

export const arm = ({ page, name }) =>
  page.addScriptTag({
    type: 'module',
    content: `${source}
globalThis.realm = new Armoury()
globalThis.hands = realm.player(${JSON.stringify(name)})
peerrealms.controls.mechanics = hands`,
  })

/** Every kind of weapon, whatever they have in their hands to do it with. */
export async function fights(check, player, hand) {
  const { page } = player
  const weapon = () => page.evaluate(() => hands.weapon)
  /** Pulls the trigger for so long, does something meanwhile, and says how many shots that was. */
  const fires = async (ms, meanwhile = async () => {}) => {
    const before = await page.evaluate(() => hands.shots.length)
    await hand.start('fire')
    await meanwhile()
    await wait(ms)
    await hand.stop('fire')
    await wait(200)
    return (await page.evaluate(() => hands.shots.length)) - before
  }
  const takes = async id => {
    for (let i = 0; i < 3 && (await weapon()).id !== id; i++) await hand.does('nextWeapon')
    await page.evaluate(id => hands.loaded.set(id, { pistol: 12, rifle: 30, bow: 1 }[id]), id)
  }

  await takes('pistol')
  const one = await fires(500)
  check('a pistol fires once, however long they pull', one === 1, one)
  await takes('rifle')
  const many = await fires(500)
  check('a rifle goes on for as long as they do', many > 3, many)
  const { ammo } = await weapon()
  await hand.does('reload')
  const loaded = await player.sees(() => hands.weapon.ammo === 30)
  check('Reload fills it again', ammo === 30 - many && loaded, [ammo, await weapon()])
  await hand.start('aim')
  await fires(60)
  check('they can aim', await page.evaluate(() => hands.shots.at(-1).aimed))
  await hand.stop('aim')
  await wait(100)
  // A thumb that has touched Aim once goes on aiming until it touches it again.
  if (await page.evaluate(() => peerrealms.controls.trigger.aims)) await hand.does('aim')
  check('and stop aiming', await player.sees(() => !peerrealms.controls.trigger.aims))
  await takes('pistol')
  await page.evaluate(() => hands.shots.splice(0))
  await fires(400, async () => {
    await wait(120)
    await hand.does('nextWeapon')
  })
  const by = await page.evaluate(() => hands.shots.map(shot => shot.weapon))
  check('who takes another weapon has to pull anew', String(by) === 'pistol', by)
  await takes('pistol')
  await page.evaluate(() => {
    hands.loaded.set('pistol', 1)
    hands.clicks = 0
  })
  const last = [await fires(60), await fires(60), await fires(60)]
  const clicks = await page.evaluate(() => hands.clicks)
  check('an empty one only clicks, once for each press', String(last) === '1,0,0' && clicks === 2, [last, clicks])
  await takes('rifle')
}

/** A locked door, two things in one place, and a bag to sort, where nothing may get lost. */
export async function sorts(check, player, hand, picture) {
  const { page } = player
  const line = id => `#sheet .lines button[data-id="${id}"]`
  const count = id => page.evaluate(id => hands.bag.find(t => t.id === id)?.count ?? 0, id)
  const shots = () => page.evaluate(() => hands.shots.length)
  /** What the realm says that they look at, as soon as the page knows it. */
  const looksAt = async id => {
    await page.evaluate(id => {
      hands.looks = id
    }, id)
    await player.sees(id => peerrealms.play.interact.choice.current?.id === id, id)
  }
  const open = () => page.evaluate(() => realm.open)

  await looksAt('open:door')
  await hand.does('interact')
  check('a locked door says so, and stays shut', (await player.hears('Locked')) && !(await open()))
  await hand.start('interact')
  await looksAt('take:crown')
  await hand.stop('interact')
  await wait(200)
  check('they do not get what comes in between while they press', !(await count('crown')))
  await looksAt('take:lamp')
  await hand.does('choose')
  await hand.chooses(line('interact take:key Pick up cellar key'))
  await player.sees(() => hands.bag.some(t => t.id === 'key'))
  check('of two things in one place they take the one they mean', (await count('key')) === 1 && !(await count('lamp')))
  // The page looks ten times a second for what is within reach. Until then it still has the key there.
  await player.sees(() => peerrealms.play.interact.choice.current?.id === 'take:lamp')
  await hand.does('interact')
  await player.sees(() => hands.bag.some(t => t.id === 'lamp'))
  await looksAt('open:door')
  await hand.does('interact')
  const opened = await player.sees(() => realm.open)
  await looksAt('close:door')
  await hand.does('interact')
  check('with the key the door opens, and closes again', opened && (await player.sees(() => !realm.open)))
  await looksAt('take:crown')
  await hand.does('interact')
  await player.sees(() => hands.bag.some(t => t.id === 'crown'))

  // In the middle of a fight. They walk to the side, because the PeerGate through which they came is behind them.
  await player.respawns(Math.PI / 2)
  const calm = await shots()
  await hand.walksOn()
  await hand.start('fire')
  await wait(400)
  await hand.does('inventory')
  await player.sees(() => peerrealms.controls.intents.context === 'inventory')
  await player.stands()
  const before = await shots()
  const { place } = await player.look()
  await wait(500)
  const [fought, moved] = [before - calm, apart(place, (await player.look()).place)]
  check('behind the bag they stand still and fire nothing', fought > 3 && moved < 0.02 && (await shots()) === before, [
    fought,
    moved,
    (await shots()) - before,
  ])
  await hand.stop('fire')
  await hand.stopsWalking()
  const tab = name => hand.chooses(`#sheet .tabs button:text-is("${name}")`)
  const does = async (id, command) => {
    await hand.chooses(line(id))
    await hand.chooses(line(command))
    await wait(150)
  }
  await tab('Supplies')
  await does('apples', 'use')
  check('they eat one apple', (await count('apples')) === 5, await count('apples'))
  await does('apples', 'split')
  await hand.chooses('#dialog button[aria-label="One less"]')
  await picture(player, `bag-${hand.constructor.name}`)
  await hand.chooses('#dialog button.main')
  await wait(200)
  const piles = await page.evaluate(() => hands.bag.filter(t => t.name === 'apples').map(t => t.count))
  check('and make two piles of the others', String(piles) === '2,3', piles)
  await tab('Things')
  await does('crown', 'drop')
  await hand.chooses('#dialog button:text-is("Cancel")')
  await wait(150)
  check('something precious is not dropped by accident', (await count('crown')) === 1)
  await hand.chooses(line('drop'))
  await hand.chooses('#dialog button.main')
  await wait(200)
  const ground = await page.evaluate(() => realm.ground.filter(t => t.id === 'crown').length)
  check('but it is, once, when they say yes', !(await count('crown')) && ground === 1, ground)
  const closes = async () => {
    for (let i = 0; i < 3 && (await page.evaluate(() => peerrealms.controls.intents.context)) !== 'foot'; i++) {
      await hand.back()
      await wait(120)
    }
  }
  await does('lamp', 'equip')
  await closes()
  await hand.start('fire')
  await wait(300)
  await hand.stop('fire')
  await wait(100)
  check('a lamp in their hands is lit once by one press', await page.evaluate(() => hands.lit))
  await hand.does('inventory')
  await tab('Weapons')
  await does('pistol', 'equip')
  check('they take a weapon out of the bag', (await page.evaluate(() => hands.weapon?.id)) === 'pistol')
  await closes()
  check('and nothing was fired meanwhile', (await shots()) === before, [before, await shots()])
}
