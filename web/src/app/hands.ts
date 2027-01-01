/** How somebody plays: with two hands, with one, or with a controller. The start page asks for it, and so do the settings. */
import type { Controls } from '../input/controls.ts'
import { padNames } from '../input/names.ts'
import type { Hand, Moves } from '../input/settings.ts'
import { knows } from './capture.ts'
import { el } from './dom.ts'
import { button, choose, type Option, type Part, when, words } from './form.ts'

type Answer = 'two' | 'one' | 'pad'
const two = { value: 'two', text: 'Two hands' } as const
const one = { value: 'one', text: 'One hand' } as const

const hands: Option<Hand>[] = [
  { value: 'left', text: 'Left hand' },
  { value: 'right', text: 'Right hand' },
]
const waysToMove: Option<Moves>[] = [
  { value: 'stick', text: 'Stick' },
  { value: 'arrows', text: 'Arrows' },
  { value: 'tap', text: 'Tap a place' },
]

export const howMany = (controls: Controls) =>
  choose<'two' | 'one'>(
    'How do you play?',
    [two, one],
    () => (controls.preferences.only ? 'one' : 'two'),
    many => controls.preferences.setHands(many, controls.held),
  )

/** The one that has the screen for itself. Until now it may only have followed the one that holds the controller. */
export const whichHand = ({ preferences }: Controls) =>
  choose<Hand>(
    'Which hand?',
    hands,
    () => preferences.only ?? preferences.now.one.hand,
    hand => preferences.change({ hands: 'one', one: { ...preferences.now.one, hand } }),
  )

export const howToMove = ({ preferences }: Controls, picture?: (moves: Moves) => Element) =>
  choose<Moves>(
    'How do you move?',
    waysToMove.map(way => ({ ...way, picture: picture && (() => picture(way.value)) })),
    () => preferences.now.one.moves,
    moves => preferences.changeOne({ moves }),
  )

/** For whom the way that they have chosen is, and what it does. */
export const aboutMoving = ({ preferences }: Controls) =>
  words(() => {
    const { moves, keeps, helps } = preferences.now.one
    if (moves === 'arrows')
      return `Up goes, again goes faster, down stops. Left and right turn a little with each press, or while you hold them.${helps ? ' In a city, one press to the side makes a car turn that way at the next crossing.' : ''}`
    if (moves === 'tap')
      return 'Tap the ground, and you go there. In a city, a tap on the left or right makes a car turn that way at the next crossing. Good when the phone lies on a table.'
    return `Up walks, to the side turns you. A car ${keeps ? 'keeps its speed until you press Stop' : 'drives while you push the stick up'}.`
  })

/** The hands that the controller is in. */
export const heldBy = (label: string, { preferences }: Controls) =>
  choose<'both' | Hand>(
    label,
    [{ value: 'both', text: 'Both hands' }, ...hands],
    () => preferences.half,
    half => preferences.change({ half }),
  )

/** Whether a controller is there whose buttons we know. */
function ready(controls: Controls) {
  const { active } = controls.pads
  return !!active && knows(controls, active.id)
}

/**
 * Which controller is there, or how to connect one. Browsers tell of it only when somebody presses a button, so we never
 * say that there is none.
 */
export const connected = (controls: Controls): Part[] => [
  words(() => {
    const { active } = controls.pads
    if (!active) return 'Turn the controller on, then press any of its buttons twice.'
    const strange = ready(controls) ? '' : ' Your browser does not know its buttons and sticks, so set it up first.'
    return `Connected: ${padNames[active.brand]}.${strange}`
  }, false),
  words(() => (controls.pads.active ? '' : PAIRING[matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer'])),
]
const PAIRING = {
  phone:
    'New to this phone? Press the Xbox button on the controller, then hold its small Pair button for 3 seconds. On the phone open Settings, then Bluetooth, and choose the controller.',
  computer: 'New to this computer? Connect it with a cable, or in the Bluetooth settings of the computer.',
}

/**
 * The question on the start page, and below it what belongs to the answer. `setUp` leads to where people show us a
 * controller that the browser does not know.
 */
export function question(controls: Controls, setUp: () => void): Part & { begin(): void } {
  const { preferences, pads } = controls
  /** The answer is "Controller". That is not stored, because the next time there may be none. */
  let byPad = false
  let before: { device?: string; active?: object } = {}
  const answer = (): Answer => (byPad ? 'pad' : preferences.only ? 'one' : 'two')
  const after = (given: Answer, part: Part) => when(() => answer() === given, part)

  const parts = [
    choose<Answer>('How do you play?', [two, one, { value: 'pad', text: 'Controller' }], answer, given => {
      byPad = given === 'pad'
      if (given === 'pad') sync()
      else preferences.setHands(given, controls.held)
    }),
    after(
      'two',
      choose<Hand>(
        'Which hand?',
        [
          { value: 'right', text: 'Right-handed' },
          { value: 'left', text: 'Left-handed' },
        ],
        () => preferences.handOf(controls.held),
        hand => preferences.setHand(controls.held, hand),
      ),
    ),
    after('one', whichHand(controls)),
    after('one', howToMove(controls)),
    after('one', aboutMoving(controls)),
    ...connected(controls).map(part => after('pad', part)),
    after(
      'pad',
      when(() => ready(controls), heldBy('Which hand?', controls)),
    ),
    after(
      'pad',
      when(() => !!pads.active && !ready(controls), button('Set up this controller', setUp)),
    ),
  ]
  function sync() {
    const { device } = controls.using
    const { active } = pads
    // Whoever presses a button of a controller has answered as well. While they go on with it, that is nothing new.
    if ((device === 'pad' && before.device !== 'pad') || (active && active !== before.active)) byPad = true
    before = { device, active }
    for (const part of parts) part.sync()
  }
  /** It is there again. Whoever has a finger on the glass by now has put the controller away. */
  const begin = () => {
    byPad = controls.using.device === 'pad'
    sync()
  }
  const e = el('div', '', { className: 'question' })
  e.append(...parts.map(part => part.e))
  return { e, sync, begin }
}
