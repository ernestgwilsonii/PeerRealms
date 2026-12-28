/** What you carry: in groups, with everything that can be done with each thing. Nothing is lost without a question. */
import type { Controls } from '../input/controls.ts'
import type { Command, Item } from '../input/mechanics.ts'
import { howMany, sure } from './dialogs.ts'
import type { Interact } from './interact.ts'
import type { Line, List, Sheet } from './sheet.ts'

const names: Record<Command, string> = {
  equip: 'Take in your hands',
  unequip: 'Put away',
  use: 'Use',
  inspect: 'Look at',
  split: 'Split',
  drop: 'Drop',
  'put in': 'Put in',
  'take out': 'Take out',
  assign: 'Give it a quick slot',
}
/** For these it matters how many of a pile. */
const amounts = new Set<Command>(['split', 'drop', 'put in', 'take out'])
const SLOTS = 10

const named = ({ name, count }: Item) => (count > 1 ? `${name} × ${count}` : name)

export class Bag {
  private controls: Controls
  private sheet: Sheet
  private interact: Interact

  constructor(controls: Controls, sheet: Sheet, interact: Interact) {
    this.controls = controls
    this.sheet = sheet
    this.interact = interact
  }

  private get items() {
    return this.controls.mechanics?.items ?? []
  }

  show() {
    this.sheet.show(() => this.everything())
  }

  private everything(): List {
    const { items } = this
    const tabs = [...new Set(items.map(item => item.group))].map(name => ({
      name,
      lines: items.filter(item => item.group === name).map(item => this.line(item)),
    }))
    return { title: 'What you carry', tabs, empty: 'You carry nothing.' }
  }

  private line(item: Item): Line {
    const slot = item.slot ? `Quick slot ${item.slot}` : ''
    return {
      id: item.id,
      text: named(item),
      about: [item.about, slot, item.equipped ? 'In your hands' : ''].filter(Boolean).join(' · ') || undefined,
      on: item.equipped,
      act: () => this.sheet.show(() => this.commands(item.id)),
      stays: true,
    }
  }

  private commands(id: string): List {
    const item = this.items.find(i => i.id === id)
    if (!item) return { title: 'What you carry', tabs: [], empty: 'That is not there any more.' }
    const lines = item.commands.map(command => ({
      id: command,
      text: names[command],
      off: this.off,
      act: () => void this.run(item, command),
      stays: true,
    }))
    return { title: named(item), tabs: [{ name: 'Commands', lines }] }
  }

  private async run(item: Item, command: Command) {
    const { controls, interact, sheet } = this
    const list = sheet.top
    // What they decide about is what they see now, whatever has become of it by the time they have answered.
    const { revision } = controls.mechanics!
    if (command === 'assign') return sheet.show(() => this.assign(item))
    let count: number | undefined
    if (amounts.has(command) && item.count > 1) {
      const most = command === 'split' ? item.count - 1 : item.count
      count = await howMany(`${names[command]}: how many of ${item.name}?`, most, names[command], controls)
      if (!count) return
    }
    const what = [count, item.name].filter(Boolean).join(' ')
    if (command === 'drop' && item.valuable && !(await sure(`Drop ${what}?`, 'Drop', controls))) return
    // In another realm by now, or somewhere else.
    if (sheet.top !== list) return
    await interact.ask(command, { id: item.id, count, revision })
    // By now you may be looking at something else.
    sheet.back(list)
  }

  private assign(item: Item): List {
    const lines = Array.from({ length: SLOTS }, (_, i) => {
      const slot = i + 1
      const there = this.items.find(other => other.slot === slot)
      return {
        id: String(slot),
        text: `Quick slot ${slot}`,
        about: there ? `Now: ${there.name}` : 'Empty',
        on: there?.id === item.id,
        act: () => {
          void this.interact.ask('assign', { id: item.id, slot })
          sheet.back()
          sheet.back()
        },
        stays: true,
      }
    })
    const { sheet } = this
    return { title: `${item.name}: which slot?`, tabs: [{ name: 'Slots', lines }] }
  }

  /** A choice would be lost while the last one has no answer yet. */
  private get off() {
    return this.interact.busy ? 'One moment' : undefined
  }

  /** The ways in which your weapon can fire. */
  private ways(): Line[] {
    const { weapon } = this.controls.mechanics ?? {}
    return (weapon?.modes ?? []).map(mode => ({
      id: `mode:${mode}`,
      text: mode,
      on: mode === weapon!.mode,
      off: this.off,
      act: () => void this.interact.ask('mode', { mode }),
    }))
  }

  modes() {
    this.sheet.show(() => ({
      title: 'How should it fire?',
      tabs: [{ name: this.controls.mechanics?.weapon?.name ?? '', lines: this.ways() }],
      empty: 'You have no weapon in your hands.',
    }))
  }

  /** To take something in your hands at once, or to change the way it fires. */
  slots() {
    this.sheet.show(() => {
      const { off } = this
      const slotted = this.items.filter(item => item.slot).sort((a, b) => a.slot! - b.slot!)
      const lines = slotted.map(item => ({
        id: item.id,
        text: `${item.slot}. ${named(item)}`,
        on: item.equipped,
        off,
        act: () => void this.interact.ask('equip', { id: item.id, slot: item.slot }),
      }))
      const ways = this.ways()
      const { weapon } = this.controls.mechanics ?? {}
      const tabs = [{ name: 'Quick slots', lines }, ...(ways.length > 1 ? [{ name: weapon!.name, lines: ways }] : [])]
      return { title: 'What do you want in your hands?', tabs, empty: 'No quick slot has anything in it yet.' }
    })
  }
}
