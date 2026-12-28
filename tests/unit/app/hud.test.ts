// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { $ } from '../../../web/src/app/dom.ts'
import { crosshair, fade, hint, log, showHit, showRealm, statsLine } from '../../../web/src/app/hud.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { openPage } from './setup.ts'

beforeEach(() => {
  openPage()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

const lines = () => [...$('log').children].map(line => line.textContent)

describe('chat', () => {
  test('shows who said what', () => {
    log('hello', 'Ann', '#ff0000')
    log('Bob joined')
    expect(lines()).toEqual(['Ann: hello', 'Bob joined'])
    expect($('log').querySelector('b')?.style.color).toBe('#ff0000')
    expect($('log').querySelector('.note')?.textContent).toBe('Bob joined')
  })

  test('a name in Hebrew or Arabic does not turn round what stands beside it', () => {
    log('3 - 2!', 'אבי 7', '#ff0000')
    // A browser lays out what is in a "bdi" by itself, whichever way it is written.
    expect([...$('log').querySelectorAll('bdi')].map(part => part.textContent)).toEqual(['אבי 7', '3 - 2!'])
    expect(lines()).toEqual(['אבי 7: 3 - 2!'])
  })

  test('what strangers type stays text', () => {
    log('<img src=x onerror=alert(1)>', '<b onclick=alert(1)>Eve</b>', 'red')
    log('<script>alert(1)</script> joined')
    expect($('log').querySelector('img, script, [onclick]')).toBeNull()
    expect(lines()[0]).toBe('<b onclick=alert(1)>Eve</b>: <img src=x onerror=alert(1)>')
  })

  test('only the last seven lines stay, and none for longer than twenty seconds', () => {
    for (let i = 1; i <= 9; i++) log(`line ${i}`)
    expect(lines()).toHaveLength(7)
    expect(lines()[0]).toBe('line 3')
    vi.advanceTimersByTime(19_000)
    log('later')
    vi.advanceTimersByTime(1000)
    expect(lines()).toEqual(['later'])
  })
})

test('a hint goes away by itself, but not before the newest one has been read', () => {
  const shown = () => $('hint').classList.contains('on')
  hint('one', 1000)
  vi.advanceTimersByTime(900)
  hint('two', 1000)
  vi.advanceTimersByTime(900)
  expect(shown()).toBe(true)
  expect($('hint').textContent).toBe('two')
  vi.advanceTimersByTime(100)
  expect(shown()).toBe(false)
})

test('the cover between realms keeps its words while it goes away', () => {
  void fade(true, 'Entering Garden…')
  expect($('fade').classList.contains('on')).toBe(true)
  void fade(false)
  expect($('fade').classList.contains('on')).toBe(false)
  expect($('fade-text').textContent).toBe('Entering Garden…')
})

test('a new realm brings its name and an empty chat', () => {
  log('said in the old realm')
  showRealm({ realm: { name: 'Garden' } } as Session)
  expect($('realm-name').textContent).toBe('Garden')
  expect(lines()).toEqual([])
})

test('the map is there in every city, also when you come from another one', () => {
  const enter = (town?: object) => showRealm({ realm: { name: 'Garden' }, town } as Session)
  const hidden = [{}, {}, undefined, {}].map(town => {
    enter(town)
    return $('map').hidden
  })
  expect(hidden).toEqual([false, false, true, false])
})

describe('the crosshair', () => {
  const cross = () => [$('cross').classList.contains('armed'), $('cross').style.getPropertyValue('--open')]

  test('is a dot, and opens as wide as a weapon strays', () => {
    crosshair()
    expect(cross()).toEqual([false, ''])
    crosshair(12.34)
    expect(cross()).toEqual([true, '12.3'])
    crosshair(0)
    expect(cross()).toEqual([true, '0.0'])
    crosshair()
    expect(cross()[0]).toBe(false)
  })

  test('shows each hit, also one right after another', async () => {
    const seen = vi.fn()
    // An animation starts again only when its class was gone in between.
    new MutationObserver(changes => {
      for (const { oldValue } of changes) seen(oldValue)
    }).observe($('cross'), { attributeFilter: ['class'], attributeOldValue: true })
    showHit()
    showHit()
    expect($('cross').className).toBe('hit')
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.mock.calls.flat().filter(Boolean)).toEqual(['hit'])
  })

  test('forgets a hit once it has been shown, or it would be shown again after each look at the menu', () => {
    showHit()
    const over = () => $('cross').dispatchEvent(new Event('animationend'))
    over()
    expect($('cross').className).toBe('')
    showHit()
    expect($('cross').className).toBe('hit')
    over()
    expect($('cross').className).toBe('')
  })
})

describe('the numbers under the name of the realm', () => {
  test('count the players', () => {
    expect(statsLine(60, 35, 1)).toBe('1 player · 60 fps · 35 ms')
    expect(statsLine(60, 35, 12)).toBe('12 players · 60 fps · 35 ms')
  })

  test('make room for how fast you go in a car, and for its gear when you drive it', () => {
    expect(statsLine(60, 35, 12, 10)).toBe('36 km/h')
    expect(statsLine(60, 35, 12, 10, 'D')).toBe('Drive · 36 km/h')
    expect(statsLine(60, 35, 12, -2.5, 'R')).toBe('Reverse · 9 km/h')
    expect(statsLine(60, 35, 12, 0, 'D')).toBe('Drive · 0 km/h')
  })
})
