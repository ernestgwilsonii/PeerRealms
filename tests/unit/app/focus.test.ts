// @vitest-environment happy-dom
/** Going through windows with a gamepad, and pressing things while another thumb still rests on the glass. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { $ } from '../../../web/src/app/dom.ts'
import { hearEveryFinger, moveFocus, pressFocused } from '../../../web/src/app/focus.ts'
import { arrives, REST } from '../../../web/src/app/pages.ts'
import type { Way } from '../../../web/src/input/focus.ts'
import { eachWithANewPage } from '../input/setup.ts'
import { openPage } from './setup.ts'

eachWithANewPage()

/** There is no layout here, so everything says itself where it is: left, top, width and height. */
const content = `
  <button id="one" data-at="10 10 100 40"><b id="word" data-at="40 20 40 20">One</b></button>
  <button id="two" data-at="120 10 100 40">Two</button>
  <input id="slider" type="range" min="0" max="1" step="0.25" value="0.5" data-at="10 60 210 40">
  <select id="list" data-at="10 110 210 40"><option>a</option><option selected>b</option><option>c</option></select>
  <button disabled data-at="10 160 210 40">Off</button> <button data-at="10 160 210 0">Not drawn</button>
  <p hidden><button data-at="10 160 210 40">Hidden</button></p> <p inert><button data-at="10 160 9 9">Not yet</button></p>
  <details id="part"><summary id="more" data-at="10 210 210 40">More</summary>
    <button id="inside" data-at="10 260 210 40">Inside</button></details>
  <label id="label" data-at="10 310 210 40"><input id="check" type="checkbox" data-at="10 310 40 40"> Sound</label>`

beforeEach(() => {
  openPage()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [x, y, w, h] = (this.getAttribute('data-at') ?? '0 0 0 0').split(' ').map(Number)
    return new DOMRect(x, y, w, h)
  })
  vi.spyOn(document, 'elementFromPoint').mockImplementation((x, y) => {
    const under = ({ left, top, right, bottom }: DOMRect) => x > left && x < right && y > top && y < bottom
    return [...document.querySelectorAll('[data-at]')].findLast(e => under(e.getBoundingClientRect())) ?? null
  })
  // Sliders do not take steps here either.
  for (const [name, by] of Object.entries({ stepUp: 0.25, stepDown: -0.25 }))
    vi.spyOn(HTMLInputElement.prototype, name as 'stepUp').mockImplementation(function (this: HTMLInputElement) {
      this.valueAsNumber += by
    })
  $('sheet').innerHTML = content
  $<HTMLDialogElement>('sheet').showModal()
})

describe('the focus', () => {
  /** One step, and where it is then. */
  const go = (way: Way) => {
    moveFocus(way)
    return document.activeElement?.id
  }

  it.each([
    ['one', 'right', 'two'],
    ['two', 'left', 'one'],
    ['one', 'down', 'slider'],
    // Past what is off, hidden, inert or not drawn.
    ['list', 'down', 'more'],
    ['more', 'down', 'check'],
    ['more', 'down', 'inside'],
    ['more', 'up', 'list'],
    ['one', 'up', 'one'],
  ] as const)('goes from %s %s to %s', (from, way, to) => {
    // Nobody gets into a part that is closed.
    $<HTMLDetailsElement>('part').open = to === 'inside'
    $(from).focus()
    expect(go(way)).toBe(to)
  })

  it('goes from a box to tick to what is beside it, which ticks nothing', () => {
    $('label').insertAdjacentHTML('afterend', '<button id="beside" data-at="300 310 60 40"></button>')
    const told = vi.fn()
    $('sheet').addEventListener('change', told)
    $('check').focus()
    expect([go('right'), go('left')]).toEqual(['beside', 'check'])
    expect(told).not.toHaveBeenCalled()
  })

  it.each([
    ['slider', ['0.75', '1', '1'], ['0.75', '0.5', '0.25', '0', '0']],
    ['list', ['c', 'c'], ['b', 'a', 'a']],
  ])('stays on the %s, which takes left and right for itself until its end', (id, up, down) => {
    // There is something on both sides of it.
    for (const x of [0, 300]) {
      const [, y] = $(id).getAttribute('data-at')!.split(' ')
      $(id).insertAdjacentHTML('afterend', `<button data-at="${x} ${y} 8 40"></button>`)
    }
    const e = $<HTMLInputElement>(id)
    // The page shows it with the first of these, and keeps it with the second.
    const told: string[] = []
    for (const type of ['input', 'change']) $('sheet').addEventListener(type, () => told.push(`${type} ${e.value}`))
    const push = (way: Way) => () => [go(way), e.value]
    e.focus()
    expect(up.map(push('right'))).toEqual(up.map(value => [id, value]))
    expect(down.map(push('left'))).toEqual(down.map(value => [id, value]))
    expect(told.slice(0, 2)).toEqual([`input ${up[0]}`, `change ${up[0]}`])
  })

  it.each([
    [['home']],
    [['sheet']],
    [['home', 'settings']],
    [['settings', 'editor']],
    [['settings', 'dialog']],
    // The game itself.
    [[]],
  ])('goes only through the last of these, which lies on top: %j', (open: string[]) => {
    $<HTMLDialogElement>('sheet').close()
    for (const id of ['home', 'sheet', 'settings', 'editor', 'dialog'])
      $(id).innerHTML = [10, 60].map(y => `<button id="${id} ${y}" data-at="10 ${y} 100 40"></button>`).join('')
    $('home').hidden = !open.includes('home')
    for (const id of open) if (id !== 'home') $<HTMLDialogElement>(id).showModal()
    const top = open.at(-1)
    expect([go('down'), go('down'), go('down')]).toEqual(top ? [`${top} 10`, `${top} 60`, `${top} 60`] : ['', '', ''])
  })

  describe('in a window whose lines scroll under its head', () => {
    beforeEach(() => {
      $('sheet').innerHTML = `
        <header><button id="close" data-at="300 10 60 40"></button></header>
        <nav><button id="tab" data-at="10 60 100 40"></button><button id="last" data-at="290 60 80 40"></button></nav>
        <div class="body" data-at="0 110 400 300">
          <button id="gone" data-at="10 -60 60 40"></button>
          <label data-at="10 10 380 40"><input id="behind" type="checkbox" data-at="10 10 20 20"> Sound</label>
          <label data-at="10 60 380 40"><input id="tick" type="checkbox" data-at="10 60 20 20"> Rain</label>
          <button id="wide" data-at="200 130 190 40"></button>
          <button id="low" data-at="10 390 60 40"></button>
        </div>`
      // As in a browser, the lines move under the head when one of them has to come into sight.
      vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
        const { top, bottom } = this.getBoundingClientRect()
        const by = Math.max(0, 110 - top) - Math.max(0, bottom - 410)
        if (!this.closest('.body')) return
        for (const e of $('sheet').querySelectorAll('.body [data-at]')) {
          const [x, y, w, h] = e.getAttribute('data-at')!.split(' ').map(Number)
          e.setAttribute('data-at', [x, y + by, w, h].join(' '))
        }
      })
    })

    it.each([
      // A box to tick is not aside of the others: its words are as wide as the window.
      ['wide', 'up', ['tick', 'behind', 'gone', 'tab', 'close']],
      // What is behind the head is not next to anything there.
      ['close', 'down', ['last', 'wide', 'low', 'low']],
    ] as const)('goes from %s %s through all that is there, one after the other', (from, way, through) => {
      $(from).focus()
      expect(through.map(() => go(way))).toEqual(through)
    })
  })

  it('does not go to what is hidden behind the head of a window', () => {
    $('sheet').innerHTML = `
      <button id="close" data-at="300 10 60 40"></button>
      <div class="body" data-at="0 110 400 300">
        <button id="hidden" data-at="10 10 60 40"></button><button id="below" data-at="10 420 60 40"></button>
      </div>
      <button id="left" data-at="200 420 60 40"></button><button id="right" data-at="300 420 60 40"></button>`
    // Whatever can be seen comes first, however far away it is.
    $('close').focus()
    expect(go('left')).toBe('left')
    // Nor to what comes only after the last line that can be seen.
    $('right').focus()
    expect([go('left'), go('left')]).toEqual(['left', 'left'])
  })

  it('shows where it is, also to people who have used a mouse before', () => {
    const [focus, scroll] = [vi.spyOn($('one'), 'focus'), vi.spyOn($('one'), 'scrollIntoView')]
    go('down')
    expect(focus).toHaveBeenCalledWith(expect.objectContaining({ focusVisible: true }))
    expect(scroll).toHaveBeenCalledOnce()
  })

  it('presses what it is on, and begins again at the first one when that is gone', () => {
    const two = $('two')
    two.onclick = () => two.remove()
    two.focus()
    pressFocused()
    expect(two.isConnected).toBe(false)
    pressFocused()
    expect(go('down')).toBe('one')
  })
})

describe('a second finger', () => {
  let clicks: string[]
  beforeEach(() => {
    clicks = []
    hearEveryFinger()
    // Nobody taps in the first moment of a page.
    vi.advanceTimersByTime(1000)
    for (const id of ['sheet', 'play']) $(id).addEventListener('click', e => clicks.push((e.target as Element).id))
    $('b-menu').dataset.at = '10 400 100 40'
  })

  /** It comes down on the middle of something, and lifts again. `slide` is how far to the right of that. */
  function tap(id: string, { slide = 0, ...more }: PointerEventInit & { slide?: number } = {}, meanwhile = () => {}) {
    const { x, y, width, height } = $(id).closest('[data-at]')!.getBoundingClientRect()
    const [clientX, clientY] = [x + width / 2, y + height / 2]
    const how = { pointerId: 2, pointerType: 'touch', isPrimary: false, bubbles: true, clientX, clientY, ...more }
    $(id).dispatchEvent(new PointerEvent('pointerdown', how))
    meanwhile()
    // Whatever it came down on may be gone by now, but the window always hears of it.
    dispatchEvent(new PointerEvent('pointerup', { ...how, clientX: clientX + slide }))
  }
  const cancel = () => void dispatchEvent(new PointerEvent('pointercancel', { pointerId: 2 }))
  /** The click that a browser sends. No script can make a real one, so this one only says that it is. True: not done. */
  function click(id: string) {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true })
    return !$(id).dispatchEvent(Object.defineProperty(e, 'isTrusted', { value: true }))
  }

  it('presses a button each time it taps, also on the words in it, and with a third finger at once', () => {
    for (const id of ['one', 'two', 'word']) tap(id)
    tap('one', {}, () => tap('two', { pointerId: 3 }))
    expect(clicks).toEqual(['one', 'two', 'one', 'two', 'one'])
  })

  it.each([
    ['slides off', 'one', { slide: 110 }],
    ['slides out of the window', 'one', { slide: 900 }],
    ['is taken away by the browser', 'one', {}, cancel],
    ['finds nothing in its place', 'one', {}, () => $('one').remove()],
    ['finds another button in its place', 'one', {}, () => $('one').replaceWith($('one').cloneNode())],
    // For these the browser clicks itself.
    ['is the only one', 'one', { isPrimary: true }],
    ['is a pen', 'one', { pointerType: 'pen' }],
    ['is in the game, which has its own way with fingers', 'b-menu', {}],
  ])('presses nothing when it %s', (_, id, more, meanwhile?: () => void) => {
    tap(id, more, meanwhile)
    expect(clicks).toEqual([])
  })

  it('presses nothing that has only just come, when there is one thumb', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    document.body.className = 'one-hand'
    arrives()
    tap('one')
    vi.advanceTimersByTime(REST)
    tap('two')
    document.body.className = ''
    expect(clicks).toEqual(['two'])
  })

  it('opens a part and switches a box on by its label, once also if the browser clicks after all', () => {
    for (const id of ['more', 'label']) {
      tap(id)
      // Whatever else hears of this click: a browser opens or switches once more unless it is told not to.
      expect(click(id)).toBe(true)
    }
    expect([$<HTMLDetailsElement>('part').open, $<HTMLInputElement>('check').checked]).toEqual([true, true])
  })

  it('takes away nothing but that one click of the browser', () => {
    tap('one')
    click('word')
    // A gamepad, another button, and somebody who presses again later.
    $('one').click()
    click('two')
    vi.advanceTimersByTime(600)
    click('one')
    expect(clicks).toEqual(['one', 'one', 'two', 'one'])
  })

  it('has nothing to do with an earlier one, though a browser may give both the same number', () => {
    tap('one')
    // This one comes down in the game, and is lifted over the button.
    tap('b-menu', { clientY: 30 })
    expect(clicks).toEqual(['one'])
  })

  it('is heard again at once when it is the only one by now, and the browser clicks', () => {
    tap('one')
    tap('one', { pointerId: 3, isPrimary: true })
    click('one')
    expect(clicks).toEqual(['one', 'one'])
  })

  describe('that swipes', () => {
    /** How far this has been scrolled, to the right and down. */
    const scrolled = (e: Element) => [e.scrollLeft, e.scrollTop]
    /** Something with more in it than it shows, beside or below what can be seen. */
    function fill(e: HTMLElement, wide: number, high: number) {
      e.style.cssText = 'overflow-x: auto; overflow-y: auto'
      const size = { clientWidth: 200, clientHeight: 300, scrollWidth: 200 + wide, scrollHeight: 300 + high }
      for (const [name, value] of Object.entries(size)) Object.defineProperty(e, name, { configurable: true, value })
      e.scrollBy = ((x: number, y: number) => {
        e.scrollLeft += x
        e.scrollTop += y
      }) as typeof e.scrollBy
      return e
    }
    const tell = (id: string, type: string, x: number, y: number, more: PointerEventInit = {}) =>
      $(id).dispatchEvent(
        new PointerEvent(type, { pointerId: 2, pointerType: 'touch', bubbles: true, clientX: x, clientY: y, ...more }),
      )
    /** From the middle of "One", in steps. */
    function swipe(id: string, steps: readonly (readonly [x: number, y: number])[], more: PointerEventInit = {}) {
      tell(id, 'pointerdown', 60, 30, more)
      for (const [x, y] of steps) tell(id, 'pointermove', 60 + x, 30 + y, more)
      const [x, y] = steps.at(-1)!
      tell(id, 'pointerup', 60 + x, 30 + y, more)
    }

    it('moves the list as far as itself, and presses nothing', () => {
      const list = fill($('sheet'), 0, 500)
      swipe('one', [
        [0, -4],
        [1, -9],
        [2, -60],
        [2, -140],
      ])
      expect([scrolled(list), clicks]).toEqual([[-2, 140], []])
      // Back again, and not beyond where the finger is.
      swipe('one', [[0, 90]])
      expect(scrolled(list)[1]).toBe(50)
    })

    it('presses the button after all when it has only slipped, and moves nothing', () => {
      const list = fill($('sheet'), 0, 500)
      swipe('one', [
        [3, 4],
        [0, -9],
      ])
      expect([scrolled(list), clicks]).toEqual([[0, 0], ['one']])
    })

    it('presses a button also where nothing can be scrolled, as long as it stays on it', () => {
      swipe('one', [[30, 5]])
      expect(clicks).toEqual(['one'])
    })

    it('moves the nearest thing that has more in it', () => {
      const [window, row] = [fill($('sheet'), 0, 500), document.createElement('div')]
      $('one').replaceWith(row)
      row.innerHTML = '<button id="one" data-at="10 10 100 40">One</button>'
      fill(row, 300, 0)
      swipe('one', [[-80, 0]])
      expect([scrolled(row), scrolled(window)]).toEqual([
        [80, 0],
        [0, 0],
      ])
    })

    it.each([
      ['shows all that it has', 0, 'auto'],
      ['has more in it, but never moves', 400, 'hidden'],
    ])('moves the window when what is under the finger %s', (_, more, overflow) => {
      const [window, row] = [fill($('sheet'), 200, 500), document.createElement('div')]
      $('one').replaceWith(row)
      row.innerHTML = '<button id="one" data-at="10 10 100 40">One</button>'
      fill(row, more, more).style.cssText = `overflow-x: ${overflow}; overflow-y: ${overflow}`
      swipe('one', [[-30, -80]])
      expect([scrolled(row), scrolled(window)]).toEqual([
        [0, 0],
        [30, 80],
      ])
    })

    it.each([
      ['on a slider, which goes along by itself', 'slider', {}],
      ['alone, because then the browser does it', 'one', { isPrimary: true }],
      ['in the game', 'b-menu', {}],
    ])('moves nothing %s', (_, id, more) => {
      const all = [fill($('sheet'), 0, 500), fill($('play'), 0, 500)]
      swipe(id, [[0, -90]], more)
      expect(all.map(scrolled)).toEqual([
        [0, 0],
        [0, 0],
      ])
    })

    it('leaves it to the browser as soon as that takes the finger', () => {
      const list = fill($('sheet'), 0, 500)
      tell('one', 'pointerdown', 60, 30)
      tell('one', 'pointermove', 60, 0)
      tell('one', 'pointercancel', 0, 0)
      tell('one', 'pointermove', 60, -90)
      expect([scrolled(list), clicks]).toEqual([[0, 30], []])
    })
  })
})
