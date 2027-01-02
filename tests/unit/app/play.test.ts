// @vitest-environment happy-dom
/**
 * What happens in the game when you press something. The page, its controls, lists and windows are the real ones.
 * Of the realm there is only what they ask about. The browser of these tests has no layout and gives nobody the mouse,
 * so both are played here.
 */
import * as THREE from 'three/webgpu'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BuildBar } from '../../../web/src/app/build-bar.ts'
import { ControlsWindow } from '../../../web/src/app/controls-window.ts'
import { sure } from '../../../web/src/app/dialogs.ts'
import { $ } from '../../../web/src/app/dom.ts'
import { Home } from '../../../web/src/app/home.ts'
import { fade } from '../../../web/src/app/hud.ts'
import { Play } from '../../../web/src/app/play.ts'
import { store } from '../../../web/src/app/store.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import { Builder, colors } from '../../../web/src/game/build.ts'
import { Car } from '../../../web/src/game/cars.ts'
import type { Session } from '../../../web/src/game/session.ts'
import { type ActionId, actionIds, actions, type Context, works } from '../../../web/src/input/actions.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import { buttonName, keyName } from '../../../web/src/input/names.ts'
import type { Ride } from '../../../web/src/input/ride.ts'
import { type Moves, type Settings, usual } from '../../../web/src/input/settings.ts'
import { bodyFrom } from '../../../web/src/input/stance.ts'
import { Armoury, type Player } from '../../../web/src/practice/armoury.ts'
import { city } from '../../helpers/ride.ts'
import { eachWithANewPage, field, hold, pad, screen } from '../input/setup.ts'
import { openPage } from './setup.ts'

eachWithANewPage()

let controls: Controls
let play: Play
let home: Home
let bar: BuildBar
let settings: ControlsWindow
let travel: Travel
let s: Session
let ann: Player
/** What the realm was told, and what was built. */
let log: string[]
/** The first one is a taxi, two metres in front of you. Others sit on these seats of it. Behind you is a PeerGate. */
let cars: Car[]
let taken: number[]
/** The element that has the mouse. */
let owner: Element | null

const words = (all: object) => String(Object.values(all).filter(v => v !== undefined && Object(v) !== v))

/** A realm, as far as the page asks about it. */
function realm(name = 'Meadow', description = '') {
  cars = [new Car({ id: 'taxi', kind: 'car', text: 'taxi', pos: [0, 0, -2] })]
  taken = []
  const group = new THREE.Group()
  group.position.set(0, 0.9, 3)
  const gate = { title: '<b>Island</b>', thing: { pos: group.position.toArray() }, group }
  return {
    address: `realm:${name}`,
    closed: '',
    realm: { name, description, terrain: { size: 900 } },
    can: new Set(['duck', 'seats', 'horn']),
    canBuild: true,
    position: new THREE.Vector3(0, 0.9, 0),
    objects: { gates: new Map([['gate', gate]]), carIn: (slot: number) => cars[slot], mine: undefined },
    // Nothing is in the way of your eyes.
    client: { cars_near: () => Uint16Array.from(cars.keys()), stance: () => 1, ray: () => [] },
    taken: (car: Car) => new Set(car === cars[0] ? taken : []),
    send: (message: object) => log.push(words(message)),
    playEmote: (id: number) => log.push(`emote,${id}`),
  } as unknown as Session
}

/** One hand does everything on the screen, and gets about like this. */
const single = (moves: Moves = 'stick', more: Partial<Settings['one']> = {}): Partial<Settings> => ({
  hands: 'one',
  one: { ...usual.one, moves, ...more },
})

/** A phone, or a computer with a mouse. The armoury has weapons, a bag and a chest, without a realm around them. */
type Visit = { computer?: boolean; size?: number[]; armoury?: boolean; wish?: Partial<Settings>; first?: boolean }

/** Somebody opens the page and enters a realm, as in web/src/main.ts. */
function visit({ computer, size = computer ? [1280, 800] : [390, 844], armoury, wish = {}, first }: Visit = {}) {
  openPage()
  localStorage.clear()
  store.set('controls', JSON.stringify(wish))
  if (!first) for (const known of ['touch', 'keys', 'pad', 'build']) store.set(`knows-${known}`, '1')
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: !computer && query.includes('coarse') }))
  Object.assign(screen, { width: size[0], height: size[1] })
  const root = $('play')
  Object.defineProperty(root, 'clientWidth', { get: () => screen.width })
  Object.defineProperty(root, 'clientHeight', { get: () => screen.height })
  root.requestPointerLock = vi.fn(async () => {})
  owner = null
  controls = new Controls({ root, probe: $('safe'), shelf: store })
  travel = { busy: false, leads: () => true } as unknown as Travel
  for (const what of ['through', 'respawn'] as const) travel[what] = () => void log.push(what)
  home = new Home(travel, controls, 'Ann')
  bar = new BuildBar(new Builder(), travel, new THREE.PerspectiveCamera())
  for (const what of ['place', 'remove', 'turn'] as const)
    vi.spyOn(bar, what).mockImplementation(() => void log.push(what))
  settings = new ControlsWindow(controls)
  play = new Play(controls, travel, home, bar, settings)
  ann = new Armoury().player()
  if (armoury) controls.mechanics = ann
  log = []
  arrive()
}
/** They are let in, as in web/src/app/travel.ts. */
function arrive(next = realm()) {
  travel.session = s = next
  controls.reborn(0)
  home.close()
  play.arrived()
  frame()
}

beforeEach(() => {
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => owner })
  document.exitPointerLock = () => give(null)
  // The buttons over the game have a place in their style. All else is in a slanting row: every way leads somewhere.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const { left, top, width, height } = (this as HTMLElement).style
    const [x, y, w, h] = [left, top, width, height].map(Number.parseFloat)
    if (this.id === 'play') return new DOMRect(0, 0, screen.width, screen.height)
    const at = 60 * [...document.querySelectorAll('*')].indexOf(this)
    return w ? new DOMRect(x, y, w, h) : new DOMRect(at, at, 50, 50)
  })
})

/** The browser gives the mouse to the game, or takes it back. */
function give(to: Element | null) {
  owner = to
  document.dispatchEvent(new Event('pointerlockchange'))
}
/** A picture is drawn, as in web/src/app/loop.ts. */
function frame(ms = 100) {
  vi.advanceTimersByTime(ms)
  controls.frame(ms / 1000)
  if (travel.session?.objects && !travel.session.closed && !travel.busy) play.frame(travel.session)
}
/** What the simulation is told in its next step: sideways, forwards, and the buttons. */
function told(speed = 0, here: Partial<Ride> = {}) {
  frame()
  const { x, z, buttons } = controls.read(play.body, { ...field, speed, ...here })
  return [x, -z || 0, buttons]
}
/** You sit in the taxi now, or stand beside it again. */
function ride(seat?: number) {
  s.driving = seat === undefined ? undefined : { car: 0, seat, heading: 1, speed: 0 }
  s.objects.mine = s.driving && cars[0]
  frame()
}
const places = { foot() {}, build: () => bar.set(true), driver: () => ride(0), passenger: () => ride(1) }
type Place = keyof typeof places
function go(place: Place) {
  bar.set(false)
  ride()
  places[place]()
  frame()
}

/** A key goes to what has the focus. False when the page keeps it from the browser. */
function key(code: string, more: KeyboardEventInit = {}, type = 'keydown') {
  const e = new KeyboardEvent(type, { code, key: code.replace('Key', ''), bubbles: true, cancelable: true, ...more })
  return document.activeElement!.dispatchEvent(e)
}
/** Holds it until the keyboard repeats it. */
const type = (code: string) => [key(code), key(code, { repeat: true }), key(code, {}, 'keyup')]
function roll(deltaY: number) {
  $('view').dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true }))
  vi.advanceTimersByTime(300)
}
/** The first finger is on the glass, and the second one on buttons. */
function finger(type: string, clientX: number, clientY: number, on: Element = $('view')) {
  const isPrimary = on === $('view')
  const more = { pointerId: isPrimary ? 1 : 2, pointerType: 'touch', clientX, clientY, isPrimary }
  on.dispatchEvent(new PointerEvent(type, { ...more, bubbles: true, cancelable: true }))
}
function tap(id: string, types = ['pointerdown', 'pointerup']) {
  const { x, y, width, height } = $(id).getBoundingClientRect()
  for (const type of types) finger(type, x + width / 2, y + height / 2, $(id))
  frame()
}
const touchGlass = () => ['pointerdown', 'pointerup'].map(type => finger(type, screen.width / 2, 300))
/** Holds a button of the gamepad for a moment, or else pushes its stick to the side and back. */
function press(button = -1, more: Partial<Gamepad> = {}) {
  const held = pad(button < 0 ? 0.6 : 0, 0, button)
  for (const now of [pad(), held, held, pad()]) {
    hold({ ...now, ...more })
    frame(20)
  }
}

/** The buttons over the game that you see. */
const buttons = () => ([...$('pads').children] as HTMLButtonElement[]).filter(b => !b.hidden)
const button = (does: ActionId) => buttons().find(b => b.dataset.do === does)
const says = (e?: Element, what = 'span') => e?.querySelector(`${what}:not([hidden])`)?.textContent ?? ''
const lines = () => [...$('sheet').querySelectorAll<HTMLButtonElement>('.lines button')]
/** A line of the list that is open. */
const line = (what: string) => lines().find(b => [b.dataset.id, says(b)].includes(what))!
const rect = (id: string) => {
  const { x, y, width, height } = $(id).getBoundingClientRect()
  return [x, y, width, height]
}
/** Opens the list of all actions, and says what is in it. */
function more() {
  controls.intents.press('more', 'touch', 'test')
  return lines().map(b => b.dataset.id as ActionId)
}
/** What lies over the game, from the bottom to the top. */
function over() {
  const open = (id: string) => $<HTMLDialogElement>(id).open
  const title = (id: string) => open(id) && $(id).querySelector('h2')!.textContent
  const windows = ['settings', 'editor'].filter(open)
  const chat = document.activeElement === $('chat-text') && 'chat'
  return [home.isOpen && 'menu', title('sheet'), ...windows, title('dialog'), chat].filter(Boolean)
}
const hint = () => ($('hint').classList.contains('on') ? $('hint').textContent! : '')
const aboutMouse = () => ($('grab').hidden ? '' : $('grab').textContent!)
const context = () => controls.intents.context

/** What the keys, or the buttons of the gamepad, are called that do this here. */
function names(id: ActionId, here: Context) {
  const { bindings, intents, using } = controls
  const { can } = intents
  const wheel = { 'wheel up': 'Wheel up', 'wheel down': 'Wheel down' }
  const rolls = (['wheel up', 'wheel down'] as const).filter(way => bindings.mouse(way, here, can) === id)
  if (using.device === 'pad')
    // Each button is asked what it does, because on half a gamepad an action can have another one than usual.
    return Array.from({ length: 16 }, (_, b) => b).flatMap(b =>
      bindings.button(b, here, can) === id ? buttonName(b, using.brand) : [],
    )
  return [
    ...bindings.keys(id).flatMap(k => (bindings.key(k, here, can) === id ? keyName(k) : [])),
    ...rolls.map(way => wheel[way]),
  ]
}
/** Goes to every place in realms of every kind, and collects what is wrong there. */
function everywhere(look: (here: Context) => string[]) {
  const wrong: string[] = []
  for (const kind of ['usual', 'with a weapon', 'with both arms full', 'where nothing goes'])
    for (const place of Object.keys(places) as Place[]) {
      controls.mechanics = kind.startsWith('with ') ? ann : undefined
      ann.carried = kind === 'with both arms full' ? { id: 'barrel', name: 'barrel' } : undefined
      if (kind === 'where nothing goes') Object.assign(s, { can: new Set(), canBuild: false })
      go(place)
      wrong.push(...look(context()).map(what => `${kind}, ${place}: ${what}`))
      play.sheet.close()
    }
  return wrong
}

/** What a single hand does without a button of that name and without the list, or cannot do. */
const otherwise: Record<Moves, ActionId[]> = {
  stick: ['previousPiece', 'nextPiece'],
  arrows: ['previousPiece', 'nextPiece', 'auto', 'go', 'reverse'],
  // Every drag looks around.
  tap: ['previousPiece', 'nextPiece', 'look'],
}

const devices: [string, Visit, (() => void)?][] = [
  ['a phone of 390 x 844', {}],
  ['a phone of 844 x 390', { size: [844, 390] }],
  ['a phone of 320 x 568', { size: [320, 568] }],
  ['a phone of 568 x 320', { size: [568, 320] }],
  ...(['stick', 'arrows', 'tap'] as const).flatMap(moves =>
    [
      [402, 714],
      [874, 402],
      [320, 454],
    ].map((size): [string, Visit] => [
      `a phone of ${size.join(' x ')} for one hand: ${moves}`,
      { size, wish: single(moves) },
    ]),
  ),
  ['a phone with a gamepad', {}, press],
  ['a phone with a gamepad in the left hand', { wish: { half: 'left' } }, press],
  ['a phone with a gamepad in the right hand', { wish: { half: 'right' } }, press],
  ['a computer', { computer: true }],
  ['a computer with a gamepad', { computer: true }, press],
]

describe('each action', () => {
  /** Everything that can change when you press something. */
  function facts(): Record<string, unknown> {
    const { zoom, yaw, pitch, auto, alone } = controls
    const { stride, cruise } = alone
    const own = { going: stride.going, looks: stride.looks, keep: cruise.keep }
    return { zoom, yaw, pitch, auto, ...own, piece: bar.piece.name, building: bar.on, over: over().join() }
  }
  /** The way that a computer has for it: its key, the wheel, the gamepad, or else the list of all actions. */
  function use(id: ActionId) {
    const { keys: [code] = [], mouse, pad: [button] = [], label } = actions[id]
    if (code) return type(code)
    if (mouse) return roll(mouse === 'wheel up' ? -100 : 100)
    if (button !== undefined) return press(button)
    more()
    line(label).click()
  }
  /** The same for a single hand on the screen: its button, or else that list. */
  function thumb(id: ActionId) {
    const b = button(id)
    if (b) return tap(b.id)
    more()
    line(actions[id].label).click()
  }
  type Row = [id: ActionId, where: Place | 'armoury', ...effects: string[]]
  const table: Row[] = [
    ['interact', 'foot', 'sit,0,0,1'],
    ['choose', 'foot', 'over: What do you want to do?'],
    ['menu', 'foot', 'over: menu'],
    ['more', 'foot', 'over: Actions'],
    ['invite', 'foot', 'over: Invite people to Meadow'],
    ['settings', 'foot', 'over: settings'],
    ['chat', 'foot', 'over: chat'],
    ['respawn', 'foot', 'respawn'],
    ['recenter', 'passenger', 'yaw: 1', 'pitch: -0.1'],
    ['eyes', 'foot', 'zoom: 0'],
    ['nearer', 'foot', 'zoom: 4.7'],
    ['farther', 'foot', 'zoom: 6.3'],
    ['auto', 'foot', 'auto: true'],
    ['build', 'foot', 'building: true'],
    ...(['wave', 'dance', 'cheer', 'yes', 'no', 'clap'] as const).map((id, i): Row => [id, 'foot', `emote,${i}`]),
    ['place', 'build', 'place'],
    ['remove', 'build', 'remove'],
    ['turnPiece', 'build', 'turn'],
    ['previousPiece', 'build', 'piece: PeerGate'],
    ['nextPiece', 'build', 'piece: Wall'],
    ['pieces', 'build', 'over: What do you want to build?'],
    ['horn', 'driver', 'horn'],
    ['exit', 'driver', 'out,0,1'],
    ['seat', 'driver', 'over: Seats'],
    ['inventory', 'armoury', 'over: What you carry'],
    ['slots', 'armoury', 'over: What do you want in your hands?'],
    ['mode', 'armoury', 'over: How should it fire?'],
    ['reload', 'armoury', 'reload'],
    ['previousWeapon', 'armoury', 'weapon,-1'],
    ['nextWeapon', 'armoury', 'weapon,1'],
    ['secondary', 'armoury', 'secondary'],
    ['drop', 'armoury', 'drop carried,barrel'],
    ...Array.from({ length: 10 }, (_, i): Row => [`slot${i + 1}` as ActionId, 'armoury', `equip,${i + 1}`]),
  ]
  /** What only somebody with one hand has. */
  const alone: Row[] = [
    ['auto', 'foot', 'going: 2'],
    ['look', 'foot', 'looks: true'],
    ['look', 'build', 'looks: true'],
    ['turnRound', 'foot', 'yaw: turned'],
    ['go', 'driver', 'keep: 9'],
    ['reverse', 'driver', 'keep: -2'],
    ['turnRound', 'driver', 'keep: 9'],
  ]
  it.each(table)('does its thing once: %s (%s)', async (id, where, ...effects) => {
    visit({ computer: true, armoury: where === 'armoury' })
    go(where === 'armoury' ? 'foot' : where)
    ann.carried = { id: 'barrel', name: 'barrel' }
    controls.pitch = 0.5
    const before = facts()
    use(id)
    await vi.advanceTimersByTimeAsync(0)
    const asked = ann.asked.map(({ request, revision, ...what }) => words(what))
    const changed = Object.entries(facts()).filter(([what, now]) => now !== before[what])
    expect([...log, ...asked, ...changed.map(pair => pair.join(': '))]).toEqual(effects)
    expect(play.last?.id).toBe(id)
  })

  it.each(alone)('does its thing once for a single hand: %s (%s)', (id, where, ...effects) => {
    visit({ wish: single() })
    go(where as Place)
    const before = facts()
    thumb(id)
    frame(300)
    controls.read(play.body, field)
    const changed = Object.entries(facts()).filter(([what, now]) => now !== before[what])
    const seen = changed.map(([what, now]) =>
      what === 'yaw' ? `yaw: ${Math.abs(Math.abs(Number(now)) - Math.PI) < 0.01 ? 'turned' : now}` : `${what}: ${now}`,
    )
    expect(seen).toEqual(effects)
    expect(play.last?.id).toBe(id)
  })

  it('is a gesture also for whoever crouches', () => {
    visit({ computer: true })
    play.body = bodyFrom(1 + 2)
    for (const gesture of ['wave', 'dance', 'cheer', 'yes', 'no', 'clap'] as const) use(gesture)
    expect([log, hint()]).toEqual([[0, 1, 2, 3, 4, 5].map(id => `emote,${id}`), ''])
  })

  it('counts as the last one only when something is behind it', () => {
    visit({ computer: true })
    use('recenter')
    controls.onAction('jump', 'keys')
    expect(play.last?.id).toBe('recenter')
  })

  it('has something behind it when it can be pressed', () => {
    const lists = ['confirm', 'dismiss', 'up', 'down', 'toLeft', 'toRight', 'previousTab', 'nextTab']
    const known = new Set<string>([...[...table, ...alone].map(([id]) => id), ...lists])
    expect(actionIds.filter(id => actions[id].kind === 'press' && !known.has(id))).toEqual([])
  })

  it('is not offered when there is nothing behind it in this page, whatever a host says', () => {
    visit()
    Object.assign(s, { can: new Set([...s.can, 'inventory', 'secondary']) })
    type('KeyB')
    frame()
    expect([bar.on, !!button('inventory')]).toEqual([true, false])
  })

  it('that moves the camera ends at your eyes, or 14 metres behind you', () => {
    visit({ computer: true })
    const ends = [100, -100].map(way => {
      for (let i = 0; i < 30; i++) roll(way)
      return controls.zoom
    })
    type('KeyN')
    expect([...ends, controls.zoom]).toEqual([14, 0, 5.5])
  })
})

describe('Back', () => {
  beforeEach(() => visit({ computer: true, armoury: true }))
  const ways = Object.entries({ Esc: () => type('Escape'), 'a gamepad': () => press(1) })
  /** In the order in which they can be opened. The start page also comes by itself, when the connection is gone. */
  const open: Record<string, () => unknown> = {
    Actions: more,
    menu: () => home.open(),
    settings: () => $('b-controls').click(),
    editor: () => settings.editor.open(),
    'Really?': () => sure('Really?', 'Yes', controls),
  }
  const piles = [[], ['Actions'], ['settings'], ['settings', 'editor']]
    .flatMap(windows => [windows, ['menu', ...windows]])
    .flatMap(pile => [pile, [...pile, 'Really?']])
  it.each(ways.flatMap(([name, back]) => piles.map(pile => [name, pile.join(), back, pile] as const)))(
    'closes only what lies on top, with %s: %s',
    (_, __, back, pile) => {
      for (const what of Object.keys(open)) if (pile.includes(what)) open[what]()
      for (let left = pile.length; left; left--) {
        expect(over()).toEqual(pile.slice(0, left))
        back()
      }
      expect([over(), context()]).toEqual([[], 'foot'])
    },
  )

  it.each(ways)('leads from a list to the one before, with %s', (_, back) => {
    // Here a gamepad needs View for the bag. It finds the list of all actions behind this one.
    press(12)
    line('More actions').click()
    const seen = [1, 2].map(() => [over(), back()][0])
    expect([...seen, over()]).toEqual([['Actions'], ['What do you want to do?'], []])
  })

  it.each(ways)('gives up a journey when there is a button for that, and nothing on top, with %s', (_, back) => {
    more()
    const stop = vi.fn()
    travel.busy = true
    void fade(true, 'On the way')
    back() // closes the list
    back() // finds no button yet
    void fade(true, 'On the way', stop)
    expect([over(), stop.mock.calls]).toEqual([[], []])
    back()
    expect(stop).toHaveBeenCalledOnce()
  })

  it('does not lead out of the start page while you are in no realm', () => {
    travel.session = undefined
    home.open()
    type('Escape')
    expect(over()).toEqual(['menu'])
  })

  it('does nothing else while its button is still held, which also ducks', () => {
    more()
    hold(pad())
    frame()
    hold(pad(0, 0, 1))
    expect([told(), told(), over()]).toEqual([[0, 0, 0], [0, 0, 0], []])
  })
})

describe('the chat', () => {
  beforeEach(() => visit({ computer: true }))
  const field = () => $<HTMLInputElement>('chat-text')
  /** The browser sends the line when you press Enter in it. */
  const enter = () => key('Enter') && $('chat').dispatchEvent(new Event('submit', { cancelable: true }))

  it.each(['KeyT', 'Enter'])('opens with %s, which is not written into it', code => {
    expect([key(code), over(), key(code, { repeat: true })]).toEqual([false, ['chat'], false])
    key(code, {}, 'keyup')
    expect(key('KeyT')).toBe(true)
    // With this, somebody who writes Japanese only takes back a word.
    key('Escape', { isComposing: true })
    expect(over()).toEqual(['chat'])
  })

  it('says what you wrote when you press Enter, and leads back', () => {
    for (const text of ['Hello <b>all</b>', '   ']) {
      type('KeyT')
      expect(field().value).toBe('')
      field().value = text
      expect(enter(), 'the browser must not load the page again').toBe(false)
    }
    expect([log, over(), $('chat').className]).toEqual([['chat,Hello <b>all</b>'], [], ''])
  })

  it.each<[string, () => unknown]>([
    ['Esc', () => key('Escape')],
    ['Enter', enter],
    ['a gamepad', () => press(1)],
  ])('leads back with %s, and the game gets the mouse again if it had it', (_, leave) => {
    const ask = vi.mocked($('play').requestPointerLock)
    type('KeyT')
    leave()
    expect([over(), log, ask.mock.calls]).toEqual([[], [], []])
    $('grab').click()
    give($('play'))
    type('KeyT')
    expect(owner).toBeNull()
    leave()
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('counts from the moment in which somebody clicks into its line, so no letter is a key of the game', () => {
    $('chat').classList.add('open')
    field().focus()
    expect(context()).toBe('chat')
  })

  it('is closed by a finger on the game, which does nothing else, but not by one on the chat', () => {
    more()
    line('Say something').click()
    finger('pointerdown', 50, 20, field())
    expect([over(), $('chat').className]).toEqual([['chat'], 'open'])
    finger('pointerdown', 100, 700)
    finger('pointermove', 100, 600)
    expect([over(), $('chat').className, told()]).toEqual([[], '', [0, 0, 0]])
  })
})

describe('the word for a key', () => {
  const sony = { id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)' }
  it.each<[string, string, () => unknown]>([
    ['E', 'V', () => {}],
    ['J', 'U', () => controls.preferences.change({ keys: { interact: ['KeyJ'], recenter: ['KeyU'] } })],
    ['X', 'R3', () => press()],
    ['Square', 'R3', () => press(-1, sony)],
    ['', '', touchGlass],
  ])('is %j beside the button, and %j in a list that is open, by what they use', (beside, inside, happens) => {
    visit({ computer: true })
    more()
    happens()
    frame()
    expect(says(line('recenter'), 'kbd')).toBe(inside)
    play.sheet.close()
    frame()
    expect(says(button('interact'), 'kbd')).toBe(beside)
  })

  it('is the one they have chosen also where the mouse shows more about a button', () => {
    visit({ computer: true, wish: { keys: { build: ['KeyU'] } } })
    expect($('b-build').title).not.toContain('(B)')
  })

  it.each<[string, Visit, string[]]>([
    ['nothing', {}, []],
    ['a weapon', { armoury: true }, ['F', 'X']],
    ['a weapon and a key of their own', { armoury: true, wish: { keys: { fire: ['KeyG'] } } }, ['G', 'X']],
  ])('is in the note about the mouse if it does something here: with %s', (_, who, keys) => {
    visit({ computer: true, ...who })
    document.dispatchEvent(new Event('pointerlockerror'))
    frame()
    expect(aboutMouse()).toMatch(/does not give the mouse.*drag to look/)
    expect(aboutMouse().match(/\b[A-Z]\b/g) ?? []).toEqual(keys)
  })

  it.each<[string, Visit['wish'], string]>([
    ['the arrows in few words', {}, 'use the arrow keys'],
    [
      'each key when they have others',
      { keys: { turnLeft: ['KeyJ'], turnRight: ['KeyL'] } },
      'use J Up arrow L Down arrow',
    ],
  ])('are named for looking around without a mouse: %s', (_, wish, words) => {
    visit({ computer: true, wish })
    document.dispatchEvent(new Event('pointerlockerror'))
    frame()
    expect(aboutMouse()).toContain(`drag to look, or ${words}`)
  })

  it.each(devices)('is only there when it does that here: %s', (_, who, uses) => {
    visit(who)
    uses?.()
    const wrong = everywhere(here => {
      const beside = buttons().map(b => [b.dataset.do, says(b, 'kbd')])
      more()
      const all = [...beside, ...lines().map(b => [b.dataset.id, says(b, 'kbd')])] as [ActionId, string][]
      const lies = all.filter(([id, word]) => word && !names(id, here).includes(word))
      return lies.map(([id, word]) => `${word} for ${actions[id].label}`)
    })
    expect(wrong).toEqual([])
  })
})

describe('the list of all actions', () => {
  /** The quick slots have a list of their own. */
  const others = /^(slot\d+|more)$/
  /** Nobody has a weapon in their hands and a barrel in their arms. So one or the other gets only a no. */
  const refused = (id: ActionId) =>
    !!controls.mechanics && (ann.carried ? /^(reload|previousWeapon|nextWeapon)$/ : /^drop$/).test(id)
  it.each(devices)('has everything that has no button, and nothing that does nothing: %s', (_, who, uses) => {
    visit(who)
    uses?.()
    const wrong = everywhere(here => {
      const all = actionIds.filter(id => !others.test(id) && !refused(id) && works(id, here, controls.intents.can))
      const { using, preferences } = controls
      const ways = preferences.only ? otherwise[preferences.now.one.moves] : []
      // By touch, the next test looks for the quick slots.
      const byTouch = (id: ActionId) => !button(id) && id !== 'slots' && !ways.includes(id)
      const without = all.filter(
        // What is held is done with a stick, a finger or a key, and has a test of its own.
        id => actions[id].kind === 'press' && (using.device === 'touch' ? byTouch(id) : !names(id, here).length),
      )
      // A line for what there is to do here also says to which thing.
      const list = more().map(id => id.split(' ')[0] as ActionId)
      const missing = without.filter(id => !list.includes(id)).map(id => `no way to ${id}`)
      return [...missing, ...list.filter(id => !all.includes(id)).map(id => `${id} does nothing`)]
    })
    expect(wrong).toEqual([])
  })

  it.each<[string, Partial<Settings>, boolean[]]>([
    ['one on the gamepad, two on the screen', { hands: 'two', half: 'right' }, [false, true]],
    ['two on the gamepad, one on the screen', { ...single(), half: 'both' }, [true, false]],
  ])('has what only one hand can use just while one hand plays: %s', (_, wish, [byTouch, byPad]) => {
    visit({ wish })
    const alone = (place: Place) => {
      go(place)
      const there = more().filter(id => actions[id].needs === 'alone')
      play.sheet.close()
      return there.length > 0
    }
    expect((['foot', 'driver'] as const).map(alone)).toEqual([byTouch, byTouch])
    press()
    expect(controls.using.device).toBe('pad')
    expect((['foot', 'driver'] as const).map(alone)).toEqual([byPad, byPad])
  })

  it('leads to your quick slots by touch while your hands are empty, because there is no weapon to press', () => {
    visit({ armoury: true })
    ann.ask({ request: 9, revision: 1, action: 'unequip', id: 'pistol' })
    frame()
    expect(more()).toContain('slots')
  })

  it('has your bag by touch while you build, because the way out of that stands in its place', () => {
    visit({ armoury: true })
    expect([more().includes('inventory'), !!button('build')]).toEqual([false, false])
    play.sheet.close()
    go('build')
    expect([!!button('inventory'), says(button('build'))]).toEqual([false, 'Done'])
    expect(more()).toContain('inventory')
  })

  it.each([
    [1, []],
    [1.5, ['boost', 'exit']],
    [2, ['boost', 'horn']],
  ])('has what is on the screen but too far away for the thumb of a single hand: size %d', (size, far) => {
    visit({ size: [402, 874], wish: single('stick', { size }) })
    go('driver')
    const buttons = (['boost', 'exit', 'horn'] as const).filter(id => button(id))
    const list = more()
    expect(buttons.filter(id => list.includes(id))).toEqual(far)
    expect([!!button('menu'), list.includes('menu')]).toEqual([true, true])
  })

  it('is not needed to stop building: Done does it, and a second tap there does not open the bag', () => {
    visit({ armoury: true })
    go('build')
    const { x, y, width, height } = $('done').getBoundingClientRect()
    const again = (id: string) => {
      for (const type of ['pointerdown', 'pointerup']) finger(type, x + width / 2, y + height / 2, $(id))
      controls.frame(0.05)
      play.frame(s)
    }
    again('done')
    expect([context(), bar.on, rect('bag')]).toEqual(['foot', false, [x, y, width, height]])
    again('bag')
    expect(over()).toEqual([])
    frame(500)
    again('bag')
    expect(over()).toEqual(['What you carry'])
  })

  it('goes on building until you choose something for your hands, also when that was in them before', async () => {
    visit({ computer: true, armoury: true })
    const now = async () => {
      await vi.advanceTimersByTimeAsync(0)
      frame()
      return [ann.weapon?.name, context(), play.builds]
    }
    go('build')
    expect(await now()).toEqual(['Pistol', 'build', true])
    // There is nothing in this one.
    type('Digit9')
    expect(await now()).toEqual(['Pistol', 'build', true])
    for (const [code, name] of [
      ['Digit1', 'Pistol'],
      ['Digit2', 'Rifle'],
      ['Digit2', 'Rifle'],
    ]) {
      go('build')
      type(code)
      expect(await now(), code).toEqual([name, 'foot', false])
    }
    // From the bag.
    go('build')
    ann.ask({ request: 99, revision: ann.revision, action: 'equip', id: 'bow' })
    expect(await now()).toEqual(['Bow', 'foot', false])
  })

  it('has a button to put down what you carry, on a computer as well, where nothing else names the key', () => {
    for (const computer of [true, false]) {
      visit({ computer, armoury: true })
      expect(button('drop')).toBeUndefined()
      ann.carried = { id: 'barrel', name: 'barrel' }
      frame()
      expect(says(button('drop'))).toBe('Drop')
      expect(says(button('drop'), 'kbd')).toBe(computer ? 'G' : '')
      expect(button('fire')).toBeUndefined()
    }
  })

  it('does not fire when somebody taps Drop twice, although Fire is there by then', async () => {
    visit({ armoury: true })
    ann.carried = { id: 'barrel', name: 'barrel' }
    frame()
    const presses = () => {
      controls.read(play.body)
      return controls.pull!.presses
    }
    tap('main')
    await vi.advanceTimersByTimeAsync(0)
    frame()
    expect([ann.carried, says($('main'))]).toEqual([undefined, 'Fire'])
    tap('main')
    expect(presses()).toBe(0)
    frame(500)
    tap('main')
    expect(presses()).toBe(1)
  })

  it('has for one thumb what stands at the top of the screen, and for two thumbs it does not', () => {
    const top = (wish: Visit['wish']) => {
      visit({ armoury: true, wish })
      const all = [more()]
      play.sheet.close()
      bar.set(true)
      frame()
      all.push(more())
      return all.map(ids => ids.filter(id => /^(menu|slots|pieces|previous|next)/.test(id)))
    }
    expect(top({})).toEqual([['slots'], []])
    // A weapon has its name there, and Next beside Fire. The piece to build has its name at the thumb.
    expect(top(single())).toEqual([['previousWeapon', 'slots', 'menu'], ['menu']])
    line('menu').click()
    expect(over()).toEqual(['menu'])
  })

  it('has what there is to do here also for a single hand that builds, because the piece has that place', () => {
    visit({ wish: single() })
    expect([!!button('interact'), more().some(id => id.startsWith('interact'))]).toEqual([true, false])
    play.sheet.close()
    go('build')
    expect(button('interact')).toBeUndefined()
    more()
    line('Enter driver seat').click()
    expect([log, over()]).toEqual([['sit,0,0,1'], []])
    // The PeerGate behind them is the other thing.
    more()
    line('Choose what to do').click()
    expect(over()).toEqual(['What do you want to do?'])
    // With nothing there, there is no such line.
    play.sheet.close()
    cars = []
    s.objects.gates.clear()
    frame()
    expect(more().filter(id => /^(interact|choose)/.test(id))).toEqual([])
  })

  describe('on a screen so low that there is no room for the button', () => {
    /** The only line that has to do with what is here. */
    const here = () => lines().find(b => b.dataset.id!.startsWith('interact'))
    beforeEach(() => {
      visit({ size: [320, 360] })
      expect(button('interact')).toBeUndefined()
      more()
    })

    it('says what you would do, and does that', () => {
      expect([says(here()), says(here(), 'small')]).toEqual(['Enter driver seat', 'Taxi, 2.0 m away'])
      here()!.click()
      expect([log, over()]).toEqual([['sit,0,0,1'], []])
    })

    it.each([
      ['the line that is there now', () => here()!],
      ['the whole list', () => $('sheet')],
    ])('does nothing when that has changed while the finger was down, and the browser clicks on %s', (_, on) => {
      here()!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      taken = [0]
      frame()
      expect(says(here())).toBe('Enter passenger seat')
      on().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      expect([log, over()]).toEqual([[], ['Actions']])
    })

    it('has no such line when there is nothing to do', () => {
      cars = []
      s.objects.gates.clear()
      frame()
      expect(here()).toBeUndefined()
    })
  })

  it('stays open for the camera, which goes only a little each time', () => {
    visit()
    more()
    const before = controls.zoom
    const [near, far] = ['Camera nearer', 'Camera farther away'].map(text => () => line(text).click())
    for (const step of [far, far, far, near]) step()
    expect(controls.zoom).toBeCloseTo(before + 1.6)
    expect(over()).toEqual(['Actions'])
  })

  it('keeps a pedal down until a list opens again', () => {
    // So low that the handbrake has no button.
    visit({ size: [320, 460] })
    ride(0)
    more()
    line('Handbrake').click()
    expect([told()[2], told()[2]]).toEqual([1, 1])
    more()
    expect(told()).toEqual([0, 0, 0])
  })

  it('presses everything else once', () => {
    visit({ size: [320, 568], wish: { edgeSprint: false } })
    more()
    line('Sprint').click()
    key('KeyW')
    expect(told()).toEqual([0, 1, 2])
    key('KeyW', {}, 'keyup')
    more()
    line('auto').click()
    expect([told(), $('state').textContent]).toEqual([[0, 1, 0], 'Walking on by yourself'])
    go('build')
    more()
    line('Stop building').click()
    expect([context(), told(), $('state').textContent]).toEqual(['foot', [0, 0, 0], ''])
  })
})

describe('another list', () => {
  it('says what there is to do, how far away it is, and what the button would do', () => {
    visit({ armoury: true })
    cars = []
    ann.looks = 'take:lamp'
    frame()
    tap('choose')
    const seen = lines().map(b => [says(b), says(b, 'small'), b.getAttribute('aria-pressed')])
    expect(seen).toContainEqual(['Pick up oil lamp', 'oil lamp, 1.0 m away', 'true'])
    expect(seen).toContainEqual(['Travel through PeerGate', '<b>Island</b>, 3.0 m away', 'false'])
    expect(seen).toContainEqual(['Open door', 'Locked', 'false'])
    line('Open door').click()
    line('Pick up cellar key').click()
    expect([ann.asked, over()]).toMatchObject([[{ action: 'reach', id: 'take:key' }], []])
  })

  it('is gone through with a gamepad: the D-pad for its lines, the bumpers for its groups, South to choose', () => {
    visit({ computer: true, armoury: true })
    press(8)
    const seen = [13, 12, 15, 14, 5, 4].map(way => [press(way), says(document.activeElement!)][1])
    expect(seen).toEqual(['Rifle', 'Pistol', 'Rifle', 'Pistol', 'rounds × 60', 'Pistol'])
    press(0)
    expect(over()).toEqual(['Pistol'])
  })

  it('moves a slider on and on while they hold the cross of a gamepad, though each step is a new setting', () => {
    visit({ computer: true })
    press()
    settings.open('Looking')
    frame(20)
    const slider = $('settings').querySelector<HTMLInputElement>('input[type=range]')!
    slider.focus()
    const [from, step] = [slider.value, slider.step].map(Number)
    // What a browser does.
    vi.spyOn(slider, 'stepUp').mockImplementation(() => {
      slider.value = String(Number(slider.value) + step)
    })
    hold(pad(0, 0, 15))
    for (let i = 0; i < 150; i++) frame(17)
    expect((slider.valueAsNumber - from) / step).toBeGreaterThan(8)
  })

  it('lets you change seats, but not to where somebody sits', () => {
    visit({ computer: true })
    taken = [2]
    ride(0)
    type('KeyQ')
    const seen = lines().map(b => [says(b), b.getAttribute('aria-pressed'), says(b, 'small')].join())
    expect(seen.slice(0, 3)).toEqual([
      'Driver seat,true,',
      'Passenger seat,false,',
      'Back seat,false,Somebody is sitting there',
    ])
    line('Driver seat').click() // is where they are
    expect([log, over()]).toEqual([[], []])
    type('KeyQ')
    line('Back seat').click()
    line('Passenger seat').click()
    expect([log, over()]).toEqual([['sit,0,1,1'], []])
    type('KeyQ')
    ride() // the car is gone
    expect(lines().map(b => says(b))).toEqual(['More actions'])
    ride(0)
    s.objects.mine = undefined // they still sit in it, as far as the host has told
    frame()
    expect(lines().map(b => says(b))).toEqual(['More actions'])
  })

  it('lets you choose a piece to build', () => {
    visit()
    go('build')
    tap('item')
    expect(line('0').getAttribute('aria-pressed')).toBe('true')
    line('1').click()
    frame()
    expect(says(button('pieces'))).toBe('Wall')
  })

  it('lets you choose a colour for it', () => {
    visit()
    go('build')
    tap('item')
    const group = [...$('sheet').querySelectorAll('button')].find(b => b.textContent === 'Colours')!
    group.click()
    const [now, other] = [colors.Sand, colors.Blue].map(line)
    expect([now.getAttribute('aria-pressed'), other.getAttribute('aria-pressed')]).toEqual(['true', 'false'])
    other.click()
    expect(bar.color).toBe(colors.Blue)
  })

  it('is made anew when an answer has come, and not for every picture', () => {
    visit()
    more()
    play.interact.act()
    play.draw()
    const drawn = vi.spyOn(play.sheet, 'refresh')
    for (let i = 0; i < 5; i++) play.draw()
    expect(drawn).not.toHaveBeenCalled()
    travel.onAnswer(1)
    for (let i = 0; i < 5; i++) play.draw()
    expect(drawn).toHaveBeenCalledTimes(1)
  })

  it('does what you chose also where the browser says only a little later that the list has closed', () => {
    visit()
    const window = $<HTMLDialogElement>('sheet')
    window.close = () => {
      window.removeAttribute('open')
      setTimeout(() => window.dispatchEvent(new Event('close')))
    }
    more()
    line('auto').click()
    expect(controls.auto).toBe(true)
  })
})

describe('at a computer', () => {
  beforeEach(() => visit({ computer: true }))

  it('you get the mouse back when you begin to build, because you choose a piece with it', () => {
    $('grab').click()
    give($('play'))
    type('KeyB')
    expect([context(), owner]).toEqual(['build', null])
  })

  it('the buttons at the top say which key does the same, and there is one to build where you may', () => {
    const titles = () => [...$('actions').querySelectorAll('button')].filter(b => !b.hidden).map(b => b.title)
    expect(titles()).toEqual(['Build (B)', 'Invite friends', 'More actions (O)', 'Menu (Esc)'])
    s.canBuild = false
    controls.preferences.change({ keys: { more: [] } })
    frame()
    expect(titles()).toEqual(['Invite friends', 'More actions', 'Menu (Esc)'])
  })
})

describe('asking the host', () => {
  beforeEach(() => visit())
  it('is one request for a tap, and waits for the answer', () => {
    tap('use')
    tap('use')
    expect([log, $('use').getAttribute('aria-busy')]).toEqual([['sit,0,0,1'], 'true'])
    travel.onAnswer(1)
    frame()
    expect($('use').getAttribute('aria-busy')).toBeNull()
    $('use').click() // as a screen reader does it
    expect(log).toEqual(['sit,0,0,1', 'sit,0,0,2'])
  })

  it.each<[string, () => unknown]>([
    ['the taxi drives off', () => cars.pop()],
    ['somebody takes that seat', () => taken.push(0)],
    ['a list opens', more],
  ])('does not happen when %s before you let go of the button', (_, happens) => {
    tap('use', ['pointerdown'])
    happens()
    frame()
    tap('use', ['pointerup'])
    expect(log).toEqual([])
  })

  it('says why not: over the game, or in the list that covers it', () => {
    tap('use')
    travel.onAnswer(1, 'taken')
    expect(hint()).toMatch(/sitting there/)
    tap('use')
    more()
    travel.onAnswer(2, 'far')
    expect($('sheet').querySelector('.note')!.textContent).toMatch(/too far/)
  })

  it('leads from one set of buttons to the other: in, drive, change seats, out', () => {
    finger('pointerdown', 80, 700)
    finger('pointermove', 80, 500)
    expect(told()[1]).toBe(1)
    tap('use')
    ride(0)
    // The thumb that walked is still there, and must not steer.
    finger('pointermove', 180, 500)
    expect([told(), !!button('interact'), !!button('gas')]).toEqual([[0, 0, 0], false, true])
    tap('gas', ['pointerdown'])
    expect(told(5)).toEqual([0, 1, 0])
    tap('gas', ['pointerup'])
    tap('seat')
    line('Back seat').click()
    ride(2)
    expect([told(), !!button('gas')]).toEqual([[0, 0, 0], false])
    tap('exit')
    ride()
    expect([log, !!button('jump')]).toEqual([['sit,0,0,1', 'sit,0,2,2', 'out,0,3'], true])
  })

  it.each<[string, () => unknown]>([
    ['a list', more],
    ['a question', () => sure('Drop your crown?', 'Drop', controls)],
  ])('ends with the realm: %s about it is closed, and nothing is on its way or held in the next one', (_, open) => {
    go('build')
    type('KeyE')
    key('KeyW')
    open()
    arrive(realm('Island'))
    travel.onAnswer(1, 'taken')
    expect([over(), context(), told(), hint()]).toEqual([[], 'foot', [0, 0, 0], ''])
  })
})

describe('a single hand at the wheel', () => {
  /** The car goes like this for so long, in steps of the simulation. A slow phone draws every second one of them. */
  const goes = (steps: number, speed: number, here: Partial<Ride> = {}) => {
    s.driving!.speed = speed
    for (let i = 0; i < steps; i += 2) {
      controls.read(play.body, { ...field, speed, ...here })
      told(speed, here)
    }
  }
  const sets = (moves: Moves) => {
    visit({ wish: single(moves) })
    for (const known of [moves, `${moves} car`]) store.set(`knows-${known}`, '1')
    go('driver')
    tap(button(moves === 'arrows' ? 'gas' : 'go')!.id)
  }

  it('stops the car first when you want to get out, and you are out as soon as it stands', () => {
    sets('stick')
    goes(20, 9)
    tap('exit')
    expect([log, $('exit').hasAttribute('data-lit'), told(9)[1]]).toEqual([[], true, -1])
    goes(20, 1.2)
    expect(log).toEqual([])
    goes(2, 0.6)
    expect(log).toEqual(['out,0,1'])
    goes(20, 0)
    expect(log).toHaveLength(1)
  })

  it('stays in the car when you press that again', () => {
    sets('stick')
    goes(20, 9)
    tap('exit')
    goes(40, 5)
    tap('exit')
    goes(40, 0)
    expect([log, $('exit').hasAttribute('data-lit')]).toEqual([[], false])
  })

  /** The same with a controller in the right hand. Its trigger is Go. */
  const plugs = () => {
    visit({ wish: { half: 'right' } })
    press()
    for (const known of ['half', 'half car']) store.set(`knows-${known}`, '1')
    go('driver')
    press(7)
  }
  const starts = (by: Moves | 'controller') => (by === 'controller' ? plugs() : sets(by))
  /** What they press to drive back. */
  const backs = (by: Moves | 'controller') => {
    if (by === 'controller') return controls.alone.cruise.back()
    if (by !== 'arrows') return tap(button('reverse')!.id)
    // The lower one first ends what the upper one has begun.
    for (let i = 0; i < 2; i++) {
      tap(button('brake')!.id)
      frame(600)
    }
  }

  /** A house, and a red light behind which others wait. */
  const house = { far: () => 0 }
  const queue = { far: (_f: object, _w: object, _m: number, stays?: boolean) => (stays ? Number.POSITIVE_INFINITY : 0) }
  /** At the end of a street, on the right-hand lane. There are three of them, and the city ends beside the outer ones. */
  const end = (x: number) => ({ city: { blocks: 2, block: 62, road: 14 }, x: x + 2.38, z: -69, heading: 0 })
  /** On the way north in a street, in one of its lanes. Something stands there, or somebody who will drive on. */
  const street = (right: number, stands: boolean): Partial<Ride> => ({
    ...{ city: { blocks: 7, block: 62, road: 14 }, x: 38 + right, z: 10, heading: 0 },
    far: (_f: object, _w: object, _m: number, stays?: boolean) => (stands || !stays ? 1.5 : Number.POSITIVE_INFINITY),
  })
  const [own, other] = [2.38, -2.38]
  const back = {
    stick: 'Pull the stick back, or press Back. Then',
    controller: 'Pull the stick back, then',
    arrows: 'Press the lower arrow to drive back, then',
    tap: 'Press Back for a few seconds, then',
  }
  const away = {
    stick: `${back.stick} push it up and to one side.`,
    controller: `${back.controller} push it up and to one side.`,
    arrows: `${back.arrows} press the upper one and steer to one side.`,
    tap: `${back.tap} tap to one side.`,
  }
  /** In a street one push or press is enough. */
  const push = 'Push the stick to one side, and the car goes past it there.'
  const once = {
    stick: push,
    controller: push,
    arrows: 'Press an arrow to the side, and the car goes past it there.',
    tap: 'Tap to the left or right of it, and the car goes past it there.',
  }
  const waits = 'Something is in the way. The car goes on by itself as soon as it can.'
  const ways = ['stick', 'arrows', 'tap', 'controller'] as const
  type Stop = [(typeof ways)[number], string, Partial<Ride>, string]
  it.each<Stop>([
    ...ways.map((by): Stop => [by, 'a house', house, `Something is in the way. ${away[by]}`]),
    ...ways.map((by): Stop => [by, 'a red light', queue, waits]),
    ['stick', 'the last crossing', end(0), 'The street ends here. Steer to the left or right.'],
    ['controller', 'the last crossing', end(0), 'The street ends here. Steer to the left or right.'],
    ['arrows', 'the last crossing', end(0), 'The street ends here. Press an arrow to the left or right.'],
    ['tap', 'the last crossing', end(0), 'The street ends here. Tap to the left or right.'],
    ['stick', 'the corner on the right', end(76), 'The street ends here. Steer to the left.'],
    ['arrows', 'the corner on the left', end(-76), 'The street ends here. Press an arrow to the right.'],
    ...ways.map((by): Stop => [by, 'a car in the lane', street(own, true), `Something is in the way. ${once[by]}`]),
    ['arrows', 'a red light in the lane', street(own, false), waits],
    ['arrows', 'a parked car on that side', street(other, true), `Something is in the way. ${once.arrows}`],
  ])('hears why the car does not go on, and what to do about it: %s, %s', (by, _, here, words) => {
    starts(by)
    goes(88, 0, here)
    expect(hint()).toBe('')
    goes(6, 0, here)
    expect(hint()).toBe(words)
    // Four lines on the smallest phone.
    expect(words.length).toBeLessThan(112)
  })

  type Game = ReturnType<typeof city>
  /** They drive there in the simulation for so long. Gives all that they read, and in which second it appears. */
  const drives = (game: Game, seconds: number) => {
    const heard: [number, string][] = []
    let was = hint()
    for (let i = 0; i < seconds * 60; i++) {
      const { ride } = game
      s.driving!.speed = ride.speed
      const { x, z, buttons } = controls.read(play.body, ride)
      game.step(x, z, buttons)
      if (i % 6 === 0) frame()
      if (hint() !== was) heard.push([Math.round(i / 60), hint()])
      was = hint()
    }
    return heard
  }
  const parks = (id: string, x: number, z: number, turned = 0) => ({
    ...{ id, kind: 'car', pos: [38 + x, 0, z], rot: [0, turned, 0] },
  })
  /** Somebody stands before the car, with their nose to it or with their back. */
  const theirs = (turned: number) => {
    const game = city({ x: 38 + own, z: 8, heading: 0 }, { more: [parks('theirs', own, 0, turned)] })
    game.drives('theirs')
    return game
  }
  /** They have read that the car goes on by itself, longer than a minute ago. */
  const knows = () => {
    goes(94, 0, queue)
    expect(hint()).toBe(waits)
    goes(20, 8)
    frame(60_000)
    expect(hint()).toBe('')
  }

  it.each(ways.flatMap(by => [[by, 'nose to nose', 180, 7] as const, [by, 'before it in a queue', 0, 19] as const]))(
    'hears that the car goes on by itself, and later how to get past somebody who does not go away: %s, %s',
    (by, _, turned, seconds) => {
      for (const patient of [false, true]) {
        starts(by)
        if (patient) knows()
        const game = theirs(turned)
        const heard = drives(game, seconds + 2).filter(([, words]) => words)
        game.free()
        const past = [expect.closeTo(seconds, -0.5), `Something is in the way. ${once[by]}`]
        expect([patient, heard]).toEqual([patient, patient ? [past] : [[expect.closeTo(2, -0.5), waits], past]])
      }
    },
  )

  it.each(ways)(
    'reads no longer what to press once the car goes on, because that would mean something else: %s',
    by => {
      starts(by)
      const game = theirs(180)
      drives(game, 9)
      expect(hint()).toBe(`Something is in the way. ${once[by]}`)
      game.remove('theirs')
      drives(game, 1)
      expect([hint(), game.ride.speed > 1]).toEqual(['', true])
      game.free()
    },
  )

  it.each(ways)('can still finish reading that the car goes on by itself when it does so: %s', by => {
    starts(by)
    const game = theirs(180)
    drives(game, 3)
    expect(hint()).toBe(waits)
    game.remove('theirs')
    drives(game, 2)
    expect([hint(), game.ride.speed > 1]).toEqual([waits, true])
    game.free()
  })

  it.each(ways)('never hears at the kerb that they have to do anything about those who wait beside them: %s', by => {
    starts(by)
    knows()
    // The places before and behind them are taken, and the lane is full.
    const row = [-6, 0, 6].map(z => parks(`queue${z + 6}`, own, 20 + z))
    const game = city({ x: 43.6, z: 20, heading: 0 }, { more: [parks('a', 5.6, 13.5), parks('b', 5.6, 26.5), ...row] })
    game.drives(...row.map(({ id }) => id))
    // They know it, and read it once more when it takes long. That is no oftener than once in a minute.
    const heard = drives(game, 100).filter(([, words]) => words)
    expect(heard).toEqual([22, 82].map(at => [expect.closeTo(at, -0.5), waits]))
    game.free()
  })

  it.each(ways)('hears that the car has run against something that nobody saw coming: %s', by => {
    starts(by)
    goes(88, 0)
    expect(hint()).toBe('')
    goes(8, 0)
    expect(hint()).toBe(`The car cannot go on here. ${away[by]}`)
  })

  it('hears that also where the street ends, as long as the car has not got as far as that', () => {
    sets('arrows')
    // It would wait three metres farther on.
    goes(96, 0, { ...end(0), z: -65 })
    expect(controls.alone.lane.ends).toBe(true)
    expect(hint()).toBe(`The car cannot go on here. ${away.arrows}`)
  })

  it.each(ways)('hears that the Realm ends there, because nobody can see that: %s', by => {
    const words = `The Realm ends here. ${away[by]}`
    // With help the car stops before it, and without it only runs against that.
    for (const here of [house, {}]) {
      starts(by)
      s.driving!.heading = 0
      s.position.set(0, 0.9, -446)
      goes(88, 0, here)
      expect(hint()).toBe('')
      goes(8, 0, here)
      expect(hint()).toBe(words)
    }
  })

  it.each([
    ['stick', 'Steer to one side as the car goes on and back, or get out.'],
    ['tap', 'Tap beside what is in the way, or press Get out.'],
  ] as const)('hears that there is no room before the car nor behind it: %s', (by, words) => {
    starts(by)
    goes(20, 0)
    controls.alone.tight = true
    goes(88, 0)
    expect(hint()).toBe(`There is hardly any room here. ${words}`)
  })

  it.each([
    ['stick', 'Push the stick up.'],
    ['controller', 'Push the stick up.'],
    ['arrows', 'Press the upper arrow.'],
    ['tap', 'Tap the way ahead.'],
  ] as const)('hears on the way back that something is behind the car: %s', (by, what) => {
    for (const here of [house, {}]) {
      starts(by)
      goes(20, 0)
      backs(by)
      goes(88, 0, here)
      expect(hint()).toBe('')
      goes(8, 0, here)
      expect(hint()).toBe(`Something is behind the car. ${what}`)
    }
  })

  it.each([0, 1])('hears that also when the pictures come at an odd step, and each time that it stops: %i', odd => {
    sets('stick')
    const wonders = () => {
      for (let i = 0; i < odd; i++) controls.read(play.body, { ...field, ...house })
      goes(96, 0, house)
      return hint()
    }
    expect(wonders()).toMatch(/^Something is in the way/)
    vi.advanceTimersByTime(8000)
    // It gets on, and stands again.
    goes(10, 5)
    expect(hint()).toBe('')
    expect(wonders()).toMatch(/^Something is in the way/)
  })

  it('hears it again after a minute while the car stands there, and something else at once', () => {
    sets('stick')
    /** For how many tenths of a second one can read it. */
    const reads = (seconds: number, here: Partial<Ride>) =>
      Array.from({ length: seconds * 10 }, () => [goes(2, 0, here), hint()][1]).filter(Boolean)
    expect(new Set(reads(20, house))).toEqual(new Set([`Something is in the way. ${away.stick}`]))
    expect(reads(38, house)).toEqual([])
    expect(reads(10, house).length).toBeGreaterThan(30)
    expect(reads(3, end(0))).toContain('The street ends here. Steer to the left or right.')
  })

  it('hears once that the car goes on by itself, and later what to do if it has not done so', () => {
    sets('stick')
    goes(94, 0, queue)
    expect(hint()).toBe(waits)
    vi.advanceTimersByTime(7000)
    // The next red light, and the one after that.
    for (let i = 0; i < 2; i++) {
      goes(20, 8)
      goes(600, 0, queue)
      expect(hint()).toBe('')
    }
    goes(610, 0, queue)
    expect(hint()).toBe(`Something is in the way. ${away.stick}`)
  })

  it.each([
    ['the city ends beside the street', () => (controls.alone.guide.nowhere = true), 'No street leads there'],
    [
      'there is no room on that side of what is in the way',
      () => (controls.alone.shut = 'side'),
      'There is no room to get past it on that side',
    ],
  ])('hears once for each time that they want to go there: %s', (_, wants, words) => {
    sets('tap')
    const { alone } = controls
    for (let i = 0; i < 2; i++) {
      wants()
      goes(2, 9)
      expect([hint(), alone.guide.nowhere, alone.shut]).toEqual([words, false, undefined])
      frame(5000)
      goes(2, 9)
      expect(hint()).toBe('')
    }
  })

  /** They want to get past what stands there, on the left. */
  const wants = (here: Partial<Ride>) =>
    controls.alone.tap({ x: 0, y: 0, z: 0, far: true }, -0.3, { ...field, ...here })

  it.each([
    ['stick', 'Choose Turn round under Actions.'],
    ['controller', 'Choose Turn round under More actions.'],
    ['arrows', 'Choose Turn round under Actions.'],
    ['tap', 'Choose Turn round under Actions.'],
  ] as const)('hears that the whole street is closed, and is not told to press once more there: %s', (by, what) => {
    const closed = street(own, true)
    starts(by)
    goes(96, 0, closed)
    expect(hint()).toBe(`Something is in the way. ${once[by]}`)
    wants(closed)
    const heard = Array.from({ length: 700 }, () => [goes(2, 0, closed), hint()][1]).filter(Boolean)
    expect(new Set(heard)).toEqual(new Set([`There is no room to get past it. ${what}`]))
    // Once at once, and once more after a minute.
    expect(heard.length).toBeGreaterThan(80)
    expect(heard.length).toBeLessThan(160)
  })

  it('hears nothing about driving back while the car only lets others drive past, however long that takes', () => {
    const here = {
      ...street(own, true),
      // It stands in the lane, and others come towards them in the one beside it.
      far({ x }: { x: number }, way: { z: number }, _: number, stays?: boolean) {
        if (way.z > 0) return Number.POSITIVE_INFINITY
        return x > 39 ? 5.9 : x < 37 && !stays ? 20 : Number.POSITIVE_INFINITY
      },
    }
    sets('tap')
    goes(96, 0, here)
    wants(here)
    expect(controls.alone.lane.round?.side).toBe(-1)
    frame(8000)
    const heard = Array.from({ length: 700 }, () => [goes(2, 0, here), hint()][1]).filter(Boolean)
    expect(controls.alone.lane.yields).toBeGreaterThan(0)
    expect(new Set(heard)).toEqual(new Set([waits]))
  })

  it('reads at the top where the car is about to go, on both sides of something as well', () => {
    sets('arrows')
    const { alone } = controls
    const top = () => [frame(), $('state').textContent][1]
    expect(top()).toBe('')
    alone.aside = -1
    expect(top()).toBe('Going past it on the left')
    alone.aside = 0
    alone.lane.round = { side: 1, line: 5 }
    expect(top()).toBe('Going past it on the right')
    alone.lane.round = undefined
    alone.guide.turning = { side: 1, way: { x: 0, z: -1 }, middle: { x: 38, z: -38 } }
    expect(top()).toBe('Turning right at the next crossing')
  })
})

describe('the first lesson', () => {
  const thumbs = (walks: string, looks: string) => `Your ${walks} thumb walks, your ${looks} thumb looks around`
  const byKeys = 'W A S D to walk, Space to jump, E to do what a button says, Esc for menu and help'
  const byPad = 'Left stick to walk, right stick to look around, A to jump, X to do what a button says, Menu for menu'

  /** What they read a moment after they have arrived. */
  function read(ms = 400, next = realm()) {
    arrive(next)
    frame(ms)
    return hint()
  }

  it.each<[string, Visit, string]>([
    ['a phone', {}, thumbs('left', 'right')],
    ['a phone, left-handed', { wish: { side: { upright: 'right', sideways: 'right' } } }, thumbs('right', 'left')],
    ['a computer', { computer: true }, byKeys],
  ])('comes once at %s, after what the realm says about itself', (_, who, lesson) => {
    visit({ ...who, first: true })
    expect(read(5000, realm('Island', 'Sand and palm trees'))).toBe('')
    frame(200)
    expect(hint()).toContain(lesson)
    frame(10_000)
    expect(read()).toBe('')
  })

  it('comes once for each kind of device', () => {
    visit({ computer: true, first: true })
    const said = [() => type('KeyV'), press, touchGlass, press, touchGlass].map(uses => {
      frame(10_000)
      uses()
      frame(400)
      return hint()
    })
    expect(said).toEqual(['', expect.stringContaining(byPad), expect.stringContaining(thumbs('left', 'right')), '', ''])
    expect(read()).toBe('')
  })

  it('is about the gamepad also at a phone', () => {
    visit({ first: true })
    expect(read()).toContain(thumbs('left', 'right'))
    frame(10_000)
    press()
    frame(400)
    expect(hint()).toContain('Left stick to walk, right stick to look around')
  })

  it.each<[Moves, RegExp, RegExp]>([
    ['stick', /^Push the stick up to walk, to the side to turn\./, /^Press Go\. The car drives on by itself/],
    ['arrows', /^The upper arrow walks/, /^The upper arrow sets off, .* The lower one stops\.$/],
    ['tap', /^Tap the ground, and you walk there\./, /^Tap the ground, and the car drives there\./],
  ])(
    'is about one hand for whoever plays with one, and about a car once they sit in one: %s',
    (moves, walks, drives) => {
      visit({ first: true, wish: single(moves) })
      expect(read()).toMatch(walks)
      frame(10_000)
      expect(hint()).toBe('')
      ride(0)
      frame(1400)
      expect(hint()).toMatch(drives)
      frame(10_000)
      // Once each.
      ride()
      frame(2000)
      ride(0)
      frame(2000)
      expect(hint()).toBe('')
    },
  )

  it.each<[Moves, RegExp]>([
    [
      'tap',
      /^Press Go\. A tap on the left or right makes the car turn that way at the next crossing, one in the middle goes straight on\./,
    ],
    ['arrows', /The lower one stops\. An arrow to the side makes the car turn that way at the next crossing\.$/],
  ])('is about the streets for whoever drives in a city: %s', (moves, words) => {
    visit({ first: true, wish: single(moves) })
    Object.assign(s.realm, { city: { blocks: 7, block: 62, road: 14 } })
    ride(0)
    frame(1400)
    expect(hint()).toMatch(words)
  })

  it.each<[Moves, string]>([
    ['stick', 'The car drives on by itself, '],
    ['tap', 'A tap on the left or right '],
  ])('does not send anybody to Go whose car goes already: %s', (moves, words) => {
    visit({ first: true, wish: single(moves) })
    Object.assign(s.realm, { city: { blocks: 7, block: 62, road: 14 } })
    ride(0)
    controls.alone.cruise.go()
    frame(1400)
    expect(hint().startsWith(words)).toBe(true)
  })

  it('promises whoever wants no help, or no speed that stays, nothing of that', () => {
    const says = (wish: Partial<Settings>) => {
      visit({ first: true, wish })
      Object.assign(s.realm, { city: { blocks: 7, block: 62, road: 14 } })
      ride(0)
      frame(1400)
      return hint()
    }
    expect(says(single('arrows', { helps: false }))).toMatch(/The lower one stops\.$/)
    expect(says(single('stick', { keeps: false }))).toBe(
      'Push the stick up to drive, to the side to steer. The car rolls out when you let go.',
    )
  })

  it.each([
    ['right', 'RT', 'Y', 'RT', 'RB'],
    ['left', 'LT', 'D-pad Up', 'LT', 'LB'],
  ] as const)('names the buttons that the %s hand reaches on a gamepad', (half, on, more, go, brake) => {
    visit({ first: true, wish: { half } })
    press()
    frame(1400)
    const list = `${more} has everything else, and there ${on} chooses`
    expect(hint()).toBe(`Stick up to walk, to the side to turn. ${on} walks on by itself. ${list}.`)
    frame(10_000)
    ride(0)
    frame(1400)
    expect(hint()).toBe(`${go} sets off. The car drives on by itself, and the stick only steers. ${brake} brakes.`)
  })

  it('is that the screen goes dark on a phone with a controller, once and as long as only a tap can change that', () => {
    visit()
    let needs = false
    play.needsTap = () => needs
    const read = () => {
      frame(500)
      return hint()
    }
    press()
    expect(read()).toBe('')
    needs = true
    // Whoever plays with their thumbs has touched it.
    touchGlass()
    expect(read()).toBe('')
    press()
    frame()
    expect(read()).toBe('Tap the screen once. Then it stays on while you play with the controller.')
    frame(10_000)
    expect(read()).toBe('')
    // A computer keeps its screen on by itself, or not, as its owner wants it.
    visit({ computer: true })
    play.needsTap = () => true
    press()
    frame()
    expect(read()).toBe('')
  })

  it('comes after the news that the browser does not know their gamepad, and both can be read in peace', () => {
    visit({ computer: true, first: true })
    press(3, { id: 'Twin USB Joystick', mapping: '' })
    // Every tenth of a second, what they read. A word that is gone after a moment helps nobody.
    const all = Array.from({ length: 250 }, () => [frame(), hint()][1])
    const read = [...new Set(all.filter(Boolean))]
    expect(read).toEqual([expect.stringContaining('does not know this controller'), expect.stringContaining(byKeys)])
    // Nine seconds for each, and the second does not come before the first has gone.
    for (const text of read) expect(all.filter(t => t === text).length).toBeGreaterThanOrEqual(89)
  })

  it.each([0, 1])('waits while they sit in a car, where nobody walks: seat %i', seat => {
    visit({ first: true })
    arrive()
    ride(seat)
    frame(10_000)
    expect(hint()).toBe('')
    ride()
    frame(1000)
    expect(hint()).toContain(thumbs('left', 'right'))
  })

  it('waits while they build, so that they can read how that works', () => {
    visit({ computer: true, first: true })
    arrive()
    type('KeyB')
    const building = hint()
    expect(building).toContain('Choose a piece')
    frame(3000)
    expect(hint()).toBe(building)
    frame(10_000)
    expect(hint()).toBe('')
    type('KeyB')
    frame(1000)
    expect(hint()).toContain(byKeys)
  })

  it('does not wait in a car with the news about their gamepad', () => {
    visit({ computer: true })
    ride(0)
    press(3, { id: 'Twin USB Joystick', mapping: '' })
    frame(400)
    expect(hint()).toContain('does not know this controller')
  })

  it('waits for them while the start page covers the game', () => {
    visit({ first: true })
    home.open()
    frame(10_000)
    home.resume()
    frame(6000)
    expect(hint()).toContain('thumb walks')
  })
})

describe('what the game says', () => {
  beforeEach(() => visit({ computer: true }))

  it('is that you walk by yourself, for as long as you do', () => {
    const seen = [true, false].map(auto => {
      controls.auto = auto
      frame()
      return $('state').textContent
    })
    expect(seen).toEqual(['Walking on by yourself', ''])
  })

  it('is that there is no room to stand up, once for each time that you try', () => {
    const room = (bits: number) => {
      play.body = bodyFrom(bits)
      told()
      return [$('state').textContent, hint()]
    }
    const no = ['No room to stand up', 'There is no room to stand up here']
    expect(room(7)).toEqual(no)
    frame(3000)
    expect(room(7)).toEqual([no[0], ''])
    type('KeyC')
    expect(room(3)).toEqual(['', ''])
    type('KeyC')
    expect([room(3), room(7)]).toEqual([['', ''], no])
  })

  it('is how to give it the mouse, for as long as it needs it and has not got it', () => {
    const free = 'Click to look around with the mouse'
    const gets = () => [$('grab').click(), give($('play'))]
    const seen = [() => {}, gets, more, () => play.sheet.close(), press].map(happens => {
      happens()
      frame()
      return [aboutMouse(), $('target').textContent].join()
    })
    expect(seen).toEqual([`${free},Taxi`, ',Taxi', ',', `${free},Taxi`, ',Taxi'])
  })

  it('does not keep the focus when you click on it, or the space bar would press it again and not jump', () => {
    // The browser gives the focus to a button that is pressed with the mouse, unless the page prevents it.
    if ($('grab').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))) $('grab').focus()
    $('grab').click()
    document.dispatchEvent(new Event('pointerlockerror'))
    key('Space')
    expect(told()).toEqual([0, 0, 1])
  })

  it.each<[string, () => unknown, RegExp]>([
    ['the mouse', () => {}, /click to aim/],
    ['a gamepad', press, /^(?!.*(click|Esc)).*RT/],
    ['fingers, whose buttons say it themselves', touchGlass, /^$/],
    [
      'keys, where the browser does not give the mouse to the game',
      () => document.dispatchEvent(new Event('pointerlockerror')),
      /^(?!.*(click|Esc)).*F places it · X removes/,
    ],
  ])('is how to build with %s', (_, uses, how) => {
    uses()
    more()
    line('Build').click()
    expect(hint()).toMatch(how)
  })

  it('is where building ends, the first time that you build with your thumbs', () => {
    visit({ first: true })
    const begins = () => {
      more()
      line('Build').click()
      const said = hint()
      tap('done')
      frame(7000)
      return [said, context()]
    }
    expect(begins()).toEqual(['Place puts it there, and Done beside Actions ends building.', 'foot'])
    expect(begins()).toEqual([expect.not.stringContaining('Done'), 'foot'])
  })

  it('is only about keys that you have, when you have taken some of them away', () => {
    document.dispatchEvent(new Event('pointerlockerror'))
    for (const [keys, how] of [
      [{ previousPiece: [] }, 'F places it · X removes what you look at · B ends building'],
      [{ nextPiece: [], place: [] }, 'X removes what you look at · B ends building'],
    ] as const) {
      controls.preferences.change({ keys })
      type('KeyB')
      expect(hint()).toBe(how)
      type('KeyB')
    }
  })

  it('is which keys place and remove when the browser keeps the mouse, for as long as you build', () => {
    go('build')
    expect(aboutMouse(), 'you have it free on purpose').toBe('')
    document.dispatchEvent(new Event('pointerlockerror'))
    frame(9000)
    expect(aboutMouse()).toMatch(/drag to look, or use the arrow keys, F to place, X to remove\.$/)
    controls.preferences.change({ keys: { turnLeft: [], turnRight: [], lookUp: [], lookDown: [], remove: [] } })
    frame()
    expect(aboutMouse(), 'nothing without a key').toMatch(/Until then: drag to look, F to place\.$/)
  })

  it('is that the browser does not know a gamepad, once and where people see it', () => {
    home.open()
    press(3, { id: 'Twin USB Joystick', mapping: '' })
    expect(hint()).toBe('')
    home.resume()
    frame(1000)
    expect(hint()).toMatch(/does not know this controller.*Settings and help, Controller/)
    frame(9000)
    more()
    type('Escape')
    expect(hint()).toBe('')
  })
})

it.each([true, false])(
  'the game says that the controller is gone, for as long as it takes to read that (first time: %s)',
  first => {
    visit({ first })
    press(3)
    expect(controls.using.device).toBe('pad')
    hold()
    frame()
    expect(hint()).toMatch(/^The controller is gone.*Turn it on, then press any of its buttons twice\.$/)
    frame(8000)
    expect(hint()).toMatch(/^The controller is gone/)
    frame(3000)
    expect(hint()).not.toMatch(/controller is gone/)
    // On the start page it stands there anyway.
    press(3)
    travel.session = undefined
    hold()
    frame()
    expect(hint()).not.toMatch(/controller is gone/)
  },
)

describe('the words about a controller that is gone', () => {
  const words = /^The controller is gone/
  const note = () => $('sheet').querySelector('.note')!.textContent
  const gone = () => {
    hold()
    frame()
  }
  beforeEach(() => {
    visit({ first: false })
    press(3)
  })

  it('stand in the list that lies over the game', () => {
    more()
    gone()
    expect([note(), hint()]).toEqual([expect.stringMatching(words), ''])
  })

  it.each([false, true])('go as soon as one is used again (in a list: %s)', list => {
    if (list) more()
    gone()
    expect(list ? note() : hint()).toMatch(words)
    press(1)
    expect([note(), hint()]).toEqual(['', ''])
  })

  it('leave alone what has been said since', () => {
    gone()
    play.interact.tell('Locked', 5000)
    press(1)
    expect(hint()).toBe('Locked')
  })
})

it.each(['a phone', 'a computer'])('your weapon shows how it fires and how many rounds it has: %s', at => {
  visit({ computer: at === 'a computer', armoury: true })
  expect($('hud').textContent).toMatch(/Pistol\s*12\/60 single/)
})

it.each(['a phone', 'a computer'])('your lamp is there by its name, and has nothing to load or to aim: %s', at => {
  visit({ computer: at === 'a computer', armoury: true })
  ann.bag.push({ id: 'lamp', name: 'Oil lamp', group: 'Things', count: 1 })
  ann.ask({ request: 1, revision: ann.revision, action: 'equip', id: 'lamp' })
  frame()
  expect(says(button('slots'))).toBe('Oil lamp')
  expect([says(button('fire')), button('aim'), button('reload')]).toEqual([
    at === 'a computer' ? '' : 'Use',
    undefined,
    undefined,
  ])
})

describe('what counts at the moment', () => {
  beforeEach(() => visit({ computer: true }))
  it.each<[Context, string, () => unknown]>([
    ['foot', 'walk', () => {}],
    ['build', 'build', () => bar.set(true)],
    ['driver', 'drive, even if you were building', () => [bar.set(true), ride(0)]],
    ['passenger', 'ride along', () => ride(2)],
    ['inventory', 'look at a list', more],
    ['chat', 'write', () => type('KeyT')],
    ['menu', 'see the start page', () => home.open()],
    ['menu', 'set up the controls', () => settings.open()],
    ['menu', 'are asked something', () => sure('Really?', 'Yes', controls)],
    ['menu', 'are in no realm yet', () => Object.assign(s, { objects: undefined })],
    ['transfer', 'travel, whatever is open', () => [more(), Object.assign(travel, { busy: true })]],
    ['transfer', 'have lost the connection', () => Object.assign(s, { closed: 'Gone' })],
    ['menu', 'have lost it on the start page', () => [Object.assign(s, { closed: 'Gone' }), home.open()]],
    ['inactive', 'look at another page', () => vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)],
  ])('is %s while you %s', (now, _, happens) => {
    happens()
    frame()
    expect(context()).toBe(now)
  })

  it.each<[string, string[], () => unknown]>([
    ['is the menu', ['menu'], () => {}],
    ['stays the same while you build, because you need it for the pieces', [], () => bar.set(true)],
    ['stays the same if another window has it', [], () => vi.spyOn(document, 'hasFocus').mockReturnValue(false)],
  ])('%s when the mouse is taken from the game', (_, then, before) => {
    controls.mouse.grab()
    give($('play'))
    before()
    frame()
    give(null)
    expect(over()).toEqual(then)
  })

  it('brings the buttons for thumbs with a touch, and takes them away again with a key or a gamepad', () => {
    const seen = [() => {}, touchGlass, press, touchGlass, () => type('KeyV')].map(uses => {
      uses()
      frame()
      return !!button('jump')
    })
    expect(seen).toEqual([false, true, false, true, false])
  })

  it.each([
    ['both hands', 'both', { interact: 'X', choose: 'D-pad Up', seat: 'D-pad Up' }],
    ['the right hand', 'right', { interact: 'X' }],
    ['the left hand', 'left', { interact: 'D-pad Left' }],
  ] as const)('names nothing over the game that a gamepad in %s has no button for', (_, half, all) => {
    visit({ wish: { half } })
    press()
    const seen = () =>
      buttons().flatMap(b => {
        const id = b.dataset.do as ActionId
        return ['interact', 'choose', 'seat'].includes(id) ? [[id, says(b, 'kbd')]] : []
      })
    const afoot = seen()
    ride(0)
    expect(Object.fromEntries([...afoot, ...seen()])).toEqual(all)
  })

  it('takes the buttons for a mouse off a phone as well while a gamepad is used, but not off a computer', () => {
    const bare = (...uses: (() => unknown)[]) =>
      uses.map(use => {
        use()
        frame()
        return $('hud').classList.contains('bare')
      })
    expect(bare(touchGlass, press)).toEqual([false, false])
    visit({ armoury: true })
    expect(bare(() => {}, press, touchGlass, press)).toEqual([false, true, false, true])
  })

  it('brings them also when it was a list that somebody touched, and nothing lies on the picture before', () => {
    visit({ armoury: true })
    press()
    more()
    frame()
    expect(controls.using.device).toBe('pad')
    const close = $('sheet').querySelector('header button')!
    finger('pointerdown', 300, 300, close)
    ;(close as HTMLButtonElement).click()
    frame()
    expect([over(), controls.using.device, !!button('jump')]).toEqual([[], 'touch', true])
  })

  it.each<[string, () => unknown]>([
    ['a question', () => sure('Really?', 'Yes', controls)],
    ['the layout editor', () => settings.editor.open()],
  ])('is only what lies on top: behind %s, no part of the settings changes', (_, open) => {
    settings.open('Touch')
    const part = () => $('settings').querySelector('[aria-pressed="true"]')!.textContent
    press(5)
    expect(part()).toBe('Looking')
    open()
    press(5)
    expect(part()).toBe('Looking')
  })
})
