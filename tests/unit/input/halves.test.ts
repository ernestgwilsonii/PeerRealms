/** A gamepad in one hand: what each button of its half does in every situation, and that nothing is out of reach. */
import { describe, expect, it } from 'vitest'
import { type ActionId, actionIds, actions, type Context, LISTED, works } from '../../../web/src/input/actions.ts'
import { Bindings } from '../../../web/src/input/bindings.ts'
import { type InHands, inHands, onHalf, reach } from '../../../web/src/input/halves.ts'
import type { Hand } from '../../../web/src/input/settings.ts'

/** The buttons of an Xbox controller, in the order in which browsers count them. The last one is the Xbox button. */
const names = 'A B X Y LB RB LT RT View Menu L3 R3 Up Down Left Right Xbox'.split(' ')

/** The same place does the same on both halves. Only in lists the cross goes up and down, as it always does. */
const table = `
  right | left  | empty   | weapon  | tool    | full    | build   | driver    | passenger | right list | left list
  RT    | LT    | walk on | fire    | fire    | drop    | place   | go        | .         | choose     | choose
  RB    | LB    | look    | aim     | look    | look    | look    | brake     | .         | back       | back
  A     | Down  | jump    | jump    | jump    | jump    | jump    | handbrake | .         | choose     | down
  X     | Left  | do it   | do it   | do it   | do it   | remove  | get out   | get out   | last group | left
  B     | Right | crouch  | next    | next    | crouch  | turn    | boost     | seats     | back       | right
  Y     | Up    | actions | actions | actions | actions | actions | actions   | actions   | next group | up
  Menu  | View  | menu    | menu    | menu    | menu    | menu    | menu      | menu      | back       | back
  R3    | L3    | walk on | walk on | walk on | walk on | walk on | go        | .         | .          | choose`

const words: Record<string, ActionId> = {
  'walk on': 'auto',
  look: 'look',
  jump: 'jump',
  crouch: 'duck',
  'do it': 'interact',
  actions: 'more',
  menu: 'menu',
  fire: 'fire',
  aim: 'aim',
  next: 'nextWeapon',
  drop: 'drop',
  place: 'place',
  remove: 'remove',
  turn: 'turnPiece',
  go: 'go',
  brake: 'brake',
  handbrake: 'handbrake',
  boost: 'boost',
  'get out': 'exit',
  seats: 'seat',
  choose: 'confirm',
  back: 'dismiss',
  up: 'up',
  down: 'down',
  left: 'toLeft',
  right: 'toRight',
  'last group': 'previousTab',
  'next group': 'nextTab',
}
/** A dot is nothing. */
function meant(word: string) {
  if (word !== '.' && !words[word]) throw new Error(`Nobody knows what "${word}" is`)
  return words[word]
}

const [head, ...lines] = table
  .trim()
  .split('\n')
  .map(line => line.split('|').map(cell => cell.trim()))
/** What the table says about this half, by the names of its buttons. */
const says = (half: Hand, column: string) =>
  Object.fromEntries(lines.map(line => [line[head.indexOf(half)], meant(line[head.indexOf(column)])]))
/** What all the buttons really do. */
const found = (does: (button: number) => ActionId | undefined) =>
  Object.fromEntries(names.map((name, button) => [name, does(button)]))

const halves: Hand[] = ['right', 'left']
/** The situations that a column is about. What somebody has in their hands matters only while they walk. */
const situations: [column: string, contexts: Context[], hands: readonly InHands[]][] = [
  ...inHands.map((hands): [string, Context[], readonly InHands[]] => [hands, ['foot'], [hands]]),
  ['build', ['build'], inHands],
  ['driver', ['driver'], inHands],
  ['passenger', ['passenger'], inHands],
  ['list', ['inventory', 'menu'], inHands],
]
const cases = halves.flatMap(half => situations.map(situation => [half, ...situation] as const))

/** A realm where everything is possible, played with one hand. */
const everything = () => true
const having = (half: 'both' | Hand, hands: InHands = 'empty') =>
  new Bindings(
    () => ({ keys: {}, pad: {} }),
    () => false,
    () => half,
    () => hands,
  )

describe('the buttons of one half', () => {
  it.each(cases)('do what the table says: %s half, %s', (half, column, contexts, hands) => {
    const expected = says(half, column === 'list' ? `${half} list` : column)
    for (const context of contexts)
      for (const these of hands)
        expect(
          found(button => onHalf(half, button, context, these)[0]),
          `${context}, ${these}`,
        ).toEqual(expected)
  })

  it.each(cases)('do the same in the game, and the other half does what it usually does: %s half, %s', (...a) => {
    const [half, column, contexts, hands] = a
    const own = says(half, column === 'list' ? `${half} list` : column)
    for (const context of contexts)
      for (const these of hands) {
        const usual = found(button => having('both').button(button, context, everything))
        for (const name of Object.keys(own)) delete usual[name]
        expect(
          found(button => having(half, these).button(button, context, everything)),
          `${context}, ${these}`,
        ).toEqual({ ...usual, ...own })
      }
  })

  it.each(halves)('do nothing where nobody plays, except that the chat and a journey can be left: %s half', half => {
    const does = (context: Context) => new Set(names.flatMap((_, button) => onHalf(half, button, context, 'empty')))
    for (const context of ['chat', 'transfer'] as const) expect(does(context)).toEqual(new Set(['dismiss']))
    expect(does('inactive')).toEqual(new Set())
  })

  it('have something else to do as soon as their first use is gone, but only where people walk or build', () => {
    const spare = (context: Context, hands: InHands) =>
      Object.fromEntries(
        names.flatMap((name, button) => {
          const [, ...others] = onHalf('right', button, context, hands)
          return others.length ? [[name, others.join()]] : []
        }),
      )
    expect(spare('foot', 'empty')).toEqual({})
    expect(spare('foot', 'weapon')).toEqual({ RT: 'auto', RB: 'look', B: 'duck' })
    expect(spare('foot', 'tool')).toEqual({ RT: 'auto', B: 'duck' })
    expect(spare('foot', 'full')).toEqual({ RT: 'auto' })
    expect(spare('build', 'empty')).toEqual({ RT: 'auto', X: 'interact', B: 'duck' })
    for (const context of ['driver', 'passenger', 'inventory', 'menu'] as const)
      expect(spare(context, 'empty')).toEqual({})
  })

  it('are eight on each half, none of them on both, with the nearest ones first', () => {
    const [right, left] = halves.map(half => reach[half].map(button => names[button]))
    expect(right).toEqual(['RT', 'RB', 'A', 'X', 'B', 'Y', 'Menu', 'R3'])
    expect(left).toEqual(['LT', 'LB', 'Down', 'Left', 'Right', 'Up', 'View', 'L3'])
  })
})

describe('with one hand on a gamepad', () => {
  /** A stick does it: it walks, turns, runs at its rim and steers, and with the switch Look it looks up and down. */
  const byStick = (id: ActionId) => {
    const { stick, thumb } = actions[id]
    return !!stick || (typeof thumb === 'object' && /\bstick\b/i.test(thumb.stick))
  }
  /** The list of all actions can have it: there is a word for it, and to choose it once is enough. */
  const inTheList = (id: ActionId) => {
    const { kind, touch, thumb } = actions[id]
    return !!touch?.startsWith(LISTED) || thumb === LISTED || (kind === 'press' && !!touch)
  }
  /** Only keys have these, also for two hands. A gamepad has Crouch instead, and the list of quick slots. */
  const onlyKeys = (id: ActionId) => id === 'duckWhile' || /^slot\d/.test(id)
  /** There is nothing in these hands that could do it. */
  const useless: Record<InHands, ActionId[]> = {
    empty: ['fire', 'aim'],
    weapon: [],
    tool: ['aim'],
    full: ['fire', 'aim'],
  }

  it.each(cases.filter(([, column]) => column !== 'list'))(
    'everything has a button, the stick, or a line in the list of all actions: %s half, %s',
    (half, _, contexts, hands) => {
      for (const context of contexts)
        for (const these of hands) {
          const bindings = having(half, these)
          const near = new Set(reach[half].map(button => bindings.button(button, context, everything)))
          const out = actionIds.filter(id => works(id, context, everything) && !near.has(id) && !onlyKeys(id))
          const lost = out.filter(id => !byStick(id) && !inTheList(id) && !useless[these].includes(id))
          expect(lost, `${context}, ${these}`).toEqual([])
          // And that list is always one press away.
          expect([...near], context).toEqual(expect.arrayContaining(['more', 'menu']))
        }
    },
  )

  it.each(halves)('a list can be gone through, chosen from and closed: %s half', half => {
    for (const context of ['inventory', 'menu'] as const) {
      const near = reach[half].map(button => having(half).button(button, context, everything))
      expect(near).toEqual(expect.arrayContaining(['confirm', 'dismiss']))
      // Not everybody can press a trigger, so there is a button for the thumb as well.
      const byThumb = reach[half].slice(2).map(button => having(half).button(button, context, everything))
      expect(byThumb).toEqual(expect.arrayContaining(['confirm', 'dismiss']))
      // Four ways with the cross or the stick. They lead to the names of the groups, too.
      expect((['up', 'down', 'toLeft', 'toRight'] as const).filter(id => !near.includes(id) && !byStick(id))).toEqual(
        [],
      )
    }
  })

  it.each(halves)('there is a way out of the chat, and a journey can be stopped: %s half', half => {
    for (const context of ['chat', 'transfer'] as const) {
      const near = reach[half].map(button => having(half).button(button, context, everything))
      expect(new Set(near.filter(Boolean)), context).toEqual(new Set(['dismiss']))
    }
  })

  it.each(halves)('nothing happens while nobody looks at the page: %s half', half => {
    expect(names.filter((_, button) => having(half).button(button, 'inactive', everything))).toEqual([])
  })
})
