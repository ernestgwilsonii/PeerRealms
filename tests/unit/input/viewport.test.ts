// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Stage } from '../../../web/src/input/layout.ts'
import { type Measured, sizeOf, Viewport } from '../../../web/src/input/viewport.ts'

const upright = { width: 390, height: 844 }
const sideways = { width: 844, height: 390 }

describe('the size of the game', () => {
  /** Nobody writes, and the page is neither zoomed nor pushed away. */
  const now = (width: number, height: number, more: Partial<Measured> = {}): Measured => ({
    width,
    height,
    seen: { top: 0, height, scale: 1 },
    typing: false,
    ...more,
  })

  it('is that of the page, at first and whenever it changes', () => {
    expect(sizeOf(now(390, 844))).toEqual(upright)
    expect(sizeOf(now(390, 780), upright), 'the browser shows its bars').toEqual({ width: 390, height: 780 })
    expect(sizeOf(now(844, 390), upright), 'turned').toEqual(sideways)
    expect(sizeOf(now(390, 780, { seen: undefined }), upright), 'an old browser').toEqual({ width: 390, height: 780 })
  })

  it.each([
    [0, 0],
    [0, 844],
    [844, 0],
  ])('does not come from a page that has none yet or is hidden: %i x %i', (width, height) => {
    expect(sizeOf(now(width, height))).toBeUndefined()
    expect(sizeOf(now(width, height), upright)).toEqual(upright)
  })

  it.each([
    ['a phone', 390, 844, 450],
    ['a phone held sideways', 844, 390, 160],
    ['a small phone, and what is left is wider than high', 360, 640, 290],
    ['a tablet, and what is left is wider than high', 768, 1024, 660],
  ])('stays when the keyboard takes a part of the page: %s', (_, width, height, left) => {
    expect(sizeOf(now(width, left, { typing: true }), { width, height })).toEqual({ width, height })
  })

  it.each([
    ['wider', 1600, 720],
    ['narrower', 900, 720],
    ['higher', 1280, 900],
  ])('follows a window that gets %s while somebody writes: no keyboard does that', (_, width, height) => {
    expect(sizeOf(now(width, height, { typing: true }), { width: 1280, height: 720 })).toEqual({ width, height })
  })

  it('follows a turn, even while somebody writes or the page is zoomed', () => {
    expect(sizeOf(now(844, 190, { typing: true }), upright)?.width).toBe(844)
    expect(sizeOf(now(844, 390, { seen: { top: 40, height: 130, scale: 3 } }), upright)).toEqual(sideways)
  })

  it.each([3, 1.02, 0.98])('stays while the page is zoomed: %f times', scale => {
    expect(sizeOf(now(390, 780, { seen: { top: 0, height: 780 / scale, scale } }), upright)).toEqual(upright)
  })

  it.each([1.005, 0.995])('changes when the page is as good as not zoomed: %f times', scale => {
    expect(sizeOf(now(390, 780, { seen: { top: 0, height: 780 / scale, scale } }), upright)?.height).toBe(780)
  })

  it.each<[what: string, top: number, height: number, right: number]>([
    ['down by the height of a bar', -24, 402, 378],
    ['down, and the bar covers a part of it as well', -24, 378, 354],
    ['down, and there is room for that', -24, 430, 402],
    ['down, and nobody knows yet how much can be seen', -24, 0, 402],
    ['up, behind a keyboard', 90, 160, 402],
    ['nowhere, and a keyboard covers a part of it', 0, 160, 402],
  ])('ends where Safari hides the rest of the page, if it has pushed that down: %s', (_, top, height, right) => {
    expect(sizeOf(now(874, 402, { seen: { top, height, scale: 1 } }))).toEqual({ width: 874, height: right })
  })

  it('is never nothing, however far the page is pushed', () => {
    expect(sizeOf(now(844, 390, { seen: { top: -50, height: 40, scale: 1 } }), sideways)).toEqual(sideways)
  })
})

describe('the screen', () => {
  let page: { width: number; height: number }
  /** What can be seen of the page, as the browser tells it. */
  let seen: EventTarget & { offsetTop: number; height: number; scale: number }
  let root: HTMLElement
  let probe: HTMLElement
  let chat: HTMLElement
  let viewport: Viewport
  /** What was told, in order: the size, and whether that was a turn. */
  let told: [Stage, boolean][]
  /** Tells that one of the watched elements has another size. */
  let resized: () => void
  let watched: Element[]
  /** Ends what a test listens to. The page stays, and the next test must not measure for this one as well. */
  let over: AbortController
  /** How often it was said that it was turned. */
  let turns: number

  const start = () => {
    told = []
    turns = 0
    viewport = new Viewport(root, probe)
    let turned = false
    viewport.onTurn = () => {
      turned = true
      turns++
    }
    viewport.onChange = stage => {
      told.push([stage, turned])
      turned = false
    }
    viewport.settle()
  }
  beforeEach(() => {
    vi.useFakeTimers()
    over = new AbortController()
    const { signal } = over
    const listen = window.addEventListener.bind(window)
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, f: unknown) =>
      listen(type, f as () => void, { signal }),
    )
    vi.spyOn(window, 'scrollTo')
    document.body.innerHTML = '<div id="root"><input id="chat"></div><i id="probe"></i><p>Words</p><input id="name">'
    ;[root, chat, probe] = ['root', 'chat', 'probe'].map(id => document.getElementById(id)!)
    // There is no layout here, so this is all that the browser would measure.
    Object.defineProperties(root, {
      clientWidth: { get: () => page.width },
      clientHeight: { get: () => Number.parseFloat(root.style.height) || page.height },
    })
    page = { ...upright }
    seen = Object.assign(new EventTarget(), { offsetTop: 0, height: 844, scale: 1 })
    vi.stubGlobal('visualViewport', seen)
    watched = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(tell: () => void) {
          resized = tell
        }
        observe(e: Element) {
          watched.push(e)
        }
      },
    )
    start()
    vi.advanceTimersByTime(2000)
    told = []
  })
  afterEach(() => {
    over.abort()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const stage = (width: number, height: number, [top, right, bottom, left] = [0, 0, 0, 0]): Stage => ({
    width,
    height,
    safe: { top, right, bottom, left },
  })
  /** The page gets this size, and the window tells. */
  const resize = (width: number, height: number) => {
    page = { width, height }
    seen.height = height
    dispatchEvent(new Event('resize'))
  }

  it('is measured at once, with what a camera or a bar covers of it. That is not a turn', () => {
    page = { ...sideways }
    probe.style.padding = '0px 59.5px 21px 44px'
    start()
    expect(told).toEqual([[stage(844, 390, [0, 59.5, 21, 44]), false]])
    expect(viewport.stage).toEqual(told[0][0])
  })

  it.each<[what: string, tell: () => void]>([
    ['the page', () => resized()],
    ['the window', () => dispatchEvent(new Event('resize'))],
    ['what can be seen of the page', () => seen.dispatchEvent(new Event('resize'))],
    ['how far the page is pushed', () => seen.dispatchEvent(new Event('scroll'))],
  ])('is measured again when the browser tells that this changes: %s', (_, tell) => {
    expect(watched).toContain(root)
    page.height = 780
    tell()
    expect(told).toEqual([[stage(390, 780), false]])
    tell()
    expect(told, 'nothing has changed').toHaveLength(1)
  })

  it('is measured again when only a bar comes or goes', () => {
    expect(watched).toContain(probe)
    probe.style.padding = '62px 0px 34px'
    resized()
    expect(told).toEqual([[stage(390, 844, [62, 0, 34, 0]), false]])
  })

  describe('what the browser has below it', () => {
    /** A phone of this kind, with a screen of this size. */
    const phone = (platform: string, width: number, height: number, standalone = false) => {
      vi.stubGlobal('navigator', { platform, standalone })
      vi.stubGlobal('screen', { width, height })
    }
    /** What a thumb can reach there on a page of this size. */
    const below = (width: number, height: number) => {
      resize(width, height)
      start()
      return viewport.stage.below
    }

    it('is known on an iPhone in Safari: what is left of the screen without the page and the clock', () => {
      phone('iPhone', 402, 874)
      expect(below(402, 714)).toBe(105)
      phone('iPhone', 375, 667)
      expect(below(375, 553)).toBe(94)
    })

    it('is told to the style sheet, or the upper lines of a window would be too far away for a thumb', () => {
      const told = () => document.documentElement.style.getPropertyValue('--below')
      phone('iPhone', 402, 874)
      below(402, 714)
      expect(told()).toBe('105px')
      // The bar has gone.
      resize(402, 797)
      expect(told()).toBe('22px')
      resize(874, 402)
      expect(told()).toBe('0px')
    })

    it.each<[what: string, platform: string, size: [number, number], standalone?: boolean]>([
      ['an app from the Home Screen', 'iPhone', [402, 874], true],
      ['a phone held sideways', 'iPhone', [874, 292]],
      ['a tablet', 'iPad', [820, 1106]],
      ['other phones', 'Linux armv81', [402, 714]],
    ])('is nothing, or nobody knows it, with %s', (_, platform, [width, height], standalone) => {
      phone(platform, 402, 874, standalone)
      expect(below(width, height)).toBeUndefined()
    })

    it('is no more than such a bar can be, whatever the browser says about the screen', () => {
      phone('iPhone', 402, 4000)
      expect(below(402, 714)).toBe(110)
      phone('iPhone', 402, 600)
      expect(below(402, 714)).toBeUndefined()
    })
  })

  it('is measured by old browsers, too, which know less about it', () => {
    vi.stubGlobal('visualViewport', undefined)
    Reflect.deleteProperty(globalThis, 'ResizeObserver')
    start()
    expect(told).toEqual([[stage(390, 844), false]])
    resize(844, 390)
    expect(told.at(-1)).toEqual([stage(844, 390), true])
  })

  describe('of a page that is zoomed in', () => {
    const { classList, style } = document.documentElement
    const by = (scale: number, more = {}) => {
      Object.assign(seen, { scale, offsetLeft: 0, width: 390 / scale }, more)
      for (const type of ['resize', 'scroll']) seen.dispatchEvent(new Event(type))
      return [viewport.zoomed, classList.contains('zoomed')]
    }

    it('keeps its size, and knows that until two fingers have undone it', () => {
      // Rounding is no zoom, nor is a page that a phone has made smaller.
      expect([1.005, 0.9, 1.02, 3, 1].map(scale => by(scale)[0])).toEqual([false, false, true, true, false])
      expect([1.005, 0.9, 1.02, 3, 1].map(scale => by(scale)[1])).toEqual([false, false, true, true, false])
      expect(told).toEqual([])
    })

    it('is as good as whole in a browser that cannot tell, or nobody could play there', () => {
      vi.stubGlobal('visualViewport', undefined)
      const blind = new Viewport(root, probe)
      blind.settle()
      expect([blind.zoomed, blind.stage]).toEqual([false, stage(390, 844)])
    })

    it('tells the style sheet which part of it is seen, so that a word about it can stand there', () => {
      by(3, { offsetLeft: 120.5, offsetTop: 400 })
      const part = () => ['x', 'y', 'w', 'scale'].map(name => style.getPropertyValue(`--seen-${name}`))
      expect(part()).toEqual(['120.5', '400', '130', '3'])
      by(2, { offsetLeft: 0, offsetTop: 10 })
      expect(part()).toEqual(['0', '10', '195', '2'])
    })
  })

  it('can be asked for its size when nobody waits to be told', () => {
    const alone = new Viewport(root, probe)
    alone.settle()
    expect(alone.stage).toEqual(stage(390, 844))
  })

  it('has none as long as the page has none, and its first one is not a turn', () => {
    page = { width: 0, height: 0 }
    start()
    expect([told, viewport.stage]).toEqual([[], stage(0, 0)])
    page = { ...sideways }
    vi.advanceTimersByTime(100)
    expect(told).toEqual([[stage(844, 390), false]])
  })

  it('has not changed when the page has no size for a moment', () => {
    resize(0, 0)
    resize(390, 844)
    expect(told).toEqual([])
  })

  describe('that is turned', () => {
    it('is told as a turn once, and not again when its size settles', () => {
      resize(844, 340)
      resize(844, 390)
      resize(390, 844)
      expect(told).toEqual([
        [stage(844, 340), true],
        [stage(844, 390), false],
        [stage(390, 844), true],
      ])
    })

    it.each([90, 290, 590, 990, 1990])('gets its right size, even if that comes %i ms later and nobody tells', ms => {
      dispatchEvent(new Event('orientationchange'))
      vi.advanceTimersByTime(ms)
      expect(told).toEqual([])
      page = { ...sideways }
      vi.advanceTimersByTime(10)
      expect(told).toEqual([[stage(844, 390), true]])
      vi.advanceTimersByTime(2000)
      expect(vi.getTimerCount(), 'then it is left alone').toBe(0)
    })

    it('is told at once, also when it goes from one side over to the other and its size stays the same', () => {
      dispatchEvent(new Event('orientationchange'))
      expect(turns).toBe(1)
      vi.advanceTimersByTime(3000)
      expect([turns, told]).toEqual([1, []])
    })

    it('waits again for the right size when it is turned once more meanwhile, and only once for both', () => {
      dispatchEvent(new Event('orientationchange'))
      const waits = vi.getTimerCount()
      dispatchEvent(new Event('orientationchange'))
      expect(vi.getTimerCount()).toBe(waits)
      vi.advanceTimersByTime(1500)
      dispatchEvent(new Event('orientationchange'))
      vi.advanceTimersByTime(1900)
      page = { ...sideways }
      vi.advanceTimersByTime(100)
      expect(told).toHaveLength(1)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('with a keyboard', () => {
    it('stays as it is on an iPhone, where the keyboard lies over the page and pushes it up', () => {
      chat.focus()
      Object.assign(seen, { offsetTop: 210, height: 450 })
      for (const type of ['resize', 'scroll']) seen.dispatchEvent(new Event(type))
      chat.blur()
      expect(scrollTo, 'nothing else brings the page back down').toHaveBeenLastCalledWith(0, 0)
      Object.assign(seen, { offsetTop: 0, height: 844 })
      vi.advanceTimersByTime(2000)
      expect(told).toEqual([])
      expect(root.style.height).toBe('')
    })

    it.each(['input', 'textarea'])(
      'stays as it is where the page gets smaller, and the game keeps its height behind the keyboard: %s',
      tag => {
        const field = document.createElement(tag)
        root.append(field)
        field.focus()
        resize(390, 450)
        expect(told).toEqual([])
        expect(root.clientHeight).toBe(844)
        resize(390, 844)
        expect(told).toEqual([])
      },
    )

    it('does not jump when the keyboard goes: it needs a moment for that, and the page is still small', () => {
      chat.focus()
      resize(390, 450)
      chat.blur()
      expect(told).toEqual([])
      vi.advanceTimersByTime(250)
      resize(390, 844)
      vi.advanceTimersByTime(2000)
      expect(told).toEqual([])
    })

    it('does not jump when somebody goes on to the next field, where the keyboard stays', () => {
      document.getElementById('name')!.focus()
      resize(390, 450)
      chat.focus()
      vi.advanceTimersByTime(2000)
      expect(told).toEqual([])
    })

    it('has nothing selected any more afterwards, or an iPhone would lose the end of touches near it', () => {
      const words = document.createRange()
      words.selectNodeContents(document.querySelector('p')!)
      chat.focus()
      getSelection()!.addRange(words)
      expect(getSelection()!.toString()).toBe('Words')
      chat.blur()
      expect(getSelection()!.rangeCount).toBe(0)
    })

    it('takes a size that has really changed, soon after somebody has written', () => {
      chat.focus()
      resize(390, 700)
      chat.blur()
      vi.advanceTimersByTime(2000)
      expect(told).toEqual([[stage(390, 700), false]])
    })

    it.each(['checkbox', 'radio', 'range', 'color'])('changes while a %s has the focus: nobody writes there', type => {
      chat.setAttribute('type', type)
      chat.focus()
      resize(390, 780)
      expect(told).toEqual([[stage(390, 780), false]])
    })
  })

  it('stays as it is while somebody zooms, and is right again after that', () => {
    seen.scale = 2
    resize(390, 780)
    expect(told).toEqual([])
    expect(root.clientHeight).toBe(844)
    seen.scale = 1
    seen.dispatchEvent(new Event('resize'))
    expect(told).toEqual([[stage(390, 780), false]])
    expect(root.style.height, 'no longer held').toBe('')
  })

  it('ends where Safari hides the rest, once for each push, and is whole again after that', () => {
    resize(844, 390)
    told = []
    seen.offsetTop = -24
    for (let i = 0; i < 3; i++) seen.dispatchEvent(new Event('scroll'))
    expect(told).toEqual([[stage(844, 366), false]])
    expect(root.clientHeight).toBe(366)
    seen.offsetTop = 0
    seen.dispatchEvent(new Event('scroll'))
    expect(told.slice(1)).toEqual([[stage(844, 390), false]])
    expect(root.clientHeight).toBe(390)
  })
})
