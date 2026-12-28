/** The window in which players set up their controls, and in which the help stands. */
import { type ActionId, actionIds, actions, type Group, PAD, useful } from '../input/actions.ts'
import { fixed, WAY_OUT } from '../input/bindings.ts'
import type { Controls } from '../input/controls.ts'
import { arrange, type Side } from '../input/layout.ts'
import { type Using, ways } from '../input/names.ts'
import { type Held, MOST, type Section, type Settings, usual } from '../input/settings.ts'
import { placesFor } from './buttons.ts'
import { Capture } from './capture.ts'
import { sure } from './dialogs.ts'
import { $, el } from './dom.ts'
import { button, check, choose, type Part, percent, slide, words } from './form.ts'
import { LayoutEditor } from './layout-editor.ts'

const both: Held[] = ['upright', 'sideways']
/** A phone, for the little pictures. */
const PHONE = { short: 390, long: 760, safe: { left: 0, top: 0, right: 0, bottom: 0 } }

const waysToHold = (hold: string, toggle: string) => [
  { value: 'hold' as const, text: hold },
  { value: 'toggle' as const, text: toggle },
]

const svg = (tag: string, attributes: Record<string, string | number>) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(attributes)) e.setAttribute(name, String(value))
  return e
}

/** What a phone held like this looks like, with the stick on this side. */
export function preview(held: Held, side: Side) {
  const { short, long, safe } = PHONE
  const [width, height] = held === 'upright' ? [short, long] : [long, short]
  const slots = placesFor({ context: 'foot', can: a => a === 'duck', oneThumb: false, edgeSprint: true })
  const { region, rest, radius, places } = arrange({ width, height, safe }, { side, slots })
  const picture = svg('svg', {
    viewBox: `-8 -8 ${width + 16} ${height + 16}`,
    class: `phone ${held}`,
    'aria-hidden': 'true',
  })
  picture.append(
    svg('rect', { class: 'glass', x: 0, y: 0, width, height, rx: 46 }),
    svg('rect', { class: 'walk', x: region.x, y: region.y, width: region.w, height: region.h, rx: 24 }),
    svg('circle', { class: 'stick', cx: rest.x, cy: rest.y, r: radius }),
    // Few realms have a map, and it is nothing to press.
    ...Object.values({ ...places, map: undefined }).flatMap(r =>
      r ? [svg('rect', { class: 'button', x: r.x, y: r.y, width: r.w, height: r.h, rx: 18 })] : [],
    ),
  )
  const middle = height * 0.4
  for (const [what, x] of [
    ['Walk', side === 'left' ? width / 4 : (width * 3) / 4],
    ['Look', side === 'left' ? (width * 3) / 4 : width / 4],
  ] as const) {
    const text = svg('text', { x, y: middle, 'text-anchor': 'middle' })
    text.textContent = what
    picture.append(text)
  }
  return picture
}

type Tab = 'Touch' | 'Looking' | 'Keyboard and mouse' | 'Gamepad' | 'Comfort' | 'Help'
type Device = Using['device']
/** The part that is about what somebody has in their hands. */
const about: Record<Device, Tab> = { touch: 'Touch', keys: 'Keyboard and mouse', pad: 'Gamepad' }

export class ControlsWindow {
  private window = $<HTMLDialogElement>('settings')
  private names = el('nav', '', { className: 'tabs', ariaLabel: 'Parts of the settings' })
  private note = el('p', '', { className: 'note', role: 'status' })
  private body = el('div', '', { className: 'body' })
  private parts = new Map<Tab, Part[]>()
  /** The part they were in last. */
  private tab?: Tab
  private helpFor: Device
  private controls: Controls
  private capture: Capture
  readonly editor: LayoutEditor

  constructor(controls: Controls) {
    this.controls = controls
    this.helpFor = controls.using.device
    this.capture = new Capture(controls)
    this.editor = new LayoutEditor(controls)
    const head = el('header')
    head.append(el('h2', 'Settings'), el('button', 'Close', { type: 'button', onclick: () => this.close() }))
    this.names.append(...this.tabs.map(name => el('button', name, { type: 'button', onclick: () => this.show(name) })))
    this.window.append(head, this.names, this.note, this.body)
    this.window.addEventListener('close', () => controls.refresh())
    controls.preferences.watch(() => this.sync())
  }

  get isOpen() {
    return this.window.open || this.editor.isOpen
  }

  /** By touch always where the sides can be swapped. Otherwise where they were last. */
  open(tab?: Tab) {
    const { device } = this.controls.using
    this.controls.release()
    this.helpFor = device
    // Another realm may be able to do other things.
    this.parts.clear()
    if (!this.window.open) this.window.showModal()
    this.show(tab ?? ((device !== 'touch' && this.tab) || about[device]))
    this.controls.refresh()
    this.reveal()
  }

  /** Closes what lies on top: the editor goes back to here. */
  close() {
    if (this.editor.isOpen) this.editor.close()
    else this.window.close()
  }

  /** The next part, or the one before. Not while a question or the editor lies on top. */
  turn(by: number) {
    const { tabs } = this
    if (this.editor.isOpen || $<HTMLDialogElement>('dialog').open) return
    this.show(tabs[(tabs.indexOf(this.tab!) + by + tabs.length) % tabs.length])
    this.reveal()
  }

  /** The name of this part, which can be beyond the edge on a phone. */
  private reveal() {
    const name = this.names.children[this.tabs.indexOf(this.tab!)] as HTMLElement
    name.focus()
    name.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  /** The screen or the gamepad is another one now. */
  refresh() {
    if (this.window.open) this.sync()
    this.capture.refresh()
    this.editor.refresh()
  }

  private readonly make: Record<Tab, () => Part[]> = {
    Touch: () => this.touch(),
    Looking: () => this.looking(),
    'Keyboard and mouse': () => this.keyboard(),
    Gamepad: () => this.gamepad(),
    Comfort: () => this.comfort(),
    Help: () => this.help(),
  }

  private readonly tabs = Object.keys(this.make) as Tab[]

  private show(tab: Tab) {
    this.tab = tab
    for (const [i, name] of this.tabs.entries())
      this.names.children[i].setAttribute('aria-pressed', String(name === tab))
    const parts = this.parts.get(tab) ?? this.make[tab]()
    this.parts.set(tab, parts)
    this.body.replaceChildren(...parts.map(part => part.e))
    this.body.scrollTop = 0
    this.note.textContent = ''
    this.sync()
  }

  private sync() {
    for (const part of this.parts.get(this.tab!) ?? []) part.sync()
  }

  private get now(): Settings {
    return this.controls.preferences.now
  }

  private change(wish: Partial<Settings>) {
    this.controls.preferences.change(wish)
  }

  /** Sets back what a part shows. `shared` stands in more than one part, and is stored with another one. */
  private reset(text: string, sections: Section[], ...shared: (keyof Settings)[]) {
    return button(text, () => {
      this.controls.preferences.reset(...sections)
      this.change(Object.fromEntries(shared.map(name => [name, usual[name]])))
    })
  }

  private touch(): Part[] {
    const { preferences } = this.controls
    const sides = (held: Held) =>
      choose<Side>(
        held === 'upright' ? 'Movement stick side, phone upright' : 'Movement stick side, phone sideways',
        (['left', 'right'] as const).map(side => ({
          value: side,
          text: side === 'left' ? 'Left' : 'Right',
          picture: () => preview(held, side),
        })),
        () => preferences.sideOf(held),
        side => preferences.setSide(held, side),
      )
    return [
      button('Swap sides', () => preferences.swap(this.controls.held), true),
      words(() => {
        const { held } = this.controls
        const [hand, side] = [preferences.handOf(held), preferences.sideOf(held)]
        // One thumb has them all on its own side.
        if (hand === side) return `For your ${hand} thumb now: the stick and the buttons are on the ${side}.`
        return `For ${hand}-handed players now: the stick that walks is on the ${side}, the buttons are on the ${hand}.`
      }),
      ...both.map(sides),
      check(
        'Use the same side in both',
        () => this.now.sameSide,
        same => preferences.setSameSide(same, this.controls.held),
      ),
      choose(
        'The stick',
        [
          { value: 'floating', text: 'is wherever your thumb comes down' },
          { value: 'fixed', text: 'stays in its place' },
        ],
        () => this.now.stick,
        stick => this.change({ stick }),
      ),
      check(
        'Push the stick to its rim to sprint. Without this, there is a Sprint button',
        () => this.now.edgeSprint,
        edgeSprint => this.change({ edgeSprint }),
      ),
      this.duck('while your thumb is on it'),
      ...this.aim('aimByTouch', 'while your thumb is on it'),
      check(
        'One thumb, while the phone is upright: the camera follows you, Walk on walks by itself',
        () => this.now.oneThumb,
        oneThumb => preferences.setOneThumb(oneThumb),
      ),
      slide(
        'Size of the buttons',
        [1, 1.5, 0.05],
        () => this.now.size,
        size => this.change({ size }),
      ),
      words(() => {
        const { grown } = this.controls.layout
        const { size } = this.now
        if (size < 1.01) return ''
        const most = `On this screen there is room for ${percent(grown)}. Single buttons can still be made bigger. `
        return `${size > grown + 0.01 ? most : ''}What has no place any more is in the list of actions.`
      }),
      slide(
        'How solid the buttons are',
        [0.25, 1, 0.05],
        () => this.now.opacity[this.controls.held],
        opacity => this.change({ opacity: { upright: opacity, sideways: opacity } }),
      ),
      button('Move or resize single buttons', () => this.editor.open()),
      this.reset('Reset touch controls', ['touch', 'layout'], 'duck'),
    ]
  }

  /** One wish for all devices, so it stands with each of them. */
  private duck(hold: string) {
    return choose(
      'Crouch',
      waysToHold(hold, 'on and off'),
      () => this.now.duck,
      duck => this.change({ duck }),
    )
  }

  /** In most realms there is nothing to aim. */
  private aim(key: 'aim' | 'aimByTouch', hold: string): Part[] {
    if (!this.useful('aim')) return []
    return [
      choose(
        'Aim',
        waysToHold(hold, 'on and off'),
        () => this.now[key],
        how => this.change({ [key]: how }),
      ),
    ]
  }

  private looking(): Part[] {
    const speed = (label: string, key: 'horizontal' | 'vertical' | 'touch' | 'mouse' | 'stick') =>
      slide(
        label,
        [0.2, 4, 0.05],
        () => this.now.feel[key],
        v => this.change({ feel: { ...this.now.feel, [key]: v } }),
      )
    return [
      words('How fast the view turns. 100 % is the usual speed.'),
      speed('Dragging on the screen', 'touch'),
      speed('Mouse', 'mouse'),
      speed('Stick of a gamepad, and arrow keys', 'stick'),
      speed('To the sides', 'horizontal'),
      speed('Up and down', 'vertical'),
      slide(
        'While you aim',
        [0.1, 1, 0.05],
        () => this.now.feel.aimed,
        aimed => this.change({ feel: { ...this.now.feel, aimed } }),
      ),
      check(
        'Up and down the other way round',
        () => this.now.feel.invertY,
        invertY => this.change({ feel: { ...this.now.feel, invertY } }),
      ),
      this.reset('Reset looking', ['look']),
    ]
  }

  private keyboard(): Part[] {
    return [
      words(() =>
        this.controls.bindings.ctrl() ? '' : 'Ctrl cannot be used here: together with W it closes the page.',
      ),
      this.duck('while the key is held'),
      choose(
        'Sprint',
        waysToHold('while the key is held', 'on and off'),
        () => this.now.sprint,
        sprint => this.change({ sprint }),
      ),
      ...this.aim('aim', 'while the key is held'),
      ...this.bindings('keys'),
      words('Esc always opens and closes the menu. In lists, the arrow keys, Enter and Esc work as well.'),
      this.reset('Reset keyboard and mouse', ['keys']),
    ]
  }

  /** Everything that a key or button can be chosen for. */
  private bindings(kind: 'keys' | 'pad'): Part[] {
    const { bindings } = this.controls
    const own = (id: ActionId) => !fixed(id) && !(kind === 'pad' && actions[id].stick) && this.useful(id)
    const groups = [...new Set(actionIds.map(id => actions[id].group))]
    return groups.flatMap((group: Group) => {
      const ids = actionIds.filter(id => actions[id].group === group && own(id))
      if (!ids.length) return []
      const list = el('dl', '', { className: 'keys' })
      const rows = ids.map(id => {
        const does = el('dd')
        list.append(el('dt', actions[id].label), does)
        return { id, does, drawn: '' }
      })
      const ask = async (id: ActionId, does: HTMLElement, i: number) => {
        this.note.textContent = await this.capture.choose(kind, id, i)
        // This line may have been written anew. Without a mouse, people go on from where they were.
        const { children } = does
        ;(children[Math.min(i, children.length - 1)] as HTMLElement).focus()
      }
      const sync = () => {
        for (const row of rows) {
          const { id, does } = row
          const { label } = actions[id]
          const now: readonly (string | number)[] = kind === 'keys' ? bindings.keys(id) : bindings.buttons(id)
          const names = now.map(v => this.capture.nameOf(v))
          // What has not changed keeps its buttons, and with them the focus.
          const drawn = JSON.stringify(names)
          if (row.drawn === drawn) continue
          row.drawn = drawn
          const buttons = names.map((name, i) => {
            const stays = id === 'menu' && (now[i] === WAY_OUT.key || now[i] === WAY_OUT.button)
            return el('button', name, {
              type: 'button',
              disabled: stays,
              ariaLabel: stays ? `${label}: ${name}. This one stays` : `${label}: ${name}. Choose another`,
              onclick: () => void ask(id, does, i),
            })
          })
          if (names.length < MOST)
            buttons.push(
              el('button', '+', {
                type: 'button',
                ariaLabel: `${label}: add one more`,
                onclick: () => void ask(id, does, now.length),
              }),
            )
          const focused = [...does.children].indexOf(document.activeElement as Element)
          does.replaceChildren(...buttons)
          buttons[Math.min(focused, buttons.length - 1)]?.focus()
        }
      }
      return [
        { e: el('h3', group), sync() {} },
        { e: list, sync },
      ]
    })
  }

  private gamepad(): Part[] {
    const { pads } = this.controls
    const dots = [el('i'), el('i')]
    const circles = el('div', '', { className: 'sticks' })
    for (const dot of dots) {
      const circle = el('div')
      circle.append(dot)
      circles.append(circle)
    }
    const dead = () => this.now.dead
    /** For each picture, as long as this part is open. */
    let looking = false
    const look = () => {
      looking = this.window.open && circles.isConnected
      if (!looking) return
      for (const [i, { x, y }] of pads.sticks.entries()) {
        dots[i].style.transform = `translate(${x * 40}px, ${y * 40}px)`
        dots[i].classList.toggle('counts', Math.hypot(x, y) > dead())
      }
      requestAnimationFrame(look)
    }
    const setUp = button('Set up this gamepad', async () => {
      this.note.textContent = await this.capture.introduce()
    })
    return [
      words(() => {
        const { active } = pads
        if (!active) return 'No gamepad yet. Connect one and press any of its buttons twice.'
        return this.capture.knows(active.id)
          ? `Connected: ${active.id}`
          : `Connected: ${active.id}. Your browser does not know its buttons and sticks, so set it up first.`
      }),
      {
        e: setUp.e,
        sync() {
          setUp.sync()
          ;(setUp.e as HTMLButtonElement).disabled = !pads.active
        },
      },
      {
        e: circles,
        sync() {
          circles.style.setProperty('--dead', `${dead() * 80}px`)
          if (!looking) look()
        },
      },
      slide('How far a stick has to be pushed before it counts', [0.05, 0.5, 0.01], dead, dead =>
        this.change({ dead }),
      ),
      check(
        'Vibration',
        () => this.now.vibration,
        vibration => this.change({ vibration }),
      ),
      this.duck('while the button is held'),
      ...this.aim('aim', 'while the trigger is held'),
      ...this.bindings('pad'),
      words(
        () => `${this.capture.nameOf(WAY_OUT.button)} always opens and closes the menu. In lists, the cross goes up
        and down, ${this.capture.nameOf(PAD.south)} chooses and ${this.capture.nameOf(PAD.east)} goes back.`,
      ),
      this.reset('Reset gamepad', ['pad'], 'duck', 'aim'),
    ]
  }

  private comfort(): Part[] {
    return [
      check(
        'Strong contrast for everything over the game',
        () => this.now.contrast,
        contrast => this.change({ contrast }),
      ),
      check(
        'Calm camera: it does not turn, glide or follow by itself, not even in a car',
        () => this.now.calm,
        calm => this.change({ calm }),
      ),
      check(
        'Vibration, where the phone or gamepad can',
        () => this.now.vibration,
        vibration => this.change({ vibration }),
      ),
      check(
        'Show what the controls are doing, to find out what is wrong. Nothing of it is sent anywhere',
        () => this.now.diagnostics,
        diagnostics => this.change({ diagnostics }),
      ),
      this.reset('Reset comfort', ['comfort'], 'vibration'),
      button('Reset everything', () => void this.everything()),
    ]
  }

  private async everything() {
    const { preferences } = this.controls
    if (await sure('Set all controls back to how they usually are?', 'Reset everything', this.controls))
      preferences.reset('touch', 'layout', 'look', 'keys', 'pad', 'comfort')
  }

  private useful(id: ActionId) {
    return useful(id, this.controls.intents.can)
  }

  /** Made from the list of all actions and from what the player has chosen, so it is always right. */
  private help(): Part[] {
    const list = el('div')
    const sync = () => {
      const { bindings, using, intents } = this.controls
      const groups = new Map<Group, HTMLElement>()
      for (const id of actionIds) {
        if (!this.useful(id)) continue
        const how = ways(id, { ...using, device: this.helpFor }, bindings, intents.can)
        if (!how.length) continue
        const { label, group } = actions[id]
        const lines = groups.get(group) ?? el('dl', '', { className: 'keys' })
        groups.set(group, lines)
        lines.append(el('dt', label), el('dd', how.join(' or ')))
      }
      list.replaceChildren(...[...groups].flatMap(([group, lines]) => [el('h3', group), lines]))
    }
    return [
      choose<Device>(
        'With',
        [
          { value: 'touch', text: 'Touch' },
          { value: 'keys', text: 'Keyboard and mouse' },
          { value: 'pad', text: 'Gamepad' },
        ],
        () => this.helpFor,
        device => {
          this.helpFor = device
          this.sync()
        },
      ),
      { e: list, sync },
      words(
        'On an iPhone there is more room for playing when PeerRealms is on the Home Screen: Share, then Add to Home Screen.',
      ),
    ]
  }
}
