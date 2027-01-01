import { describe, expect, it } from 'vitest'
import { actions } from '../../../web/src/input/actions.ts'
import { Bindings } from '../../../web/src/input/bindings.ts'
import { codeOf } from '../../../web/src/input/names.ts'
import {
  type Held,
  Preferences,
  type Section,
  type Settings,
  type Shelf,
  settingsFrom,
  usual,
} from '../../../web/src/input/settings.ts'

/** Somebody who likes everything different. */
const mine: Settings = {
  version: 1,
  hands: 'one',
  half: 'both',
  one: {
    hand: 'left',
    moves: 'tap',
    size: 1.75,
    moved: { upright: { stick: { u: 120, v: 130, size: 1 } }, sideways: { jump: { u: 9, v: 8, size: 2 } } },
    keeps: false,
    helps: false,
    fire: 'toggle',
  },
  side: { upright: 'right', sideways: 'left' },
  sameSide: false,
  stick: 'fixed',
  edgeSprint: false,
  size: 1.25,
  opacity: { upright: 0.5, sideways: 0.4 },
  moved: {
    upright: { jump: { u: 40, v: 120.5, size: 1.5 }, stick: { u: 110, v: 96, size: 0.9 } },
    sideways: { menu: { u: -3, v: 0, size: 1 } },
  },
  feel: { horizontal: 1.5, vertical: 0.5, touch: 2, mouse: 0.7, stick: 3, aimed: 0.3, invertY: true },
  duck: 'hold',
  sprint: 'toggle',
  aimByTouch: 'hold',
  aim: 'toggle',
  keys: { jump: ['KeyJ', 'Numpad0'], wave: [] },
  pad: { jump: [3, 12], interact: [] },
  halves: { right: { jump: [2, 14], auto: [] }, left: { more: [4] } },
  dead: 0.25,
  pads: {
    'Old pad (Vendor: 0810 Product: 0001)': {
      axes: [
        [0, 1],
        [1, -1],
        [5, 1],
        [2, -1],
      ],
      buttons: [2, 1, 3, 0, 4, 5, 6, 7, 8, 9, -1, -1],
    },
  },
  vibration: false,
  contrast: true,
  calm: true,
  diagnostics: true,
}
const names = (Object.keys(usual) as (keyof Settings)[]).filter(name => name !== 'version')

type Check = (v: any) => boolean
const flag: Check = v => typeof v === 'boolean'
const one =
  (...all: string[]): Check =>
  v =>
    all.includes(v)
const number =
  (least: number, most: number): Check =>
  v =>
    typeof v === 'number' && v >= least && v <= most
const each =
  (good: Check): Check =>
  v =>
    Object.values(v).every(good)
const index: Check = v => Number.isInteger(v) && v >= 0
const list = (good: Check) => each(v => Array.isArray(v) && v.length < 10 && v.every(good))
const way = one('toggle', 'hold')

/** For every setting, whether the game can work with this value. */
const places = (v: any) =>
  [v.upright, v.sideways].every(each(at => [at.u, at.v].every(Number.isFinite) && number(0.5, 2)(at.size)))
const works: Record<keyof Settings, Check> = {
  version: v => v === 1,
  hands: v => v === undefined || one('two', 'one')(v),
  half: v => v === undefined || one('both', 'left', 'right')(v),
  one: v =>
    one('left', 'right')(v.hand) &&
    one('stick', 'arrows', 'tap')(v.moves) &&
    number(1, 2)(v.size) &&
    places(v.moved) &&
    [v.keeps, v.helps].every(flag) &&
    way(v.fire),
  side: v => [v.upright, v.sideways].every(one('left', 'right')),
  sameSide: flag,
  stick: one('floating', 'fixed'),
  edgeSprint: flag,
  size: number(1, 2),
  opacity: v => [v.upright, v.sideways].every(number(0.2, 1)),
  moved: places,
  feel: v => Object.keys(usual.feel).every(name => (name === 'invertY' ? flag : number(0.1, 5))(v[name])),
  duck: way,
  sprint: way,
  aimByTouch: way,
  aim: way,
  keys: list(key => typeof key === 'string' && key.length > 0 && key.length < 30),
  pad: list(index),
  halves: v => Object.keys(v).join() === 'right,left' && list(index)(v.right) && list(index)(v.left),
  dead: number(0.01, 0.6),
  pads: each(
    ({ axes, buttons }) =>
      axes.length === 4 &&
      axes.every(([axis, sign]: any) => index(axis) && [1, -1].includes(sign)) &&
      buttons.every((b: unknown) => b === -1 || index(b)),
  ),
  vibration: flag,
  contrast: flag,
  calm: flag,
  diagnostics: flag,
}
const flaws = (s: Settings) => names.filter(name => !works[name](s[name]))

/** What a browser keeps from one visit to the next. `first` is there already, whoever has put it there. */
function browser(first?: unknown): Shelf {
  const kept = new Map<string, string>()
  return {
    get: name => kept.get(name) ?? (first === undefined ? '' : JSON.stringify(first)),
    set: (name, value) => kept.set(name, value),
  }
}

describe('somebody new', () => {
  it('plays with two hands, on the screen and with a gamepad', () => {
    const preferences = new Preferences(browser())
    expect([preferences.only, preferences.half]).toEqual([undefined, 'both'])
  })

  it('walks with the left thumb, and has the usual ways to duck, sprint, aim and look', () => {
    const { now } = new Preferences(browser())
    expect(now).toEqual(usual)
    expect(now).toMatchObject({ side: { upright: 'left', sideways: 'left' }, stick: 'floating' })
    expect(now).toMatchObject({ duck: 'toggle', sprint: 'hold', aim: 'hold', aimByTouch: 'toggle', diagnostics: false })
    // 1 is the usual speed, see look.ts.
    expect(now.feel).toMatchObject({ horizontal: 1, vertical: 1, touch: 1, mouse: 1, stick: 1, invertY: false })
  })
})

describe('what was stored', () => {
  it('is there again next time, all of it', () => {
    const shelf = browser()
    new Preferences(shelf).change(mine)
    expect(new Preferences(shelf).now).toEqual(mine)
    // So that no setting is left out here, also not one that comes later.
    for (const name of names) expect(mine[name], name).not.toEqual(usual[name])
  })

  it('says which version has written it', () => {
    let text = ''
    const set = (_: string, value: string) => {
      text = value
    }
    new Preferences({ get: () => '', set }).change({ size: 1.25 })
    expect(JSON.parse(text)).toMatchObject({ version: 1, size: 1.25 })
  })

  it.each(['', '{"stick":"fix', 'null', 'true', '42', '"right"', '[]', '{}', '[[["left"]]]'])(
    'leads to the usual settings when it makes no sense: %s',
    text => expect(new Preferences({ get: () => text, set: () => true }).now).toEqual(usual),
  )

  it.each(names.filter(name => name !== 'sameSide'))(
    'may be broken in one place, and only that is as usual then: %s',
    name => {
      for (const broken of [null, 'nonsense', [[]], { nonsense: null }])
        expect(settingsFrom({ ...mine, [name]: broken }), JSON.stringify(broken)).toEqual({
          ...mine,
          [name]: usual[name],
        })
    },
  )

  it('never says that the stick is on the same side for both ways of holding the phone when it is not', () => {
    for (const sameSide of [null, 'nonsense', true]) {
      expect(settingsFrom({ ...mine, sameSide })).toEqual(mine)
      const side = { upright: 'right', sideways: 'right' }
      expect(settingsFrom({ ...mine, sameSide, side })).toEqual({ ...mine, sameSide: true, side })
    }
  })

  it.each([
    ['right', 'left'],
    ['left', 'right'],
  ] as const)(
    'had a tick "One thumb" once. Whoever used it with the %s one still plays with one hand',
    (hand, other) => {
      const moved = { upright: { jump: { u: 40, v: 120, size: 1 } }, sideways: { jump: { u: 9, v: 9, size: 1 } } }
      // With one thumb the stick was on its own side, but only while the phone was held upright.
      const old = { oneThumb: true, size: 1.25, side: { upright: hand, sideways: other }, sameSide: true, moved }
      const now = settingsFrom(old)
      expect(now).toEqual({
        ...usual,
        hands: 'one',
        half: 'both',
        one: { ...usual.one, hand, size: 1.25 },
        size: 1.25,
        side: { upright: other, sideways: other },
        // They belonged to rows of buttons that are not there any more.
        moved: { upright: {}, sideways: moved.sideways },
      })
      expect(settingsFrom(now)).toEqual(now)
      expect(settingsFrom({ ...old, oneThumb: false, side: usual.side })).toMatchObject({ moved, hands: undefined })
    },
  )

  it('has every key and button once, however often it is stored', () => {
    const { keys, pad } = settingsFrom({ keys: { jump: ['KeyE', 'KeyE', 'KeyJ'] }, pad: { jump: [3, 3] } })
    expect({ keys, pad }).toEqual({ keys: { jump: ['KeyE', 'KeyJ'] }, pad: { jump: [3] } })
  })

  it('may be broken inside one setting, and the rest of that stays', () => {
    const { side, feel } = settingsFrom({
      side: { upright: 'up', sideways: 'right' },
      feel: { touch: 'fast', mouse: 2 },
    })
    expect(side).toEqual({ upright: 'left', sideways: 'right' })
    expect(feel).toEqual({ ...usual.feel, mouse: 2 })
  })

  it('may be from an older version, which knew less', () => {
    const old = { stick: 'fixed', feel: { touch: 2 }, keys: { jump: ['KeyJ'] } }
    expect(settingsFrom(old)).toEqual({ ...usual, ...old, feel: { ...usual.feel, touch: 2 } })
  })

  it('may be from a newer version, which knew more', () => {
    const more = { version: 9, tilt: true, side: { ...mine.side, folded: 'left' }, feel: { ...mine.feel, tilt: 2 } }
    const keys = { ...mine.keys, fly: ['KeyF'] }
    expect(settingsFrom({ ...mine, ...more, keys })).toEqual(mine)
  })

  it('may be any garbage: there is always something to play with, and never an error', () => {
    let state = 6
    /** Below `n`, as if by chance, but the same in every run. */
    const roll = (n: number) => {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
      return Math.floor((state / 2 ** 32) * n)
    }
    const scraps = [null, true, 0, -1, 0.5, 1e9, -1e9, '', '1', 'left', 'hold', '__proto__']
    const words = ['__proto__', 'toString', 'valueOf', 'length', 'u', 'size', 'jump', 'upright', '0', '1']
    const some = <T>(make: () => T) => Array.from({ length: roll(4) }, make)
    const garbage = (depth = 0): unknown => {
      const kind = depth < 4 ? roll(3) : 0
      if (kind === 1) return some(() => garbage(depth + 1))
      if (kind === 2) return Object.fromEntries(some(() => [words[roll(words.length)], garbage(depth + 1)]))
      return scraps[roll(scraps.length)]
    }
    /** A copy with garbage in some places. */
    const spoil = (v: unknown): unknown => {
      if (!roll(12)) return garbage()
      if (Array.isArray(v)) return v.map(spoil)
      if (!v || typeof v !== 'object') return v
      return Object.fromEntries(Object.entries(v).map(([name, x]) => [name, spoil(x)]))
    }
    const wrong: string[] = []
    for (let i = 0; i < 100; i++) {
      const text = JSON.stringify(spoil(mine))
      try {
        const settings = settingsFrom(JSON.parse(text))
        const mended = JSON.stringify(settings)
        const found: string[] = flaws(settings)
        if (JSON.stringify(settingsFrom(JSON.parse(mended))) !== mended) found.push('not the same the next time')
        if (found.length) wrong.push(`${found} from ${text}`)
      } catch (e) {
        wrong.push(`${e} from ${text}`)
      }
    }
    expect(wrong.slice(0, 2)).toEqual([])
  })
})

describe('a number', () => {
  type Row = [name: string, stored: (n: unknown) => object, from: (s: Settings) => number]
  const speeds = ['horizontal', 'vertical', 'touch', 'mouse', 'stick', 'aimed'] as const
  it.each<Row>([
    ['size', size => ({ size }), s => s.size],
    ['size for one hand', size => ({ one: { size } }), s => s.one.size],
    ['opacity', n => ({ opacity: { sideways: n } }), s => s.opacity.sideways],
    ['dead', dead => ({ dead }), s => s.dead],
    [
      'size of one button',
      size => ({ moved: { upright: { jump: { u: 1, v: 1, size } } } }),
      s => s.moved.upright.jump!.size,
    ],
    ...speeds.map((name): Row => [`speed, ${name}`, n => ({ feel: { [name]: n } }), s => s.feel[name]]),
  ])('stops at both ends, and anything else is as usual: %s', (_, stored, from) => {
    const read = (n: unknown) => from(settingsFrom(stored(n)))
    const [least, most, normal] = [read(-1e9), read(1e9), read(undefined)]
    // With 0 a button could not be seen or hit, and nobody could look around. Below 0 a drag would turn the wrong way.
    expect(least).toBeGreaterThan(0)
    expect(most).toBeGreaterThan(least)
    for (const end of [least, most]) expect(flaws(settingsFrom(stored(end)))).toEqual([])
    const inside = [least, least + 0.01, normal, most - 0.01, most]
    expect(inside.map(read)).toEqual(inside)
    expect([least - 0.01, 0, -1, most + 0.01].map(read)).toEqual([least, least, least, most])
    // A text can hold a number that is too big for a computer. It becomes endless.
    for (const none of [JSON.parse('1e999'), null, '2', [2], true]) expect(read(none)).toBe(normal)
  })
})

describe('chosen keys and buttons', () => {
  it('can be none at all, and then nothing does it', () => {
    const { keys, pad } = settingsFrom({ keys: { jump: [] }, pad: { jump: [] } })
    expect([keys, pad]).toEqual([{ jump: [] }, { jump: [] }])
  })

  it('are the usual ones when not one of the chosen can be read', () => {
    const stored = settingsFrom({ keys: { jump: [42, null] }, pad: { jump: ['A'] } })
    const bindings = new Bindings(
      () => stored,
      () => true,
    )
    expect(bindings.keys('jump')).toEqual(actions.jump.keys)
    expect(bindings.buttons('jump')).toEqual(actions.jump.pad)
  })

  it('lose only those that cannot be a key or a button', () => {
    const keys = { jump: ['KeyJ', 42, null, '', 'two words', ['KeyK'], 'x'.repeat(1000), 'Numpad0'] }
    const pad = { jump: [0, -1, 1.5, '3', null, [4], 1e9, 17] }
    expect(settingsFrom({ keys, pad })).toEqual({
      ...usual,
      keys: { jump: ['KeyJ', 'Numpad0'] },
      pad: { jump: [0, 17] },
    })
  })

  it('belong to something that a player can do', () => {
    const all = (v: string) => `{"jump":[${v}],"fly":[${v}],"toString":[${v}],"__proto__":[${v}],"wave":${v}}`
    const { keys, pad } = settingsFrom(JSON.parse(`{"keys":${all('"KeyJ"')},"pad":${all('7')}}`))
    expect([Object.entries(keys), Object.entries(pad)]).toEqual([[['jump', ['KeyJ']]], [['jump', [7]]]])
  })

  it('are a handful for one action, and not thousands', () => {
    const { keys } = settingsFrom({ keys: { jump: Array.from({ length: 5000 }, (_, i) => `Key${i}`) } })
    expect(keys.jump!.slice(0, 2)).toEqual(['Key0', 'Key1'])
    expect(keys.jump!.length).toBeLessThan(10)
  })

  it('can be a comma or a letter with an accent, on a tablet that does not tell where its keys are', () => {
    for (const key of [',', '-', 'é', 'ж']) {
      const preferences = new Preferences(browser())
      const chosen = codeOf({ code: '', key })
      preferences.change({ keys: { jump: [chosen] } })
      expect(preferences.now.keys, key).toEqual({ jump: [chosen] })
    }
  })
})

describe('controls that were moved', () => {
  it('lose only those without a place', () => {
    const text = `{"jump":{"u":40,"v":120,"size":1.5},"duck":{"u":"40","v":10,"size":1},"menu":{"u":1,"size":1},
      "bag":null,"more":[1,2],"stick":{"u":1e999,"v":3,"size":1}}`
    const { moved } = settingsFrom({ moved: { upright: JSON.parse(text), sideways: 'nonsense' } })
    expect(moved).toEqual({ upright: { jump: { u: 40, v: 120, size: 1.5 } }, sideways: {} })
  })
})

describe('gamepads that were introduced', () => {
  const axes = [
    [0, 1],
    [1, -1],
    [2, 1],
    [63, -1],
  ]
  const buttons = [3, -1, 63]
  const good = { axes, buttons }
  const [, ...three] = axes
  it.each([
    ['nothing', null],
    ['a text', '0123'],
    ['only axes', { axes }],
    ['only buttons', { buttons }],
    ['one axis too few', { axes: three, buttons }],
    ['one axis too many', { axes: [...axes, [4, 1]], buttons }],
    ['an empty place', { axes: [null, ...three], buttons }],
    ['an axis without a direction', { axes: [[0], ...three], buttons }],
    ['half a direction', { axes: [[0, 0.5], ...three], buttons }],
    ['an axis below -1', { axes: [[-2, 1], ...three], buttons }],
    ['a name for an axis', { axes: [['x', 1], ...three], buttons }],
    ['a direction that is no number', { axes: [[0, { toString: 1 }], ...three], buttons }],
    ['half a button', { axes, buttons: [0, 1.5] }],
    ['a button below -1', { axes, buttons: [-2] }],
  ])('are forgotten when they make no sense, and the others stay: %s', (_, broken) => {
    expect(settingsFrom({ pads: { broken, good } }).pads).toEqual({ good })
  })

  it('may have less than others: -1 is a stick or a button that this one does not have', () => {
    const simple = { axes: [axes[0], axes[1], [-1, 1], [-1, 1]], buttons: [0, -1] }
    expect(settingsFrom({ pads: { simple } }).pads).toEqual({ simple })
  })
})

describe('the side of the stick', () => {
  const left = { upright: 'left', sideways: 'left' }
  const right = { upright: 'right', sideways: 'right' }
  const both: Held[] = ['upright', 'sideways']

  it.each(both)('changes for both ways of holding the phone when they agree, and changes back: %s', held => {
    const preferences = new Preferences(browser())
    preferences.swap(held)
    expect(preferences.now.side).toEqual(right)
    expect(both.map(way => preferences.sideOf(way))).toEqual(['right', 'right'])
    preferences.swap(held)
    expect(preferences.now.side).toEqual(left)
  })

  it.each(both)('changes only for the way it is held when they do not have to agree: %s', held => {
    const preferences = new Preferences(browser())
    preferences.setSameSide(false, held)
    preferences.swap(held)
    expect(preferences.now.side).toEqual({ ...left, [held]: 'right' })
    preferences.setSide(held, 'right')
    expect(preferences.now.side).toEqual({ ...left, [held]: 'right' })
    preferences.swap(held)
    expect(preferences.now.side).toEqual(left)
  })

  it.each(both)('is the one in use for both ways as soon as they have to agree: %s', held => {
    const other = held === 'upright' ? 'sideways' : 'upright'
    const preferences = new Preferences(browser())
    preferences.setSameSide(false, held)
    preferences.setSide(held, 'right')
    preferences.setSameSide(true, held)
    expect(preferences.now).toEqual({ ...usual, side: right })
    preferences.setSameSide(false, held)
    preferences.setSide(held, 'left')
    expect(preferences.sideOf(other)).toBe('right')
    preferences.setSameSide(true, held)
    expect(preferences.now).toEqual(usual)
  })

  it('stays where it is when the two no longer have to agree', () => {
    const preferences = new Preferences(browser())
    preferences.swap('upright')
    preferences.setSameSide(false, 'upright')
    expect(preferences.now).toEqual({ ...usual, side: right, sameSide: false })
  })

  it('goes by the hand: the better thumb has the buttons, and the other one the stick', () => {
    const preferences = new Preferences(browser())
    const hands = () => both.map(held => preferences.handOf(held))
    expect(hands()).toEqual(['right', 'right'])
    for (const [hand, side] of [
      ['left', right],
      ['left', right],
      ['right', left],
    ] as const) {
      preferences.setHand('upright', hand)
      expect([hands(), preferences.now]).toEqual([[hand, hand], { ...usual, side }])
    }
  })

  it('goes by the hand only for the way the phone is held, when the two do not have to agree', () => {
    const preferences = new Preferences(browser())
    preferences.setSameSide(false, 'upright')
    preferences.setHand('sideways', 'left')
    expect(preferences.now.side).toEqual({ upright: 'left', sideways: 'right' })
    expect(both.map(held => preferences.handOf(held))).toEqual(['right', 'left'])
  })

  it('takes nothing else with it: a drag to the right still turns right', () => {
    const preferences = new Preferences(browser(mine))
    preferences.swap('upright')
    expect(preferences.now).toEqual({ ...mine, side: left })
  })
})

describe('one hand', () => {
  it.each(['right', 'left'] as const)('is the one that had the buttons, the first time: %s', hand => {
    const preferences = new Preferences(browser())
    preferences.setHand('upright', hand)
    preferences.setHands('one', 'upright')
    expect([preferences.only, preferences.half]).toEqual([hand, hand])
  })

  it('stays the one that they have chosen, also after a while with two', () => {
    const preferences = new Preferences(browser())
    preferences.setHands('one', 'upright')
    preferences.changeOne({ hand: 'left' })
    preferences.setHands('two', 'upright')
    expect(preferences.only).toBeUndefined()
    preferences.setHands('one', 'upright')
    expect(preferences.only).toBe('left')
  })

  it('has wishes of its own. With two hands everything is as it was', () => {
    const preferences = new Preferences(browser({ side: { upright: 'right', sideways: 'right' }, size: 1.25 }))
    const before = preferences.now
    preferences.setHands('one', 'upright')
    preferences.changeOne({ hand: 'right', size: 2, moves: 'arrows', keeps: false, helps: false, fire: 'toggle' })
    preferences.changeOne({ moved: { upright: { jump: { u: 1, v: 2, size: 1 } }, sideways: {} } })
    preferences.setHands('two', 'upright')
    expect({ ...preferences.now, hands: undefined, one: before.one }).toEqual(before)
  })

  it('of which somebody has only told their gamepad counts for the screen as well, and the other way round', () => {
    const preferences = new Preferences(browser())
    preferences.change({ half: 'left' })
    expect([preferences.only, preferences.half]).toEqual(['left', 'left'])
    preferences.setHands('one', 'upright')
    expect(preferences.now.one.hand).toBe('left')
    // Both have a word of their own now.
    preferences.changeOne({ hand: 'right' })
    expect([preferences.only, preferences.half]).toEqual(['right', 'left'])
    preferences.change({ half: 'both' })
    expect([preferences.only, preferences.half]).toEqual(['right', 'both'])
    preferences.setHands('two', 'upright')
    preferences.change({ half: 'right' })
    expect([preferences.only, preferences.half]).toEqual([undefined, 'right'])
  })
})

describe('setting back', () => {
  /** What belongs together for a player. */
  const parts: Record<Section, (keyof Settings)[]> = {
    one: ['one'],
    touch: ['side', 'sameSide', 'stick', 'edgeSprint', 'aimByTouch'],
    layout: ['size', 'opacity', 'moved'],
    look: ['feel'],
    keys: ['keys', 'duck', 'sprint', 'aim'],
    pad: ['pad', 'halves', 'dead', 'pads', 'vibration'],
    comfort: ['contrast', 'calm', 'diagnostics'],
  }
  const sections = Object.keys(parts) as Section[]
  /** Whoever plays with one hand has no more hands afterwards, and still cannot push a stick. */
  const stays = { hands: mine.hands, half: mine.half, one: { ...usual.one, hand: 'left', moves: 'tap' } } as const
  const without = (...which: Section[]) => ({
    ...mine,
    ...Object.fromEntries(which.flatMap(section => parts[section].map(name => [name, usual[name]]))),
    one: which.includes('one') ? stays.one : mine.one,
  })

  it.each(sections)('one part leaves all others alone, also after a reload: %s', section => {
    const shelf = browser(mine)
    const preferences = new Preferences(shelf)
    preferences.reset(section)
    expect(preferences.now).toEqual(without(section))
    expect(new Preferences(shelf).now).toEqual(without(section))
  })

  it('can be done for several parts at once, and for everything', () => {
    const preferences = new Preferences(browser(mine))
    preferences.reset('look', 'pad')
    expect(preferences.now).toEqual(without('look', 'pad'))
    preferences.reset(...sections)
    expect(preferences.now).toEqual({ ...usual, ...stays })
  })
})

describe('whoever watches', () => {
  it('hears the settings at once and after each change, until they have enough', () => {
    const preferences = new Preferences(browser())
    const heard: number[][] = []
    const stop = preferences.watch(s => heard.push([s.size, preferences.now.size]))
    preferences.change({ size: 1.25 })
    preferences.reset('layout')
    stop()
    stop()
    preferences.change({ size: 1.5 })
    expect(heard).toEqual([1, 1.25, 1].map(size => [size, size]))
  })

  it('hears the newest in the end, also when somebody answers a change with another one', () => {
    const preferences = new Preferences(browser())
    let last = 0
    preferences.watch(s => {
      if (s.size > 1.25) preferences.change({ size: 1.25 })
    })
    preferences.watch(s => {
      last = s.size
    })
    preferences.change({ size: 1.5 })
    expect([preferences.now.size, last]).toEqual([1.25, 1.25])
  })
})

describe('a browser', () => {
  it('that keeps nothing: the settings last as long as the page', () => {
    const preferences = new Preferences({ get: () => '', set: () => false })
    let heard = usual
    preferences.watch(s => {
      heard = s
    })
    preferences.swap('upright')
    preferences.change({ size: 1.25 })
    expect(preferences.now).toEqual({ ...usual, side: { upright: 'right', sideways: 'right' }, size: 1.25 })
    expect(heard).toEqual(preferences.now)
  })

  it('that lets nobody look: the game starts all the same', () => {
    const get = () => {
      throw new Error('Access is denied for this document')
    }
    expect(new Preferences({ get, set: () => false }).now).toEqual(usual)
  })

  it('never gets nonsense to keep, whatever is wished for', () => {
    const shelf = browser(mine)
    new Preferences(shelf).change({ size: Number.NaN, stick: 'flying' as 'fixed' })
    expect(new Preferences(shelf).now).toEqual({ ...mine, size: usual.size, stick: usual.stick })
  })
})

describe('less movement of the camera', () => {
  it('is what the system says, until the player decides', () => {
    const shelf = browser()
    for (const calm of [true, false]) expect(new Preferences(shelf, calm).now.calm).toBe(calm)
    new Preferences(shelf, true).change({ calm: false })
    expect(new Preferences(shelf, true).now.calm).toBe(false)
    new Preferences(shelf, false).change({ calm: true })
    expect(new Preferences(shelf, false).now.calm).toBe(true)
  })

  it('is what the system says when nothing is stored about it', () => {
    expect(new Preferences(browser({ size: 1.25 }), true).now).toEqual({ ...usual, size: 1.25, calm: true })
  })

  it('still follows the system after the player has changed something else', () => {
    const shelf = browser()
    new Preferences(shelf, false).change({ size: 1.25 })
    // Later they have told their phone that movement makes them sick.
    expect(new Preferences(shelf, true).now.calm).toBe(true)
  })

  it('is what the system says again after it was set back', () => {
    const preferences = new Preferences(browser(), true)
    preferences.change({ calm: false })
    preferences.reset('comfort')
    expect(preferences.now.calm).toBe(true)
  })
})
