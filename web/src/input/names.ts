/** What keys and buttons are called on the keyboard and the gamepad that somebody really has. */
import { type Ability, type ActionId, actions, LISTED } from './actions.ts'
import type { Bindings } from './bindings.ts'
import type { Device } from './intents.ts'
import type { Moves } from './settings.ts'

const keyNames: Record<string, string> = {
  Space: 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Tab: 'Tab',
  ArrowLeft: 'Left arrow',
  ArrowRight: 'Right arrow',
  ArrowUp: 'Up arrow',
  ArrowDown: 'Down arrow',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Backslash: '\\',
}

/** `local` is what the browser says is printed on the keys, where it knows. */
export function keyName(code: string, local?: ReadonlyMap<string, string>) {
  // On a French keyboard the key of the 1 writes &, but the 1 is on it, too.
  const printed = code.startsWith('Digit') ? undefined : local?.get(code)
  // Not every letter has a capital one: the German ß would become two.
  if (printed) return printed.toUpperCase().length === printed.length ? printed.toUpperCase() : printed
  if (Object.hasOwn(keyNames, code)) return keyNames[code]
  const [, side, plain] = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code) ?? []
  if (side) return `${plain === 'Left' ? '' : 'Right '}${side === 'Control' ? 'Ctrl' : side}`
  return code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Keypad ')
}

/** The key behind an event, by its place. Some phones and tablets do not tell the place, and there the letter has to do. */
export function codeOf({ code, key = '' }: Partial<Pick<KeyboardEvent, 'code' | 'key'>>) {
  if (code && code !== 'Unidentified') return code
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`
  if (/^\d$/.test(key)) return `Digit${key}`
  return (
    { ' ': 'Space', Shift: 'ShiftLeft', Control: 'ControlLeft', '[': 'BracketLeft', ']': 'BracketRight' }[key] ??
    (key.length === 1 ? key.toLowerCase() : key)
  )
}

export type Brand = 'xbox' | 'playstation' | 'dualshock' | 'nintendo' | 'other'

/** By the number of its maker, which some browsers write without the zero in front, or by its name. */
export function brandOf(id: string): Brand {
  if (/(vendor: |^)0?54c\b.*\b(05?c4|0?9cc|0?ba0)\b|dualshock/i.test(id)) return 'dualshock'
  if (/(vendor: |^)0?54c\b|dualsense|playstation/i.test(id)) return 'playstation'
  if (/(vendor: |^)0?45e\b|x-?box|x-?input/i.test(id)) return 'xbox'
  if (/(vendor: |^)0?57e\b|nintendo|joy-?con|switch|^pro controller/i.test(id)) return 'nintendo'
  return 'other'
}

/** What people call it. What the browser calls it is long and full of numbers. */
export const padNames: Record<Brand, string> = {
  xbox: 'Xbox controller',
  playstation: 'PlayStation controller',
  dualshock: 'PlayStation controller',
  nintendo: 'Nintendo controller',
  other: 'controller',
}

const faces = 'South,East,West,North'.split(',')
const arrows = ['D-pad Up', 'D-pad Down', 'D-pad Left', 'D-pad Right']
const sony = 'Cross,Circle,Square,Triangle,L1,R1,L2,R2'.split(',')
const buttonNames: Record<Brand, readonly string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', ...arrows],
  playstation: [...sony, 'Create', 'Options', 'L3', 'R3', ...arrows],
  // The one of the PlayStation 4 has another word on this button.
  dualshock: [...sony, 'Share', 'Options', 'L3', 'R3', ...arrows],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', 'Minus', 'Plus', 'L3', 'R3', ...arrows],
  other: [...faces, 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', ...arrows],
}

export const buttonName = (button: number, brand: Brand) => buttonNames[brand][button] ?? `Button ${button + 1}`

/** What people use at the moment, to name the right key or button in a hint. The mouse goes with the keys. */
export interface Using {
  device: Exclude<Device, 'mouse'>
  brand: Brand
  local?: ReadonlyMap<string, string>
  /** A single hand does everything, on the screen or on a gamepad, and gets about like this. */
  alone?: Moves
}

const mouseNames = { left: 'Left click', right: 'Right click', 'wheel up': 'Wheel up', 'wheel down': 'Wheel down' }

type Can = (ability: Ability) => boolean

/** What fingers do for it. A single thumb may have another way, or none. */
export function byTouch(id: ActionId, alone?: Moves) {
  const { touch, thumb } = actions[id]
  if (!alone || thumb === undefined) return touch
  return typeof thumb === 'string' ? thumb : (thumb[alone] ?? thumb.arrows)
}

/** What a stick of a gamepad does for it. A single hand has only one, which does the same as the one on the screen. */
function byStick(id: ActionId, alone?: Moves) {
  const { stick, thumb } = actions[id]
  if (!alone) return stick
  if (thumb === undefined) return stick && 'Stick'
  const how = byTouch(id, 'stick')
  // For the rest there are buttons on the screen, and a gamepad has others.
  return how && /stick/i.test(how) ? how : undefined
}

/**
 * Everything that does this in a realm that can do these things, as people would say it: "W", "Shift", "Right Shift".
 * Empty when there is no way.
 */
export function ways(id: ActionId, using: Using, bindings: Bindings, can: Can = () => false) {
  const { move } = actions[id]
  const touch = byTouch(id, using.alone)
  if (using.device === 'touch') return touch ? [touch] : []
  const here = mainly(id)
  const mouse = bindings.clicks(id, can, here)
  const all =
    using.device === 'pad'
      ? [byStick(id, using.alone), ...bindings.buttons(id, can, here).map(b => buttonName(b, using.brand))]
      : [move, mouse && mouseNames[mouse], ...bindings.keys(id, can, here).map(code => keyName(code, using.local))]
  const there = all.filter(way => way !== undefined)
  if (there.length || !listed(id)) return there
  // The way to that list is a line in another one then.
  const first = id === 'more' && shortWay('choose', using, bindings, can, ['foot'])
  return [first ? `${first}, then ${actions.more.label}` : LISTED]
}
/** On foot, or else at the wheel, wherever it can be done like that. Elsewhere the same key may do something else. */
const mainly = (id: ActionId): (typeof actions)[ActionId]['in'] => {
  const all = actions[id].in
  const first = (['foot', 'driver'] as const).find(context => all.includes(context))
  return first ? [first] : all
}

/** Whether the list of all actions has it for people who have neither a key nor a button for it. */
export const listed = (id: ActionId) => {
  const { touch, kind, group } = actions[id]
  return touch === LISTED || (kind === 'press' && !!touch && group !== 'Lists')
}

/** The shortest name of the way to do it `here`, for a hint beside a button: "E". Fingers need none. */
export function shortWay(
  id: ActionId,
  using: Using,
  bindings: Bindings,
  can: Can = () => false,
  here = actions[id].in,
) {
  if (using.device === 'touch') return ''
  if (using.device === 'pad') {
    const { stick } = actions[id]
    const [button] = bindings.buttons(id, can, here)
    if (button !== undefined) return buttonName(button, using.brand)
    return stick && using.alone ? 'Stick' : (stick ?? '')
  }
  const [key] = bindings.keys(id, can, here)
  const mouse = bindings.clicks(id, can, here)
  return key ? keyName(key, using.local) : mouse ? mouseNames[mouse] : ''
}
