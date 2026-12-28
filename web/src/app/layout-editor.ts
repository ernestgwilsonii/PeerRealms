/** Lets players put the buttons where they want them, on the screen as it will be. */
import { type Ability, type Context, common } from '../input/actions.ts'
import type { Point } from '../input/axes.ts'
import type { Controls } from '../input/controls.ts'
import { Editing, type InTheWay, settled } from '../input/editing.ts'
import type { Custom, Rect, Slot } from '../input/layout.ts'
import type { Weapon } from '../input/mechanics.ts'
import { type Held, usual } from '../input/settings.ts'
import { buttonsFor, type Moment, placesFor } from './buttons.ts'
import { $, attribute, el, say, write } from './dom.ts'
import { fit, put } from './overlay.ts'

const situations = { foot: 'Walking', build: 'Building', driver: 'Driving' } as const
type Shown = keyof typeof situations
/** How far an arrow key moves a button, in points, and how much bigger the keys + and - make it. */
const STEP = 6
const TIMES = 1.06
/** Its buttons need words also while your hands are empty. */
const anything: Weapon = {
  id: '',
  name: 'Weapon',
  ammo: 0,
  reserve: 0,
  mode: 'single',
  modes: ['single'],
  state: 'ready',
}

/** What has been changed for one way of holding the phone. */
interface Draft {
  custom: Custom
  solid: number
}

export class LayoutEditor {
  private window = $<HTMLDialogElement>('editor')
  private area = el('div')
  private panel = el('div', '', { className: 'panel' })
  private note = el('p', '', { role: 'status' })
  private context = el('select', '', { ariaLabel: 'What you do' })
  private bigger = el('button', '+', { type: 'button', ariaLabel: 'Bigger' })
  private smaller = el('button', '−', { type: 'button', ariaLabel: 'Smaller' })
  private solid = el('input', '', { type: 'range', min: '0.25', max: '1', step: '0.05' })
  private controls: Controls
  private editing?: Editing
  private held: Held = 'upright'
  private screen = ''
  /** Both ways of holding the phone, until they are saved. */
  private drafts: Partial<Record<Held, Draft>> = {}
  private chosen?: Slot | 'stick'
  /** The finger that drags something. The others have to wait. */
  private finger?: number

  constructor(controls: Controls) {
    this.controls = controls
    this.context.append(...Object.entries(situations).map(([value, text]) => el('option', text, { value })))
    this.context.onchange = () => {
      this.chosen = undefined
      this.draw()
    }
    this.solid.oninput = () => this.show(this.solid.valueAsNumber)
    this.bigger.onclick = () => this.scale(TIMES ** 2)
    this.smaller.onclick = () => this.scale(TIMES ** -2)
    const first = el('div', '', { className: 'row' })
    first.append(this.context, this.smaller, this.bigger)
    const last = el('div', '', { className: 'row' })
    const flip = () => this.panel.classList.toggle('low')
    last.append(
      el('button', 'Save', { type: 'button', className: 'main', onclick: () => this.save() }),
      el('button', 'Cancel', { type: 'button', onclick: () => this.close() }),
      el('button', 'Reset', { type: 'button', onclick: () => this.reset() }),
      el('button', '↕', { type: 'button', ariaLabel: 'Move this panel out of the way', onclick: flip }),
    )
    const solid = el('label', 'How solid the buttons are')
    solid.append(this.solid)
    this.panel.append(first, solid, last, this.note)
    this.window.append(this.area, this.panel)
    this.window.addEventListener('close', () => {
      this.editing = undefined
    })
    // iPhones can take a finger for themselves without a word. It must not keep everything from the others for ever.
    const count = (e: TouchEvent) => {
      if (!e.touches.length) this.end()
    }
    this.window.addEventListener('touchend', count)
    this.window.addEventListener('touchcancel', count)
    this.window.addEventListener('pointerdown', e => e.isPrimary && this.end(), true)
    addEventListener('blur', () => this.end())
  }

  get isOpen() {
    return this.window.open
  }

  open() {
    this.drafts = {}
    this.screen = ''
    this.chosen = undefined
    // From the last time, and maybe for another screen.
    this.area.replaceChildren()
    if (!this.window.open) this.window.showModal()
    this.refresh()
    this.say('Drag a button where you want it. Turn the phone to change the other view as well.')
  }

  /** Nothing is saved. */
  close() {
    this.window.close()
  }

  private save() {
    const { preferences } = this.controls
    this.keep()
    const { moved, opacity } = preferences.now
    const { upright, sideways } = this.drafts
    preferences.change({
      moved: { upright: upright?.custom ?? moved.upright, sideways: sideways?.custom ?? moved.sideways },
      opacity: { upright: upright?.solid ?? opacity.upright, sideways: sideways?.solid ?? opacity.sideways },
    })
    this.close()
  }

  private keep() {
    if (this.editing) this.drafts[this.held] = { custom: this.editing.custom, solid: this.solid.valueAsNumber }
  }

  private show(solid: number) {
    this.solid.value = String(solid)
    this.window.style.setProperty('--solid', this.solid.value)
  }

  /** For the phone as you hold it now. The other way of holding it stays as it is. */
  private reset() {
    this.editing?.reset()
    this.show(usual.opacity[this.held])
    this.chosen = undefined
    this.draw()
    this.say(`Everything is as usual again with the phone ${this.held}. Save keeps it that way.`)
  }

  /** The screen may have another size now, or be turned round. */
  refresh() {
    if (!this.isOpen) return
    const { viewport, preferences, held } = this.controls
    const screen = JSON.stringify(viewport.stage)
    if (screen === this.screen) return
    this.keep()
    this.screen = screen
    this.held = held
    const { now } = preferences
    const groups = (['foot', 'build', 'driver', 'passenger'] as const).map(context => this.places(context))
    const { oneThumb, size, edgeSprint } = now
    const wishes = { side: now.side[held], oneThumb, size, sprint: !edgeSprint }
    const { custom, solid } = this.drafts[held] ?? { custom: now.moved[held], solid: now.opacity[held] }
    this.editing = new Editing(viewport.stage, wishes, groups, custom)
    this.show(solid)
    this.draw()
  }

  private can = (ability: Ability) => common.includes(ability) || this.controls.intents.can(ability)

  private moment(context: Context): Moment {
    const { oneThumb, edgeSprint } = this.controls.preferences.now
    return {
      context,
      can: this.can,
      oneThumb: oneThumb && this.held === 'upright',
      edgeSprint,
      ducks: false,
      keptDown: false,
      sprints: false,
      aims: false,
      auto: false,
      target: { id: '', does: 'What you can do here', name: '', distance: 0, off: 0 },
      others: true,
      asks: false,
      piece: 'Piece',
      weapon: this.can('weapons') ? (this.controls.mechanics?.weapon ?? anything) : undefined,
      // It has the place of Fire.
      carried: this.can('carry') && !this.can('weapons') ? 'it' : undefined,
    }
  }

  private places(context: Context) {
    return placesFor(this.moment(context))
  }

  private draw() {
    const { editing } = this
    if (!editing) return
    // Whatever was dragged is not there any more.
    this.letGo()
    const context = this.context.value as Shown
    const slots = this.places(context)
    const texts = buttonsFor(this.moment(context))
    const { places, clear, lane, left } = editing.layout(slots)
    const zone = (r: Rect, name: string) => {
      const e = el('div', '', { className: `zone ${name}` })
      put(e, r)
      return e
    }
    const there = (Object.keys(places) as Slot[]).filter(slot => !settled.has(slot))
    this.area.replaceChildren(
      zone(clear, 'walk'),
      zone(lane, 'free'),
      this.box('stick', 'Stick', editing.where('stick', slots)!),
      ...there.map(slot => this.box(slot, texts[slot]?.text ?? slot, places[slot]!, texts[slot]?.label)),
      ...(places.menu ? [zone(places.menu, 'fixed')] : []),
    )
    for (const b of this.area.querySelectorAll('button')) fit(b)
    const without = left.flatMap(slot => (slot === 'map' ? [] : (texts[slot]?.label ?? texts[slot]?.text ?? [])))
    const listed = `There is no room for these here, so they are in the list of actions: ${without.join(', ')}.`
    this.say(without.length ? listed : '')
    this.mark()
  }

  private box(slot: Slot | 'stick', text: string, r: Rect, label?: string) {
    const b = el('button', '', { type: 'button' })
    b.dataset.slot = slot
    write(b, { span: text })
    attribute(b, 'aria-label', label)
    put(b, r)
    b.onfocus = () => this.choose(slot)
    b.onkeydown = e => this.key(e, slot)
    this.drags(b, slot)
    return b
  }

  private choose(slot: Slot | 'stick') {
    this.chosen = slot
    this.mark()
  }

  private mark() {
    for (const b of this.area.querySelectorAll('button')) {
      const chosen = b.dataset.slot === this.chosen
      b.classList.toggle('chosen', chosen)
      if (!chosen) b.classList.remove('bad')
    }
    this.bigger.disabled = this.smaller.disabled = !this.chosen
  }

  private boxOf(slot: Slot | 'stick') {
    return this.area.querySelector<HTMLElement>(`button[data-slot="${slot}"]`)
  }

  /** While it is dragged it goes along everywhere. Let go of it in a bad place, and it is back at the last good one. */
  private drags(b: HTMLElement, slot: Slot | 'stick') {
    let from: Point & { r: Rect }
    b.addEventListener('pointerdown', e => {
      const r = this.editing?.where(slot, this.slots)
      if (!r || this.finger !== undefined) return
      from = { x: e.clientX, y: e.clientY, r }
      this.finger = e.pointerId
      this.editing!.begin()
      try {
        b.setPointerCapture(e.pointerId)
      } catch {
        // It has gone already, and `end` will hear of it.
      }
      this.choose(slot)
      this.panel.classList.add('faint')
    })
    b.addEventListener('pointermove', e => {
      // Esc may have closed the window meanwhile.
      if (this.finger !== e.pointerId || !this.editing) return
      const to = { ...from.r, x: from.r.x + e.clientX - from.x, y: from.r.y + e.clientY - from.y }
      this.tell(this.editing.put(slot, to))
      this.settle()
      put(b, to)
    })
    const end = (e: PointerEvent) => this.finger === e.pointerId && this.end()
    b.addEventListener('pointerup', end)
    b.addEventListener('pointercancel', end)
  }

  /** What was dragged stays where it could last be. */
  private end() {
    if (this.finger === undefined) return
    this.letGo()
    this.settle()
    for (const b of this.area.querySelectorAll('.bad')) b.classList.remove('bad')
  }

  private letGo() {
    this.finger = undefined
    this.panel.classList.remove('faint')
  }

  private get slots() {
    return this.places(this.context.value as Shown)
  }

  /** Everything where it really is now. */
  private settle() {
    const { editing, slots } = this
    if (!editing) return
    for (const b of this.area.querySelectorAll('button')) put(b, editing.where(b.dataset.slot as Slot, slots))
  }

  private key(e: KeyboardEvent, slot: Slot | 'stick') {
    // With these the browser makes the page bigger, or goes back to the one before.
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const [x, y] = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[
      e.key
    ] ?? [0, 0]
    const times = { '+': TIMES, '=': TIMES, '-': 1 / TIMES }[e.key]
    if (!x && !y && !times) return
    e.preventDefault()
    // A finger may have chosen another one since this one got the focus.
    this.choose(slot)
    if (times) return this.scale(times)
    const r = this.editing?.where(slot, this.slots)
    if (!r) return
    this.editing!.begin()
    this.tell(this.editing!.put(slot, { ...r, x: r.x + x, y: r.y + y }))
    this.settle()
  }

  private scale(times: number) {
    if (this.chosen) this.tell(this.editing?.scale(this.chosen, this.slots, times))
    this.settle()
  }

  private tell(inTheWay?: InTheWay) {
    if (this.chosen) this.boxOf(this.chosen)?.classList.toggle('bad', !!inTheWay)
    if (!inTheWay) return this.say('')
    const places: Partial<Record<InTheWay, string>> = {
      stick: 'That is where your thumb walks.',
      view: 'That stays free for looking around.',
      menu: 'The menu always stays there.',
      map: 'That is where the map of a town is.',
    }
    const slot = inTheWay as Slot
    const elsewhere = Object.entries(situations).find(([context]) => this.places(context as Shown).includes(slot))
    const there = this.boxOf(slot)
    const without =
      there?.getAttribute('aria-label') ??
      there?.textContent ??
      `a button that is there while ${elsewhere?.[1].toLowerCase()}`
    this.say(places[inTheWay] ?? `Then there would be no room for ${without}.`)
  }

  private say(text: string) {
    say(this.note, text)
  }
}
