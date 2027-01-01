/** The window in which players set up their controls, and in which the help stands. */
import { type Ability, type ActionId, actionIds, actions, type Group, useful } from '../input/actions.ts'
import type { Point } from '../input/axes.ts'
import { fixed, WAY_OUT } from '../input/bindings.ts'
import type { Controls } from '../input/controls.ts'
import { arrange, type Rect, type Side, type Slot } from '../input/layout.ts'
import { type Using, ways } from '../input/names.ts'
import { type Hand, type Held, MOST, type Moves, type Section, type Settings, usual } from '../input/settings.ts'
import { buttonsFor, placesFor } from './buttons.ts'
import { Capture } from './capture.ts'
import { sure } from './dialogs.ts'
import { $, el } from './dom.ts'
import { button, check, choose, type Part, percent, slide, when, words } from './form.ts'
import { aboutMoving, connected, heldBy, howMany, howToMove, whichHand } from './hands.ts'
import { LayoutEditor } from './layout-editor.ts'
import { pager } from './pages.ts'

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

const box = (name: string, { x, y, w, h }: Rect, rx = 18) => svg('rect', { class: name, x, y, width: w, height: h, rx })
const circle = (name: string, { x, y }: Point, r: number) => svg('circle', { class: name, cx: x, cy: y, r })

/** A phone held like this, with nothing on its glass yet. */
function phone(held: Held) {
  const { short, long, safe } = PHONE
  const [width, height] = held === 'upright' ? [short, long] : [long, short]
  const picture = svg('svg', {
    viewBox: `-8 -8 ${width + 16} ${height + 16}`,
    class: `phone ${held}`,
    'aria-hidden': 'true',
  })
  picture.append(box('glass', { x: 0, y: 0, w: width, h: height }, 46))
  return { picture, stage: { width, height, safe } }
}

/** What it looks like for two thumbs, with the stick on this side. */
export function preview(held: Held, side: Side) {
  const { picture, stage } = phone(held)
  const { width, height } = stage
  const slots = placesFor({ context: 'foot', can: a => a === 'duck', edgeSprint: true })
  const { region, rest, radius, places } = arrange(stage, { side, slots })
  picture.append(
    box('walk', region, 24),
    circle('stick', rest, radius),
    // Few realms have a map, and it is nothing to press.
    ...Object.values({ ...places, map: undefined }).flatMap(r => (r ? [box('button', r)] : [])),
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

/** You stand there with empty hands, and there is nothing to do. */
const idle = {
  context: 'foot' as const,
  can: (ability: Ability) => ability === 'duck',
  edgeSprint: true,
  ducks: false,
  keptDown: false,
  sprints: false,
  aims: false,
  auto: false,
  looks: false,
  rolls: false,
  stands: true,
  boosts: false,
  leaves: false,
  stuck: false,
  others: false,
  asks: false,
  piece: '',
}
/** How far each arrow is turned from pointing up, in degrees. */
const arrows: Partial<Record<Slot, number>> = { ahead: 0, toRight: 90, behind: 180, toLeft: 270 }

/** What it looks like for a single hand that gets about like this, with the buttons that are always there. */
export function previewAlone(hand: Hand, moves: Moves) {
  const { picture, stage } = phone('upright')
  const now = { ...idle, alone: moves }
  const { region, rest, radius, places } = arrange(stage, { side: hand, slots: placesFor(now), alone: moves })
  if (moves === 'stick') picture.append(box('walk', region, 24), circle('stick', rest, radius))
  // Beside the buttons, and not above them. The window for one thumb shows only the lower half.
  const free = hand === 'left' ? 0.72 : 0.28
  if (moves === 'tap') picture.append(circle('tap', { x: stage.width * free, y: stage.height * 0.58 }, 26))
  for (const slot of Object.keys(buttonsFor(now)) as Slot[]) {
    const r = places[slot]
    if (!r) continue
    picture.append(box('button', r))
    const turn = arrows[slot]
    if (turn === undefined) continue
    const at = `translate(${r.x + r.w / 2} ${r.y + r.h / 2}) rotate(${turn})`
    picture.append(svg('path', { class: 'arrow', d: 'M-18 14 0 -18 18 14Z', transform: at }))
  }
  return picture
}

type Tab = 'Touch' | 'Looking' | 'Keyboard and mouse' | 'Controller' | 'Comfort' | 'Help'
type Device = Using['device']
/** The part that is about what somebody has in their hands. */
const about: Record<Device, Tab> = { touch: 'Touch', keys: 'Keyboard and mouse', pad: 'Controller' }

export class ControlsWindow {
  private window = $<HTMLDialogElement>('settings')
  private names = el('nav', '', { className: 'tabs', ariaLabel: 'Parts of the settings' })
  private note = el('p', '', { className: 'note', role: 'status' })
  private body = el('div', '', { className: 'body' })
  private parts = new Map<Tab, Part[]>()
  /** The part they were in last. */
  private tab?: Tab
  private helpFor: Device
  /** For one thumb: something else has come under it. */
  private anew: () => void
  /** The hand that the window has come to. */
  private at?: Hand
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
    this.anew = pager(this.window, this.body)
    this.window.addEventListener('close', () => {
      this.anew()
      controls.refresh()
    })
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
    Controller: () => this.gamepad(),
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
    this.anew()
    this.sync()
  }

  private sync() {
    const { only } = this.controls.preferences
    // The window has come to the other side.
    if (only !== this.at && this.window.open) this.anew()
    this.at = only
    for (const part of this.parts.get(this.tab!) ?? []) part.sync()
  }

  private get now(): Settings {
    return this.controls.preferences.now
  }

  private change(wish: Partial<Settings>) {
    this.controls.preferences.change(wish)
  }

  /** Sets back what a part shows. `shared` stands in more than one part, and is stored with another one. */
  private back(sections: Section[], ...shared: (keyof Settings)[]) {
    this.controls.preferences.reset(...sections)
    this.change(Object.fromEntries(shared.map(name => [name, usual[name]])))
  }

  private reset(text: string, ...what: Parameters<ControlsWindow['back']>) {
    return button(text, () => this.back(...what))
  }

  /** Two hands and one have wishes of their own. Those of the other answer are hidden, and wait there. */
  private touch(): Part[] {
    const { preferences } = this.controls
    return [
      howMany(this.controls),
      ...this.twoThumbs().map(part => when(() => !preferences.only, part)),
      ...this.oneThumb().map(part => when(() => !!preferences.only, part)),
      slide(
        'How solid the buttons are',
        [0.25, 1, 0.05],
        () => this.now.opacity[this.controls.held],
        opacity => this.change({ opacity: { upright: opacity, sideways: opacity } }),
      ),
      button('Move or resize single buttons', () => this.editor.open()),
      button('Reset touch controls', () => {
        if (preferences.only) this.back(['one'], 'opacity')
        else this.back(['touch', 'layout'], 'duck')
      }),
    ]
  }

  private twoThumbs(): Part[] {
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
    ]
  }

  private oneThumb(): Part[] {
    const { preferences } = this.controls
    const mine = () => this.now.one
    return [
      whichHand(this.controls),
      this.moving(),
      aboutMoving(this.controls),
      choose(
        'Size of the buttons',
        [
          { value: '1', text: 'Normal' },
          { value: '1.5', text: 'Large' },
          { value: '2', text: 'Very large' },
        ],
        // Whoever comes from an older version may have one in between.
        () => String(Math.round(mine().size * 2) / 2),
        size => preferences.changeOne({ size: Number(size) }),
      ),
      words(() =>
        mine().size > 1.2
          ? 'Bigger buttons need more room, so the upper ones are farther away. What your thumb does not get to is under Actions as well.'
          : '',
      ),
      button('Move everything to your thumb', () => this.editor.open('thumb')),
      ...this.byItself(() => mine().moves === 'stick', 'while your thumb is on it'),
    ]
  }

  /** What goes on without the only hand, on the screen and on a controller. */
  private byItself(stick: () => boolean, held: string): Part[] {
    const { preferences } = this.controls
    const mine = () => this.now.one
    return [
      when(
        stick,
        check(
          'The car keeps its speed when you lift your thumb',
          () => mine().keeps,
          keeps => preferences.changeOne({ keeps }),
        ),
      ),
      check(
        'Help with driving: the car stays in its lane and brakes before it hits something',
        () => mine().helps,
        helps => preferences.changeOne({ helps }),
      ),
      ...(this.useful('fire')
        ? [
            choose(
              'Fire',
              waysToHold(held, 'on and off'),
              () => mine().fire,
              fire => preferences.changeOne({ fire }),
            ),
          ]
        : []),
    ]
  }

  /** How one hand gets about, with pictures for this hand. */
  private moving(): Part {
    const { preferences } = this.controls
    const pictures = new Map<Moves, HTMLElement>()
    const part = howToMove(this.controls, moves => {
      const place = el('i')
      pictures.set(moves, place)
      return place
    })
    let drawn: Hand | undefined
    return {
      e: part.e,
      sync() {
        const { only } = preferences
        if (only && only !== drawn)
          for (const [moves, place] of pictures) place.replaceChildren(previewAlone(only, moves))
        drawn = only
        part.sync()
      },
    }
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
      speed('Sticks and arrows', 'stick'),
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

  /** Everything that a key or button can be chosen for. What only one hand needs is hidden from two. */
  private bindings(kind: 'keys' | 'pad'): Part[] {
    const { bindings } = this.controls
    const own = (id: ActionId) =>
      !fixed(id) && !(kind === 'pad' && actions[id].stick) && (this.useful(id) || actions[id].needs === 'alone')
    const groups = [...new Set(actionIds.map(id => actions[id].group))]
    return groups.flatMap((group: Group) => {
      const ids = actionIds.filter(id => actions[id].group === group && own(id))
      if (!ids.length) return []
      const list = el('dl', '', { className: 'keys' })
      const rows = ids.map(id => {
        const [what, does] = [el('dt', actions[id].label), el('dd')]
        list.append(what, does)
        return { id, what, does, drawn: '' }
      })
      const ask = async (id: ActionId, does: HTMLElement, i: number) => {
        this.note.textContent = await this.capture.choose(kind, id, i)
        // This line may have been written anew. Without a mouse, people go on from where they were.
        const { children } = does
        ;(children[Math.min(i, children.length - 1)] as HTMLElement).focus()
      }
      const sync = () => {
        const can = this.canWith(kind)
        for (const row of rows) {
          const { id, what, does } = row
          const { label } = actions[id]
          what.hidden = does.hidden = !useful(id, can)
          const now: readonly (string | number)[] = kind === 'keys' ? bindings.keys(id) : bindings.buttons(id)
          const names = now.map(v => this.capture.nameOf(v))
          // What has not changed keeps its buttons, and with them the focus.
          const drawn = JSON.stringify(names)
          if (row.drawn === drawn) continue
          row.drawn = drawn
          const buttons = names.map((name, i) => {
            const stays = id === 'menu' && (now[i] === WAY_OUT.key || now[i] === bindings.out)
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
    const { pads, bindings, preferences } = this.controls
    const both = () => preferences.half === 'both'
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
    const setUp = button('Set up this controller', async () => {
      this.note.textContent = await this.capture.introduce()
    })
    return [
      ...connected(this.controls),
      heldBy('Which hands hold it?', this.controls),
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
      ...[this.duck('while the button is held'), ...this.aim('aim', 'while the trigger is held')].map(part =>
        when(both, part),
      ),
      ...this.byItself(() => true, 'while the trigger is held').map(part => when(() => !both(), part)),
      words(() =>
        both()
          ? ''
          : `The ${preferences.half} hand has buttons of its own. What you choose here is only for that hand.`,
      ),
      ...this.bindings('pad'),
      words(() => {
        const name = (id: ActionId) =>
          this.capture.nameOf(bindings.buttons(id, this.canWith('pad'))[0] ?? WAY_OUT.button)
        const goes = both() ? 'cross' : 'stick'
        return `${name('menu')} always opens and closes the menu. In lists, the ${goes} goes up and down, ${name('confirm')} chooses and ${name('dismiss')} goes back.`
      }),
      button('Reset controller', () => {
        const { half } = preferences
        const { pad, halves } = this.now
        this.back(['pad'])
        // Three tables of buttons, and only one of them is to be seen here.
        if (half === 'both') return this.change({ halves, duck: usual.duck, aim: usual.aim })
        this.change({ pad, halves: { ...halves, [half]: {} } })
        const { keeps, helps, fire } = usual.one
        preferences.changeOne({ keeps, helps, fire })
      }),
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
        'Calm camera: it does not turn, glide or follow by itself. With one hand it still turns where you steer',
        () => this.now.calm,
        calm => this.change({ calm }),
      ),
      check(
        'Vibration, where the phone or controller can',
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
      preferences.reset('one', 'touch', 'layout', 'look', 'keys', 'pad', 'comfort')
  }

  private useful(id: ActionId) {
    return useful(id, this.controls.intents.can)
  }

  /** What can be done with this device. Some of it is only for one hand, on the screen or on a controller. */
  private canWith(device: Device) {
    const { intents, preferences } = this.controls
    const alone = { touch: !!preferences.only, pad: preferences.half !== 'both', keys: false }[device]
    return (ability: Ability) => (ability === 'alone' ? alone : intents.can(ability))
  }

  /** Made from the list of all actions and from what the player has chosen, so it is always right. */
  private help(): Part[] {
    const list = el('div')
    const sync = () => {
      const { bindings, preferences } = this.controls
      const can = this.canWith(this.helpFor)
      // Half a controller has one stick, and nothing else to get about with.
      const moves = this.helpFor === 'pad' ? 'stick' : preferences.now.one.moves
      const using = { ...this.controls.using, device: this.helpFor, alone: can('alone') ? moves : undefined }
      const groups = new Map<Group, HTMLElement>()
      for (const id of actionIds) {
        if (!useful(id, can)) continue
        const how = ways(id, using, bindings, can)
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
          { value: 'pad', text: 'Controller' },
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
