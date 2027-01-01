import { describe, expect, it, onTestFinished } from 'vitest'
import { type ActionId, actionIds, actions, LISTED, PAD, type Thumb } from '../../../web/src/input/actions.ts'
import { Bindings, type Chosen } from '../../../web/src/input/bindings.ts'
import {
  type Brand,
  brandOf,
  buttonName,
  codeOf,
  keyName,
  padNames,
  shortWay,
  type Using,
  ways,
} from '../../../web/src/input/names.ts'

const usualKeys = [...new Set(actionIds.flatMap(id => actions[id].keys ?? []))]
/** What the player has chosen. Ctrl is safe here, as on a Mac. */
const having = (chosen: Partial<Chosen> = {}) =>
  new Bindings(
    () => ({ keys: {}, pad: {}, ...chosen }),
    () => true,
  )

describe('the name of a key', () => {
  it.each([
    ['KeyW', 'W'],
    ['Digit0', '0'],
    ['Space', 'Space'],
    ['Escape', 'Esc'],
    ['Enter', 'Enter'],
    ['ArrowLeft', 'Left arrow'],
    ['ArrowRight', 'Right arrow'],
    ['ArrowUp', 'Up arrow'],
    ['ArrowDown', 'Down arrow'],
    ['PageUp', 'Page Up'],
    ['PageDown', 'Page Down'],
    ['ShiftLeft', 'Shift'],
    ['ShiftRight', 'Right Shift'],
    ['ControlLeft', 'Ctrl'],
    ['ControlRight', 'Right Ctrl'],
    ['AltRight', 'Right Alt'],
    ['Numpad5', 'Keypad 5'],
    ['F5', 'F5'],
  ])('is what people call it: %s is %s', (code, name) => {
    expect(keyName(code)).toBe(name)
  })

  it('is the sign that an American keyboard has there, where we do not know better', () => {
    const signs = { Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';' }
    const more = { Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/' }
    for (const [code, sign] of Object.entries({ ...signs, ...more })) expect(keyName(code), code).toBe(sign)
  })

  it('is what is printed on it, where we know that', () => {
    // A French keyboard. It has the cross for walking in the same place, with other letters on it.
    const french = new Map([
      ['KeyW', 'z'],
      ['KeyA', 'q'],
      ['KeyQ', 'a'],
      ['BracketLeft', '^'],
    ])
    const names = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'BracketLeft', 'Space'].map(code => keyName(code, french))
    expect(names).toEqual(['Z', 'Q', 'S', 'D', '^', 'Space'])
  })

  it('stays as it is printed if there is no capital letter for it, as for the German ß', () => {
    expect(keyName('Minus', new Map([['Minus', 'ß']]))).toBe('ß')
  })

  it('is another one for each of the usual keys', () => {
    const names = usualKeys.map(code => keyName(code))
    expect(names.filter(name => !name.trim())).toEqual([])
    expect(new Set(names).size).toBe(usualKeys.length)
  })

  it('is at least its place for a key that we have never heard of, whatever was stored', () => {
    for (const code of ['IntlRo', 'constructor', '__proto__', 'toString']) expect(keyName(code)).toBe(code)
  })
})

describe('the key behind an event', () => {
  /** What the browser says of a key when it does not know the place, on an American keyboard. */
  const says: Record<string, string> = { Space: ' ', BracketLeft: '[', BracketRight: ']' }
  const printed = (code: string) =>
    says[code] ??
    code
      .replace(/^(Key|Digit)/, '')
      .replace(/^[A-Z]$/, letter => letter.toLowerCase())
      .replace(/^(Shift|Control)(Left|Right)$/, '$1')

  it('is the one in this place, whatever is printed on it', () => {
    expect(codeOf({ code: 'KeyW', key: 'z' })).toBe('KeyW')
    expect(codeOf({ code: 'Digit1', key: '&' })).toBe('Digit1')
  })

  it('is told by its letter if the place is not known, so that everything can be done there too', () => {
    const found = (code: string) => codeOf({ code: '', key: printed(code) }) === code
    // The two Shift keys say the same then, and one of them is enough.
    expect(actionIds.filter(id => actions[id].keys && !actions[id].keys.some(found))).toEqual([])
    expect(usualKeys.filter(code => !found(code))).toEqual(['ShiftRight'])
  })

  it('is the same one when you let go of it, even if you have pressed Shift meanwhile', () => {
    expect(codeOf({ code: '', key: 'W' })).toBe(codeOf({ code: '', key: 'w' }))
  })

  it('is the same one with Shift for the letters of other languages, too', () => {
    for (const [key, shifted] of ['öÖ', 'цЦ'])
      expect(codeOf({ code: '', key: shifted }), key).toBe(codeOf({ code: '', key }))
  })

  it('is none of ours for other letters, and for keys that say nothing', () => {
    for (const key of ['é', 'ц', '10', 'Dead', 'Unidentified', 'Process'])
      expect(usualKeys).not.toContain(codeOf({ code: '', key }))
  })

  it('is told by its letter, too, if the browser calls the place unidentified', () => {
    expect(codeOf({ code: 'Unidentified', key: 'w' })).toBe('KeyW')
  })

  it('is no key, and no error, when Chrome fills in a name and makes up an event without any key', () => {
    expect(codeOf(new Event('keydown') as KeyboardEvent)).toBeTypeOf('string')
  })
})

describe('the maker of a gamepad', () => {
  it.each<[Brand, string[]]>([
    [
      'xbox',
      [
        'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
        'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
        'Controller (STANDARD GAMEPAD Vendor: 045e Product: 02ff)',
        '045e-028e-Microsoft X-Box 360 pad',
        'Xbox Wireless Controller Extended Gamepad',
        'xinput',
      ],
    ],
    [
      'playstation',
      [
        'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
        '054c-0ce6-DualSense Wireless Controller',
        'DualSense Wireless Controller Extended Gamepad',
        '54c-ce6-Wireless Controller',
      ],
    ],
    [
      'dualshock',
      [
        'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)',
        'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)',
        '054c-0ba0-Wireless Controller',
        'DUALSHOCK 4 Wireless Controller Extended Gamepad',
      ],
    ],
    [
      'nintendo',
      [
        'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)',
        '057e-2009-Pro Controller',
        'Pro Controller Extended Gamepad',
        'Joy-Con L+R (STANDARD GAMEPAD Vendor: 057e Product: 200e)',
        'Nintendo Switch Left Joy-Con (Vendor: 057e Product: 2006)',
      ],
    ],
    [
      'other',
      ['Logitech Dual Action (STANDARD GAMEPAD Vendor: 046d Product: c216)', '0079-0006-Generic USB Joystick', ''],
    ],
  ])('is %s, if the browser says so', (brand, ids) => {
    for (const id of ids) expect(brandOf(id), id).toBe(brand)
  })

  it('is not Nintendo because an Xbox or PlayStation pad is called a pro controller', () => {
    // From the names that Linux gives them. With the wrong maker, A and B are the wrong way round in every hint.
    for (const id of [
      'PowerA FUSION Pro Controller (STANDARD GAMEPAD Vendor: 24c6 Product: 551a)',
      'Machenike G5 Pro Controller (STANDARD GAMEPAD Vendor: 2345 Product: e00b)',
      'Revolution Pro Controller (STANDARD GAMEPAD Vendor: 146b Product: 0d01)',
    ])
      expect(brandOf(id), id).not.toBe('nintendo')
  })

  it('is found in every way of writing it: X-Box, and numbers without a zero in front', () => {
    expect(brandOf('Microsoft X-Box 360 pad 0 (STANDARD GAMEPAD Vendor: 28de Product: 11ff)')).toBe('xbox')
    // Safari may write it like this, and so did Firefox on a Mac before version 140.
    expect(brandOf('54c-9cc-Wireless Controller')).toBe('dualshock')
  })

  it('is told by the number of the maker, and not by the same number of a product', () => {
    expect(brandOf('Sega Saturn (Vendor: 1781 Product: 057e)')).toBe('other')
  })
})

it.each<[Brand, string]>([
  ['xbox', 'Xbox controller'],
  ['playstation', 'PlayStation controller'],
  ['dualshock', 'PlayStation controller'],
  ['nintendo', 'Nintendo controller'],
  ['other', 'controller'],
])('a controller is called what people call it: %s', (brand, name) => {
  expect(padNames[brand]).toBe(name)
})

describe('the name of a button', () => {
  it.each<[Brand, string]>([
    ['xbox', 'A B X Y LB RB LT RT View Menu L3 R3'],
    ['playstation', 'Cross Circle Square Triangle L1 R1 L2 R2 Create Options L3 R3'],
    ['dualshock', 'Cross Circle Square Triangle L1 R1 L2 R2 Share Options L3 R3'],
    ['nintendo', 'B A Y X L R ZL ZR Minus Plus L3 R3'],
    ['other', 'South East West North LB RB LT RT Select Start L3 R3'],
  ])('is what stands on a pad of this maker: %s', (brand, names) => {
    const all = Array.from({ length: 16 }, (_, i) => buttonName(i, brand))
    expect(all).toEqual([...names.split(' '), 'D-pad Up', 'D-pad Down', 'D-pad Left', 'D-pad Right'])
  })

  it('is a number, counted from one, for buttons that only some pads have', () => {
    expect(buttonName(16, 'xbox')).toBe('Button 17')
    expect(buttonName(63, 'other')).toBe('Button 64')
  })
})

describe('the help', () => {
  const on = (device: Using['device'], brand: Brand = 'other', local?: Using['local']): Using => ({
    device,
    brand,
    local,
  })

  it.each<[ActionId, Using['device'], string[]]>([
    ['sprint', 'keys', ['Shift', 'Right Shift']],
    ['menu', 'keys', ['Esc', 'P', 'M']],
    ['fire', 'keys', ['Left click', 'F']],
    ['aim', 'keys', ['Right click', 'X']],
    ['forward', 'pad', ['Left stick']],
    ['duck', 'pad', ['East']],
    ['jump', 'touch', ['Jump']],
  ])('names every way: %s with %s', (id, device, names) => {
    expect(ways(id, on(device), having())).toEqual(names)
  })

  it('names no way where there is none', () => {
    expect(ways('duckWhile', on('touch'), having())).toEqual([])
    expect(ways('steerLeft', on('keys'), having({ keys: { steerLeft: [] } }))).toEqual([])
  })

  it('names the list of all actions for what is in there and has no key or button', () => {
    expect(ways('auto', on('pad'), having())).toEqual(['Actions'])
    expect(ways('nearer', on('pad'), having())).toEqual(['Actions'])
    expect(ways('respawn', on('keys'), having({ keys: { respawn: [] } }))).toEqual(['Actions'])
    // A hint beside a button is only for a key or a button that can be pressed.
    expect(shortWay('auto', on('pad'), having())).toBe('')
  })

  it('leaves out keys and buttons that do something else in a realm that can do more', () => {
    const everything = () => true
    for (const device of ['keys', 'pad'] as const)
      expect(shortWay('wave', on(device), having(), everything), device).toBe('')
    expect(ways('wave', on('keys'), having(), everything)).toEqual(['Actions'])
    expect(ways('inventory', on('pad', 'xbox'), having(), everything)).toEqual(['View'])
    // On foot its button is for the quick slots. It only ends building, for whoever builds already.
    expect(ways('build', on('pad', 'xbox'), having(), everything)).toEqual(['Actions'])
    expect(ways('jump', on('keys'), having(), everything)).toEqual(['Space'])
  })

  it('names another list as the way to all actions when their button opens what you carry', () => {
    const everything = () => true
    const more = (chosen: Partial<Chosen> = {}) => ways('more', on('pad', 'xbox'), having(chosen), everything)
    expect(ways('more', on('pad', 'xbox'), having())).toEqual(['View'])
    expect(more()).toEqual(['D-pad Up, then More actions'])
    expect(more({ pad: { choose: [PAD.left] } })).toEqual(['D-pad Left, then More actions'])
    expect(more({ pad: { more: [PAD.leftStick] } })).toEqual(['L3'])
    expect(more({ pad: { choose: [] } })).toEqual(['Actions'])
    expect(ways('more', on('keys'), having(), everything)).toEqual(['O'])
  })

  it('names the wheel only for what it does in this realm: the camera, or your weapons', () => {
    const armed = (ability: string) => ability === 'weapons'
    expect(ways('previousWeapon', on('keys'), having(), armed)).toEqual(['Wheel up', '['])
    expect(ways('nextWeapon', on('keys'), having(), armed)).toEqual(['Wheel down', ']'])
    expect(shortWay('nearer', on('keys'), having(), armed, ['foot'])).toBe('')
    // In a car it is the camera again, and without weapons everywhere.
    expect(shortWay('nearer', on('keys'), having(), armed, ['driver'])).toBe('Wheel up')
    expect(shortWay('nearer', on('keys'), having(), undefined, ['foot'])).toBe('Wheel up')
    expect(ways('nearer', on('keys'), having(), armed)).toEqual(['Actions'])
    expect(ways('nearer', on('keys'), having())).toEqual(['Wheel up'])
  })

  it('goes by what the player has chosen, and by the keyboard and gamepad that they have', () => {
    const mine = having({ keys: { jump: ['KeyW', 'KeyJ'] }, pad: { jump: [4, 16] } })
    expect(ways('jump', on('keys', 'other', new Map([['KeyW', 'z']])), mine)).toEqual(['Z', 'J'])
    expect(ways('jump', on('pad', 'playstation'), mine)).toEqual(['L1', 'Button 17'])
  })

  it('says how to do things with a gamepad, too, that have no button and are in the list of all actions', () => {
    const listed = actionIds.filter(id => actions[id].touch?.startsWith(LISTED) && !['invite', 'settings'].includes(id))
    expect(listed).toEqual(expect.arrayContaining(['build', 'chat', 'wave', 'respawn']))
    expect(listed.filter(id => !ways(id, on('pad'), having()).length)).toEqual([])
  })

  it('says that the mouse looks around, as well as the arrow keys', () => {
    for (const id of ['turnLeft', 'turnRight', 'lookUp', 'lookDown'] as const)
      expect(ways(id, on('keys'), having()).join(' or '), id).toMatch(/mouse/i)
  })

  describe('for a single hand on the screen', () => {
    /** How it is done with a stick, with arrows, and by tapping a place. Two hands wave in the list of all actions. */
    const all = (id: ActionId = 'wave') =>
      (['stick', 'arrows', 'tap'] as const).map(alone => ways(id, { ...on('touch'), alone }, having()).join())

    it.each<[string, Thumb | undefined, string[]]>([
      ['is the same as for two, where nothing else is said', undefined, ['Actions', 'Actions', 'Actions']],
      ['is one text for all three ways to get about', 'Wave', ['Wave', 'Wave', 'Wave']],
      ['is another one for each of them', { stick: 'Up', arrows: 'Upper', tap: 'Tap' }, ['Up', 'Upper', 'Tap']],
      [
        'is that for arrows, where taps have none of their own',
        { stick: 'Up', arrows: 'Upper' },
        ['Up', 'Upper', 'Upper'],
      ],
      ['names no way where there is none', '', ['', '', '']],
      ['names no way only for whom there is none', { stick: '', arrows: 'Upper', tap: '' }, ['', 'Upper', '']],
    ])('%s', (_, thumb, says) => {
      const { wave } = actions
      onTestFinished(() => void delete wave.thumb)
      if (thumb !== undefined) wave.thumb = thumb
      expect(all()).toEqual(says)
      expect(ways('wave', on('touch'), having())).toEqual(['Actions'])
    })

    it('says how to walk, and changes nothing about keys', () => {
      expect(all('forward')).toEqual(['Stick up', 'Upper arrow', 'Tap the ground'])
      expect(ways('forward', { ...on('keys'), alone: 'arrows' }, having())).toEqual(['W'])
    })
  })

  it('says that the left stick goes through a list, as well as the cross', () => {
    for (const id of ['up', 'down', 'toLeft', 'toRight'] as const)
      expect(ways(id, on('pad'), having()), id).toContain('Left stick')
  })

  it('says that Esc opens the menu, whatever else the player has chosen for it', () => {
    expect(ways('menu', on('keys'), having({ keys: { menu: ['KeyO'] } }))).toContain('Esc')
    expect(ways('menu', on('keys'), having({ keys: { menu: [] } }))).toContain('Esc')
  })
})

describe('a hint beside a button', () => {
  const hint = (id: ActionId, device: Using['device'], brand: Brand = 'other', chosen: Partial<Chosen> = {}) =>
    shortWay(id, { device, brand }, having(chosen))

  it('names one key or button only, for whatever somebody uses at the moment', () => {
    expect(hint('interact', 'keys')).toBe('E')
    expect(hint('interact', 'pad', 'playstation')).toBe('Square')
    expect(hint('sprint', 'keys')).toBe('Shift')
    // A letter is shorter than a click.
    expect(hint('fire', 'keys')).toBe('F')
  })

  it('names the wheel or the stick if there is no key or button', () => {
    expect(hint('nearer', 'keys')).toBe('Wheel up')
    expect(hint('forward', 'pad')).toBe('Left stick')
  })

  it('goes by what the player has chosen', () => {
    expect(hint('interact', 'keys', 'other', { keys: { interact: ['KeyJ', 'KeyE'] } })).toBe('J')
    expect(hint('interact', 'pad', 'xbox', { pad: { interact: [5] } })).toBe('RB')
    // The stick does it, too, but a button is shorter to say.
    expect(hint('slow', 'pad', 'xbox', { pad: { slow: [0] } })).toBe('A')
  })

  it('is empty for fingers, and where there is no key or button', () => {
    expect(actionIds.filter(id => hint(id, 'touch') !== '')).toEqual([])
    expect([hint('chat', 'pad'), hint('chat', 'keys', 'other', { keys: { chat: [] } })]).toEqual(['', ''])
  })
})

describe('hints for one hand on a controller', () => {
  const xbox: Using = { device: 'pad', brand: 'xbox' }
  const everything = () => true
  const held = (half: 'left' | 'right') =>
    new Bindings(
      () => ({ keys: {}, pad: {} }),
      () => true,
      () => half,
    )

  it('name the buttons that this hand reaches', () => {
    const hints = (half: 'left' | 'right') =>
      (['interact', 'jump', 'more', 'menu'] as const).map(id => shortWay(id, xbox, held(half), everything))
    expect(hints('right')).toEqual(['X', 'A', 'Y', 'Menu'])
    expect(hints('left')).toEqual(['D-pad Left', 'D-pad Down', 'D-pad Up', 'View'])
  })

  it('name the button for all actions also where two hands have to go through another list', () => {
    expect(ways('more', xbox, held('right'), everything)).toEqual(['Y'])
    expect(ways('more', xbox, held('left'), everything)).toEqual(['D-pad Up'])
  })

  it('name that list for what this hand has no button for', () => {
    for (const half of ['right', 'left'] as const) {
      expect(shortWay('horn', xbox, held(half), everything)).toBe('')
      expect(ways('horn', xbox, held(half), everything)).toEqual(['Actions'])
    }
  })

  it('name it also for what only a passenger has a button for: at the wheel that one makes the car faster', () => {
    const wheel = (half: 'left' | 'right') =>
      (['seat', 'boost', 'exit'] as const).map(id => ways(id, xbox, held(half), everything).join())
    expect(wheel('right')).toEqual(['Actions', 'B', 'X'])
    expect(wheel('left')).toEqual(['Actions', 'D-pad Right', 'D-pad Left'])
    expect(shortWay('seat', xbox, held('right'), everything, ['passenger'])).toBe('B')
  })

  describe('about the only stick, which does what the one on the screen does', () => {
    const one: Using = { ...xbox, alone: 'stick' }

    it.each<[ActionId, string[], string[]]>([
      ['forward', ['Stick up'], ['Stick up']],
      ['turnLeft', ['Stick to the side'], ['Stick to the side']],
      ['slow', ['Push the stick a little'], ['Push the stick a little']],
      ['sprint', ['Push the stick to its rim'], ['Push the stick to its rim']],
      ['steerRight', ['Stick to the side'], ['Stick to the side']],
      ['gas', ['Stick up'], ['Stick up']],
      ['brake', ['Stick down', 'RB'], ['Stick down', 'LB']],
      ['up', ['Stick'], ['Stick', 'D-pad Up']],
      // Nobody steps aside with it. It looks up only after another button, which has a line of its own.
      ['left', [], []],
      ['lookUp', [], []],
      ['look', ['RB'], ['LB']],
      // One half has no button for it, and the list of all actions does not lead through lists.
      ['previousTab', ['X'], []],
    ])('%s', (id, right, left) => {
      expect([ways(id, one, held('right'), everything), ways(id, one, held('left'), everything)]).toEqual([right, left])
    })

    it('never call it the left or the right one, whichever hand has it', () => {
      for (const half of ['right', 'left'] as const) {
        const all = actionIds.map(id => [
          ...ways(id, one, held(half), everything),
          shortWay(id, one, held(half), everything),
        ])
        expect(all.flat().filter(text => /(left|right) stick/i.test(text))).toEqual([])
      }
    })

    it('fit beside a button', () => {
      const hints = (['forward', 'lookUp', 'gas', 'brake', 'sprint'] as const).map(id =>
        shortWay(id, one, held('right'), everything),
      )
      expect(hints).toEqual(['Stick', 'Stick', '', 'RB', ''])
    })
  })
})
