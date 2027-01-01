/** What the documents say about keys and buttons is compared with the list from which the game itself is made. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, test } from 'vitest'
import {
  type Ability,
  type ActionId,
  actionIds,
  actions,
  common,
  type Group,
  useful,
} from '../../../web/src/input/actions.ts'
import { Bindings } from '../../../web/src/input/bindings.ts'
import { onHalf, reach } from '../../../web/src/input/halves.ts'
import { buttonName, byTouch, type Using, ways } from '../../../web/src/input/names.ts'
import { usual } from '../../../web/src/input/settings.ts'
import { root } from '../../helpers/core.ts'

const read = (file: string) => readFileSync(join(root, file), 'utf8')
const documents = Object.fromEntries(
  ['README.md', 'docs/controls.md', 'docs/architecture.md'].map(file => [file, read(file)]),
)

/** The first table after a heading, line by line, without its two top lines. */
function tableAfter(heading: string, file: string) {
  const text = documents[file]
  const start = text.indexOf(`\n${heading}\n`)
  if (start < 0) throw new Error(`${file} has no heading "${heading}"`)
  const lines = text.slice(start + heading.length + 2).split('\n')
  const top = lines.findIndex(line => line.startsWith('|'))
  const rows = lines.slice(top)
  const end = rows.findIndex(line => !line.startsWith('|'))
  return rows.slice(2, end)
}

const chosen = { keys: usual.keys, pad: usual.pad }
const [plain, mac] = [false, true].map(
  ctrl =>
    new Bindings(
      () => chosen,
      () => ctrl,
    ),
)

/** What people can do in Practice Range. */
const practised = (ability: Ability) => ['weapons', 'inventory', 'slots', 'carry'].includes(ability)

/** What a table says about an action: by touch, with keys and the mouse, and with an Xbox gamepad. */
function cells(id: ActionId, can: (ability: Ability) => boolean) {
  const how = (device: Using['device'], bindings = plain) => ways(id, { device, brand: 'xbox' }, bindings, can)
  const keys = how('keys')
  const onlyThere = how('keys', mac).filter(way => !keys.includes(way))
  return [
    actions[id].label,
    how('touch').join(' or '),
    [...keys, ...onlyThere.map(way => `${way} on a Mac`)].join(' or '),
    how('pad').join(' or '),
  ]
}
/** A line as it belongs into the document. When one of these tests fails, copy them from what it prints. */
const row = (...of: string[]) => `|${of.map(cell => (cell ? ` ${cell} |` : ' |')).join('')}`
const rows = (ids: ActionId[], can: (ability: Ability) => boolean) => ids.map(id => row(...cells(id, can)))

const of = (group: Group) => actionIds.filter(id => actions[id].group === group)

describe('docs/controls.md', () => {
  const now = (ability: Ability) => common.includes(ability)

  it.each(['Walking', 'Looking', 'World', 'Building', 'Driving', 'People'] as const)(
    'says what everything does: %s',
    group => {
      const expected = rows(
        of(group).filter(id => useful(id, () => false)),
        now,
      )
      expect(tableAfter(`### ${group}`, 'docs/controls.md').join('\n')).toBe(expected.join('\n'))
    },
  )

  it('says what people can do where they have weapons', () => {
    const slots = Array.from({ length: 10 }, (_, i) => `slot${i + 1}` as ActionId)
    const ids = actionIds.filter(id => !useful(id, () => false) && useful(id, practised) && !slots.includes(id))
    const expected = [...rows(ids, practised), '| Quick slots 1 to 10 | | 1 to 9, and 0 | |']
    expect(tableAfter('### Weapons', 'docs/controls.md').join('\n')).toBe(expected.join('\n'))
    expect(slots.map(id => plain.keys(id)[0].slice(-1)).join('')).toBe('1234567890')
  })

  it('says what a single hand does in another way on the screen', () => {
    const lines = actionIds.flatMap(id => {
      const { touch, needs, label } = actions[id]
      const all = (['stick', 'arrows', 'tap'] as const).map(moves => byTouch(id, moves) ?? '')
      const same = needs !== 'alone' && all.every(way => way === touch)
      return same || !all.some(Boolean) ? [] : row(label, ...all)
    })
    expect(tableAfter('### With one hand on the screen', 'docs/controls.md').join('\n')).toBe(lines.join('\n'))
  })

  it('says what each button of a controller does for a single hand', () => {
    /** The other cells begin like the name of what they do. */
    const words: Partial<Record<ActionId, string>> = {
      auto: 'Walk on, or stop',
      look: 'Look with the stick',
      go: 'Go, or stop',
      brake: 'Brake, and when it stands drive back',
    }
    const lines = tableAfter('### A controller in one hand', 'docs/controls.md').map(line => line.split(' | '))
    expect(lines).toHaveLength(reach.right.length)
    for (const [i, [right, left, ...does]] of lines.entries()) {
      expect([right.slice(2), left]).toEqual([reach.right[i], reach.left[i]].map(b => buttonName(b, 'xbox')))
      const situations = [
        ['foot', 'empty'],
        ['foot', 'weapon'],
        ['build', 'empty'],
        ['driver', 'empty'],
      ] as const
      for (const [j, [context, hands]] of situations.entries()) {
        const [id] = onHalf('right', reach.right[i], context, hands)
        const cell = does[j].replace(' |', '')
        expect(words[id] ?? actions[id].label.slice(0, cell.length), `${right} (${context}, ${hands})`).toBe(cell)
      }
    }
  })

  it('leaves out only what nothing has yet, which is in docs/architecture.md, and what goes on in lists', () => {
    const missing = actionIds.filter(id => !documents['docs/controls.md'].includes(`\n| ${actions[id].label} |`))
    expect(missing).toEqual(
      actionIds.filter(id => id === 'secondary' || actions[id].group === 'Lists' || /^slot\d/.test(id)),
    )
  })

  it('names buttons and settings as the page does', () => {
    const folder = 'web/src/app'
    const parts = readdirSync(join(root, folder)).map(file => `${folder}/${file}`)
    const page = ['web/index.html', 'web/src/input/actions.ts', ...parts].map(read).join('\n')
    /** Safari's own words. */
    const foreign = ['Hide Toolbar']
    const bold = [...documents['docs/controls.md'].matchAll(/\*\*([^*\n]+)\*\*/g)].map(m => m[1])
    // The others are links, or the first words of a paragraph.
    const names = bold.filter(name => !/^\[|[.:]$/.test(name))
    expect(names.length).toBeGreaterThan(30)
    expect(names.filter(name => !page.includes(name) && !foreign.includes(name))).toEqual([])
  })
})

test('docs/architecture.md says what the controls have ready and nothing uses yet', () => {
  // What only a single hand needs is not among it.
  const ids = actionIds.filter(id => !useful(id, ability => ability === 'alone' || practised(ability)))
  expect(ids).toEqual(['secondary'])
  const [, touch, keys, pad] = cells('secondary', () => true)
  expect(documents['docs/architecture.md']).toContain(
    `has its keys (${keys}, ${pad} and **${touch}**), but nothing has one`,
  )
})

describe('the short table in README.md', () => {
  const table = tableAfter('## Play and join', 'README.md').map(line =>
    line
      .split('|')
      .slice(1, -1)
      .map(cell => cell.trim()),
  )
  const about: Record<string, ActionId[]> = {
    Walk: ['forward', 'left', 'back', 'right'],
    'Look around': ['turnLeft'],
    Sprint: ['sprint'],
    Jump: ['jump'],
    'Crouch, and stand up again': ['duck'],
    'Do what a button says': ['interact'],
    'Choose what to do': ['choose'],
    Drive: ['gas', 'brake', 'steerLeft', 'steerRight', 'handbrake', 'boost', 'horn', 'exit', 'seat'],
    'The list of all actions': ['more'],
    Build: ['build', 'place', 'remove', 'turnPiece'],
    Camera: ['nearer', 'farther', 'eyes', 'recenter'],
    Talk: ['chat'],
    'Wave and more': ['wave', 'clap'],
    'Back to the start': ['respawn'],
    Menu: ['menu'],
  }

  it('has a line for each of these', () => expect(table.map(([what]) => what)).toEqual(Object.keys(about)))

  it.each(table)('names the keys and buttons that there are: %s', (what, keys, _touch, pad) => {
    const can = (ability: Ability) => common.includes(ability)
    /** Whether the cell has this name in it, and not only as a part of another word. */
    const says = (cell: string, way: string) =>
      new RegExp(`(?<![\\w-])${way.replace(/ (up|down)$/, '')}(?![\\w-])`, 'i').test(cell)
    for (const id of about[what])
      for (const [device, cell] of [
        ['keys', keys],
        ['pad', pad],
      ] as const) {
        const all = ways(id, { device, brand: 'xbox' }, plain, can)
        expect(
          all.some(way => says(cell, way)),
          `${actions[id].label}: ${all.join(' or ')}`,
        ).toBe(true)
      }
  })
})
