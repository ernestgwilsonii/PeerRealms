import { describe, expect, it } from 'vitest'
import {
  type Ability,
  type Action,
  type ActionId,
  actionIds,
  actions,
  type Context,
  common,
  isAction,
  LISTED,
  meet,
  PAD,
  works,
} from '../../../web/src/input/actions.ts'

/** All abilities there are: each one is needed by something. */
const abilities = [...new Set(actionIds.flatMap(id => actions[id].needs ?? []))]
/** A realm with a host that can do these things, and nothing else of the kind. */
const realm = (...these: readonly Ability[]) => {
  const all = new Set(these)
  return (ability: Ability) => all.has(ability)
}
const everything = realm(...abilities)

/** All contexts, and whether you act in the realm there. */
const plays: Record<Context, boolean> = {
  foot: true,
  build: true,
  driver: true,
  passenger: true,
  inventory: false,
  chat: false,
  menu: false,
  transfer: false,
  inactive: false,
}
const contexts = Object.keys(plays) as Context[]
const inPlay = contexts.filter(context => plays[context])

const split = (ids: string) => ids.split(/\s+/) as ActionId[]
const at = (context: Context, can: (ability: Ability) => boolean) => actionIds.filter(id => works(id, context, can))

/** All pairs of two different actions. */
const pairs = actionIds.flatMap((a, i) => actionIds.slice(i + 1).map(b => [a, b] as const))
/**
 * Whether there is a place and a realm in which the usual keys of both count. An action gives them up where the realm
 * can do something that needs them. Tries every mixture of the abilities that matter to these two.
 */
const together = (a: ActionId, b: ActionId) => {
  const both = [actions[a], actions[b]]
  if (!both[0].in.some(context => both[1].in.includes(context))) return false
  const matter = [...new Set(both.flatMap(({ needs = [], unless = [] }) => [needs, unless].flat()))]
  return Array.from({ length: 2 ** matter.length }, (_, bits) => matter.filter((_, i) => bits & (1 << i))).some(there =>
    both.every(({ needs, unless = [] }) => {
      return (!needs || there.includes(needs)) && ![unless].flat().some(ability => there.includes(ability))
    }),
  )
}

describe('every action', () => {
  it('has a name of its own, which a screen reader can say', () => {
    const labels = actionIds.map(id => actions[id].label.trim().toLowerCase())
    expect(labels).not.toContain('')
    expect(labels.filter((label, i) => labels.indexOf(label) !== i)).toEqual([])
  })

  /** These are for keys or the wheel alone. A finger and a gamepad have another one instead. */
  const instead: Partial<Record<ActionId, ActionId>> = {
    duckWhile: 'duck',
    nearer: 'eyes',
    farther: 'eyes',
    toLeft: 'confirm',
    toRight: 'confirm',
    // Pedals and a stick do that, and with one hand halves.ts has a button for Go.
    go: 'gas',
    reverse: 'brake',
    ...Object.fromEntries(actionIds.filter(id => /^slot\d/.test(id)).map(id => [id, 'slots'])),
  }

  it('has a key, the mouse or a finger to do it with', () => {
    const none = actionIds.filter(id => {
      const { keys = [], mouse, touch } = actions[id]
      return !keys.length && !mouse && !touch
    })
    expect(none).toEqual([])
  })

  it('says how a finger does it, unless another one does the same by touch', () => {
    expect(actionIds.filter(id => !actions[id].touch && !actions[instead[id] ?? id].touch)).toEqual([])
  })

  it('can be done with a gamepad, if only from the list of all actions', () => {
    const can = (id?: ActionId) => !!id && (!!actions[id].pad || !!actions[id].stick || actions[id].touch === LISTED)
    expect(actionIds.filter(id => !can(id) && !can(instead[id]))).toEqual([])
  })

  it('waits for a key that browsers have, and for a button that every gamepad has', () => {
    const ways = '(Left|Right|Up|Down)'
    const real = RegExp(`^(Key[A-Z]|Digit\\d|(Arrow|Page|Shift|Control|Bracket)${ways}|Space|Enter|Escape|Backspace)$`)
    expect(actionIds.flatMap(id => actions[id].keys ?? []).filter(code => !real.test(code))).toEqual([])
    const buttons = actionIds.flatMap(id => actions[id].pad ?? [])
    expect(buttons.filter(button => !Object.values<number>(PAD).includes(button))).toEqual([])
  })

  it('knows the buttons of a gamepad by the numbers that browsers have agreed on', () => {
    const order = 'south east west north leftBumper rightBumper leftTrigger rightTrigger view menu leftStick rightStick'
    expect(PAD).toEqual(
      Object.fromEntries([...order.split(' '), 'up', 'down', 'left', 'right'].map((name, i) => [name, i])),
    )
  })

  it.each<[string, Action['kind'], string]>([
    [
      'starts at once and goes on for as long as you press it: walking, firing, the pedals',
      'hold',
      `forward back left right slow sprint turnLeft turnRight lookUp lookDown duckWhile fire aim
       steerLeft steerRight gas brake handbrake`,
    ],
    [
      'happens once for each press: doors, lists, the horn',
      'press',
      `interact choose drop inventory menu recenter reload previousWeapon nextWeapon slots slot1
       place remove exit seat horn confirm dismiss up nextTab`,
    ],
  ])('%s', (_, kind, ids) => {
    expect(split(ids).filter(id => actions[id].kind !== kind)).toEqual([])
  })

  it('keeps its id, because the keys that players have chosen are stored under it', () => {
    const stored = split(`forward back left right slow sprint jump duck duckWhile auto respawn
      turnLeft turnRight lookUp lookDown recenter eyes nearer farther
      interact choose menu more invite settings
      build place remove turnPiece pieces previousPiece nextPiece
      fire aim reload previousWeapon nextWeapon secondary
      inventory drop slots slot1 slot2 slot3 slot4 slot5 slot6 slot7 slot8 slot9 slot10
      steerLeft steerRight gas brake handbrake boost horn exit seat
      chat wave dance cheer yes no clap`)
    expect(stored.filter(id => !isAction(id))).toEqual([])
  })

  it('is told from everything else that may be stored or come with every object', () => {
    expect(actionIds.every(isAction)).toBe(true)
    for (const name of ['', 'Jump', 'jump ', 'fly', 'toString', 'constructor', '__proto__', 'hasOwnProperty'])
      expect(isAction(name), name).toBe(false)
  })
})

describe('the usual keys and buttons', () => {
  it('never gives one of them two meanings at once, whatever a realm can do', () => {
    const all = (id: ActionId) => {
      const { keys = [], mouse, pad = [] } = actions[id]
      return [...keys, ...pad, ...(mouse ? [mouse] : [])]
    }
    const same = pairs.filter(([a, b]) => all(a).some(input => all(b).includes(input)))
    // Space, which is allowed: nobody jumps in a car.
    expect(same).toContainEqual(['jump', 'handbrake'])
    expect(same.filter(([a, b]) => together(a, b))).toEqual([])
  })

  it('has the numbers 1 to 9 for the first quick slots, and 0 for the tenth', () => {
    const numbers = actionIds.filter(id => /^slot\d/.test(id)).map(id => actions[id].keys)
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => [`Digit${n}`]))
  })
})

describe('what works', () => {
  it.each<[Ability, string]>([
    ['build', 'build'],
    ['duck', 'duck duckWhile'],
    ['seats', 'seat'],
    ['horn', 'horn'],
    ['weapons', 'fire aim reload previousWeapon nextWeapon mode'],
    ['inventory', 'inventory'],
    ['slots', 'slots slot1 slot2 slot3 slot4 slot5 slot6 slot7 slot8 slot9 slot10'],
    ['carry', 'drop'],
    ['secondary', 'secondary'],
  ])('adds just this where a realm has "%s", and nowhere else: %s', (ability, ids) => {
    const others = realm(...abilities.filter(other => other !== ability))
    const more = (context: Context) => at(context, realm(ability)).filter(id => !works(id, context, realm()))
    expect(new Set(contexts.flatMap(more))).toEqual(new Set(split(ids)))
    expect(split(ids).filter(id => contexts.some(context => works(id, context, others)))).toEqual([])
  })

  it('is in the help everywhere, except for what only few realms can do', () => {
    // What mechanics.ts can bring.
    const rare: Ability[] = ['weapons', 'inventory', 'slots', 'carry', 'secondary']
    expect(new Set(common)).toEqual(new Set(abilities.filter(ability => ![...rare, 'alone'].includes(ability))))
  })

  it('is more for a single hand: what two hands do at the same time', () => {
    const more = (context: Context) => at(context, realm('alone')).filter(id => !works(id, context, realm()))
    expect(contexts.flatMap(context => more(context).map(id => `${context} ${id}`))).toEqual([
      'foot turnRound',
      'foot look',
      'build turnRound',
      'build look',
      'driver turnRound',
      'driver look',
      'driver go',
      'driver reverse',
    ])
  })

  it('lets you look around, open the menu and talk to others wherever you play', () => {
    for (const context of inPlay)
      for (const id of split('turnLeft turnRight lookUp lookDown recenter menu chat'))
        for (const can of [realm(), everything]) expect(works(id, context, can), `${id}, ${context}`).toBe(true)
  })

  it('lets a passenger look, change seats and get out, but never steer or fire', () => {
    const can = at('passenger', everything)
    expect(can).toEqual(expect.arrayContaining(split('turnLeft lookUp recenter menu exit seat')))
    const others = split('forward left jump steerLeft steerRight gas brake handbrake boost fire aim')
    expect(others.filter(id => can.includes(id))).toEqual([])
  })

  it('lets nothing through to the game while something lies over it or nobody looks', () => {
    for (const context of contexts) {
      const lists = at(context, everything).filter(id => actions[id].group === 'Lists')
      const game = at(context, everything).filter(id => actions[id].group !== 'Lists')
      expect(plays[context] ? lists : game, context).toEqual([])
    }
    expect(at('inactive', everything)).toEqual([])
  })

  it('always has a way to the list of all actions, because by touch many things are only in there', () => {
    const closed = abilities.flatMap(ability =>
      inPlay.filter(context => !works('more', context, realm(ability))).map(context => `${context}, with ${ability}`),
    )
    expect(closed).toEqual([])
  })

  it('never takes something away from fingers because a realm can do more, for fingers share no keys', () => {
    // "More actions" has its own test above.
    const before = at('foot', realm('build')).filter(id => id !== 'more' && actions[id].touch)
    expect(before.filter(id => !works(id, 'foot', everything))).toEqual([])
  })
})

describe('the search for two actions that one key would have to do at once', () => {
  it('finds all of them, in every place and every realm, and no others', () => {
    expect(pairs.filter(([a, b]) => meet(a, b) !== together(a, b) || meet(b, a) !== together(a, b))).toEqual([])
  })

  it.each<[ActionId, ActionId, boolean, string]>([
    ['jump', 'duck', true, 'both are for walking'],
    ['drop', 'wave', true, 'some realm may let you carry things'],
    ['fire', 'gas', false, 'nobody fires at the wheel'],
    ['fire', 'place', false, 'you hold a weapon or a piece'],
    ['slot1', 'wave', false, 'a gesture gives way to a quick slot'],
    ['menu', 'dismiss', false, 'one opens the menu and the other closes it'],
    ['jump', 'jump', false, 'that is the same thing'],
  ])('says that %s and %s meet: %s, because %s', (a, b, expected) => {
    expect([meet(a, b), meet(b, a)]).toEqual([expected, expected])
  })
})
