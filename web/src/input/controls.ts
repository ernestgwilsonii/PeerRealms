/**
 * Everything the player does, put together: the one place that the rest of the page asks. It turns keys, mouse,
 * fingers and gamepads into where you look and what the simulation is told in each of its steps.
 */
import type { Ability, ActionId } from './actions.ts'
import { Bindings } from './bindings.ts'
import { contextOf, onFoot, playing, type Situation } from './context.ts'
import { Drive } from './drive.ts'
import { Pads } from './gamepad.ts'
import { type Device, Intents } from './intents.ts'
import { Keyboard } from './keyboard.ts'
import { arrange, type Layout, type Rect, type Slot, type Stage } from './layout.ts'
import { LEAVE_ALONE, Look } from './look.ts'
import type { Mechanics } from './mechanics.ts'
import { MouseControl } from './mouse.ts'
import { keyName, type Using } from './names.ts'
import { type Held, Preferences, type Shelf } from './settings.ts'
import { type Body, Stance } from './stance.ts'
import { type Surface, TouchInput } from './touch.ts'
import { type Pull, Trigger } from './trigger.ts'
import { Viewport } from './viewport.ts'

/** The buttons as the simulation knows them, in crates/core/src/sim.rs. In a car they are the handbrake and boost. */
export const JUMP = 1
export const RUN = 2
export const DUCK = 4

/** Part of the usual speed with the key for walking slowly. */
const SLOWLY = 0.4
/** With one thumb, the camera turns the way you walk: radians per second with the stick pushed all the way aside. */
const FOLLOW = 1.5
/** After a pause a held key turns you as far as in this time, in seconds. The simulation catches up no more either. */
const LONGEST = 0.25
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

/** Whether holding Ctrl is safe. With Ctrl and W, everything but a Mac closes the page. */
const onApple = () => /Mac|iP(hone|ad|od)/.test(navigator.platform)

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
  /** You walk on by yourself, until you do anything else. */
  auto = false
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
  using: Using = { device: matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys', brand: 'other' }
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
  /** What this realm and its host can do, besides `mechanics`. */
  can: (ability: Ability) => boolean = () => false
  onAction: (id: ActionId, device: Device) => void = () => {}
  /** Another context, device or size: whatever shows it has to be drawn again. */
  onChange: () => void = () => {}
  /** Where the stick is while somebody holds it. */
  onStick: Surface['onStick'] = () => {}
  /** The player has taken the mouse back. */
  onMouseLost: () => void = () => {}
  /** The picture has another size. */
  onSize: (stage: Stage) => void = () => {}
  private slots: readonly Slot[] = []
  private drawn = ''
  private touched = Number.NEGATIVE_INFINITY
  private lost = Number.NEGATIVE_INFINITY
  private arranged?: Layout
  /** What is in your hands, and how it fires. */
  private armed = ''
  /** The game had the mouse until something else needed it. */
  private had = false

  constructor({ root, probe, shelf }: Parts) {
    this.preferences = new Preferences(shelf, matchMedia('(prefers-reduced-motion: reduce)').matches)
    this.bindings = new Bindings(() => this.preferences.now, onApple)
    this.look = new Look(() => this.preferences.now.feel)
    this.viewport = new Viewport(root, probe)
    const { intents, bindings, look } = this
    intents.can = ability => this.mechanics?.can.includes(ability) || this.can(ability)
    intents.onAction = (id, device) => this.act(id, device)
    const plays = () => this.enabled
    const stage = () => this.viewport.stage
    this.touch = new TouchInput(root, intents, look, {
      plays,
      stage,
      zoomed: () => this.viewport.zoomed,
      layout: () => this.layout,
      figure: () => this.figure(),
      settings: () => this.preferences.now,
      onStick: at => this.onStick(at),
      onTouch: () => {
        this.touched = performance.now()
        this.uses('touch')
      },
    })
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
    this.pads = new Pads(intents, bindings, () => this.preferences.now)
    this.pads.onChange = () => this.onChange()
    this.viewport.onTurn = () => {
      this.letGo()
      this.touch.drop()
    }
    this.viewport.onChange = now => {
      this.arranged = undefined
      this.onSize(now)
      this.onChange()
    }
    this.preferences.watch(() => {
      // The controls may be somewhere else now, so whatever holds them holds nothing any more. Behind a window nothing
      // is held, and who moves a slider with a gamepad goes on doing so.
      if (this.arranged && this.enabled) this.letGo()
      this.arranged = undefined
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
    const { now } = this.preferences
    this.arranged ??= arrange(this.viewport.stage, {
      side: now.side[this.held],
      slots: this.slots,
      oneThumb: now.oneThumb,
      size: now.size,
      sprint: !now.edgeSprint,
      custom: now.moved[this.held],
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
    this.using = { ...this.using, device, brand }
    this.onChange()
  }

  private act(id: ActionId, device: Device) {
    if (id === 'dismiss' && device === 'keys' && performance.now() - this.lost < SAME_PRESS) return
    if (device === 'touch') this.knock()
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
    this.touch.forget()
    this.look.forget()
    this.stance.clear()
    this.trigger.clear()
    this.drive.clear()
  }

  /** You are somebody new: in another realm, or back at the start. */
  reborn(yaw = this.yaw) {
    this.letGo()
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
    const { intents, look } = this
    dt = Math.min(dt, LONGEST)
    this.refresh()
    if (this.pads.poll(navigator.getGamepads?.() ?? [], now)) this.uses('pad')
    if (!this.enabled) return look.forget()
    look.update(dt, intents.turn.value, this.trigger.aims, now)
    const { x, y } = intents.move.value
    const follows = this.layout.oneThumb && !this.preferences.now.calm && onFoot(intents.context)
    if (follows && y > 0.3 && !this.looks(now)) look.yaw -= x * FOLLOW * dt
  }

  /** Once for each step of the simulation: where you go, and which buttons it gets. `speed` is that of your car. */
  read(body: Body, speed = 0) {
    // As after a fall out of the realm. Walking on by yourself ends there as well.
    if (body.stale) this.letGo()
    const told = this.decide(body, speed)
    this.told = { ...told, step: this.told.step + 1 }
    return told
  }

  private decide(body: Body, speed: number) {
    const { intents, stance, trigger, preferences } = this
    const { context } = intents
    const { now } = preferences
    const { weapon, tool } = this.mechanics ?? {}
    const armed = weapon ? `${weapon.id} ${weapon.mode}` : (tool?.id ?? '')
    // Whoever still holds the trigger meant the one before.
    if (armed !== this.armed) trigger.clear()
    this.armed = armed
    for (const edge of intents.take()) {
      if (edge.down && edge.device === 'touch') this.knock()
      stance.edge(edge, now)
      trigger.edge(edge, edge.device === 'touch' ? now.aimByTouch : now.aim)
    }
    this.pull = trigger.step()
    const move = intents.move.value
    if (context === 'driver') {
      // With one thumb, the stick does the pedals as well, and Boost at its rim.
      const alone = this.layout.oneThumb && intents.move.device === 'touch'
      const push = alone ? move.y : 0
      const { x, z, handbrake, boost } = this.drive.step({
        // The thumb on Boost cannot be on Go as well.
        gas: Math.max(intents.level('gas'), intents.level('boost', 'finger'), push),
        brake: Math.max(intents.level('brake'), -push),
        steer: move.x,
        handbrake: intents.holds('handbrake'),
        boost: intents.holds('boost') || (alone && intents.rim),
        speed,
      })
      return { x, z, buttons: (handbrake ? JUMP : 0) | (boost ? RUN : 0) }
    }
    if (!onFoot(context)) return { x: 0, z: 0, buttons: context !== 'passenger' && stance.ducks ? DUCK : 0 }
    const walks = move.x !== 0 || move.y !== 0
    if (walks) this.auto = false
    const { jump, duck, sprint } = stance.step(body, walks || this.auto)
    const slowly = intents.holds('slow') ? SLOWLY : 1
    const runs = sprint || (intents.rim && intents.move.device === 'touch')
    return {
      x: move.x * slowly,
      z: -(this.auto ? 1 : move.y) * slowly || 0,
      buttons: (jump ? JUMP : 0) | (runs ? RUN : 0) | (duck ? DUCK : 0),
    }
  }
}
