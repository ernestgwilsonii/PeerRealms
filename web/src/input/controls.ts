/**
 * Everything the player does, put together: the one place that the rest of the page asks. It turns keys, mouse,
 * fingers and gamepads into where you look and what the simulation is told in each of its steps.
 */
import type { Ability, ActionId } from './actions.ts'
import { Alone } from './alone.ts'
import { clamp, type Point, shorter } from './axes.ts'
import { Bindings } from './bindings.ts'
import { contextOf, onFoot, playing, type Situation } from './context.ts'
import { Drive, type Pedals } from './drive.ts'
import { Pads } from './gamepad.ts'
import type { Spot } from './guide.ts'
import { type Device, type Edge, Intents } from './intents.ts'
import { Keyboard } from './keyboard.ts'
import { arrange, type Layout, type Rect, type Slot, type Stage } from './layout.ts'
import { LEAVE_ALONE, Look } from './look.ts'
import type { Mechanics } from './mechanics.ts'
import { MouseControl } from './mouse.ts'
import { keyName, type Using } from './names.ts'
import type { Ride } from './ride.ts'
import { type Held, type Moves, Preferences, type Shelf } from './settings.ts'
import { type Body, Stance, type Ways } from './stance.ts'
import { type Surface, TouchInput } from './touch.ts'
import { type Pull, Trigger } from './trigger.ts'
import { Viewport } from './viewport.ts'

/** The buttons as the simulation knows them, in crates/core/src/sim.rs. In a car they are the handbrake and boost. */
export const JUMP = 1
export const RUN = 2
export const DUCK = 4

/** Part of the usual speed with the key for walking slowly. */
const SLOWLY = 0.4
/** Whoever walks to a place looks there after a while, in radians per second. */
const FOLLOWS = 1.2
/** Whoever walks looks straight ahead again: this far up, in radians, and as much of the way in each second. */
const [LEVEL, LEVELS] = [-0.18, 1.2]
/** The view waits with both for so long after somebody has looked around, in milliseconds. */
const LATER = 3000
/** After a pause a held key turns you as far as in this time, in seconds. The simulation catches up no more either. */
const LONGEST = 0.25
/** For so long after the last touch or button somebody still looks at the screen, in milliseconds. */
const STAYS = 300_000
/** The Esc that takes the mouse back must not close the menu again that this has opened, in milliseconds. */
const SAME_PRESS = 400

const nowhere: Situation = {
  away: false,
  inside: false,
  travelling: false,
  menu: true,
  typing: false,
  list: false,
  building: false,
}

/** Nothing is known about where you are. */
const somewhere: Ride = {
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  pitch: 0,
  roll: 0,
  speed: 0,
  far: () => Number.POSITIVE_INFINITY,
}

/** For whoever cannot hold a button and do something else: one press switches it on, and the next one off. */
const switches: Ways = { duck: 'toggle', sprint: 'toggle' }

/** Whether holding Ctrl is safe. With Ctrl and W, everything but a Mac closes the page. */
const onApple = () => /Mac|iP(hone|ad|od)/.test(navigator.platform)

/** What people begin with. */
const usual = () => (matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys')
/** Nothing turns the view by itself. */
const still = { stick: { x: 0, y: 0 }, by: { x: 0, y: 0 } }

export interface Parts {
  /** Always there, and over the whole screen: everything of the game is inside. */
  root: HTMLElement
  /** Its padding is how much of each side is covered. */
  probe: HTMLElement
  shelf: Shelf
}

export class Controls {
  /** How far back the camera is, in metres. Next to nothing is through your own eyes. */
  zoom = 5.5
  /** You walk on by yourself, until you do anything else. With one hand it is in `alone`. */
  auto = false
  /** What goes on by itself for whoever has one hand for everything. */
  readonly alone = new Alone()
  readonly intents = new Intents()
  readonly preferences: Preferences
  readonly bindings: Bindings
  readonly look: Look
  readonly stance = new Stance()
  readonly drive = new Drive()
  readonly trigger = new Trigger()
  readonly viewport: Viewport
  readonly touch: TouchInput
  readonly keyboard: Keyboard
  readonly mouse: MouseControl
  readonly pads: Pads
  /** What people use at the moment. Hints name its keys and buttons. */
  using: Using = { device: usual(), brand: 'other' }
  /** Weapons, a bag and doors, in a realm that has some. */
  mechanics?: Mechanics
  /** What the trigger does in this step of the simulation. */
  pull?: Pull
  /** What the simulation was told last, and in how many steps so far. For the diagnostics. */
  told = { x: 0, z: 0, buttons: 0, step: 0 }
  /** What goes on in the page. It is asked whenever that may have changed. */
  situation: () => Situation = () => nowhere
  /** Where your own figure is on the screen, if you see it. Whoever puts a finger on it looks around. */
  figure: () => Rect | undefined = () => undefined
  /** What there is at a point of the picture. Only whoever taps to get about needs it. */
  spot: (at: Point) => Spot | undefined = () => undefined
  /** What this realm and its host can do, besides `mechanics`. */
  can: (ability: Ability) => boolean = () => false
  onAction: (id: ActionId, device: Device) => void = () => {}
  /** Another context, device or size: whatever shows it has to be drawn again. */
  onChange: () => void = () => {}
  /** Where the stick is while somebody holds it. */
  onStick: Surface['onStick'] = () => {}
  /** The page says that something else has just been under the thumb of one hand. See app/pages.ts. */
  tooEarly: () => boolean = () => false
  /** The player has taken the mouse back. */
  onMouseLost: () => void = () => {}
  /** The controller with which somebody has just played is gone. */
  onPadLost: () => void = () => {}
  /** The picture has another size. */
  onSize: (stage: Stage) => void = () => {}
  private slots: readonly Slot[] = []
  private drawn = ''
  /** When there was the last finger, and the last button or stick of a gamepad. */
  private touched = Number.NEGATIVE_INFINITY
  private padded = Number.NEGATIVE_INFINITY
  private lost = Number.NEGATIVE_INFINITY
  private arranged?: Layout
  /** What is in your hands, and how it fires. */
  private armed = ''
  /** The game had the mouse until something else needed it. */
  private had = false
  /** How they got about in the last picture, and where they were then. */
  private went?: Moves
  private here = somewhere

  constructor({ root, probe, shelf }: Parts) {
    this.preferences = new Preferences(shelf, matchMedia('(prefers-reduced-motion: reduce)').matches)
    const half = () => this.preferences.half
    this.bindings = new Bindings(
      () => this.preferences.now,
      onApple,
      half,
      () => this.inHands,
    )
    this.look = new Look(() => this.preferences.now.feel)
    this.viewport = new Viewport(root, probe)
    const { intents, bindings, look } = this
    intents.can = ability =>
      ability === 'alone' ? this.single : this.mechanics?.can.includes(ability) || this.can(ability)
    intents.onAction = (id, device) => this.act(id, device)
    const plays = () => this.enabled
    const stage = () => this.viewport.stage
    this.touch = new TouchInput(root, intents, look, {
      plays,
      tooEarly: () => this.tooEarly(),
      stage,
      zoomed: () => this.viewport.zoomed,
      layout: () => this.layout,
      figure: () => this.figure(),
      settings: () => this.preferences.now,
      onStick: at => this.onStick(at),
      onTouch: () => {
        this.touched = performance.now()
        // Nobody could see a button there while a gamepad did everything.
        const shows = this.using.device === 'pad'
        this.uses('touch')
        return shows
      },
      spot: at => this.spot(at),
      onTap: (spot, { x }) => {
        const ride = intents.context === 'driver' ? this.here : undefined
        this.alone.tap(spot, (x - this.layout.middle.x) / this.viewport.stage.width, ride)
      },
      aims: () => this.trigger.aims,
    })
    // A finger in a window counts as well, or whoever closes that with one would see no buttons behind it.
    const inWindow = ({ pointerType, target }: PointerEvent) => {
      if (pointerType !== 'touch' || root.contains(target as Node)) return
      this.touched = performance.now()
      this.uses('touch')
    }
    addEventListener('pointerdown', inWindow, { capture: true })
    this.keyboard = new Keyboard(intents, bindings, () => this.uses('keys'))
    this.keyboard.onPrinted = (code, printed) => this.learn(code, printed)
    this.mouse = new MouseControl(root, intents, bindings, look, {
      plays,
      stage,
      touched: () => this.touched,
      onUse: () => this.uses('keys'),
      onState: () => this.onChange(),
      onLost: () => {
        this.lost = performance.now()
        this.onMouseLost()
      },
    })
    this.pads = new Pads(intents, bindings, () => this.preferences.now, half)
    this.pads.onChange = () => {
      if (this.pads.active || this.using.device !== 'pad') return this.onChange()
      // Its battery is empty, for example. Nobody steers any more, and the buttons on the screen come back.
      this.letGo()
      this.uses(usual())
      this.onPadLost()
    }
    this.viewport.onTurn = () => {
      this.letGo()
      this.touch.drop()
    }
    this.viewport.onChange = now => {
      this.arranged = undefined
      this.onSize(now)
      this.onChange()
    }
    let before = half()
    this.preferences.watch(() => {
      // The controls may be somewhere else now, so whatever holds them holds nothing any more. Behind a window nothing
      // is held, and who moves a slider with a gamepad goes on doing so.
      if (this.enabled && (this.arranged || before !== half())) this.letGo()
      before = half()
      this.arranged = undefined
      this.using = { ...this.using, alone: this.movesWith(this.using.device) }
      this.onChange()
    })
    // A call, another window, another tab: nobody tells us any more what is let go of.
    const away = () => {
      this.refresh()
      this.keyboard.forget()
      this.letGo()
    }
    addEventListener('blur', away)
    addEventListener('pagehide', away)
    document.addEventListener('visibilitychange', () => {
      away()
      if (!document.hidden) this.viewport.settle()
    })
    addEventListener('pageshow', () => this.viewport.settle())
    this.viewport.settle()
    void this.printed()
  }

  /** What is printed on the keys, where the browser tells. */
  private async printed() {
    const { keyboard } = navigator as { keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> } }
    const local = await keyboard?.getLayoutMap?.().catch(() => undefined)
    if (!local?.size) return
    this.using = { ...this.using, local }
    this.onChange()
  }

  /** Other browsers only show what a key says when it is pressed. */
  private learn(code: string, printed: string) {
    const local = new Map([...(this.using.local ?? []), [code, printed]])
    if (keyName(code, local) === keyName(code, this.using.local)) return
    this.using = { ...this.using, local }
    this.onChange()
  }

  /** Whether there is somebody who does everything with one hand, on the screen or on a gamepad. */
  get single() {
    const { only, half } = this.preferences
    return !!only || (half !== 'both' && !!this.pads.active)
  }

  private movesWith(device?: Device): Moves | undefined {
    const { only, half, now } = this.preferences
    if (device === 'pad') return half === 'both' ? undefined : 'stick'
    return only ? now.one.moves : undefined
  }

  /** How a single hand gets about at this moment. Nothing with two hands, or while somebody goes by keys. */
  get moves() {
    const { intents, using } = this
    return intents.keyed ? undefined : this.movesWith(intents.move.device ?? using.device)
  }

  /** You go on by yourself, on foot or in a car. */
  get goesOn() {
    const { intents, alone } = this
    if (!this.moves) return this.auto
    return intents.context === 'driver' ? alone.cruise.keep !== 0 : alone.walks
  }

  /** Somebody plays without touching the screen, or could do so at any moment. A phone must not go dark then. */
  get busy() {
    const quiet = performance.now() - Math.max(this.touched, this.padded)
    return quiet < STAYS && (!!this.pads.active || (this.enabled && !!this.goesOn))
  }

  /** Go, and Stop. */
  flip() {
    if (!this.moves) this.auto = !this.auto
    else if (this.intents.context === 'driver') this.alone.roll()
    else this.alone.flip()
  }

  /** Half a turn: on the spot, or with the car. */
  turnRound() {
    const { alone, intents, here } = this
    if (intents.context === 'driver') alone.round(here)
    else alone.stride.owes(Math.PI)
  }

  /** What the figure has in its hands, for the buttons of a gamepad in one hand. */
  private get inHands() {
    const { weapon, tool, carried } = this.mechanics ?? {}
    return carried ? 'full' : weapon ? 'weapon' : tool ? 'tool' : 'empty'
  }

  /** You see the realm and act in it, with nothing on top. */
  get enabled() {
    return playing(this.intents.context)
  }

  get yaw() {
    return this.look.yaw
  }
  set yaw(v) {
    this.look.yaw = v
  }

  get pitch() {
    return this.look.pitch
  }
  set pitch(v) {
    this.look.pitch = v
  }

  /** Whether the player has the view in hand. The camera leaves it alone then, and for a moment after that. */
  looks(now = performance.now()) {
    return this.touch.looking || now - this.look.looked < LEAVE_ALONE
  }

  /** Which way the screen is held. */
  get held(): Held {
    const { width, height } = this.viewport.stage
    return height >= width ? 'upright' : 'sideways'
  }

  /** Where the controls on the screen are. */
  get layout() {
    const { slots, held } = this
    const { now, only } = this.preferences
    const { size, moved } = only ? now.one : now
    this.arranged ??= arrange(this.viewport.stage, {
      side: only ?? now.side[held],
      slots,
      alone: only ? now.one.moves : undefined,
      size,
      sprint: !now.edgeSprint,
      custom: moved[held],
    })
    return this.arranged
  }

  /** The controls that there may be now. Nothing is worked out again while they, the screen and the wishes stay. */
  arrange(slots: readonly Slot[]) {
    const drawn = JSON.stringify([this.viewport.stage, slots])
    if (drawn !== this.drawn) this.arranged = undefined
    this.drawn = drawn
    this.slots = slots
    return this.layout
  }

  private uses(device: Using['device']) {
    const brand = this.pads.active?.brand ?? 'other'
    if (this.using.device === device && this.using.brand === brand) return
    this.using = { ...this.using, device, brand, alone: this.movesWith(device) }
    // Before its first press does anything, or that would be undone with everything from before.
    this.settle()
    this.onChange()
  }

  /** They have taken the keyboard, the other hand or half a controller, and do not expect that anything goes on by itself. */
  private settle() {
    const { moves } = this
    if (moves === this.went) return
    this.went = moves
    this.alone.clear()
    this.auto = false
  }

  private act(id: ActionId, device: Device) {
    if (id === 'dismiss' && device === 'keys' && performance.now() - this.lost < SAME_PRESS) return
    if (device === 'touch') this.knock()
    // Its very first press already means what it does for this player.
    if (device === 'pad') this.uses('pad')
    this.onAction(id, device)
  }

  /** A short knock in the hand, where the phone or gamepad can do it and the player likes it. */
  knock(strong = false) {
    if (!this.preferences.now.vibration) return
    const { device } = this.using
    if (device === 'touch') return void navigator.vibrate?.(strong ? 40 : 8)
    const pad = device === 'pad' && strong && navigator.getGamepads()[this.pads.active?.index ?? 0]
    const how = { duration: 90, weakMagnitude: 0.6, strongMagnitude: 0.3 }
    if (pad) pad.vibrationActuator?.playEffect('dual-rumble', how).catch(() => {})
  }

  /** Finds out what counts now. Call it when a window opens or closes; for each picture it happens anyway. */
  refresh() {
    const { intents } = this
    const before = intents.context
    if (intents.enter(contextOf(this.situation()))) this.cleared()
    if (intents.context === before) return
    // Nobody could put the sights down again while they build.
    this.trigger.clear()
    // Whoever gets out of a car stands beside it.
    if (intents.context === 'driver' || intents.context === 'passenger') this.stance.clear(true)
    if (this.had && this.enabled) {
      this.had = false
      this.mouse.grab(true)
    }
    this.onChange()
  }

  /** Nothing is held or on its way any more. What is still pressed has to be pressed again. */
  letGo() {
    this.intents.clear()
    this.cleared()
  }

  private cleared() {
    this.auto = false
    // Whoever opens a list at the wheel is still in the same car and in the same place. It only stops.
    if (this.situation().seat === 0) this.alone.halt()
    else this.alone.clear()
    this.touch.forget()
    this.look.forget()
    this.stance.clear()
    this.trigger.clear()
    this.drive.clear()
  }

  /** You are somebody new: in another realm, or back at the start. */
  reborn(yaw = this.yaw) {
    this.letGo()
    this.alone.clear()
    this.stance.clear(true)
    this.look.recenter(yaw)
  }

  /** A window, a list or the chat needs the mouse. When nothing lies over the game any more, it gets it back. */
  release() {
    this.had ||= this.mouse.wanted
    this.mouse.release()
    this.letGo()
  }

  /** The player goes on playing. Call it when they have just clicked or pressed something for it. */
  play() {
    if (this.using.device === 'keys') this.mouse.grab()
  }

  /** Once for each picture, before the steps of the simulation. `dt` in seconds. */
  frame(dt: number, now = performance.now()) {
    const { intents, look, trigger } = this
    dt = Math.min(dt, LONGEST)
    this.refresh()
    if (this.pads.poll(navigator.getGamepads?.() ?? [], now)) {
      this.padded = now
      this.uses('pad')
    }
    this.settle()
    const { moves } = this
    if (!this.enabled) return look.forget()
    const { x, y } = intents.turn.value
    const turns = moves && (intents.context !== 'driver' || this.alone.stride.looks)
    const { stick, by } = turns ? this.alone.stride.view(dt, intents.move.value, this.tilts, this.calm) : still
    look.by(by)
    look.update(dt, { x: x + stick.x, y: y + stick.y }, trigger.aims, now)
    if (turns && !this.calm) this.follow(dt, now)
  }

  private get calm() {
    return this.preferences.now.calm
  }

  /** The only stick, or the arrows, tilt the view now, and nobody walks by them. */
  get tilts() {
    const { intents, alone, trigger } = this
    return intents.context === 'passenger' || alone.stride.looks || trigger.aims
  }

  /** The view goes along with whoever cannot walk and look around at the same time. */
  private follow(dt: number, now: number) {
    const { intents, alone, look, told, here } = this
    const to = alone.guide.heading(here)
    if (to !== undefined && now - look.looked > LATER)
      look.yaw += clamp(shorter(to - look.yaw), -FOLLOWS * dt, FOLLOWS * dt)
    const walks = intents.context === 'foot' && (told.x || told.z)
    if (walks && this.inHands === 'empty' && !this.tilts && now - look.tilted > LATER)
      look.pitch += (LEVEL - look.pitch) * Math.min(1, dt * LEVELS)
  }

  /** Once for each step of the simulation: where you go, and which buttons it gets. `here` is also about your car. */
  read(body: Body, here = somewhere) {
    // As after a fall out of the realm. Walking on by yourself ends there as well.
    if (body.stale) {
      this.letGo()
      this.alone.clear()
    }
    this.here = here
    const told = this.decide(body, here)
    this.told = { ...told, step: this.told.step + 1 }
    return told
  }

  /** An edge can switch something, or it is held. That depends on who presses, and with what. */
  private take(edge: Edge, moves?: Moves) {
    const { stance, trigger, alone, preferences } = this
    const { now } = preferences
    const { device, source } = edge
    // From a list or with a screen reader nobody can hold anything.
    const once = source === 'list' || source === 'click'
    const single = moves && device !== 'keys' && device !== 'mouse'
    stance.edge(edge, single || once ? switches : now)
    trigger.edge(edge, single || once ? 'toggle' : device === 'touch' ? now.aimByTouch : now.aim, single && this.lasts)
    alone.stride.aims = trigger.aims
    if (moves) alone.edge(edge)
  }

  /** One press of Fire holds it, if somebody wants that. What fires once for each press has no use for it. */
  private get lasts() {
    const { mode } = this.mechanics?.weapon ?? {}
    return this.preferences.now.one.fire === 'toggle' && (mode === 'automatic' || mode === 'charged')
  }

  /** Whether it is held like that now. Nothing, where one press does not hold it. */
  get fires() {
    return this.moves && this.lasts ? this.trigger.held : undefined
  }

  private decide(body: Body, here: Ride) {
    const { intents, stance, trigger, alone, moves } = this
    const { context } = intents
    const { weapon, tool } = this.mechanics ?? {}
    const armed = weapon ? `${weapon.id} ${weapon.mode}` : (tool?.id ?? '')
    // Whoever still holds the trigger meant the one before.
    if (armed !== this.armed) trigger.clear()
    this.armed = armed
    for (const edge of intents.take()) {
      if (edge.down && edge.device === 'touch') this.knock()
      this.take(edge, moves)
    }
    // Then the next press loads it.
    if (weapon?.state === 'empty' || weapon?.state === 'reloading') trigger.rest()
    this.pull = trigger.step()
    if (context === 'driver') return this.drives(here, moves)
    // Whoever opens a list at the wheel has no other hand for the brake.
    if (moves && this.situation().seat === 0) return this.pedals({ gas: 0, brake: 1, gear: 'D' }, here.speed)
    if (!onFoot(context)) return { x: 0, z: 0, buttons: context !== 'passenger' && stance.ducks ? DUCK : 0 }
    const move = intents.move.value
    const { rim } = intents
    let go = { ...move, runs: rim && intents.move.device === 'touch' }
    if (moves) go = alone.walk({ ...move, rim }, body, this.tilts, here, this.yaw)
    else if (move.x || move.y) this.auto = false
    else if (this.auto) go.y = 1
    const { jump, duck, sprint } = stance.step(body, go.x !== 0 || go.y !== 0)
    const slowly = intents.holds('slow') ? SLOWLY : 1
    return {
      x: go.x * slowly,
      z: -go.y * slowly || 0,
      buttons: (jump ? JUMP : 0) | (sprint || go.runs ? RUN : 0) | (duck ? DUCK : 0),
    }
  }

  private drives(here: Ride, moves?: Moves) {
    const { intents, alone } = this
    let push = intents.move.value
    const handbrake = intents.holds('handbrake')
    if (moves) {
      const { keeps, helps } = this.preferences.now.one
      const { stride, cruise } = alone
      // As soon as it is to go, the stick steers again.
      if (cruise.keep) stride.looks = false
      if (stride.looks) push = still.stick
      // On a gamepad there may be pedals as well. Those on the screen are arrows, which switch.
      const gas = intents.level('gas', 'pad')
      if (gas) push = { ...push, y: Math.max(push.y, gas) }
      const brake = intents.level('brake', 'pad')
      return this.pedals(alone.drive({ push, brake, handbrake, keeps }, here, { moves, helps }), here.speed)
    }
    const pedals = {
      // The thumb on Boost cannot be on Go as well.
      gas: Math.max(intents.level('gas'), intents.level('boost', 'finger')),
      brake: intents.level('brake'),
      steer: push.x,
      handbrake,
      boost: intents.holds('boost'),
    }
    return this.pedals(pedals, here.speed)
  }

  private pedals(pedals: Partial<Pedals>, speed: number) {
    const none: Pedals = { gas: 0, brake: 0, steer: 0, handbrake: false, boost: false, speed }
    const { x, z, handbrake, boost } = this.drive.step({ ...none, ...pedals })
    return { x, z, buttons: (handbrake ? JUMP : 0) | (boost ? RUN : 0) }
  }
}
