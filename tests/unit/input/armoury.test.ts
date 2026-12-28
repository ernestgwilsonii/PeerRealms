// @vitest-environment happy-dom
/**
 * Weapons, a bag, a door and a chest, played with keys, a thumb and a gamepad. It is the armoury of the Practice Range,
 * without the range. The scenarios are those of the brief for the controls: T05, T06, T07 and T14.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { ActionId } from '../../../web/src/input/actions.ts'
import type { Ask } from '../../../web/src/input/mechanics.ts'
import { Armoury, type Player } from '../../../web/src/practice/armoury.ts'
import {
  controls,
  done,
  eachWithANewPage,
  finger,
  ground,
  hold,
  key,
  open,
  pad,
  plugIn,
  press,
  release,
  situation,
  step,
  thumb,
  walking,
} from './setup.ts'

eachWithANewPage()

let realm: Armoury
let ann: Player
let count: number
/** As the page does it: a new number for each request, and what the player saw. */
const ask = (who: Player, action: Ask['action'], what: Partial<Ask> = {}) =>
  who.ask({ request: ++count, revision: who.revision, action, ...what })
/** So many steps of the simulation, in which the trigger does what the player does. */
function steps(n: number) {
  for (let i = 0; i < n; i++) {
    step(ground)
    ann.step(controls.pull!)
  }
}
const shots = () => ann.shots.length

beforeEach(() => {
  open()
  count = 0
  realm = new Armoury()
  ann = realm.player()
  controls.mechanics = ann
  controls.arrange([...walking, 'main', 'second', 'third'])
})
const [fire, aim] = [() => controls.layout.places.main!, () => controls.layout.places.second!].map(place => () => ({
  x: place().x + place().w / 2,
  y: place().y + place().h / 2,
}))
/** A button on the screen, as the page draws it. */
function button(does: ActionId, where: () => { x: number; y: number }) {
  const b = document.createElement('button')
  b.dataset.do = does
  document.body.firstElementChild!.append(b)
  const at = (type: string, id: number, x = 0, y = 0) =>
    b.dispatchEvent(
      new PointerEvent(type, {
        pointerId: id,
        pointerType: 'touch',
        clientX: where().x + x,
        clientY: where().y + y,
        bubbles: true,
        cancelable: true,
      }),
    )
  return at
}

describe('T05: walking, aiming and firing with two thumbs', () => {
  it('fires for as long as the thumb is on Fire, and it aims while it slides', () => {
    ask(ann, 'equip', { slot: 2 })
    const on = button('fire', fire)
    thumb(0, 0.8)
    on('pointerdown', 2)
    const { yaw } = controls
    steps(3)
    on('pointermove', 2, 60, 0)
    steps(10)
    expect(shots()).toBe(3) // one at once, and then one every six steps
    expect(controls.yaw).toBeLessThan(yaw)
    expect(controls.told.z).toBeLessThan(-0.5)
    on('pointerup', 2, 60, 0)
    steps(20)
    expect(shots()).toBe(3)
  })

  it('never fires when a thumb that looks around comes across Fire', () => {
    ask(ann, 'equip', { slot: 2 })
    button('fire', fire)
    const { x, y } = fire()
    finger('pointerdown', 2, x - 100, y - 200)
    finger('pointermove', 2, x, y)
    steps(20)
    finger('pointerup', 2, x, y)
    steps(5)
    expect(shots()).toBe(0)
  })

  it.each<[string, () => void]>([
    ['the phone takes the finger away', () => finger('pointercancel', 2, 0, 0)],
    ['a call comes in', () => dispatchEvent(new Event('blur'))],
    ['the menu opens', () => Object.assign(situation, { menu: true })],
    ['the player leaves for another realm', () => Object.assign(situation, { travelling: true })],
  ])('stops firing when %s', (_, happens) => {
    ask(ann, 'equip', { slot: 2 })
    button('fire', fire)('pointerdown', 2)
    steps(1)
    expect(shots()).toBe(1)
    happens()
    steps(30)
    expect(shots()).toBe(1)
  })

  it('a bow that is drawn is let down, and not fired, when the finger gets lost', () => {
    ask(ann, 'equip', { id: 'bow' })
    const on = button('fire', fire)
    on('pointerdown', 2)
    steps(30)
    finger('pointercancel', 2, 0, 0)
    steps(5)
    expect(ann.shots).toEqual([])
    on('pointerdown', 3)
    steps(30)
    on('pointerup', 3)
    steps(1)
    expect(ann.shots).toEqual([{ weapon: 'bow', aimed: false, charged: 30 }])
  })
})

describe('T06: every way to fire', () => {
  it('a pistol fires once for each press, however long it is held', () => {
    press('KeyF')
    steps(60)
    expect(shots()).toBe(1)
    release('KeyF')
    steps(1)
    press('KeyF')
    steps(60)
    expect(shots()).toBe(2)
  })

  it('counts a press that is over before the next step', () => {
    press('KeyF')
    release('KeyF')
    steps(1)
    expect(shots()).toBe(1)
  })

  it('a rifle fires on and on, by key and by gamepad alike', () => {
    ask(ann, 'equip', { slot: 2 })
    press('KeyF')
    steps(61)
    release('KeyF')
    steps(10)
    const byKey = shots()
    expect(byKey).toBe(11)
    plugIn()
    hold(pad(0, 0, 7))
    steps(61)
    hold(pad())
    steps(10)
    expect(shots()).toBe(byKey * 2)
  })

  it('and once for each press after you have changed the way it fires', async () => {
    await ask(ann, 'equip', { slot: 2 })
    await ask(ann, 'mode', { mode: 'single' })
    press('KeyF')
    steps(60)
    expect(shots()).toBe(1)
  })

  it.each([
    ['another weapon', 'equip', { slot: 2 }],
    ['the next weapon', 'weapon', { count: 1 }],
  ] as const)('%s does not fire before the trigger is pulled again', async (_, action, what) => {
    press('KeyF')
    steps(20)
    await ask(ann, action, what)
    expect(ann.weapon!.name).toBe('Rifle')
    steps(60)
    expect(ann.shots.map(shot => shot.weapon)).toEqual(['pistol'])
    release('KeyF')
    press('KeyF')
    steps(1)
    expect(ann.shots.map(shot => shot.weapon)).toEqual(['pistol', 'rifle'])
  })

  it('a rifle that is switched to automatic while the trigger is held waits for a new press', async () => {
    await ask(ann, 'equip', { slot: 2 })
    await ask(ann, 'mode', { mode: 'single' })
    press('KeyF')
    steps(20)
    await ask(ann, 'mode', { mode: 'automatic' })
    steps(60)
    expect(shots()).toBe(1)
  })

  it('an empty weapon clicks and fires nothing. After loading it is full, and the rounds are gone from the bag', () => {
    for (let i = 0; i < 14; i++) {
      press('KeyF')
      steps(10)
      release('KeyF')
      steps(1)
    }
    expect([shots(), ann.clicks]).toEqual([12, 2])
    expect(ann.weapon).toMatchObject({ state: 'empty', ammo: 0, reserve: 60 })
    ask(ann, 'reload')
    press('KeyF')
    steps(30)
    expect(ann.weapon!.state).toBe('reloading')
    expect(shots()).toBe(12)
    steps(31)
    expect(ann.weapon).toMatchObject({ state: 'ready', ammo: 12, reserve: 48 })
    // The key has been down all the time, but that press was for the empty one.
    expect(shots()).toBe(12)
  })

  it('knows whether you aim, by key, by thumb and by gamepad', () => {
    press('KeyX', 'KeyF')
    steps(1)
    release('KeyX', 'KeyF')
    steps(20)
    press('KeyF')
    steps(1)
    release('KeyF')
    steps(20)
    // By touch it is a switch: a tap, and both thumbs are free again.
    const on = button('aim', aim)
    on('pointerdown', 2)
    on('pointerup', 2)
    steps(1)
    expect(controls.trigger.aims).toBe(true)
    press('KeyF')
    steps(1)
    expect(ann.shots.map(shot => shot.aimed)).toEqual([true, false, true])
  })

  it('F and X belong to the weapon here, and what most realms do with them is not asked for', () => {
    press('KeyR', 'BracketRight', 'KeyI', 'Digit2')
    step()
    expect(done).toEqual<ActionId[]>(['reload', 'nextWeapon', 'inventory', 'slot2'])
  })
})

describe('T07: exactly what you read happens, and once', () => {
  it('a door that is asked to open twice stays open', async () => {
    realm.locked = false
    const what = { request: 1, revision: 1, action: 'reach', id: 'open:door' } as const
    await ann.ask(what)
    await ann.ask(what)
    await ask(ann, 'reach', { id: 'open:door' })
    expect(realm.open).toBe(true)
    await ask(ann, 'reach', { id: 'close:door' })
    expect(realm.open).toBe(false)
  })

  it('says why it cannot be done', async () => {
    expect(await ask(ann, 'reach', { id: 'open:door' })).toEqual({ ok: false, why: 'Locked' })
    await ask(ann, 'reach', { id: 'take:key' })
    expect(await ask(ann, 'reach', { id: 'open:door' })).toMatchObject({ ok: true })
    ann.far.add('open:chest')
    expect(await ask(ann, 'reach', { id: 'open:chest' })).toEqual({ ok: false, why: 'Too far away' })
  })
})

describe('T14: two people want the same thing', () => {
  it('one of them gets it, and it is there only once', async () => {
    const bob = realm.player('Bob')
    const answers = await Promise.all([ann, bob].map(who => ask(who, 'reach', { id: 'take:crown' })))
    expect(answers.map(answer => answer.ok)).toEqual([true, false])
    expect(answers[1]).toEqual({ ok: false, why: 'Somebody else was faster' })
    const crowns = [ann, bob].flatMap(who => who.bag).filter(thing => thing.id === 'crown')
    expect(crowns).toHaveLength(1)
    expect(realm.ground.some(thing => thing.id === 'crown')).toBe(false)
  })

  it('a request that arrives twice puts one apple in the chest, and not two', async () => {
    const what = { request: 7, revision: ann.revision, action: 'put in', id: 'apples', count: 1 } as const
    await ann.ask(what)
    await ann.ask(what)
    expect(ann.bag.find(thing => thing.id === 'apples')!.count).toBe(5)
    expect(realm.chest.find(thing => thing.id === 'apples')!.count).toBe(1)
  })
})

it('keys that are held when the chat opens write there and do nothing else', () => {
  press('KeyF')
  steps(1)
  situation.typing = true
  controls.refresh() // the page does this when the line gets the focus
  key('keydown', 'KeyR')
  steps(20)
  situation.typing = false
  steps(20)
  expect(shots()).toBe(1)
  expect(done).toEqual([])
})
