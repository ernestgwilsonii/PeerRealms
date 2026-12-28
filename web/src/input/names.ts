/** What keys and buttons are called on the keyboard and the gamepad that somebody really has. */
import { type Ability, type ActionId, actions, LISTED } from './actions.ts'
import type { Bindings } from './bindings.ts'
import type { Device } from './intents.ts'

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
}

const mouseNames = { left: 'Left click', right: 'Right click', 'wheel up': 'Wheel up', 'wheel down': 'Wheel down' }

type Can = (ability: Ability) => boolean

/**
 * Everything that does this in a realm that can do these things, as people would say it: "W", "Shift", "Right Shift".
 * Empty when there is no way.
 */
export function ways(id: ActionId, using: Using, bindings: Bindings, can: Can = () => false) {
  const { touch, stick, move } = actions[id]
  if (using.device === 'touch') return touch ? [touch] : []
  // On foot, wherever it can be done like that. In a car the same key may do something else.
  const here = onlyFoot(id)
  const mouse = bindings.clicks(id, can, here)
  const all =
    using.device === 'pad'
      ? [stick, ...bindings.buttons(id, can, here).map(b => buttonName(b, using.brand))]
      : [move, mouse && mouseNames[mouse], ...bindings.keys(id, can, here).map(code => keyName(code, using.local))]
  const there = all.filter(way => way !== undefined)
  if (there.length || !listed(id)) return there
  // The way to that list is a line in another one then.
  const first = id === 'more' && shortWay('choose', using, bindings, can, ['foot'])
  return [first ? `${first}, then ${actions.more.label}` : LISTED]
}
const onlyFoot = (id: ActionId) => (actions[id].in.includes('foot') ? (['foot'] as const) : actions[id].in)

/** Whether the list of all actions has it for people who have neither a key nor a button for it. */
export const listed = (id: ActionId) => {
  const { touch, kind } = actions[id]
  return touch === LISTED || (kind === 'press' && !!touch)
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
    const [button] = bindings.buttons(id, can, here)
    return button === undefined ? (actions[id].stick ?? '') : buttonName(button, using.brand)
  }
  const [key] = bindings.keys(id, can, here)
  const mouse = bindings.clicks(id, can, here)
  return key ? keyName(key, using.local) : mouse ? mouseNames[mouse] : ''
}
