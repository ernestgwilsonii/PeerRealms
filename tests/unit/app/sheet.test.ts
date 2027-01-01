// @vitest-environment happy-dom
/**
 * Lists over the game: one tap chooses, and nobody loses their place, whatever changes meanwhile. happy-dom knows
 * windows, but no layout, and it does nothing by itself with a finger, a key or the focus. What a browser does is
 * played here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { $ } from '../../../web/src/app/dom.ts'
import { pressFocused } from '../../../web/src/app/focus.ts'
import { REST, tooEarly } from '../../../web/src/app/pages.ts'
import { type Line, Sheet } from '../../../web/src/app/sheet.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import { ground, press } from '../input/setup.ts'
import { controlsOfPage, openPage, walking } from './setup.ts'

let controls: Controls
let sheet: Sheet
/** What was done, in order. */
let done: string[]

beforeEach(() => {
  openPage()
  controls = controlsOfPage()
  sheet = new Sheet(controls)
  controls.situation = () => ({ ...walking, list: sheet.open })
  controls.refresh()
  done = []
})

const window = () => $<HTMLDialogElement>('sheet')
const one = (what: string) => window().querySelector<HTMLElement>(what)!
const all = (what: string) => [...window().querySelectorAll<HTMLElement>(what)]
const find = (text: string) => all('button').find(b => b.textContent === text)!
const title = () => one('h2').textContent
/** What can be read on each line. */
const words = () =>
  all('.lines button').map(b => [...b.children].filter(e => !e.hasAttribute('hidden')).map(e => e.textContent))
/** The line with the focus. */
const at = () => all('.lines button').find(b => b === document.activeElement)?.textContent

const line = (id: string, more: Partial<Line> = {}): Line => ({ id, text: id, act: () => void done.push(id), ...more })
/** Opens a list with one group. It is asked for its lines whenever it is drawn. */
const open = (title: string, lines: () => Line[]) =>
  sheet.show(() => ({ title, tabs: [{ name: title, lines: lines() }] }))
/** Opens one with these groups, and what is in each. */
const openGroups = (groups: () => Record<string, string>) =>
  sheet.show(() => ({
    title: 'Things',
    tabs: Object.entries(groups()).map(([name, ids]) => ({ name, lines: ids.split(' ').map(id => line(id)) })),
  }))

/** A press that ends on the same thing or on another. The click goes to whatever holds both, as in a browser. */
function tap(from: Element, to = from) {
  let both = from
  while (!both.contains(to)) both = both.parentElement!
  const parts = { pointerdown: from, mousedown: from, pointerup: to, mouseup: to, click: both }
  for (const [type, on] of Object.entries(parts)) on.dispatchEvent(new PointerEvent(type, { bubbles: true, detail: 1 }))
}
/** Browsers press the button with the focus for every Enter that they hear of, also while the key is held. */
function enter(repeat: boolean) {
  const on = document.activeElement as HTMLElement
  if (on.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', repeat, bubbles: true, cancelable: true })))
    on.click()
}
/** Unless the page says no, a browser closes a window with Esc, and Android with its Back. */
const esc = () => void (window().dispatchEvent(new Event('cancel', { cancelable: true })) && window().close())

describe('a list', () => {
  it('shows what there is to choose, the key for it, and what is in use', () => {
    const free = line('Back seat', { on: false, about: 'Free' })
    open('Seats', () => [line('Driver', { on: true, key: 'E' }), free, line('Roof')])
    expect([title(), words()]).toEqual(['Seats', [['Driver', 'E'], ['Back seat', 'Free'], ['Roof']]])
    expect(all('.lines button').map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', null])
    expect([one('.tabs').hidden, one('.fine').hidden]).toEqual([true, true])
  })

  it('says so when there is nothing in it', () => {
    let empty: string | undefined
    sheet.show(() => ({ title: 'Things', tabs: [], empty }))
    sheet.turn(1)
    expect([one('.fine').hidden, one('.fine').textContent]).toEqual([false, 'Nothing here'])
    expect(window().contains(document.activeElement)).toBe(true)
    empty = 'You carry nothing.'
    sheet.refresh()
    expect(one('.fine').textContent).toBe('You carry nothing.')
  })

  it('shows what strangers have written as words, however long', () => {
    const evil = `<img src=x onerror=alert(1)>${'x'.repeat(500)}`
    const tabs = [{ name: evil, lines: [line('a', { text: evil, about: evil, key: evil })] }]
    sheet.show(() => ({ title: evil, tabs, empty: evil }))
    sheet.say(evil)
    expect(one('img')).toBeNull()
    const read = ['h2', '.note', '.fine', '.tabs button', '.lines span', '.lines kbd', '.lines small']
    expect(read.map(what => one(what).textContent)).toEqual(read.map(() => evil))
  })

  it('has a name for those who only hear it: its title', () => {
    open('What you carry', () => [])
    const by = window().getAttribute('aria-labelledby')
    expect(by ? $(by).textContent : window().getAttribute('aria-label')).toBe('What you carry')
  })

  it('closes before it does what you chose, which may open another window', () => {
    open('Actions', () => [line('Wave', { act: () => done.push(`open: ${sheet.open}`) })])
    tap(find('Wave'))
    expect(done).toEqual(['open: false'])
  })

  it('takes a press from a screen reader as well, which may send no more than a click', () => {
    open('Actions', () => [line('Wave')])
    find('Wave').dispatchEvent(new PointerEvent('click', { bubbles: true, detail: 1 }))
    expect(done).toEqual(['Wave'])
  })

  it('shows at once what a line has changed that leaves it open', () => {
    let on = false
    const act = () => {
      on = !on
    }
    open('Lamp', () => [line('Light', { on, stays: true, act })])
    tap(find('Light'))
    expect([sheet.open, find('Light').getAttribute('aria-pressed')]).toEqual([true, 'true'])
  })

  it.each([true, false])('says why something cannot be done, and then does nothing (stays: %s)', stays => {
    open('Here', () => [line('Open door', { about: 'Cellar', off: 'Locked', stays })])
    expect(words()).toEqual([['Open door', 'Locked']])
    // Those who only hear it have to get there to hear why.
    const [door] = all('.lines button')
    expect([document.activeElement === door, door.getAttribute('aria-disabled')]).toEqual([true, 'true'])
    tap(door)
    expect([done, sheet.open]).toEqual([[], true])
  })

  it('says what came of it until another list opens', () => {
    open('Things', () => [])
    sheet.say('Your bag is full')
    expect([one('.note').textContent, one('.note').role]).toEqual(['Your bag is full', 'status'])
    open('Seats', () => [])
    expect(one('.note').textContent).toBe('')
  })

  it.each([
    ['keys', true],
    ['pad', true],
    ['touch', false],
  ] as const)('begins at what is in use. A thumb gets no ring round it, but sees it: %s', (device, ring) => {
    controls.using = { device, brand: 'other' }
    const shown = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
    open('Weapons', () => [line('Pistol'), line('Rifle', { on: true })])
    expect(at()).toBe(ring ? 'Rifle' : undefined)
    if (!ring) expect(shown.mock.contexts).toEqual([find('Rifle')])
    shown.mockRestore()
  })

  it('holds the player still, who has to press again what they still hold afterwards', () => {
    press('KeyW')
    expect(controls.read(ground).z).toBe(-1)
    open('Actions', () => [line('Wave')])
    expect([controls.enabled, controls.read(ground).z]).toEqual([false, 0])
    tap(find('Wave'))
    expect([controls.enabled, controls.read(ground).z]).toEqual([true, 0])
  })
})

describe('the way back', () => {
  beforeEach(() => {
    const thing = (id: string) => line(id, { stays: true, act: () => open(id, () => [line('Use')]) })
    open('Bag', () => ['apple', 'bow', 'coat'].map(thing))
    find('bow').focus()
    tap(find('bow'))
    expect(title()).toBe('bow')
  })

  it.each<[string, () => void]>([
    ['its button', () => tap(find('Back') ?? find('Close'))],
    ['Esc', esc],
    ['a gamepad', () => sheet.back()],
  ])('leads to the list before with %s, and then to the game', (_, back) => {
    back()
    expect([sheet.open, title(), words()]).toEqual([true, 'Bag', [['apple'], ['bow'], ['coat']]])
    back()
    expect([sheet.open, controls.enabled]).toEqual([false, true])
  })

  it.each(['keys', 'touch'] as const)('leads to the line that you came from: %s', device => {
    controls.using = { device, brand: 'other' }
    const shown = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
    sheet.back()
    // What gets the focus comes in sight by itself. A thumb has no focus, but it should not have to scroll again.
    expect(device === 'keys' ? document.activeElement : shown.mock.contexts.at(-1)).toBe(find('bow'))
    shown.mockRestore()
  })

  it('leads to the game at once with a tap beside the list, and no list is left', () => {
    for (const inside of ['h2', 'header', '.lines', '.note']) tap(one(inside))
    expect(title()).toBe('bow')
    tap(window())
    expect([sheet.open, sheet.top, controls.enabled]).toEqual([false, undefined, true])
  })

  it('is not taken when a press slides off a line, because somebody thinks better of it', () => {
    tap(find('Use'), window())
    expect([done, sheet.open]).toEqual([[], true])
  })

  it('is not taken when a gamepad chooses where there is nothing to choose', () => {
    open('Chest', () => [])
    pressFocused()
    expect(sheet.open).toBe(true)
  })

  it('leads nowhere from a list that you have left already', () => {
    const { top } = sheet
    sheet.back()
    sheet.back(top)
    expect([title(), sheet.open]).toEqual(['Bag', true])
  })

  it('is not needed when the browser closes the window without asking, as with a second Esc', () => {
    window().close()
    expect([sheet.top, controls.enabled]).toEqual([undefined, true])
    for (const late of [() => sheet.refresh(), () => sheet.turn(1), () => sheet.back()]) late()
    expect(sheet.open).toBe(false)
  })
})

describe('a list after another one', () => {
  it('keeps its lines when the browser says only now that the first was closed', () => {
    window().close = () => window().removeAttribute('open')
    let seats = ['Driver', 'Back seat']
    open('Actions', () => [line('Seats', { act: () => open('Seats', () => seats.map(id => line(id))) })])
    tap(find('Seats'))
    window().dispatchEvent(new Event('close'))
    seats = ['Driver']
    sheet.refresh()
    expect([title(), words()]).toEqual(['Seats', [['Driver']]])
    // The first one is closed, so there is no way back to it.
    sheet.back()
    expect(sheet.open).toBe(false)
  })

  it('has buttons of its own: a finger that is still on the first one presses nothing in it', () => {
    open('Bag', () => [line('Drop')])
    const drop = find('Drop')
    open('Chest', () => [line('Drop')])
    expect([find('Drop') === drop, drop.isConnected]).toEqual([false, false])
  })

  it('gets nothing from an Enter that was pressed in the first, and is held too long', () => {
    const use = line('Use', { stays: true })
    open('Bag', () => [line('apples', { stays: true, act: () => open('apples', () => [use]) })])
    for (const repeat of [false, true, true]) enter(repeat)
    expect([title(), done]).toEqual(['apples', []])
  })

  it('is no longer than the first, and does nothing twice, after twenty more', () => {
    const sizes = Array.from({ length: 20 }, () => {
      sheet.close()
      open('Bag', () => [line('Use')])
      return all('*').length
    })
    tap(find('Use'))
    expect([new Set(sizes).size, done]).toEqual([1, ['Use']])
  })
})

describe('a list in which something changes', () => {
  it('keeps the button under a finger, and each piece of it', () => {
    const doors: Partial<Line>[] = [
      { text: 'Open door', about: 'Cellar, 1.5 m away', key: 'E' },
      { text: 'Close door', about: 'Cellar, 1.4 m away', key: 'F' },
      { text: 'Close door', off: 'Too far away' },
      { text: 'Open door', about: 'Cellar, 1.5 m away', key: 'E' },
    ]
    open('Here', () => [line('door', doors[0])])
    const [button] = all('.lines button')
    const pieces = [...button.children]
    while (doors.length > 1) {
      doors.shift()
      sheet.refresh()
      const [{ text, key, off, about }] = doors
      expect(words()).toEqual([[text, key, off ?? about].filter(Boolean)])
      const [now] = all('.lines button')
      expect([now === button, ...pieces.map((piece, i) => piece === now.children[i])]).toEqual([true, true, true, true])
    }
  })

  it('has everything in its order, also what comes later between two others', () => {
    let ids = ['one', 'four']
    open('Here', () => ids.map(id => line(id)))
    const order = [['one', 'two', 'four'], ['zero', 'one', 'two', 'three', 'four'], ['two', 'one'], ['three']]
    for (const now of order) {
      ids = now
      sheet.refresh()
      expect(words().flat()).toEqual(now)
    }
  })

  it('leaves the other lines alone when one comes between them: browsers forget a press on what is moved', () => {
    let ids = ['one', 'three', 'four']
    open('Here', () => ids.map(id => line(id)))
    const put = vi.spyOn(one('.lines'), 'insertBefore')
    ids = ['one', 'two', 'three', 'four']
    sheet.refresh()
    expect(put.mock.calls.map(([button]) => button)).toEqual([find('two')])
  })

  it('does nothing when something else has come under your finger since you put it there', () => {
    let door = 'Open door'
    open('Here', () => [line(door)])
    find('Open door').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))
    // Somebody else was faster. A phone sends the click to whatever is there when you lift the finger.
    door = 'Close door'
    sheet.refresh()
    find('Close door').dispatchEvent(new PointerEvent('click', { bubbles: true, detail: 1 }))
    expect([done, sheet.open]).toEqual([[], true])
  })

  it.each([
    ['stays at your line when others come before it', 'b', 'xabc', 'b'],
    ['stays at your line when that moves up', 'c', 'cab', 'c'],
    ['goes on to the next line when yours has gone', 'b', 'ac', 'c'],
    ['goes to the line before when yours was the last', 'c', 'ab', 'b'],
  ])('%s', (_, yours, after, now) => {
    let ids = 'abc'
    open('Here', () => [...ids].map(id => line(id)))
    find(yours).focus()
    ids = after
    sheet.refresh()
    expect([words().join(''), at()]).toEqual([after, now])
  })

  it('keeps the focus when its last line has gone', () => {
    let ids = ['a']
    open('Here', () => ids.map(id => line(id)))
    ids = []
    sheet.refresh()
    expect(window().contains(document.activeElement)).toBe(true)
  })
})

describe('a list in groups', () => {
  it('goes through them in a circle, both ways, or to the one that is tapped', () => {
    openGroups(() => ({ Weapons: 'bow', Supplies: 'apple rounds', Chest: 'gem' }))
    expect(one('.tabs').hidden).toBe(false)
    const ways: [way: () => void, group: string, first: string][] = [
      [() => sheet.turn(1), 'Supplies', 'apple'],
      [() => sheet.turn(1), 'Chest', 'gem'],
      [() => sheet.turn(1), 'Weapons', 'bow'],
      [() => sheet.turn(-1), 'Chest', 'gem'],
      [() => tap(find('Supplies')), 'Supplies', 'apple'],
    ]
    for (const [way, group, first] of ways) {
      one('.lines').scrollTop = 99
      way()
      expect([one('.tabs [aria-pressed=true]').textContent, at(), one('.lines').scrollTop]).toEqual([group, first, 0])
    }
  })

  it('leaves you where you are when there is no other group', () => {
    open('Here', () => ['a', 'b', 'c'].map(id => line(id)))
    find('b').focus()
    sheet.turn(1)
    expect(at()).toBe('b')
  })

  it('shows the first group when yours has gone', () => {
    let other = 'Chest'
    openGroups(() => ({ Weapons: 'bow', [other]: 'gem' }))
    sheet.turn(1)
    other = 'Supplies'
    sheet.refresh()
    expect(words()).toEqual([['bow']])
  })

  it('keeps the button of a group under a finger when another group comes', () => {
    let names = ['Weapons', 'Supplies']
    openGroups(() => Object.fromEntries(names.map(name => [name, 'thing'])))
    const yours = find('Supplies')
    yours.focus()
    names = ['Weapons', 'Chest', 'Supplies']
    sheet.refresh()
    expect([find('Supplies') === yours, document.activeElement === yours]).toEqual([true, true])
  })

  it.each([
    ['no name', [''], ['', 'Things']],
    ['a comma', ['a,b'], ['a', 'b']],
  ])('takes whatever a realm calls them: %s', (_, before, after) => {
    let names = before
    openGroups(() => Object.fromEntries(names.map(name => [name, 'thing'])))
    names = after
    sheet.refresh()
    expect(all('.tabs button').map(b => b.textContent)).toEqual(after)
  })
})

describe('a list for one thumb', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') }))
    document.body.classList.add('one-hand')
    controls.using = { device: 'touch', brand: 'other' }
  })
  afterEach(() => {
    document.body.classList.remove('one-hand')
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  const later = (ms = REST) => vi.advanceTimersByTime(ms)
  /** The lines have room for so much, and are so high together. */
  function lay(clientHeight: number, scrollHeight: number) {
    for (const [name, value] of Object.entries({ clientHeight, scrollHeight }))
      Object.defineProperty(one('.lines'), name, { configurable: true, value })
  }

  it('has a button that goes on by one page, so nothing has to be dragged', async () => {
    let ids = ['a', 'b', 'c']
    open('Actions', () => ids.map(id => line(id)))
    lay(260, 260)
    ids = ['a', 'b', 'c', 'd']
    sheet.refresh()
    await later()
    expect(find('More').hidden).toBe(true)
    lay(260, 400)
    ids = ['a', 'b', 'c', 'd', 'e']
    sheet.refresh()
    await vi.waitFor(() => expect(find('More').hidden).toBe(false))
    tap(find('More'))
    expect(one('.lines').scrollTop).toBeGreaterThan(200)
    // What closes it is the first button of all, for whoever goes through it with keys or only hears it.
    expect([all('button')[0], one('header button')].map(b => b.textContent)).toEqual(['Close', 'Close'])
  })

  it.each<[string, () => void]>([
    ['the list has opened', () => open('Seats', () => [line('Roof', { stays: true })])],
    ['you have come back to it', () => sheet.back()],
    ['another group was chosen', () => sheet.turn(1)],
    ['"More" was pressed', () => find('More').click()],
  ])('does nothing for a second tap by accident, right after %s', (_, comes) => {
    openGroups(() => ({ Weapons: 'bow', Supplies: 'apple' }))
    open('Bag', () => [line('Roof', { stays: true })])
    if (_ === 'another group was chosen') sheet.back()
    comes()
    const before = [title(), words(), one('.tabs [aria-pressed=true]')?.textContent]
    for (const ms of [0, REST / 2, REST / 2 - 1]) {
      later(ms)
      for (const on of [...all('.lines button'), find('More'), one('header button'), window()]) tap(on)
      expect([title(), words(), one('.tabs [aria-pressed=true]')?.textContent, sheet.open]).toEqual([...before, true])
    }
    expect(done).toEqual([])
    later(1)
    tap(all('.lines button')[0])
    expect(done).toHaveLength(1)
  })

  it.each<[string, () => void]>([
    ['a line was chosen', () => tap(find('Wave'))],
    ['Close was pressed', () => tap(find('Close'))],
    ['the page beside it was pressed', () => tap(window())],
    ['the page has closed it', () => sheet.close()],
    ['the browser has closed it', () => (window() as HTMLDialogElement).close()],
  ])('leaves a moment in which the buttons of the game do nothing either, once %s', (_, closes) => {
    open('Actions', () => [line('Wave')])
    later()
    expect(tooEarly()).toBe(false)
    closes()
    expect([sheet.open, tooEarly()]).toEqual([false, true])
    later(REST - 1)
    expect(tooEarly()).toBe(true)
    later(1)
    expect(tooEarly()).toBe(false)
    // What was closed already does not begin again.
    sheet.close()
    expect(tooEarly()).toBe(false)
  })

  it('does nothing for the tap that has opened it, which a phone may send to whatever is there by then', () => {
    open('Actions', () => [line('Wave')])
    find('Wave').dispatchEvent(new PointerEvent('click', { bubbles: true, detail: 1 }))
    expect([done, sheet.open]).toEqual([[], true])
  })

  it('is as fast as ever for keys and gamepads', () => {
    controls.using = { device: 'pad', brand: 'other' }
    open('Actions', () => [line('Wave')])
    pressFocused()
    expect(done).toEqual(['Wave'])
  })
})
