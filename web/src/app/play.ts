/** What happens in the game when you press something, whatever it was that you pressed. */
import { colors, palette } from '../game/build.ts'
import { atEdge } from '../game/road.ts'
import type { Session } from '../game/session.ts'
import { type ActionId, actionIds, actions, type Context, common, LISTED, works } from '../input/actions.ts'
import { moving, type Situation } from '../input/context.ts'
import type { Controls } from '../input/controls.ts'
import { LONG, WONDERS } from '../input/cruise.ts'
import { REST } from '../input/drive.ts'
import type { Device } from '../input/intents.ts'
import type { Slot } from '../input/layout.ts'
import { byTouch, keyName, listed, shortWay } from '../input/names.ts'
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
import { hint, state, unsaid } from './hud.ts'
import { Interact } from './interact.ts'
import { Overlay } from './overlay.ts'
import { tooEarly } from './pages.ts'
import { type Line, type List, Sheet } from './sheet.ts'
import { store } from './store.ts'
import type { Travel } from './travel.ts'

const emotes = ['wave', 'dance', 'cheer', 'yes', 'no', 'clap'] as const
/** At the end of the list. What takes you away is the last of all, where no thumb hits it by accident. */
const last: readonly ActionId[] = ['eyes', 'recenter', 'menu', 'settings', 'respawn']
/** What there is to do here. */
const theirs = ['interact', 'choose'] as const
/** How far one step of the wheel moves the camera, in metres, and how far back it can go. */
const ZOOM = 0.8
const FARTHEST = 14
const USUAL = 5.5
/** After arriving, and until the next try when a window covers the words, in milliseconds. */
const SOON = 400
const LATER = 1000
/** How long the first words stay. */
const READ = 9000
/** For whoever holds a controller that is there no more. */
const GONE = 'The controller is gone. It may have switched itself off. Turn it on, then press any of its buttons twice.'
/** At the end of the first words. */
const ELSE = 'Everything else is under Actions.'
/** Slower than this, in metres per second, a car is slow enough to get out. The host has more patience than that. */
const SLOW = 1
/** After so long we say once more why the car does not go on, in milliseconds. */
const RARELY = 60_000
/**
 * Something that goes away by itself, or not, or that closes the whole street. The end of the last street, and of the realm.
 * What the car has run against, before it or behind it, and no room either way.
 */
type Halt = 'waits' | 'thing' | 'closed' | 'ends' | 'edge' | 'blocked' | 'behind' | 'tight'
/** How long the words about that stay, in milliseconds. */
const HALTS = 7000
/**
 * What to do about it, in the words for each way to play with one hand. Right before something no car can turn, so `back`
 * comes first. Only in a street one press is enough, and that is `once`.
 */
const WAYS = {
  stick: {
    back: 'Pull the stick back, or press Back. Then',
    on: 'push it up and to one side',
    once: 'Push the stick to one side, and the car goes past it there.',
    turn: 'Choose Turn round under Actions.',
    ahead: 'Push the stick up.',
    narrow: 'Steer to one side as the car goes on and back, or get out.',
    ends: 'Steer',
  },
  pad: {
    back: 'Pull the stick back, then',
    on: 'push it up and to one side',
    once: 'Push the stick to one side, and the car goes past it there.',
    turn: 'Choose Turn round under More actions.',
    ahead: 'Push the stick up.',
    narrow: 'Steer to one side as the car goes on and back, or get out.',
    ends: 'Steer',
  },
  arrows: {
    back: 'Press the lower arrow to drive back, then',
    on: 'press the upper one and steer to one side',
    once: 'Press an arrow to the side, and the car goes past it there.',
    turn: 'Choose Turn round under Actions.',
    ahead: 'Press the upper arrow.',
    narrow: 'Steer to one side as the car goes on and back, or get out.',
    ends: 'Press an arrow',
  },
  tap: {
    back: 'Press Back for a few seconds, then',
    on: 'tap to one side',
    once: 'Tap to the left or right of it, and the car goes past it there.',
    turn: 'Choose Turn round under Actions.',
    ahead: 'Tap the way ahead.',
    narrow: 'Tap beside what is in the way, or press Get out.',
    ends: 'Tap',
  },
}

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
  /** Why their car does not go on, when they were last told, and the words for the press that they have to do about that. */
  private halted?: Halt
  private told = Number.NEGATIVE_INFINITY
  private asked = ''
  /** They know that it goes on by itself behind other cars. */
  private patient = false
  /** Whether the screen will go dark because nobody has touched it yet, and whether we have said so. See awake.ts. */
  needsTap: () => boolean = () => false
  private warned = false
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
    controls.tooEarly = tooEarly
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
    controls.onPadLost = () => {
      if (!this.travel.session) return
      this.interact.tell(GONE, READ)
      // The first words for the glass would take their place at once.
      this.teach(READ + SOON)
    }
    controls.onChange = () => {
      const { device } = controls.using
      if (device !== 'pad') this.byFinger = device === 'touch'
      else {
        unsaid(GONE)
        this.sheet.unsay(GONE)
      }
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
    home.onSetUp = () => settings.open('Controller')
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
    exit: () => this.exit(),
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
    auto: () => this.controls.flip(),
    go: () => this.controls.flip(),
    reverse: () => this.controls.alone.back(),
    turnRound: () => this.controls.turnRound(),
    look: () => {
      const { stride } = this.controls.alone
      stride.looks = !stride.looks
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

  /** A single hand cannot brake and press this at once. So the car stops first, unless they press it again. */
  private exit() {
    const { controls, interact, travel } = this
    const car = travel.session?.driving
    if (controls.moves && car?.seat === 0 && Math.abs(car.speed) >= SLOW) controls.alone.cruise.leave()
    else interact.exit()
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
      const where = controls.layout.alone ? '' : ' beside Actions'
      if (!store.get('knows-build')) hint(`Place puts it there, and Done${where} ends building.`, 6000)
      store.set('knows-build', '1')
      return
    }
    const pad = controls.using.device === 'pad'
    const [before, after, place, remove, stop, more] = (
      ['previousPiece', 'nextPiece', 'place', 'remove', 'build', 'more'] as const
    ).map(id => (pad ? this.hint(id) : this.keyFor(id)))
    const ways = [
      before && after && `${before} and ${after} choose a piece`,
      place && `${place} places it`,
      remove && `${remove} removes what you look at`,
      // Half a gamepad has fewer buttons.
      pad && !stop && more && `${more} has the pieces, and the end of building`,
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

  /** Whether there are buttons for thumbs. With a gamepad they would only be in the way. A touch brings them back. */
  get onScreen() {
    return this.controls.using.device !== 'pad' && (this.coarse.matches || this.byFinger)
  }

  /** The key or button for it, but only if it does that here, or behind the list that is open. */
  private hint(id: ActionId, where?: Context) {
    const { using, bindings, intents, enabled } = this.controls
    return shortWay(id, using, bindings, intents.can, [where ?? (enabled ? intents.context : this.beneath())])
  }

  private moment(): Moment {
    const { controls, interact, bar, body, travel, onScreen } = this
    const { intents, stance, trigger, mechanics, preferences, alone } = controls
    const { edgeSprint, one } = preferences.now
    const car = travel.session?.driving
    return {
      context: intents.context,
      can: intents.can,
      alone: onScreen && preferences.only ? one.moves : undefined,
      edgeSprint,
      ducks: body.ducked || stance.ducks,
      keptDown: body.keptDown,
      sprints: stance.fast,
      aims: trigger.aims,
      fires: controls.fires,
      auto: controls.goesOn,
      looks: alone.stride.looks,
      rolls: alone.cruise.rolls,
      stands: Math.abs(car?.speed ?? 0) <= REST,
      boosts: alone.cruise.boosts,
      leaves: alone.cruise.leaves,
      stuck: alone.cruise.stuck,
      target: car ? undefined : interact.choice.current,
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
    this.drives(s)
    this.draw()
    if (!this.lesson && this.darkens) this.teach()
  }

  /** With one hand at the wheel: the car stands, so they can get out. Or it stands only because it has to. */
  private drives(s: Session) {
    const { driving } = s
    const { alone } = this.controls
    const { cruise, guide } = alone
    if (cruise.leaves && driving && Math.abs(driving.speed) < SLOW) {
      cruise.leaves = false
      this.interact.exit()
    }
    if (guide.nowhere) hint('No street leads there')
    else if (alone.shut === 'side') hint('There is no room to get past it on that side')
    else if (alone.shut) hint(this.wayOut('closed'), HALTS)
    guide.nowhere = false
    alone.shut = undefined
    const halt = this.halts(s)
    const again = halt === this.halted && performance.now() - this.told < RARELY
    this.halted = halt
    // It goes on. The same press would mean the next crossing now.
    if (!halt && this.asked) {
      unsaid(this.asked)
      this.asked = ''
    }
    // They know that by now, but they wonder again when it takes long.
    const knows = halt === 'waits' && this.patient && cruise.waits < LONG
    if (!halt || again || knows) return
    this.told = performance.now()
    this.patient ||= halt === 'waits'
    const words = this.wayOut(halt)
    this.asked = halt === 'thing' && alone.offers ? words : ''
    hint(words, HALTS)
  }

  /** Why the car does not go on, as soon as somebody may wonder. */
  private halts(s: Session): Halt | undefined {
    const { cruise, lane, tight, offers, closed, clears } = this.controls.alone
    const { blocked } = cruise
    if (!blocked && cruise.waits < WONDERS) return
    if (tight && blocked) return 'tight'
    if (blocked === 'behind' || (!blocked && cruise.backs)) return 'behind'
    // Whoever has run into something before that has another trouble first.
    if (lane.ends && !blocked) return 'ends'
    if (atEdge(s)) return 'edge'
    if (blocked) return 'blocked'
    if (!cruise.stuck || clears) return 'waits'
    // They have tried that, and nobody tells them to press once more.
    return offers && closed ? 'closed' : 'thing'
  }

  /** What to do about that, with what they have in their hands. */
  private wayOut(halt: Halt) {
    const { using, alone } = this.controls
    const { back, on, once, turn, ahead, narrow, ends } = WAYS[this.onScreen ? (using.alone ?? 'stick') : 'pad']
    // On the side where the city ends, there is no street.
    const side = ['to the right', 'to the left or right', 'to the left'][alone.lane.outside + 1]
    return {
      // At a red light, for example. Whoever drove back there would stand in the way of all others.
      waits: 'Something is in the way. The car goes on by itself as soon as it can.',
      thing: `Something is in the way. ${alone.offers ? once : `${back} ${on}.`}`,
      closed: `There is no room to get past it. ${turn}`,
      blocked: `The car cannot go on here. ${back} ${on}.`,
      behind: `Something is behind the car. ${ahead}`,
      tight: `There is hardly any room here. ${narrow}`,
      ends: `The street ends here. ${ends} ${side}.`,
      edge: `The Realm ends here. ${back} ${on}.`,
    }[halt]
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
      // Half a controller has no button for these, and then they are under More actions.
      if (controls.using.device === 'pad')
        for (const slot of ['choose', 'seat'] as const) if (!this.hint(slot)) delete shown[slot]
      overlay.draw(places, shown, id => this.hint(id), moving(m.context))
    }
    // A phone with a gamepad: what only a mouse could press goes from the picture, too.
    $('hud').classList.toggle('bare', !onScreen && this.coarse.matches)
    if (!onScreen) this.top()
    say($('target'), controls.enabled && m.target ? m.target.name : '')
    const blocked = m.keptDown && !controls.stance.ducks
    if (blocked && !this.blocked) hint('There is no room to stand up here')
    this.blocked = blocked
    state(this.special(m) || (m.keptDown ? 'No room to stand up' : ''))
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

  /** What goes on by itself. Where a button says so already, that is enough. */
  private special({ alone, auto, looks, context }: Moment) {
    const { guide, aside, lane } = this.controls.alone
    const [past, side] = [aside || lane.round?.side, guide.turning?.side]
    if (past) return `Going past it on the ${past < 0 ? 'left' : 'right'}`
    if (side) return `Turning ${side < 0 ? 'left' : 'right'} at the next crossing`
    if (alone || context === 'driver') return ''
    return looks ? 'Looking around with the stick' : auto ? 'Walking on by yourself' : ''
  }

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
      // Building has words of its own, which must not go before anybody has read them.
      const where = learns.endsWith('car') ? 'driver' : 'foot'
      const always = learns === 'strange' || learns === 'dark'
      if (this.bar.on || (!always && this.controls.intents.context !== where)) return this.teach(LATER)
      if (learns === 'strange') this.strange = this.controls.pads.active!.id
      else if (learns === 'dark') this.warned = true
      else store.set(`knows-${learns}`, '1')
      hint(this.first[learns](), READ)
      // There may be more to say, but one thing at a time.
      this.teach(READ + SOON)
    }, wait)
  }

  /** What they have not been told yet. A car is something else for a single hand only. */
  private get learns() {
    const { using, pads, intents } = this.controls
    const { active } = pads
    if (active && !active.known && active.id !== this.strange) return 'strange'
    const { device, alone } = using
    const uses =
      device === 'pad'
        ? alone
          ? ('half' as const)
          : ('pad' as const)
        : !this.onScreen
          ? ('keys' as const)
          : (alone ?? ('touch' as const))
    const car = uses !== 'pad' && uses !== 'keys' && uses !== 'touch' && intents.context === 'driver'
    const what = car ? (`${uses} car` as const) : uses
    if (!store.get(`knows-${what}`)) return what
    return this.darkens ? 'dark' : undefined
  }

  /** On a phone with a controller: nothing else keeps it awake, and only a tap can change that. */
  private get darkens() {
    return !this.warned && this.controls.using.device === 'pad' && this.coarse.matches && this.needsTap()
  }

  private readonly first = {
    /** It does nothing before that, and nobody would guess why. */
    strange: () => 'Your browser does not know this controller. Set it up once: Menu, Settings and help, Controller.',
    dark: () => 'Tap the screen once. Then it stays on while you play with the controller.',
    touch: () => {
      const { side } = this.controls.layout
      const other = side === 'left' ? 'right' : 'left'
      return `Your ${side} thumb walks, your ${other} thumb looks around. Everything else is under Actions.`
    },
    stick: () => `Push the stick up to walk, to the side to turn. Drag beside it to look around. ${ELSE}`,
    'stick car': () =>
      this.mine.keeps
        ? `${this.go}The car drives on by itself, and your thumb only steers. Stop brakes.`
        : 'Push the stick up to drive, to the side to steer. The car rolls out when you let go.',
    arrows: () => `The upper arrow walks, and faster when you press it again. The lower one stops you. ${ELSE}`,
    'arrows car': () =>
      `The upper arrow sets off, and faster when you press it again. The lower one stops.${this.streets && this.mine.helps ? ' An arrow to the side makes the car turn that way at the next crossing.' : ''}`,
    tap: () => `Tap the ground, and you walk there. Drag to look around. ${ELSE}`,
    'tap car': () =>
      this.streets
        ? `${this.go}A tap on the left or right makes the car turn that way at the next crossing, one in the middle goes straight on.`
        : 'Tap the ground, and the car drives there. Stop brakes.',
    half: () => {
      const [on, more] = (['auto', 'more'] as const).map(id => this.hint(id))
      const chooses = this.hint('confirm', 'inventory')
      return `Stick up to walk, to the side to turn. ${on} walks on by itself. ${more} has everything else, and there ${chooses} chooses.`
    },
    'half car': () => {
      const [go, brake] = (['go', 'brake'] as const).map(id => this.hint(id))
      return `${go} sets off. The car drives on by itself, and the stick only steers. ${brake} brakes.`
    },
    keys: () => {
      const walk = (['forward', 'left', 'back', 'right'] as const).map(id => this.hint(id)).join(' ')
      return `${walk} to walk, ${this.others()}`
    },
    pad: () => `Left stick to walk, right stick to look around, ${this.others()}`,
  }

  private get mine() {
    return this.controls.preferences.now.one
  }

  /** Whoever was quicker than the words has pressed it already, and now that button stops the car. */
  private get go() {
    return this.controls.alone.cruise.rolls ? '' : 'Press Go. '
  }

  /** Whether there are any to drive along. */
  private get streets() {
    return !!this.travel.session?.realm.city?.blocks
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
    const { intents, layout, using } = controls
    // The list lies on top now, but it is about what was there before.
    const context = this.beneath()
    const m: Moment = { ...this.moment(), context }
    const far = (slot: Slot) => !layout.places[slot] || layout.beyond.includes(slot)
    const noButton = this.onScreen
      ? Object.entries(buttonsFor(m)).flatMap(([slot, b]) => (far(slot as Slot) ? b.does : []))
      : []
    // Where Drop is otherwise, there is Place now, and a single hand has the piece where it has these.
    if (this.onScreen && context === 'build') noButton.push('drop', ...(m.alone && m.target ? theirs : []))
    const without = (id: ActionId) => !this.onScreen && listed(id) && !this.hint(id)
    /** Nothing would come of it now. */
    const idle: ActionId[] = [
      ...(m.others ? [] : ['choose' as const]),
      // Nobody has both arms round something and a weapon in their hands.
      ...(m.carried ? (['previousWeapon', 'nextWeapon'] as const) : ['drop' as const]),
      ...(m.weapon ? [] : ['reload' as const]),
    ]
    const here = (id: ActionId) =>
      id !== 'more' &&
      works(id, context, intents.can) &&
      !idle.includes(id) &&
      // They may have one hand on the screen and both on a gamepad, or the other way round.
      (actions[id].needs !== 'alone' || !!controls.moves) &&
      (byTouch(id, using.alone)?.includes(LISTED) || noButton.includes(id) || without(id))
    const ids = [...actionIds.filter(id => !last.includes(id)), ...last].filter(here)
    const { current } = this.interact.choice
    const lines = ids.map((id): Line => {
      // There is no button to look at, so the line says it.
      if (id === 'interact' && current) return this.target(current)
      const text =
        id === 'build' && bar.on ? 'Stop building' : id === 'duck' && m.ducks ? 'Stand up' : actions[id].label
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
