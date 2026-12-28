/**
 * What people find where they can practise: three weapons, a lamp, a bag, a chest, a door with a lock, and things that
 * lie on top of each other. All of it is yours alone: nobody else sees what you open or take, and nobody can be hurt.
 *
 * It decides as a host would: it does each request once, however often it arrives, gives a thing to whoever asked first,
 * and says exactly what is wrong. It imports nothing but types, so that a test can put it into a page by itself.
 */
import type { Ability } from '../input/actions.ts'
import type { Answer, Ask, Command, Item, Mechanics, Tool, Weapon } from '../input/mechanics.ts'
import type { Target } from '../input/targets.ts'
import type { Pull } from '../input/trigger.ts'

interface Thing {
  id: string
  name: string
  group: string
  count: number
  valuable?: boolean
  about?: string
}

interface Kind {
  /** How many shots it holds. */
  clip: number
  /** The first one is how it starts. `charged` fires when you let go. */
  modes: readonly ('single' | 'automatic' | 'charged')[]
  /** Steps of the simulation between two shots. */
  every: number
}

const kinds: Record<string, Kind> = {
  pistol: { clip: 12, modes: ['single'], every: 9 },
  rifle: { clip: 30, modes: ['automatic', 'single'], every: 6 },
  bow: { clip: 1, modes: ['charged'], every: 20 },
}
/** What can be used while it is in your hands, and is no weapon. */
const tools = new Set(['lamp'])
/** How long loading takes, and drawing the bow as far as it goes, in steps. */
const LOADING = 60
const DRAWING = 36
/** How many different things fit into a bag. */
const ROOM = 8

const no = (why: string): Answer => ({ ok: false, why })
const yes = (text?: string): Answer => ({ ok: true, text })

/** The part of the realm that everybody shares. */
export class Armoury {
  /** What lies on the ground. The first two are in the same place. */
  ground: Thing[] = [
    { id: 'key', name: 'cellar key', group: 'Things', count: 1 },
    { id: 'lamp', name: 'oil lamp', group: 'Things', count: 1 },
    { id: 'crown', name: 'old crown', group: 'Things', count: 1, valuable: true, about: 'There is only one' },
  ]
  chest: Thing[] = [{ id: 'gems', name: 'gems', group: 'Things', count: 5 }]
  /** Something heavy, which you can only hold in front of you. */
  barrel: 'here' | 'carried' = 'here'
  open = false
  locked = true

  player = (name = 'Ann') => new Player(this, name)
}

export class Player implements Mechanics {
  readonly can: readonly Ability[] = ['weapons', 'inventory', 'slots', 'carry', 'secondary']
  revision = 1
  carried?: { id: string; name: string }
  /** Every shot, so that a test can count them. */
  shots: { weapon: string; aimed: boolean; charged?: number }[] = []
  /** How often the trigger of an empty weapon was pulled. */
  clicks = 0
  /** The lamp is on. */
  lit = false
  /** Everything that was asked, also what was refused. */
  asked: Ask[] = []
  /** What you look at. Everything else is beside it. */
  looks = 'take:key'
  /** What you are too far away from. */
  far = new Set<string>()
  /** True: the answers wait for `answer()`, as they would on a slow network. */
  slow = false
  bag: Thing[] = [
    { id: 'pistol', name: 'Pistol', group: 'Weapons', count: 1 },
    { id: 'rifle', name: 'Rifle', group: 'Weapons', count: 1 },
    { id: 'bow', name: 'Bow', group: 'Weapons', count: 1 },
    { id: 'rounds', name: 'rounds', group: 'Supplies', count: 60 },
    { id: 'apples', name: 'apples', group: 'Supplies', count: 6 },
  ]
  readonly name: string
  protected realm: Armoury
  private hands = 'pistol'
  private slotted = new Map([
    ['pistol', 1],
    ['rifle', 2],
    ['bow', 3],
  ])
  /** So many rounds are left after loading, at least. */
  protected readonly plenty: number = 0
  /** How many shots are in each weapon. */
  readonly loaded = new Map(Object.entries(kinds).map(([id, { clip }]) => [id, clip]))
  private modes = new Map(Object.entries(kinds).map(([id, { modes }]) => [id, modes[0]]))
  private rests = 0
  private loads = 0
  private charge = 0
  private looksInside = false
  private answers = new Map<number, Answer>()
  private waiting: (() => void)[] = []

  constructor(realm: Armoury, name: string) {
    this.realm = realm
    this.name = name
  }

  /** Whoever has both arms around something heavy has no weapon and no lamp in their hands. */
  get weapon(): Weapon | undefined {
    const { hands: id, loads, rests } = this
    const kind = kinds[id]
    if (!kind || this.carried || !this.bag.some(thing => thing.id === id)) return undefined
    const ammo = this.loaded.get(id)!
    return {
      id,
      name: this.bag.find(thing => thing.id === id)!.name,
      ammo,
      reserve: this.bag.find(thing => thing.id === 'rounds')?.count ?? 0,
      mode: this.modes.get(id)!,
      modes: kind.modes,
      state: loads ? 'reloading' : ammo === 0 ? 'empty' : rests ? 'cooling' : 'ready',
    }
  }

  /** How far loading has got, and how far the string is drawn, from 0 to 1. */
  get loading() {
    return this.loads && 1 - this.loads / LOADING
  }

  get drawn() {
    return Math.min(1, this.charge / DRAWING)
  }

  get tool(): Tool | undefined {
    const thing = !this.carried && this.bag.find(({ id }) => id === this.hands && tools.has(id))
    return thing ? { id: thing.id, name: thing.name, does: 'Use' } : undefined
  }

  get items(): Item[] {
    const own = this.bag.map((thing): Item => {
      const equipped = thing.id === this.hands
      const weapon = thing.group === 'Weapons'
      const commands: Command[] = [
        ...(weapon || tools.has(thing.id) ? ([equipped ? 'unequip' : 'equip', 'assign'] as const) : []),
        ...(thing.id === 'apples' ? (['use'] as const) : []),
        'inspect',
        // Loading takes from one lot of rounds only.
        ...(thing.count > 1 && thing.id !== 'rounds' ? (['split'] as const) : []),
        ...(this.looksInside ? (['put in'] as const) : []),
        'drop',
      ]
      return { ...thing, equipped, slot: this.slotted.get(thing.id), commands }
    })
    if (!this.looksInside) return own
    return [
      ...own,
      ...this.realm.chest.map(
        (thing): Item => ({ ...thing, id: `chest:${thing.id}`, group: 'Chest', commands: ['take out', 'inspect'] }),
      ),
    ]
  }

  targets(): Target[] {
    const { realm, looksInside } = this
    const target = (id: string, does: string, name: string, distance: number, not?: string): Target => {
      const off = id === this.looks ? 0 : 0.3
      return { id, does, name, distance: this.far.has(id) ? 9 : distance, off, not }
    }
    return [
      ...realm.ground.map(({ id, name }) => target(`take:${id}`, `Pick up ${name}`, name, 1)),
      realm.open
        ? target('close:door', 'Close door', 'Cellar door', 1.5)
        : target('open:door', 'Open door', 'Cellar door', 1.5, this.shut() ? 'Locked' : undefined),
      looksInside ? target('close:chest', 'Close chest', 'Chest', 2) : target('open:chest', 'Open chest', 'Chest', 2),
      ...(realm.barrel === 'here' ? [target('carry:barrel', 'Carry barrel', 'Barrel', 2)] : []),
    ]
  }

  private shut() {
    return this.realm.locked && !this.bag.some(({ id }) => id === 'key')
  }

  /** Two requests that arrive one after the other are decided in that order, whenever the answers come. */
  ask(what: Ask) {
    this.asked.push(what)
    const answer = this.answers.get(what.request) ?? this.decide(what)
    this.answers.set(what.request, answer)
    if (!this.slow) return Promise.resolve(answer)
    return new Promise<Answer>(done => this.waiting.push(() => done(answer)))
  }

  /** Lets the answers go that are waiting. */
  answer() {
    for (const go of this.waiting.splice(0)) go()
  }

  private decide(what: Ask): Answer {
    const { action, count = 1, slot, mode } = what
    const inChest = !!what.id?.startsWith('chest:')
    const id = (what.id ?? '').replace('chest:', '')
    // What you see may have changed while you chose. Only what is about your things needs that to be right.
    const about = ['equip', 'unequip', 'use', 'split', 'drop', 'put in', 'take out', 'assign'].includes(action)
    if (about && what.revision !== this.revision) return no('That has changed. Look again')
    if (action === 'reach') return this.reach(what.id ?? '')
    if (this.carried && ['reload', 'weapon', 'equip'].includes(action)) return no(`Drop the ${this.carried.name} first`)
    if (action === 'reload') return this.reload()
    if (action === 'weapon') return this.nextWeapon(count)
    if (action === 'secondary') return yes('Your lamp is on')
    if (action === 'mode') {
      const { weapon } = this
      if (!weapon || !mode || !weapon.modes.includes(mode)) return no('That is not possible with this')
      this.modes.set(weapon.id, mode as Kind['modes'][number])
      return yes(`${weapon.name}: ${mode}`)
    }
    if (action === 'drop carried') {
      if (!this.carried) return no('You carry nothing that you could put down')
      this.carried = undefined
      this.realm.barrel = 'here'
      return yes()
    }
    if (action === 'take out') return this.move(this.realm.chest, this.bag, id, count)
    const from = inChest ? this.realm.chest : this.bag
    const thing = from.find(t => t.id === id || (action === 'equip' && slot && this.slotted.get(t.id) === slot))
    if (!thing) return no(slot ? 'That slot is empty' : 'You do not have that any more')
    return this.change(action, thing, count, slot)
  }

  private change(action: Ask['action'], thing: Thing, count: number, slot = 0): Answer {
    if (action === 'inspect') return yes(`${thing.name}: ${thing.about ?? 'nothing special'}`)
    if (action === 'put in') return this.move(this.bag, this.realm.chest, thing.id, count)
    if (action === 'drop') return this.move(this.bag, this.realm.ground, thing.id, count)
    if (count > thing.count) return no(`There are only ${thing.count}`)
    this.revision++
    if (action === 'equip' && (kinds[thing.id] || tools.has(thing.id))) this.take(thing.id)
    else if (action === 'unequip') this.take('')
    else if (action === 'use') {
      thing.count--
      if (!thing.count) this.bag.splice(this.bag.indexOf(thing), 1)
    } else if (action === 'split' && count < thing.count) {
      thing.count -= count
      this.bag.push({ ...thing, id: `${thing.id}-${this.revision}`, count })
    } else if (action === 'assign') {
      for (const [other, at] of this.slotted) if (at === slot) this.slotted.delete(other)
      this.slotted.set(thing.id, slot)
    } else return no('That is not possible')
    return yes()
  }

  /** All of it goes, or nothing. */
  private move(from: Thing[], to: Thing[], id: string, count: number): Answer {
    const thing = from.find(t => t.id === id)
    if (!thing) return no('Somebody else was faster')
    if (count > thing.count) return no(`There are only ${thing.count}`)
    const there = to.find(t => t.id === id)
    if (to === this.bag && !there && to.length >= ROOM) return no('Your bag is full')
    this.revision++
    thing.count -= count
    if (!thing.count) from.splice(from.indexOf(thing), 1)
    if (there) there.count += count
    else to.push({ ...thing, count })
    if (from === this.bag && id === this.hands && !thing.count) this.take('')
    return yes()
  }

  /** Does what the player read on the button. "Open door", asked twice, does not close it again. */
  private reach(id: string): Answer {
    const { realm } = this
    const [does, what] = id.split(':')
    if (this.far.has(id)) return no('Too far away')
    if (does === 'take')
      return this.move(realm.ground, this.bag, what, realm.ground.find(({ id }) => id === what)?.count ?? 1)
    if (what === 'door') {
      if (does === 'open' && this.shut()) return no('Locked')
      realm.open = does === 'open'
      return yes()
    }
    if (what === 'chest') {
      this.looksInside = does === 'open'
      this.revision++
      return yes(this.looksInside ? 'What is inside is with your things now' : undefined)
    }
    if (realm.barrel === 'carried') return no('Somebody else has it')
    realm.barrel = 'carried'
    this.rests = this.loads = this.charge = 0
    this.carried = { id: 'barrel', name: 'barrel' }
    return yes()
  }

  private take(id: string) {
    this.hands = id
    this.rests = this.loads = this.charge = 0
  }

  private nextWeapon(by: number): Answer {
    const all = this.bag.filter(({ id }) => kinds[id])
    if (!all.length) return no('You have no weapon')
    const now = all.findIndex(({ id }) => id === this.hands)
    const next = all.at(now < 0 ? Math.min(by, 0) : (now + by) % all.length)!
    this.take(next.id)
    this.revision++
    return yes(next.name)
  }

  protected reload(): Answer {
    const { weapon } = this
    if (!weapon) return no('You hold no weapon')
    if (this.loads) return no('You are loading already')
    if (weapon.ammo === kinds[weapon.id].clip) return no('It is full')
    if (!weapon.reserve) return no('No rounds left')
    this.loads = LOADING
    this.charge = 0
    return yes()
  }

  step({ down, presses, released, cancelled, aims }: Pull) {
    if (this.rests) this.rests--
    if (this.loads && !--this.loads) this.fill()
    if (this.tool && presses % 2) this.lit = !this.lit
    const { weapon } = this
    if (!weapon || weapon.state === 'reloading') return
    if (weapon.state === 'empty') {
      this.clicks += presses
      return
    }
    if (cancelled) this.charge = 0
    const ready = weapon.state === 'ready'
    if (weapon.mode === 'charged') {
      if (released && this.charge && ready) this.fire(weapon, aims, this.charge)
      this.charge = down ? this.charge + 1 : 0
    } else if (ready && (weapon.mode === 'automatic' ? down : presses)) this.fire(weapon, aims)
  }

  protected fire({ id, ammo }: Weapon, aimed: boolean, charged?: number) {
    this.loaded.set(id, ammo - 1)
    this.rests = kinds[id].every
    this.shots.push({ weapon: id, aimed, ...(charged ? { charged } : {}) })
  }

  private fill() {
    const { id, ammo } = { ...this.weapon!, id: this.hands }
    const rounds = this.bag.find(thing => thing.id === 'rounds')
    if (!rounds) return
    const more = Math.min(kinds[id].clip - ammo, rounds.count)
    this.loaded.set(id, ammo + more)
    rounds.count = Math.max(this.plenty, rounds.count - more)
    if (!rounds.count) this.bag.splice(this.bag.indexOf(rounds), 1)
    this.revision++
  }
}
