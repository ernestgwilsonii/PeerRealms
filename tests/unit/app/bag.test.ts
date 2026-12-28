// @vitest-environment happy-dom
/**
 * The bag, with the armoury of these tests as the realm: it answers as a host would, late if it has to. The windows,
 * the controls and the requests are the real ones, put together as in play.ts. The last test is T09 of the brief.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Bag } from '../../../web/src/app/bag.ts'
import { $ } from '../../../web/src/app/dom.ts'
import { Interact } from '../../../web/src/app/interact.ts'
import { Sheet } from '../../../web/src/app/sheet.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import { Armoury, type Player } from '../../../web/src/practice/armoury.ts'
import { ground, press, release } from '../input/setup.ts'
import { controlsOfPage, openPage, walking } from './setup.ts'

let controls: Controls
let sheet: Sheet
let interact: Interact
let bag: Bag
let realm: Armoury
let ann: Player
/** What the player was told. */
let told: string[]

/** Ann has picked up the crown, and stands before the open chest. */
beforeEach(async () => {
  vi.useFakeTimers()
  openPage()
  controls = controlsOfPage()
  sheet = new Sheet(controls)
  interact = new Interact({} as Travel, controls)
  bag = new Bag(controls, sheet, interact)
  interact.onChange = () => sheet.refresh()
  interact.tell = text => void told.push(text)
  controls.situation = () => ({ ...walking, list: sheet.open, menu: question().open })
  controls.refresh()
  realm = new Armoury()
  ann = realm.player()
  controls.mechanics = ann
  told = []
  for (const id of ['take:crown', 'open:chest']) await interact.ask('reach', { id })
  for (const before of [told, ann.asked]) before.length = 0
})
afterEach(() => void vi.useRealTimers())

const question = () => $<HTMLDialogElement>('dialog')
const amount = () => question().querySelector('input')!
/** The window on top. Nothing else can be pressed. */
const top = () => (question().open ? question() : $('sheet'))
const title = () => top().querySelector('h2')!.textContent!.replace(/\s+/g, ' ')
const lines = () => [...$('sheet').querySelectorAll('.lines button')]
const words = () => lines().map(b => [...b.children].map(piece => piece.textContent))
const marked = () => lines().find(b => b.getAttribute('aria-pressed') === 'true')?.firstChild?.textContent
const groups = () => [...$('sheet').querySelectorAll('.tabs button')].map(b => b.textContent)
const empty = () => $('sheet').querySelector('.fine')!.textContent
/** What the realm was asked for, without the number and the revision. */
const asked = () => ann.asked.map(({ request, revision, ...what }) => JSON.parse(JSON.stringify(what)))
/** The answers that are on their way arrive. */
const soon = () => vi.advanceTimersByTimeAsync(0)
/** Presses the buttons that say this, one after the other, and waits after each for what comes of it. */
async function tap(...texts: string[]) {
  for (const text of texts) {
    const all = [...top().querySelectorAll('button')]
    all.find(b => text === (b.querySelector('span') ?? b).textContent)!.click()
    await soon()
  }
}
/** Finds this in the bag, chooses it, and then whatever else there is to press. */
async function go(thing: string, ...then: string[]) {
  if (!sheet.open) bag.show()
  for (const _ of groups()) if (!words().some(([name]) => name === thing)) sheet.turn(1)
  await tap(thing, ...then)
}

describe('what you carry', () => {
  it('is in groups, with how many there are, what is in your hands and which quick slot it has', () => {
    bag.show()
    expect([title(), groups()]).toEqual(['What you carry', ['Weapons', 'Supplies', 'Things', 'Chest']])
    expect(words()).toEqual([
      ['Pistol', 'Quick slot 1 · In your hands'],
      ['Rifle', 'Quick slot 2'],
      ['Bow', 'Quick slot 3'],
    ])
    expect(marked()).toBe('Pistol')
    sheet.turn(1)
    expect(words()).toEqual([['rounds × 60'], ['apples × 6']])
    sheet.turn(1)
    expect(words()).toEqual([['old crown', 'There is only one']])
  })

  it('is nothing in a new game, and in a realm without such things', () => {
    for (const mechanics of [undefined, Object.assign(new Armoury().player(), { bag: [] })]) {
      Object.assign(controls, { mechanics })
      bag.show()
      expect([words(), empty()]).toEqual([[], 'You carry nothing.'])
      bag.slots()
      expect([words(), empty()]).toEqual([[], 'No quick slot has anything in it yet.'])
    }
  })

  it.each([
    ['Pistol', ['Put away', 'Give it a quick slot', 'Look at', 'Put in', 'Drop']],
    ['Rifle', ['Take in your hands', 'Give it a quick slot', 'Look at', 'Put in', 'Drop']],
    ['apples × 6', ['Use', 'Look at', 'Split', 'Put in', 'Drop']],
    ['gems × 5', ['Take out', 'Look at']],
  ])('comes with everything that can be done with it: %s', async (thing, commands) => {
    await go(thing)
    expect([title(), words().flat()]).toEqual([thing, commands])
  })

  it('may be gone while you look at it, and then the list says so', async () => {
    await go('Bow')
    ann.bag = ann.bag.filter(({ id }) => id !== 'bow')
    sheet.refresh()
    expect([words(), empty()]).toEqual([[], 'That is not there any more.'])
  })
})

describe('a command', () => {
  it.each([
    ['Rifle', 'Take in your hands', { action: 'equip', id: 'rifle' }, []],
    ['Pistol', 'Put away', { action: 'unequip', id: 'pistol' }, []],
    ['apples × 6', 'Use', { action: 'use', id: 'apples' }, []],
    ['Bow', 'Drop', { action: 'drop', id: 'bow' }, []],
    ['old crown', 'Look at', { action: 'inspect', id: 'crown' }, ['old crown: There is only one']],
  ])('is one request for one tap, and leads back to what you carry: %s, %s', async (thing, command, what, says) => {
    await go(thing, command)
    expect([asked(), told]).toEqual([[what], says])
    expect([question().open, title()]).toEqual([false, 'What you carry'])
  })

  it('waits for its answer, and until then there is no other one', async () => {
    ann.slow = true
    await go('Rifle', 'Take in your hands')
    expect(words().map(([, why]) => why)).toEqual(Array(5).fill('One moment'))
    await tap('Drop', 'Look at')
    expect(asked()).toEqual([{ action: 'equip', id: 'rifle' }])
    ann.answer()
    await soon()
    expect([title(), marked()]).toEqual(['What you carry', 'Rifle'])
  })

  it.each([
    ['looking at another thing', ['Back', 'Bow'], 'Bow'],
    ['looking at the same thing again', ['Back', 'Rifle'], 'Rifle'],
    ['back in the game', ['Back', 'Close'], undefined],
  ])('leaves you where you are when its answer comes late: %s', async (_, ways, where) => {
    ann.slow = true
    await go('Rifle', 'Take in your hands', ...ways)
    ann.answer()
    await soon()
    expect(sheet.open ? title() : undefined).toBe(where)
  })

  it('says why when somebody else was faster, and shows what is there now', async () => {
    await go('gems × 5')
    await realm.player('Bob').ask({ request: 1, revision: 1, action: 'take out', id: 'gems', count: 5 })
    await tap('Take out', 'Take out')
    expect([told, groups()]).toEqual([['Somebody else was faster'], ['Weapons', 'Supplies', 'Things']])
  })
})

describe('what you part with', () => {
  it.each([
    ['apples × 6', 'Split', 5],
    ['apples × 6', 'Drop', 6],
    ['apples × 6', 'Put in', 6],
    ['gems × 5', 'Take out', 5],
  ])('is as much of a pile as you say: %s, %s, at most %i', async (thing, command, most) => {
    const { id } = ann.items.find(({ name }) => thing.startsWith(name))!
    await go(thing, command)
    expect([title(), amount().max]).toEqual([`${command}: how many of ${thing.split(' ')[0]}?`, String(most)])
    amount().value = '2'
    await tap(command)
    expect(asked()).toEqual([{ action: command.toLowerCase(), id, count: 2 }])
  })

  it.each(['apples × 6', 'old crown'])(
    'stays when you think better of it, with a button or with Esc: %s',
    async thing => {
      await go(thing, 'Drop', 'Cancel', 'Drop')
      question().close()
      await soon()
      expect([asked(), title()]).toEqual([[], thing])
    },
  )

  it('is asked about twice when it is a valuable pile: how many, and whether you are sure', async () => {
    ann.bag.push({ id: 'coins', name: '<i>coins</i>', group: 'Things', count: 9, valuable: true })
    await go('<i>coins</i> × 9', 'Drop')
    amount().value = '3'
    await tap('Drop')
    expect([title(), question().querySelector('i')]).toEqual(['Drop 3 <i>coins</i>?', null])
    await tap('Drop')
    expect(asked()).toEqual([{ action: 'drop', id: 'coins', count: 3 }])
  })

  it('is what you saw when you chose, so the realm can say that something has changed since', async () => {
    const { revision } = ann
    await go('old crown', 'Drop')
    // The weapon is loaded now, for example.
    ann.revision++
    await tap('Drop')
    expect([ann.asked[0].revision, told]).toEqual([revision, ['That has changed. Look again']])
  })

  it('is nothing in another realm, when you arrive there before you answer', async () => {
    await go('old crown', 'Drop')
    const there = new Armoury().player()
    controls.mechanics = there
    // As play.ts does it then.
    interact.clear()
    sheet.close()
    if (question().open) await tap('Drop')
    expect([...ann.asked, ...there.asked]).toEqual([])
  })
})

describe('a quick slot', () => {
  it('says what is in it, and takes what you give it', async () => {
    await go('Bow', 'Give it a quick slot')
    const free = [4, 5, 6, 7, 8, 9, 10].map(n => [`Quick slot ${n}`, 'Empty'])
    const taken = ['Pistol', 'Rifle', 'Bow'].map((name, i) => [`Quick slot ${i + 1}`, `Now: ${name}`])
    expect(title()).toBe('Bow: which slot?')
    expect(words()).toEqual([...taken, ...free])
    await tap('Quick slot 10')
    expect(asked()).toEqual([{ action: 'assign', id: 'bow', slot: 10 }])
    expect([title(), words()[2]]).toEqual(['What you carry', ['Bow', 'Quick slot 10']])
  })

  it('is marked when it has the thing already', async () => {
    await go('Rifle', 'Give it a quick slot')
    expect(marked()).toBe('Quick slot 2')
  })

  it('puts its thing in your hands with one tap. They are in the order of their numbers', async () => {
    // Not the order in which they are carried.
    await interact.ask('assign', { id: 'pistol', slot: 10 })
    await interact.ask('assign', { id: 'bow', slot: 3 })
    bag.slots()
    expect([words().flat(), marked()]).toEqual([['2. Rifle', '3. Bow', '10. Pistol'], '10. Pistol'])
    await tap('3. Bow')
    expect([asked().at(-1), sheet.open]).toEqual([{ action: 'equip', id: 'bow', slot: 3 }, false])
  })

  it('comes with the ways in which your weapon fires, when there is more than one', async () => {
    bag.slots()
    expect(groups()).toEqual(['Quick slots'])
    await tap('2. Rifle')
    bag.slots()
    sheet.turn(1)
    expect([groups()[1], ...words().flat(), marked()]).toEqual(['Rifle', 'automatic', 'single', 'automatic'])
    await tap('single')
    expect([ann.weapon!.mode, told, sheet.open]).toEqual(['single', ['Rifle: single'], false])
  })

  it('is not needed for that: the ways to fire have a list of their own', async () => {
    bag.modes()
    expect([title(), ...words().flat(), marked()]).toEqual(['How should it fire?', 'single', 'single'])
    sheet.close()
    await interact.ask('equip', { id: 'rifle' })
    bag.modes()
    expect([words().flat(), marked()]).toEqual([['automatic', 'single'], 'automatic'])
    await tap('single')
    expect([ann.weapon!.mode, told, sheet.open]).toEqual(['single', ['Rifle: single'], false])
    ann.slow = true
    bag.modes()
    await tap('automatic')
    bag.modes()
    expect(words().map(([, why]) => why)).toEqual(['One moment', 'One moment'])
    sheet.close()
    ann.answer()
    await soon()
    ann.slow = false
    await interact.ask('unequip', { id: 'rifle' })
    bag.modes()
    expect([lines().length, empty()]).toEqual([0, 'You have no weapon in your hands.'])
  })

  it('takes something in your hands that is no weapon, and the trigger uses it once for each press', async () => {
    ann.bag.push({ id: 'lamp', name: 'oil lamp', group: 'Things', count: 1 })
    await interact.ask('assign', { id: 'lamp', slot: 3 })
    bag.slots()
    await tap('3. oil lamp')
    expect([ann.tool, ann.weapon]).toEqual([{ id: 'lamp', name: 'oil lamp', does: 'Use' }, undefined])
    const seen = [true, true, false, true].map(holds => {
      if (holds && !controls.pull?.down) press('KeyF')
      else if (!holds) release('KeyF')
      controls.read(ground)
      ann.step(controls.pull!)
      return ann.lit
    })
    expect([seen, ann.shots]).toEqual([[true, true, true, false], []])
  })

  it('says that it has to wait while an answer is on its way, and no choice is lost', async () => {
    ann.slow = true
    bag.slots()
    await tap('2. Rifle')
    bag.slots()
    await tap('1. Pistol')
    expect([sheet.open, words().map(([, why]) => why)]).toEqual([true, Array(3).fill('One moment')])
  })
})

describe('T09: the bag, opened while you walk and fire', () => {
  const byDesk = () => {
    // The browser gives the mouse to the game when it asks for it, and takes it back.
    $('play').requestPointerLock = async () => void Object.assign(controls.mouse, { state: 'locked' })
    document.exitPointerLock = () => void Object.assign(controls.mouse, { state: 'free' })
    controls.play()
    press('KeyW')
    $('play').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  }
  const byThumbs = () => {
    const [game, fire] = [$('play'), document.createElement('button')]
    fire.dataset.do = 'fire'
    game.append(fire)
    Object.defineProperties(game, { clientWidth: { value: 390 }, clientHeight: { value: 844 } })
    controls.viewport.settle()
    const { x, y } = controls.layout.rest
    const finger = (type: string, pointerId: number, on: Element, clientY = y) =>
      on.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId, clientX: x, clientY, bubbles: true }))
    finger('pointerdown', 1, game)
    finger('pointermove', 1, game, y - 300)
    finger('pointerdown', 2, fire)
  }

  it.each([
    ['a keyboard and a mouse', byDesk, 'locked'],
    ['two thumbs', byThumbs, 'free'],
  ] as const)('stops both, and nothing is used up or lost by accident: %s', async (_, hold, mouse) => {
    /** How far you walk in the next steps, how often you fire, and who has the mouse. */
    const goes = () => {
      const { length } = ann.shots
      let way = 0
      for (let i = 0; i < 12; i++) {
        way -= controls.read(ground).z
        ann.step(controls.pull!)
      }
      return [way, ann.shots.length - length, controls.mouse.state]
    }
    const has = (name: string) => ann.bag.filter(thing => thing.name === name).map(({ count }) => count)
    // It fires for as long as you want it to.
    await interact.ask('equip', { id: 'rifle' })
    hold()
    expect(goes()).toEqual([12, 2, mouse])
    bag.show()
    for (const [thing, ...then] of [
      ['Pistol', 'Take in your hands'],
      ['apples × 6', 'Use'],
      ['apples × 5', 'Split', 'Split'],
      // Nothing else is worth a question.
      ['old crown', 'Drop', 'Cancel'],
    ]) {
      await go(thing, ...then)
      expect(goes()).toEqual([0, 0, 'free'])
    }
    expect([title(), ann.weapon!.id, has('apples'), has('old crown')]).toEqual(['old crown', 'pistol', [1, 4], [1]])
    await tap('Drop')
    expect(title()).toBe('Drop old crown?')
    await tap('Drop', 'Close')
    expect([has('apples'), has('old crown'), asked().length]).toEqual([[1, 4], [], 5])
    // They still hold everything, but it has to be pressed again.
    expect([sheet.open, ...goes()]).toEqual([false, 0, 0, mouse])
  })
})
