/** What happens in the game when you press something, whatever it was that you pressed. */
import { colors, palette } from '../game/build.ts'
import type { Session } from '../game/session.ts'
import { type ActionId, actionIds, actions, common, LISTED, works } from '../input/actions.ts'
import { moving, type Situation } from '../input/context.ts'
import type { Controls } from '../input/controls.ts'
import type { Device } from '../input/intents.ts'
import type { Slot } from '../input/layout.ts'
import { keyName, listed, shortWay } from '../input/names.ts'
import { type Body, bodyFrom } from '../input/stance.ts'
import type { Target } from '../input/targets.ts'
import { Bag } from './bag.ts'
import type { BuildBar } from './build-bar.ts'
import { type Buttons, buttonsFor, type Moment, placesFor } from './buttons.ts'
import { firstPerson } from './camera.ts'
import type { ControlsWindow } from './controls-window.ts'
import { invite } from './dialogs.ts'
import { $, attribute, say } from './dom.ts'
import { moveFocus, pressFocused, topmost } from './focus.ts'
import type { Home } from './home.ts'
import { hint, state } from './hud.ts'
import { Interact } from './interact.ts'
import { Overlay } from './overlay.ts'
import { type Line, type List, Sheet } from './sheet.ts'
import { store } from './store.ts'
import type { Travel } from './travel.ts'

const emotes = ['wave', 'dance', 'cheer', 'yes', 'no', 'clap'] as const
/** At the end of the list. What takes you away is the last of all, where no thumb hits it by accident. */
const last: readonly ActionId[] = ['eyes', 'recenter', 'menu', 'settings', 'respawn']
/** These stand at the top of the screen, where the only thumb would have to let go of the phone. */
const FAR: readonly Slot[] = ['menu', 'previous', 'item', 'next']
/** How far one step of the wheel moves the camera, in metres, and how far back it can go. */
const ZOOM = 0.8
const FARTHEST = 14
const USUAL = 5.5
/** After arriving, and until the next try when a window covers the words, in milliseconds. */
const SOON = 400
const LATER = 1000
/** How long the first words stay. */
const READ = 9000
export class Play {
  /** What the simulation last said about your body. */
  body: Body = bodyFrom(1)
  /** What you did last, for the diagnostics. */
  last?: { id: ActionId; device: Device; at: number }
  readonly interact: Interact
  readonly sheet: Sheet
  readonly overlay: Overlay
  readonly bag: Bag
  private controls: Controls
  private travel: Travel
  private home: Home
  private bar: BuildBar
  private settings: ControlsWindow
  /** On a computer with a touch screen: a finger was used last, and not the mouse. */
  private byFinger = false
  private coarse = matchMedia('(pointer: coarse)')
  private blocked = false
  /** The gamepad of which we have last said that the browser does not know it. */
  private strange = ''
  /** The thing that they had in their hands in the last picture. */
  private holds?: string
  private lesson?: ReturnType<typeof setTimeout>

  constructor(controls: Controls, travel: Travel, home: Home, bar: BuildBar, settings: ControlsWindow) {
    this.controls = controls
    this.travel = travel
    this.home = home
    this.bar = bar
    this.settings = settings
    this.interact = new Interact(travel, controls)
    this.sheet = new Sheet(controls)
    this.overlay = new Overlay(controls)
    this.bag = new Bag(controls, this.sheet, this.interact)
    this.interact.onChange = () => this.sheet.refresh()
    this.interact.tell = (text, ms) => (this.sheet.open ? this.sheet.say(text) : hint(text, ms))
    travel.onAnswer = (request, why) => this.interact.requests.answer(request, why)
    controls.can = ability => {
      const s = travel.session
      if (ability === 'build') return !!s?.canBuild
      // Whatever a host says: this page has nothing behind the others.
      return common.includes(ability) && !!s?.can.has(ability)
    }
    controls.situation = () => this.situation()
    controls.onAction = (id, device) => {
      const does = this.does[id]
      if (!does) return
      this.last = { id, device, at: performance.now() }
      does()
    }
    controls.onMouseLost = () => {
      // Whoever builds has taken the mouse to choose a piece. Another window may have taken it, too.
      if (document.hasFocus() && !bar.on && controls.enabled) home.open()
    }
    controls.onChange = () => {
      const { device } = controls.using
      if (device !== 'pad') this.byFinger = device === 'touch'
      home.refresh()
      settings.refresh()
      this.draw()
      if (!this.lesson) this.teach()
    }
    this.chat()
    $('grab').onclick = () => {
      // Or the space bar would press it again.
      $('grab').blur()
      controls.mouse.grab()
    }
    $('b-controls').onclick = () => settings.open()
  }

  private situation(): Situation {
    const { travel, home } = this
    const s = travel.session
    return {
      away: document.hidden,
      inside: !!s?.objects,
      travelling: travel.busy || (!!s?.closed && !home.isOpen),
      menu: home.isOpen || this.settings.isOpen || $<HTMLDialogElement>('dialog').open,
      typing: document.activeElement === $('chat-text'),
      list: this.sheet.open,
      seat: s?.driving?.seat,
      building: this.bar.on,
    }
  }

  private readonly does: Partial<Record<ActionId, () => void>> = {
    interact: () => this.interact.act(),
    choose: () => this.sheet.show(() => this.targets()),
    exit: () => this.interact.exit(),
    seat: () => this.sheet.show(() => this.seats()),
    horn: () => this.travel.session?.send({ t: 'horn' }),
    menu: () => this.home.open(),
    more: () => this.sheet.show(() => this.more()),
    invite: () => void invite(this.travel, this.controls),
    settings: () => this.settings.open(),
    chat: () => this.say(),
    respawn: () => this.travel.respawn(),
    recenter: () => this.controls.look.recenter(this.travel.session?.driving?.heading),
    eyes: () => {
      this.controls.zoom = firstPerson(this.controls) ? USUAL : 0
    },
    nearer: () => this.zoom(-ZOOM),
    farther: () => this.zoom(ZOOM),
    auto: () => {
      this.controls.auto = !this.controls.auto
    },
    build: () => this.build(),
    place: () => this.bar.place(),
    remove: () => this.bar.remove(),
    turnPiece: () => this.bar.turn(),
    previousPiece: () => this.bar.step(-1),
    nextPiece: () => this.bar.step(1),
    pieces: () => this.sheet.show(() => this.pieces()),
    inventory: () => this.bag.show(),
    slots: () => this.bag.slots(),
    mode: () => this.bag.modes(),
    reload: () => void this.interact.ask('reload'),
    previousWeapon: () => void this.interact.ask('weapon', { count: -1 }),
    nextWeapon: () => void this.interact.ask('weapon', { count: 1 }),
    secondary: () => void this.interact.ask('secondary'),
    drop: () => void this.interact.ask('drop carried', { id: this.controls.mechanics?.carried?.id }),
    ...Object.fromEntries(emotes.map((id, i) => [id, () => this.travel.session?.playEmote(i)])),
    ...Object.fromEntries(
      actionIds
        .filter(id => id.startsWith('slot') && id !== 'slots')
        .map(id => [id, () => void this.equip(Number(id.slice(4)))]),
    ),
    dismiss: () => this.back(),
    confirm: () => pressFocused(),
    up: () => moveFocus('up'),
    down: () => moveFocus('down'),
    toLeft: () => moveFocus('left'),
    toRight: () => moveFocus('right'),
    previousTab: () => this.turn(-1),
    nextTab: () => this.turn(1),
  }

  /** Whoever chooses something for their hands wants to use it now, also when it was in them before they built. */
  private async equip(slot: number) {
    if ((await this.interact.ask('equip', { slot })) && this.bar.on) this.build()
  }

  private zoom(by: number) {
    this.controls.zoom = Math.max(0, Math.min(FARTHEST, this.controls.zoom + by))
  }

  private turn(by: number) {
    const top = topmost()
    if (top === $('sheet')) this.sheet.turn(by)
    else if (top === $('settings')) this.settings.turn(by)
  }

  /** Closes what lies on top. */
  private back() {
    const dialog = $<HTMLDialogElement>('dialog')
    const { context } = this.controls.intents
    if (dialog.open) dialog.close()
    else if (this.settings.isOpen) this.settings.close()
    else if (this.sheet.open) this.sheet.back()
    else if (context === 'transfer') {
      if (!$('stop').hidden) $('stop').click()
    } else if (context === 'chat') $('chat-text').blur()
    else if (this.travel.session) this.home.resume()
  }

  private build() {
    const { bar, controls } = this
    bar.set(!bar.on)
    controls.refresh()
    if (!bar.on) return
    // You need the mouse to choose a piece. The pictures of the pieces are on the screen, unless there are thumbs.
    controls.mouse.release()
    if (this.onScreen) {
      // Their buttons say what they do. Only the first time somebody has to look for them.
      if (!store.get('knows-build')) hint('Place puts it there, and Done beside Actions ends building.', 6000)
      store.set('knows-build', '1')
      return
    }
    const pad = controls.using.device === 'pad'
    const [before, after, place, remove, stop] = (
      ['previousPiece', 'nextPiece', 'place', 'remove', 'build'] as const
    ).map(id => (pad ? this.hint(id) : this.keyFor(id)))
    const ways = [
      before && after && `${before} and ${after} choose a piece`,
      place && `${place} places it`,
      remove && `${remove} removes what you look at`,
    ]
    const how =
      pad || controls.mouse.state === 'refused'
        ? ways
        : ['Choose a piece', 'click to aim, and again to place', 'right-click to remove', 'Esc frees the mouse']
    hint([...how, stop && `${stop} ends building`].filter(Boolean).join(' · '), 6000)
  }

  private say() {
    const { controls } = this
    controls.release()
    $('chat').classList.add('open')
    $('chat-text').focus()
    controls.refresh()
  }

  private chat() {
    const line = $<HTMLInputElement>('chat-text')
    line.onkeydown = e => {
      // While somebody writes Japanese, for example, Esc only takes back what is not written yet.
      if (e.key === 'Escape' && !e.isComposing) line.blur()
    }
    line.onfocus = () => this.controls.refresh()
    line.onblur = () => {
      $('chat').classList.remove('open')
      this.controls.refresh()
    }
    $('chat').onsubmit = e => {
      e.preventDefault()
      if (line.value.trim()) this.travel.session?.send({ t: 'chat', text: line.value })
      line.value = ''
      line.blur()
    }
    // Anywhere else in the game: a phone keeps its keyboard open until we close it. TouchInput has heard of this
    // press before us, while nothing was to be pressed, so it does nothing else.
    for (const type of ['pointerdown', 'touchstart'] as const)
      $('play').addEventListener(
        type,
        e => {
          if (document.activeElement === line && !$('chat').contains(e.target as Node)) line.blur()
        },
        { passive: true },
      )
  }

  get builds() {
    return this.bar.on
  }

  /** Whether there are buttons for thumbs. A touch brings them back at any time. */
  get onScreen() {
    return this.coarse.matches || this.byFinger
  }

  /** The key or button for it, but only if it does that here, or behind the list that is open. */
  private hint(id: ActionId) {
    const { using, bindings, intents, enabled } = this.controls
    return shortWay(id, using, bindings, intents.can, [enabled ? intents.context : this.beneath()])
  }

  private moment(): Moment {
    const { controls, interact, bar, body, travel } = this
    const { intents, stance, trigger, mechanics, preferences } = controls
    const { oneThumb, edgeSprint } = preferences.now
    return {
      context: intents.context,
      can: intents.can,
      oneThumb: oneThumb && controls.held === 'upright',
      edgeSprint,
      ducks: body.ducked || stance.ducks,
      keptDown: body.keptDown,
      sprints: stance.fast,
      aims: trigger.aims,
      auto: controls.auto,
      target: travel.session?.driving ? undefined : interact.choice.current,
      others: interact.choice.all.length > 1,
      asks: interact.busy,
      piece: bar.piece.name,
      weapon: mechanics?.weapon,
      tool: mechanics?.tool,
      carried: mechanics?.carried?.name,
    }
  }

  /** For each picture, once everything is in its place. */
  frame(s: Session) {
    this.interact.update(s)
    this.hands()
    this.draw()
  }

  /** Whoever takes something else into their hands wants to use that, and not to build any more. */
  private hands() {
    const { weapon, tool } = this.controls.mechanics ?? {}
    const holds = (weapon ?? tool)?.id
    if (holds && holds !== this.holds && this.bar.on) this.build()
    this.holds = holds
  }

  /** The buttons and words over the game. */
  draw() {
    const { controls, overlay, onScreen, interact } = this
    const m = this.moment()
    // Behind a window they stay as they were.
    if (controls.enabled) {
      const buttons = buttonsFor(m)
      const [places, shown] = onScreen ? [placesFor(m), buttons] : [[], desk(buttons)]
      overlay.draw(places, shown, id => this.hint(id), moving(m.context))
    }
    if (!onScreen) this.top()
    say($('target'), controls.enabled && m.target ? m.target.name : '')
    const blocked = m.keptDown && !controls.stance.ducks
    if (blocked && !this.blocked) hint('There is no room to stand up here')
    this.blocked = blocked
    state(controls.auto ? 'Walking on by yourself' : m.keptDown ? 'No room to stand up' : '')
    const mouse = controls.mouse.state
    // Who builds has given the mouse back on purpose, to choose a piece.
    const free = mouse === 'refused' || (mouse === 'free' && !this.bar.on)
    const wants = controls.enabled && !onScreen && controls.using.device === 'keys' && free
    $('grab').hidden = !wants
    if (wants) say($('grab'), mouse === 'refused' ? this.refused() : 'Click to look around with the mouse')
    if (interact.busy !== this.wasBusy) this.sheet.refresh()
    this.wasBusy = interact.busy
  }
  private wasBusy = false

  /** The buttons at the top of a computer's screen, and what the mouse shows about them. */
  private top() {
    $('b-build').hidden = !this.controls.intents.can('build')
    for (const b of $('actions').querySelectorAll('button')) {
      const id = b.dataset.do as ActionId
      const key = this.hint(id)
      attribute(b, 'title', `${actions[id].label}${key && ` (${key})`}`)
    }
  }

  /** Without its clicks, which do nothing where the browser keeps the mouse. */
  private keyFor(id: ActionId) {
    const { using, bindings, intents } = this.controls
    const [code] = bindings.keys(id, intents.can)
    return code ? keyName(code, using.local) : ''
  }

  /** The browser keeps the mouse. What can be done without it, by the keys that they have chosen. */
  private refused() {
    const { bindings, intents } = this.controls
    const key = (id: ActionId) => this.keyFor(id)
    const turns = ['turnLeft', 'lookUp', 'turnRight', 'lookDown'] as const
    const usual = turns.every(id => bindings.keys(id)[0]?.startsWith('Arrow'))
    const look = usual ? 'the arrow keys' : turns.map(key).filter(Boolean).join(' ')
    const does = (['place', 'remove', 'fire', 'aim'] as const).filter(id => works(id, intents.context, intents.can))
    const ways = ['drag to look', look && `or use ${look}`, ...does.map(id => key(id) && `${key(id)} to ${id}`)]
    const instead = ways.filter(Boolean).join(', ')
    return `The browser does not give the mouse to the game yet. Click to try again. Until then: ${instead}.`
  }

  /** You are in another realm. Whatever was asked or half written belongs to the last one. */
  arrived() {
    this.interact.clear()
    this.sheet.close()
    $<HTMLDialogElement>('dialog').close()
    const line = $<HTMLInputElement>('chat-text')
    line.value = ''
    line.blur()
    this.bar.set(false)
    this.controls.refresh()
    this.draw()
    // First the realm says what it is.
    this.teach(this.travel.session?.realm.description ? 5200 : SOON)
  }

  /** The first time that somebody plays with their thumbs, with keys or with a gamepad: how to begin. */
  private teach(wait = SOON) {
    clearTimeout(this.lesson)
    this.lesson = undefined
    const { learns } = this
    if (!this.travel.session || !learns) return
    this.lesson = setTimeout(() => {
      this.lesson = undefined
      // A window covers the words, or they have taken something else in their hands.
      if (!this.controls.enabled || learns !== this.learns) return this.teach(LATER)
      // They are all about walking. Building has words of its own, which must not go before anybody has read them.
      if (this.bar.on || (learns !== 'strange' && this.controls.intents.context !== 'foot')) return this.teach(LATER)
      if (learns === 'strange') this.strange = this.controls.pads.active!.id
      else store.set(`knows-${learns}`, '1')
      hint(this.first[learns](), READ)
      // There may be more to say, but one thing at a time.
      this.teach(READ + SOON)
    }, wait)
  }

  /** What they have not been told yet. */
  private get learns() {
    const { using, layout, pads } = this.controls
    const { active } = pads
    if (active && !active.known && active.id !== this.strange) return 'strange'
    const uses = using.device === 'pad' ? 'pad' : !this.onScreen ? 'keys' : layout.oneThumb ? 'thumb' : 'touch'
    return store.get(`knows-${uses}`) ? undefined : uses
  }

  private readonly first = {
    /** It does nothing before that, and nobody would guess why. */
    strange: () => 'Your browser does not know this gamepad. Set it up once: Menu, Settings and help, Gamepad.',
    touch: () => {
      const { side } = this.controls.layout
      const other = side === 'left' ? 'right' : 'left'
      return `Your ${side} thumb walks, your ${other} thumb looks around. Everything else is under Actions.`
    },
    thumb: () => 'Your thumb walks at the bottom and looks around above that. "Walk on" goes on without it.',
    keys: () => {
      const walk = (['forward', 'left', 'back', 'right'] as const).map(id => this.hint(id)).join(' ')
      return `${walk} to walk, ${this.others()}`
    },
    pad: () => `Left stick to walk, right stick to look around, ${this.others()}`,
  }

  private others() {
    const [jump, act, menu] = (['jump', 'interact', 'menu'] as const).map(id => this.hint(id))
    return `${jump} to jump, ${act} to do what a button says, ${menu} for menu and help`
  }

  /** On a gamepad, the button for these may belong to what you carry. */
  private readonly all: Line = {
    id: 'more',
    text: actions.more.label,
    stays: true,
    act: () => this.sheet.show(() => this.more()),
  }

  /** Something to do here. When it says something else, it is another line, and a finger on this one does nothing. */
  private target({ id, does, name, distance, not }: Target): Line {
    return {
      id: `interact ${id} ${does}`,
      text: does,
      about: `${name}, ${distance.toFixed(1)} m away`,
      off: not,
      act: () => this.interact.pick(id),
    }
  }

  private targets(): List {
    const { choice } = this.interact
    const lines = choice.all.map(target => ({ ...this.target(target), on: target === choice.current }))
    return { title: 'What do you want to do?', tabs: [{ name: 'Here', lines: [...lines, this.all] }] }
  }

  private seats(): List {
    const s = this.travel.session
    const car = s?.objects.mine
    const names = s?.driving && car ? car.seatNames : []
    const lines = names.map((name, seat) => ({
      id: String(seat),
      text: name[0].toUpperCase() + name.slice(1),
      on: seat === s!.driving!.seat,
      off: s!.taken(car!).has(seat) ? 'Somebody is sitting there' : undefined,
      act: () => this.interact.change(seat),
    }))
    return { title: 'Seats', tabs: [{ name: 'Seats', lines: [...lines, this.all] }] }
  }

  private pieces(): List {
    const { bar } = this
    const pieces = palette.map((piece, i) => ({
      id: String(i),
      text: `${piece.icon} ${piece.name}`,
      on: piece === bar.piece,
      act: () => bar.choose(piece),
    }))
    const paints = Object.entries(colors).map(([name, color]) => ({
      id: color,
      text: name,
      color,
      on: color === bar.color,
      act: () => {
        bar.color = color
      },
    }))
    const tabs = [
      { name: 'Pieces', lines: pieces },
      { name: 'Colours', lines: paints },
    ]
    return { title: 'What do you want to build?', tabs }
  }

  /** Everything that has no button within reach at the moment, neither on the screen nor on what you have in your hands. */
  private more(): List {
    const { controls, bar } = this
    const { intents, layout } = controls
    // The list lies on top now, but it is about what was there before.
    const context = this.beneath()
    const m: Moment = { ...this.moment(), context }
    const far = (slot: Slot) => !layout.places[slot] || (layout.oneThumb && FAR.includes(slot))
    const noButton = this.onScreen
      ? Object.entries(buttonsFor(m)).flatMap(([slot, b]) => (far(slot as Slot) ? b.does : []))
      : []
    // Where Drop is otherwise, there is Place now.
    if (this.onScreen && m.carried && context === 'build') noButton.push('drop')
    const without = (id: ActionId) => !this.onScreen && listed(id) && !this.hint(id)
    const here = (id: ActionId) =>
      id !== 'more' &&
      works(id, context, intents.can) &&
      (actions[id].touch?.startsWith(LISTED) || noButton.includes(id) || without(id))
    const ids = [...actionIds.filter(id => !last.includes(id)), ...last].filter(here)
    const { current } = this.interact.choice
    const lines = ids.map((id): Line => {
      // There is no button to look at, so the line says it.
      if (id === 'interact' && current) return this.target(current)
      const text = id === 'build' && bar.on ? 'Stop building' : actions[id].label
      // One step of these is small.
      const by = { nearer: -ZOOM, farther: ZOOM }[id as string]
      return { id, text, key: this.hint(id), stays: !!by, act: () => (by ? this.zoom(by) : this.start(id)) }
    })
    return { title: 'Actions', tabs: [{ name: 'Actions', lines }] }
  }

  /** What is going on behind the list. */
  private beneath() {
    const { seat, building } = this.situation()
    return seat === undefined ? (building ? 'build' : 'foot') : seat ? 'passenger' : 'driver'
  }

  /** From the list: as if its button had been pressed once. A pedal stays down until you open a list again. */
  private start(id: ActionId) {
    const { intents } = this.controls
    this.controls.refresh()
    if (intents.press(id, 'touch', 'list') && actions[id].group !== 'Driving') intents.lift(id, 'list')
  }
}

/** On a computer, the keys do most. What they would do here is worth a button, and so is what you have in your hands. */
const desk = ({ interact, choose, exit, seat, item, main }: Buttons): Buttons => ({
  interact,
  choose,
  exit,
  seat,
  ...(item && item.does !== 'pieces' ? { item } : {}),
  ...(main?.does === 'drop' ? { main } : {}),
})
