// @vitest-environment happy-dom
import { resolveObjectURL } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { $ } from '../../../web/src/app/dom.ts'
import { Home, hello } from '../../../web/src/app/home.ts'
import { hint } from '../../../web/src/app/hud.ts'
import { REST, tooEarly } from '../../../web/src/app/pages.ts'
import { remember, savedRealm, savedRealms, saveRealm, settle, store } from '../../../web/src/app/store.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import { person } from '../../../web/src/game/avatars.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import { defaultNetwork, linkTo } from '../../../web/src/net/p2p.ts'
import { biomes, newRealm } from '../../../web/src/shared/new-realm.ts'
import { core } from '../../helpers/core.ts'
import { browserHas, pad } from '../input/setup.ts'
import { controlsOfPage, openPage, siteFiles, walking } from './setup.ts'

// Models never load here, so say that yours has arrived.
vi.mock(import('../../../web/src/game/avatars.ts'), async original => ({ ...(await original()), person: vi.fn() }))

const GARDEN = 'wss://far.example/ws/garden'

/** Where the page has sent you. */
let went: string[]
let travel: Pick<Travel, 'session' | 'enter' | 'hasServer' | 'hasGuests' | 'network'>
let controls: Controls

const start = (name = 'Ann') => new Home(travel as Travel, controls, name)

beforeEach(() => {
  openPage()
  settle()
  went = []
  const enter = async (address: string) => void went.push(address)
  travel = { enter, hasServer: false, hasGuests: false, network: defaultNetwork }
  controls = controlsOfPage()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

/** As if you were in this realm, with the start page closed. */
function walkIn(name: string) {
  travel.session = { realm: { name }, closed: '' } as Travel['session']
  $('home').hidden = true
  $('hud').hidden = false
}
const field = (id: string) => $<HTMLInputElement>(id)
/** Sends a form. By itself, a browser would then load the page again. */
const submit = (id: string) => {
  const sent = new Event('submit', { cancelable: true })
  $(id).dispatchEvent(sent)
  expect(sent.defaultPrevented).toBe(true)
}
const names = (list: string) => [...$(list).querySelectorAll('.realm b')].map(b => b.textContent)
const press = (text: string) => {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent?.includes(text))
  if (!button) throw new Error(`No button says ${text}`)
  button.click()
}

describe('the realms to choose from', () => {
  const listed = [
    { address: 'realm:meadow', name: 'Meadow', description: 'Rolling hills', biome: 'meadow' },
    { address: 'realm:neon', name: 'Neon', description: 'Always night', biome: 'neon' },
  ]

  test("are this site's, then the last five you visited elsewhere, then your own", () => {
    for (let i = 1; i <= 6; i++) remember({ address: `wss://far.example/ws/${i}`, name: `Far ${i}` })
    remember({ address: 'realm:neon', name: 'Neon' })
    saveRealm('diary-1a2b', '{"name":"Diary"}')
    const home = start()
    home.listed = listed
    home.open()
    expect(names('realms')).toEqual(['Meadow', 'Neon', 'Far 6', 'Far 5', 'Far 4', 'Far 3', 'Far 2'])
    expect(names('mine')).toEqual(['Diary'])
    // Each kind of land has its own colour, and one we do not know is grey.
    const dots = [...$('realms').querySelectorAll<HTMLElement>('.realm')].map(b => b.style.getPropertyValue('--c'))
    expect(new Set(dots.slice(0, 3)).size).toBe(3)
    expect(dots[2]).toBe('#888')
  })

  test('take you there', () => {
    remember({ address: GARDEN, name: 'Garden' })
    saveRealm('diary-1a2b', '{"name":"Diary"}')
    const home = start()
    home.listed = listed
    home.open()
    for (const name of ['Rolling hills', 'Garden', 'Diary']) press(name)
    expect(went).toEqual(['realm:meadow', GARDEN, 'mine:diary-1a2b'])
  })

  test.each([
    ['are the same for everybody on a central server', true],
    ['are copies of your own where there is none, and the page says so', false],
  ])('%s', (_, hasServer) => {
    travel.hasServer = hasServer
    const home = start()
    home.listed = listed
    home.open()
    expect($('copies').hidden).toBe(hasServer)
  })

  test('are not called copies when only places you visited are left of them, for those are elsewhere', () => {
    remember({ address: GARDEN, name: 'Garden' })
    start().open()
    expect(names('realms')).toEqual(['Garden'])
    expect($('copies').hidden).toBe(true)
  })

  test('have names by strangers, which are shown as they are and never run', () => {
    const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>'
    const home = start()
    home.listed = [{ address: 'realm:evil', name: evil, description: evil, biome: evil }]
    remember({ address: GARDEN, name: evil })
    saveRealm('evil', JSON.stringify({ name: evil, terrain: { biome: evil } }))
    walkIn(evil)
    home.open(evil)
    expect(document.querySelectorAll('#home img, #home script')).toHaveLength(0)
    expect(names('realms')).toEqual([evil, evil])
    expect(names('mine')).toEqual([evil])
    expect($('realms').querySelector('span')?.textContent).toBe(evil)
    expect($('error').textContent).toBe(evil)
    expect($('resume').textContent).toBe(`Back to ${evil}`)
  })

  test('can be saved as a file when they are yours', async () => {
    vi.useFakeTimers()
    saveRealm('diary-1a2b', '{"name":"Diary"}')
    const files: string[][] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push([this.download, this.href])
    })
    start().open()
    press('Save file')
    const [[name, link]] = files
    expect(name).toBe('diary-1a2b.json')
    // A browser may take a moment before it reads the file.
    vi.advanceTimersByTime(1000)
    expect(await resolveObjectURL(link)?.text()).toBe('{"name":"Diary"}')
    // But it is not kept for ever.
    vi.advanceTimersByTime(60_000)
    expect(resolveObjectURL(link)).toBeUndefined()
  })
})

describe('making a realm', () => {
  const make = (name: string, biome: string) => {
    field('new-name').value = name
    field('new-biome').value = biome
    submit('create')
  }

  test.each(biomes)('%s: the core has nothing to correct in the new file', biome => {
    start()
    make("Ann's Place", biome)
    const [{ slug }] = savedRealms()
    expect(slug).toMatch(/^ann-s-place-[0-9a-f]{4}$/)
    expect(went).toEqual([`mine:${slug}`])
    const json = savedRealm(slug)
    expect(core.clean_realm(json)).toBe(json)
    // Saved as a file, it can be edited like the others: every object has a line.
    const { objects } = JSON.parse(json)
    expect(json.split('\n').filter(line => line.startsWith('    {"id"'))).toHaveLength(objects.length)
    const { terrain } = JSON.parse(json)
    expect(JSON.parse(json)).toMatchObject(newRealm({ name: "Ann's Place", author: 'Ann', biome, seed: terrain.seed }))
  })

  test('offers every kind of land there is', () => {
    const offered = [...$<HTMLSelectElement>('new-biome').options].map(o => o.value)
    expect(offered.sort()).toEqual([...biomes].sort())
  })

  test('does not replace an older one with the same name', () => {
    start()
    make('Diary', 'meadow')
    make('Diary', 'snow')
    expect(savedRealms().map(r => r.name)).toEqual(['Diary', 'Diary'])
    expect(new Set(went).size).toBe(2)
  })

  test.each([
    ['', 'My realm', /^mine:my-realm-/],
    ['!!!', '!!!', /^mine:realm-/],
    ['x'.repeat(40), 'x'.repeat(40), /^mine:x{30}-/],
  ])('works with any name: "%s"', (typed, name, address) => {
    start()
    make(typed, 'meadow')
    expect(savedRealms()[0].name).toBe(name)
    expect(went[0]).toMatch(address)
  })
})

describe('visiting a friend', () => {
  test('takes a whole invite link', () => {
    start()
    field('address').value = `https://ann.github.io/PeerRealms/#${GARDEN}`
    submit('join')
    expect(went).toEqual([GARDEN])
  })

  describe('whose host waits at other relays than those of this page', () => {
    const there = `p2p:garden~${'a'.repeat(22)}`
    const relays = ['wss://one.example', 'wss://two.example']

    test.each([
      ['because the link names some', [], relays],
      ['because only the address of this page names some', relays, []],
    ])('starts the page again, %s', (_, here, theirs) => {
      history.replaceState(null, '', linkTo(`${location.origin}/?webgl&name=Cat`, '', here))
      onTestFinished(() => history.replaceState(null, '', '/'))
      travel.network = { ...defaultNetwork, relays: here }
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
      const home = start('')
      field('name').value = 'Bea'
      field('address').value = linkTo('https://ann.github.io/PeerRealms/', there, theirs)
      submit('join')
      remember({ address: there, name: 'Garden', relays: theirs })
      home.open()
      press('Garden')
      // It draws as before, but "Cat" would take the place of the name just typed.
      const again = linkTo(`${location.origin}/?webgl=`, there, theirs)
      expect(assign.mock.calls).toEqual([[again], [again]])
      expect(store.get('name'), 'they should not have to type it again').toBe('Bea')
      expect(went).toEqual([])
    })

    test('opens in a tab of its own while friends are in a realm of this one, which closes with the page', () => {
      travel = { ...travel, hasGuests: true }
      const tab = vi.spyOn(window, 'open').mockReturnValueOnce(window)
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
      start()
      field('address').value = linkTo('https://ann.github.io/PeerRealms/', there, relays)
      submit('join')
      const link = linkTo(`${location.origin}/`, there, relays)
      expect(tab.mock.calls).toEqual([[link]])
      expect(assign).not.toHaveBeenCalled()
      // This browser lets no page open another one.
      tab.mockReturnValueOnce(null)
      submit('join')
      expect(assign.mock.calls).toEqual([[link]])
    })

    test('stays for a link that names those in the settings of this page', () => {
      travel.network = { ...defaultNetwork, relays }
      start()
      field('address').value = linkTo('https://ann.github.io/PeerRealms/', there, relays)
      submit('join')
      expect(went).toEqual([there])
    })

    test.each([
      ['a link that names the same relays', () => linkTo('https://ann.github.io/', there, relays)],
      ['an address alone, which says nothing about relays', () => there],
    ])('stays for %s', (_, typed) => {
      history.replaceState(null, '', linkTo(`${location.origin}/`, '', relays))
      onTestFinished(() => history.replaceState(null, '', '/'))
      start()
      field('address').value = typed()
      submit('join')
      expect(went).toEqual([there])
    })
  })

  test.each(['hello', '100%', 'https://example.org'])('says so when it is not an address: %s', typed => {
    start().open()
    const complain = vi.spyOn(field('address'), 'reportValidity')
    field('address').value = typed
    submit('join')
    expect(went).toEqual([])
    // Right at the field: the start page is longer than most screens.
    expect(field('address').validationMessage).toBe('That is not a realm link or address')
    expect(complain).toHaveBeenCalled()
    field('address').value = GARDEN
    field('address').dispatchEvent(new Event('input'))
    expect(field('address').validationMessage).toBe('')
    submit('join')
    expect(went).toEqual([GARDEN])
  })
})

describe('the big button', () => {
  const button = () => ($('resume').hidden ? '' : $('resume').textContent)

  test('is not there when there is nowhere to go', () => {
    start().open()
    expect(button()).toBe('')
  })

  test('takes you back to the realm you are in', () => {
    const home = start()
    walkIn('Garden')
    controls.situation = () => ({ ...walking, menu: home.isOpen })
    controls.refresh()
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
    expect(controls.intents.holds('forward')).toBe(true)
    home.open()
    expect($('hud').hidden).toBe(true)
    // You do not walk on while you read.
    expect(controls.enabled).toBe(false)
    expect(controls.intents.holds('forward')).toBe(false)
    expect(button()).toBe('Back to Garden')
    $('resume').click()
    expect($('home').hidden).toBe(true)
    expect($('hud').hidden).toBe(false)
    expect(controls.enabled).toBe(true)
    expect(went).toEqual([])
  })

  test('connects again when the connection has ended while you were in the menu', () => {
    const home = start()
    walkIn('Garden')
    home.open()
    travel.session!.address = GARDEN
    travel.session!.closed = 'The server closed the connection'
    expect(button()).toBe('Back to Garden')
    $('resume').click()
    expect(went).toEqual([GARDEN])
    // Until you are in, this is where you are.
    expect($('home').hidden).toBe(false)
  })

  test('has the focus when the menu opens, but never takes it from what you are typing', () => {
    const home = start()
    walkIn('Garden')
    home.open()
    expect(document.activeElement).toBe($('resume'))
    field('name').focus()
    home.failed('That realm is not online')
    expect(document.activeElement).toBe(field('name'))
  })

  test('takes you to the realm you were invited to, and lets you try again', () => {
    const home = start()
    home.invited = GARDEN
    home.open()
    expect(button()).toBe('Join this realm')
    $('resume').click()
    home.failed('That realm is not online')
    expect($('error').textContent).toBe('That realm is not online')
    expect(button()).toBe('Join this realm')
    $('resume').click()
    expect(went).toEqual([GARDEN, GARDEN])
  })

  test('comes after the question how you play for a new visitor, and before it for whoever only had a look at the menu', () => {
    const home = start()
    const order = () => [...$('home').querySelectorAll('#hand, #error, #resume, #b-controls')].map(e => e.id)
    home.invited = GARDEN
    home.open()
    expect(order()).toEqual(['hand', 'error', 'resume', 'b-controls'])
    home.close()
    walkIn('Garden')
    home.open()
    expect(order()).toEqual(['error', 'resume', 'hand', 'b-controls'])
    // Another invitation is a new decision.
    home.close()
    home.invited = GARDEN
    home.open()
    expect(order()).toEqual(['hand', 'error', 'resume', 'b-controls'])
  })

  test('forgets the invitation once you are in some realm', () => {
    const home = start()
    home.invited = GARDEN
    home.open()
    home.close()
    walkIn('Meadow')
    home.open()
    expect(button()).toBe('Back to Meadow')
    $('resume').click()
    expect(went).toEqual([])
  })
})

describe('when a realm does not let you in', () => {
  test('you read it on the start page, if that is where you are', () => {
    const home = start()
    walkIn('Garden')
    home.open()
    home.failed('That realm is not online')
    expect($('error').hidden).toBe(false)
    expect($('error').textContent).toBe('That realm is not online')
    home.open()
    expect($('error').hidden).toBe(true)
  })

  test('the page moves to where it says so: it is longer than most screens', () => {
    const home = start()
    const show = vi.spyOn($('error'), 'scrollIntoView')
    home.open()
    expect(show).not.toHaveBeenCalled()
    home.failed('That realm is not online')
    expect(show).toHaveBeenCalled()
  })

  test('nothing is said when you gave up waiting yourself', () => {
    const home = start()
    walkIn('Garden')
    hint('Mind the roses')
    home.failed('')
    expect($('home').hidden).toBe(true)
    expect($('hint').textContent).toBe('Mind the roses')
    home.open()
    home.failed('')
    expect($('error').hidden).toBe(true)
  })

  test('you are taken to the start page when there is no realm to stand in any more', () => {
    const home = start()
    walkIn('Garden')
    travel.session!.closed = 'The server closed the connection'
    home.failed('The server closed the connection')
    expect($('home').hidden).toBe(false)
    expect($('error').textContent).toBe('The server closed the connection')
  })

  test('you walk on where you are, with a hint', () => {
    const home = start()
    walkIn('Garden')
    home.failed('That realm is not online')
    expect($('home').hidden).toBe(true)
    expect($('hint').textContent).toBe('That realm is not online')
  })
})

describe('you', () => {
  test('are who the page says', () => {
    start('Ann')
    field('color').value = '#ff0000'
    expect(hello()).toMatchObject({ name: 'Ann', color: '#ff0000' })
    field('name').value = 'Bob '
    expect(hello().name).toBe('Bob')
    expect(store.get('name')).toBe('Bob')
  })

  test('are who you were last time', async () => {
    const people = ['Rosa', 'Theo'].map(id => ({ id, name: id, moves: 'women' }))
    vi.stubGlobal('fetch', siteFiles({ 'people/people.json': people }))
    vi.spyOn(Math, 'random').mockReturnValue(0)
    store.set('color', '#123456')
    store.set('look', 'Theo')
    await start('Ann').characters('low')
    expect(hello()).toMatchObject({ name: 'Ann', color: '#123456', look: 'Theo' })
    // Loaded before you enter, so that nobody sees you without a body.
    expect(person).toHaveBeenLastCalledWith('Theo')
  })

  test('look like the character you pick', async () => {
    vi.stubGlobal('fetch', siteFiles())
    await start().characters('low')
    const looks = [...$('looks').querySelectorAll('input')]
    const picked = () => looks.filter(look => look.checked)
    expect(picked()).toHaveLength(1)
    const other = looks.find(look => look !== picked()[0])!
    other.click()
    expect(picked()).toEqual([other])
    const face = other.parentElement!.querySelector('img')!
    expect(face.getAttribute('src')).toBe(`people/${hello().look}.webp`)
    // All that a screen reader has to go by.
    expect(face.alt).not.toBe('')
    expect(person).toHaveBeenLastCalledWith(hello().look)
  })

  test.each([
    [0, 'Rosa'],
    [0.99, 'Theo'],
  ])('get any other character when yours is no longer offered: chance %d gives %s', async (chance, look) => {
    const people = ['Rosa', 'Theo'].map(id => ({ id, name: id, moves: 'women' }))
    vi.stubGlobal('fetch', siteFiles({ 'people/people.json': people }))
    vi.spyOn(Math, 'random').mockReturnValue(chance)
    store.set('look', 'Somebody_Old')
    await start().characters('low')
    expect(hello().look).toBe(look)
  })
})

describe('how you play', () => {
  const TWO = 'How do you play? [Two hands] One hand, Controller'
  const ONE = 'How do you play? Two hands, [One hand] Controller'
  const PAD = 'How do you play? Two hands, One hand, [Controller]'
  const HELP =
    'New to this phone? Press the Xbox button on the controller, then hold its small Pair button for 3 seconds. ' +
    'On the phone open Settings, then Bluetooth, and choose the controller.'
  const STRANGE = 'USB Gamepad (Vendor: 0079 Product: 0006)'
  let home: Home
  const parts = () => [...$('hand').querySelectorAll<HTMLElement>('fieldset, p, button')]
  /** What you see of the question and of what belongs to the answer. What is chosen is in brackets. */
  const seen = () =>
    parts()
      .filter(e => !e.hidden)
      .map(e => {
        const choices = [...e.querySelectorAll('label')].map(({ textContent }, i) =>
          e.querySelectorAll('input')[i].checked ? `[${textContent}]` : `${textContent},`,
        )
        const name = e.querySelector('legend')?.textContent
        return name ? [name, ...choices].join(' ').replace(/,$/, '') : e.textContent
      })
  /** Presses a choice that you see, as a finger or a key does it. */
  const choose = (text: string) => {
    const label = [...$('hand').querySelectorAll('label')].find(e => e.textContent === text && !e.closest('[hidden]'))
    const input = label!.querySelector('input')!
    input.focus()
    input.click()
    return input
  }
  /** So many presses on a controller. Browsers show it only from the first one on, so the second one is what we hear. */
  function pressOn(more: Partial<Gamepad> = {}, times = 2) {
    for (const pressed of Array(times)
      .fill([[0], []])
      .flat()) {
      browserHas({ getGamepads: () => [{ ...pad(0, 0, ...pressed), ...more }] })
      controls.frame(0.016)
    }
  }

  beforeEach(() => {
    // Without a touch screen the page does not ask.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.endsWith('pointer: coarse)') }))
    home = start()
    // As web/src/app/play.ts does it.
    controls.onChange = () => home.refresh()
  })
  afterEach(() => void Reflect.deleteProperty(navigator, 'getGamepads'))

  test('comes after who you are, and before the button that goes there', () => {
    const order = [...$('home').querySelectorAll('#looks, #hand, #error, #resume, #b-controls')].map(e => e.id)
    expect(order).toEqual(['looks', 'hand', 'error', 'resume', 'b-controls'])
  })

  test('with two hands has the buttons for the other hand with one press, and always shows for which one they are', () => {
    const right = [TWO, 'Which hand? [Right-handed] Left-handed']
    const left = [TWO, 'Which hand? Right-handed, [Left-handed]']
    expect(seen()).toEqual(right)
    choose('Left-handed')
    expect([seen(), controls.preferences.now.side]).toEqual([left, { upright: 'right', sideways: 'right' }])
    // The window with all settings does the same.
    controls.preferences.swap('upright')
    expect(seen()).toEqual(right)
    controls.preferences.change({ side: { upright: 'left', sideways: 'right' } })
    const before = seen()
    vi.spyOn(controls, 'held', 'get').mockReturnValue(controls.held === 'upright' ? 'sideways' : 'upright')
    home.refresh()
    expect([before, seen()].toSorted()).toEqual([right, left].toSorted())
  })

  test('with one hand it is the one that had the buttons, until you say which one, and how you move', () => {
    // The last one says what the chosen way does.
    const one = (hand: string, moves: string, does: string) => [
      ...[ONE, `Which hand? ${hand}`, `How do you move? ${moves}`],
      expect.stringContaining(does),
    ]
    const { preferences } = controls
    choose('One hand')
    expect(seen()).toEqual(one('Left hand, [Right hand]', '[Stick] Arrows, Tap a place', 'Up walks, to the side turns'))
    choose('Left hand')
    choose('Arrows')
    expect(seen()).toEqual(one('[Left hand] Right hand', 'Stick, [Arrows] Tap a place', 'Up goes, again goes faster'))
    expect([preferences.only, preferences.now.one.moves]).toEqual(['left', 'arrows'])
    choose('Tap a place')
    expect(preferences.now.one.moves).toBe('tap')
    choose('Two hands')
    expect([seen(), preferences.only]).toEqual([[TWO, 'Which hand? [Right-handed] Left-handed'], undefined])
    // Whoever comes back to one hand finds everything as it was.
    choose('One hand')
    expect(seen()).toEqual(
      one('[Left hand] Right hand', 'Stick, Arrows, [Tap a place]', 'Tap the ground, and you go there. In a city'),
    )
  })

  test('with a controller it says how to connect one, and stores nothing', () => {
    const { now } = controls.preferences
    choose('Controller')
    expect(seen()).toEqual([PAD, 'Turn the controller on, then press any of its buttons twice.', HELP])
    // The phone is turned, or something else has changed.
    home.refresh()
    expect(seen()[0]).toBe(PAD)
    expect(controls.preferences.now).toBe(now)
    choose('One hand')
    expect(seen()[0]).toBe(ONE)
  })

  test('goes over to the controller as soon as one is heard, and asks which hands hold it', () => {
    const connected = (half: string) => [PAD, 'Connected: Xbox controller.', `Which hand? ${half}`]
    pressOn({}, 1)
    expect(seen()[0]).toBe(TWO)
    pressOn()
    expect(seen()).toEqual(connected('[Both hands] Left hand, Right hand'))
    choose('Left hand')
    expect(seen()).toEqual(connected('Both hands, [Left hand] Right hand'))
    expect([controls.preferences.half, controls.preferences.now.half]).toEqual(['left', 'left'])
    // It was unplugged.
    browserHas({ getGamepads: () => [] })
    controls.frame(0.016)
    expect(seen()).toEqual([PAD, 'Turn the controller on, then press any of its buttons twice.', HELP])
  })

  test('stays with the hands that you choose while a controller is there, until you take it up again', () => {
    pressOn()
    choose('Two hands')
    expect(seen()[0]).toBe(TWO)
    pressOn()
    home.refresh()
    expect(seen()[0]).toBe(TWO)
    controls.using = { ...controls.using, device: 'touch' }
    home.refresh()
    expect(seen()[0]).toBe(TWO)
    pressOn()
    expect(seen()[0]).toBe(PAD)
  })

  test('is about hands again in the menu as soon as the controller was put away, and about that as long as it is used', () => {
    pressOn()
    walkIn('Garden')
    expect(seen()[0]).toBe(PAD)
    home.open()
    expect(seen()[0]).toBe(PAD)
    home.close()
    controls.using = { ...controls.using, device: 'touch' }
    home.refresh()
    home.open()
    expect(seen()).toEqual([TWO, 'Which hand? [Right-handed] Left-handed'])
    // A realm that has not let them in is no reason to ask anew.
    choose('Controller')
    home.failed('That realm is not online')
    expect(seen()[0]).toBe(PAD)
  })

  test('leads to where a controller is set up that the browser does not know', () => {
    const setUp = vi.fn()
    home.onSetUp = setUp
    pressOn({ id: STRANGE, mapping: '' as GamepadMappingType })
    expect(seen()).toEqual([
      PAD,
      'Connected: controller. Your browser does not know its buttons and sticks, so set it up first.',
      'Set up this controller',
    ])
    press('Set up this controller')
    expect(setUp).toHaveBeenCalledOnce()
    const axes = [0, 1, 2, 3].map((axis): [number, 1] => [axis, 1])
    controls.preferences.change({ pads: { [STRANGE]: { axes, buttons: [0] } } })
    expect(seen()).toEqual([PAD, 'Connected: controller.', 'Which hand? [Both hands] Left hand, Right hand'])
  })

  test('takes nothing away under a finger or the focus, whatever the answer is', () => {
    const before = parts().flatMap(e => [e, ...e.querySelectorAll('*')])
    for (const answer of ['One hand', 'Left hand', 'Controller', 'Two hands', 'Left-handed', 'One hand']) {
      const pressed = choose(answer)
      expect([document.activeElement === pressed, pressed.checked], answer).toEqual([true, true])
    }
    pressOn()
    expect(parts().flatMap(e => [e, ...e.querySelectorAll('*')])).toEqual(before)
  })
})

describe('for one thumb', () => {
  const more = () => $('home').nextElementSibling as HTMLButtonElement
  const tap = (e: Element) => {
    for (const type of ['pointerdown', 'pointerup', 'click'])
      e.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, detail: 1 }))
  }
  let home: Home
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.endsWith('pointer: coarse)') }))
    document.body.classList.add('one-hand')
    home = start()
    walkIn('Garden')
  })
  afterEach(() => document.body.classList.remove('one-hand'))

  test('the menu does nothing for a second tap by accident, and the game nothing for one on its big button', () => {
    home.open()
    vi.advanceTimersByTime(REST - 1)
    tap($('resume'))
    tap(more())
    expect([home.isOpen, $('home').scrollTop]).toEqual([true, 0])
    vi.advanceTimersByTime(1)
    tap($('resume'))
    expect([home.isOpen, tooEarly()]).toEqual([false, true])
    vi.advanceTimersByTime(REST)
    expect(tooEarly()).toBe(false)
  })

  test('the page is not new again because a realm has not let them in', () => {
    home.open()
    vi.advanceTimersByTime(REST)
    home.failed('That realm is not online')
    tap($('resume'))
    expect(home.isOpen).toBe(false)
  })

  test('it goes on by pages, and what its edge cuts is still to be seen', () => {
    home.open()
    expect([more().textContent, more().hidden]).toEqual(['More', true])
    for (const [name, value] of Object.entries({ clientHeight: 600, scrollHeight: 2000 }))
      Object.defineProperty($('home'), name, { value })
    $('home').dispatchEvent(new Event('scroll'))
    expect([more().hidden, document.querySelectorAll('.cut')]).toEqual([false, expect.objectContaining({ length: 0 })])
    vi.advanceTimersByTime(REST)
    tap(more())
    expect($('home').scrollTop).toBeGreaterThan(400)
  })
})

describe('settings', () => {
  test('sound is on until you switch it off, and stays as you left it', () => {
    const nextVisit = () => {
      openPage()
      start()
      return field('sound').checked
    }
    expect(nextVisit()).toBe(true)
    field('sound').click()
    expect(nextVisit()).toBe(false)
    field('sound').click()
    expect(nextVisit()).toBe(true)
  })

  test('graphics follow your choice, or what this device was found to hold', () => {
    vi.useFakeTimers()
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    const choose = (level: string) => {
      field('graphics').value = level
      field('graphics').dispatchEvent(new Event('change'))
    }
    store.set('quality-auto', 'low')
    start()
    // A gamepad goes through all of them, and the page must not start again on the way.
    for (const level of ['low', 'medium', 'high']) {
      choose(level)
      vi.advanceTimersByTime(300)
    }
    expect(reload).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(reload).toHaveBeenCalledOnce()
    expect(store.get('quality')).toBe('high')
    expect(store.get('quality-auto')).toBe('')
    openPage()
    start()
    expect(field('graphics').value).toBe('high')
    choose('')
    vi.advanceTimersByTime(1000)
    expect(store.keys()).not.toContain('quality')
    expect(reload).toHaveBeenCalledTimes(2)
  })
})
