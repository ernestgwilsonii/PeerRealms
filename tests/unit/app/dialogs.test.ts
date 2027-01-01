// @vitest-environment happy-dom
import QRCode from 'qrcode'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ask, howMany, invite, sure } from '../../../web/src/app/dialogs.ts'
import { $, el } from '../../../web/src/app/dom.ts'
import { guard, REST, tooEarly } from '../../../web/src/app/pages.ts'
import type { Travel } from '../../../web/src/app/travel.ts'
import type { Controls } from '../../../web/src/input/controls.ts'
import { defaultNetwork } from '../../../web/src/net/p2p.ts'
import { core } from '../../helpers/core.ts'
import { soon } from '../../helpers/soon.ts'
import { ground, key } from '../input/setup.ts'
import { controlsOfPage, moveTo, openPage, walking } from './setup.ts'

const relay = vi.hoisted(() => ({ answers: true }))
vi.mock(import('../../../web/src/net/p2p.ts'), async original => ({
  ...(await original()),
  findsRelay: async () => relay.answers,
}))
const phone = vi.hoisted(() => ({ held: false }))
vi.mock(import('../../../web/src/game/quality.ts'), async original => ({
  ...(await original()),
  get isTouch() {
    return phone.held
  },
}))

const GARDEN = 'wss://far.example/ws/garden'
const DIARY = 'p2p:diary-1a2b~AbCdEfGhIjKlMnOpQrStUv'

let controls: Controls
beforeEach(() => {
  openPage()
  $('home').hidden = true
  controls = controlsOfPage()
  // As in play.ts.
  controls.situation = () => ({ ...walking, menu: dialog().open || !$('home').hidden })
  controls.refresh()
  relay.answers = true
  phone.held = false
})
afterEach(async () => {
  vi.restoreAllMocks()
  await moveTo('http://localhost:3000/')
})

const dialog = () => $<HTMLDialogElement>('dialog')
const paragraphs = () => [...dialog().querySelectorAll('p')].map(p => p.textContent)
const codes = () => [...dialog().querySelectorAll('code')].map(c => c.textContent)
/** People take a moment before they press a button. */
async function press(text: string) {
  await new Promise(r => setTimeout(r))
  ;[...dialog().querySelectorAll('button')].find(b => b.textContent === text)!.click()
}

describe('the invitation', () => {
  const network = { ...defaultNetwork, page: 'https://everybody.example/play/' }
  const server = { session: { address: GARDEN, realm: { name: '<b>Garden</b>' } }, network } as Travel
  /** In a realm that runs in this tab. */
  const own = (open: () => Promise<string>, network = defaultNetwork) =>
    ({
      session: { address: 'mine:diary-1a2b', realm: { name: 'Diary' } },
      hosted: { open },
      network,
    }) as unknown as Travel
  const opened = () => soon(() => expect(dialog().open).toBe(true))

  test('is a link to the realm you are in, also as a picture to scan', async () => {
    await moveTo('https://peerrealms.example/play/?quality=low#old')
    void invite(server, controls)
    await opened()
    expect(dialog().querySelector('h2')?.textContent).toBe('Invite people to <b>Garden</b>')
    expect(codes()).toEqual([`https://peerrealms.example/play/#${GARDEN}`])
    expect(dialog().querySelector('img')?.src).toMatch(/^data:image\/png;base64,/)
    expect(paragraphs()).toEqual(['Scan with a phone camera, or send the link.'])
  })

  test.each(['http://localhost:15160/', 'http://127.0.0.1:15150/', 'http://[::1]:15150/'])(
    'says that %s only works on this computer, and what to do about it',
    async page => {
      await moveTo(page)
      void invite(server, controls)
      await opened()
      expect(paragraphs()).toEqual([
        'This page runs on your own computer, and a link to it only works here. Start it with "npm start -- --lan" for phones on your Wi-Fi, or with "npm run realms -- share" for everybody.',
      ])
      // A phone would look for that page on itself.
      expect(dialog().querySelector('img')).toBeNull()
    },
  )

  test('to a realm in this tab is an address when the page runs on this computer: friends have a page of their own', async () => {
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    void invite(
      own(async () => DIARY),
      controls,
    )
    await opened()
    expect(paragraphs()).toEqual([
      'This page runs on your own computer, and a link to it only works here. Friends can paste this address into "Visit a friend\'s realm" on a page of their own, or build a PeerGate to it:',
    ])
    expect(codes()).toEqual([DIARY])
    await press('Copy address')
    expect(copy).toHaveBeenCalledWith(DIARY)
  })

  test('to a realm in this tab leads from this computer to the page that everybody can open', async () => {
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const paint = vi.spyOn(QRCode, 'toDataURL')
    void invite(
      own(async () => DIARY, network),
      controls,
    )
    await opened()
    const link = `https://everybody.example/play/#${DIARY}`
    expect(codes()).toEqual([link, DIARY])
    expect(paragraphs()).toEqual([
      'Scan with a phone camera, or send the link.',
      'To link here from another realm, build a PeerGate there and give it this address:',
    ])
    expect(dialog().querySelector('img')).not.toBeNull()
    expect(paint).toHaveBeenCalledWith(link, expect.anything())
    await press('Copy link')
    expect(copy).toHaveBeenCalledWith(link)
  })

  test('tells friends which relays this page looks at, or they would wait elsewhere', async () => {
    await moveTo('https://peerrealms.example/?quality=low&relay=wss://one.example&relay=wss://two.example#old')
    void invite(
      own(async () => DIARY),
      controls,
    )
    await opened()
    const relays = 'relay=wss%3A%2F%2Fone.example&relay=wss%3A%2F%2Ftwo.example'
    expect(codes()).toEqual([`https://peerrealms.example/?${relays}#${DIARY}`, DIARY])
  })

  test('to a realm in this tab opens it to friends, and gives the address for a PeerGate', async () => {
    await moveTo('https://peerrealms.example/')
    const address = Promise.withResolvers<string>()
    void invite(
      own(() => address.promise),
      controls,
    )
    // Relays can take a while to answer.
    expect($('hint').textContent).toBe('Opening your realm to friends…')
    address.resolve(DIARY)
    await opened()
    expect(codes()).toEqual([`https://peerrealms.example/#${DIARY}`, DIARY])
    expect(paragraphs()).toEqual([
      'Scan with a phone camera, or send the link.',
      'To link here from another realm, build a PeerGate there and give it this address:',
    ])
  })

  test('to a realm in this tab warns you when nobody could find it', async () => {
    relay.answers = false
    void invite(
      own(async () => DIARY),
      controls,
    )
    await opened()
    expect(paragraphs()[1]).toBe('No relay answers at the moment. Until one does, nobody can find this realm.')
    relay.answers = true
  })

  test('says why when a realm cannot be opened to friends', async () => {
    await invite(
      own(() => Promise.reject(new Error('The relays did not answer'))),
      controls,
    )
    expect(dialog().open).toBe(false)
    expect($('hint').textContent).toBe('The relays did not answer')
  })

  test('copies the link, and lets you walk on when it is closed', async () => {
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    // Browsers on a computer can share too, but there a link to paste is worth more.
    Object.defineProperty(navigator, 'share', { value: () => {}, configurable: true })
    const walks = () => controls.read(ground).z !== 0
    key('keydown', 'KeyW')
    expect(walks()).toBe(true)
    // The mouse turned the view until now.
    controls.mouse.state = 'locked'
    document.exitPointerLock = () => void Object.assign(controls.mouse, { state: 'free' })
    const closed = invite(server, controls)
    await opened()
    expect([controls.enabled, walks(), controls.mouse.state]).toEqual([false, false, 'free'])
    await press('Copy link')
    await soon(() => expect(dialog().textContent).toContain('Copied'))
    expect(copy).toHaveBeenCalledWith(`http://localhost:3000/#${GARDEN}`)
    await press('Close')
    await closed
    Reflect.deleteProperty(navigator, 'share')
    // The key may still be held, and has to be pressed again.
    expect([controls.enabled, walks()]).toEqual([true, false])
    key('keydown', 'KeyW')
    expect(walks()).toBe(true)
  })

  test('goes to whatever a phone shares links with, and it is no mistake to think better of it there', async () => {
    phone.held = true
    const share = vi.fn().mockRejectedValue(new DOMException('', 'AbortError'))
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    void invite(server, controls)
    await opened()
    await press('Share link')
    expect(share).toHaveBeenCalledWith({ title: '<b>Garden</b>', url: `http://localhost:3000/#${GARDEN}` })
    Reflect.deleteProperty(navigator, 'share')
  })

  test('does not set you walking behind the start page, if that has come up meanwhile', async () => {
    const closed = invite(server, controls)
    await opened()
    $('home').hidden = false
    await press('Close')
    await closed
    expect(controls.enabled).toBe(false)
  })

  test.each([
    ['copies the link the old way on a page without https', true, 'Copied'],
    ['never says that it was copied when it was not', false, 'Now copy the selected link'],
  ])('%s', async (_, works, says) => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('', 'NotAllowedError'))
    let copied = ''
    document.execCommand = () => {
      copied = String(getSelection())
      return works
    }
    void invite(server, controls)
    await opened()
    await press('Copy link')
    await soon(() => expect(dialog().querySelector('button')?.textContent).toBe(says))
    // For the visitor to copy, if the browser does not.
    expect(copied).toBe(`http://localhost:3000/#${GARDEN}`)
    Reflect.deleteProperty(document, 'execCommand')
  })
})

describe('building a PeerGate', () => {
  const known = [
    { address: GARDEN, name: '<i>Garden</i>' },
    { address: DIARY, name: 'Diary' },
  ]
  const inputs = () => dialog().querySelectorAll('input')

  test('takes a whole invite link', async () => {
    const answer = ask('peergate', known, controls)
    expect(dialog().querySelector('h2')?.textContent).toBe('PeerGate to another realm')
    inputs()[0].value = 'My garden'
    inputs()[1].value = `https://peerrealms.example/#${GARDEN}`
    const sent = new Promise<Event>(r => dialog().querySelector('form')!.addEventListener('submit', r))
    await press('Place it')
    // Or the browser would load the page again.
    expect((await sent).defaultPrevented).toBe(true)
    expect(await answer).toEqual({ text: 'My garden', to: GARDEN })
    expect(controls.enabled).toBe(true)
  })

  test('asks again when that is not an address', async () => {
    const answer = ask('peergate', known, controls)
    const to = inputs()[1]
    const complain = vi.spyOn(to, 'reportValidity')
    to.value = 'my garden'
    await press('Place it')
    expect(dialog().open).toBe(true)
    expect(complain).toHaveBeenCalled()
    expect(to.validationMessage).toBe('That is not a realm address')
    to.value = GARDEN
    to.dispatchEvent(new Event('input'))
    expect(to.validationMessage).toBe('')
    await press('Place it')
    expect((await answer)?.to).toBe(GARDEN)
  })

  test('offers the realms you know, whose names stay text', async () => {
    const answer = ask('peergate', known, controls)
    const pick = dialog().querySelector('select')!
    expect([...pick.options].map(o => o.textContent)).toEqual(['Choose a realm you know…', '<i>Garden</i>', 'Diary'])
    // The first line is no realm, so it names nothing.
    pick.dispatchEvent(new Event('change'))
    expect(inputs()[0].value).toBe('')
    pick.value = DIARY
    pick.dispatchEvent(new Event('change'))
    await press('Place it')
    expect(await answer).toEqual({ text: 'Diary', to: DIARY })
  })

  test('keeps the name you gave it when you choose a realm afterwards', async () => {
    const answer = ask('peergate', known, controls)
    inputs()[0].value = 'Read me'
    const pick = dialog().querySelector('select')!
    pick.value = DIARY
    pick.dispatchEvent(new Event('change'))
    await press('Place it')
    expect(await answer).toEqual({ text: 'Read me', to: DIARY })
  })

  test('takes a realm from the list after a mistake, too', async () => {
    const answer = ask('peergate', known, controls)
    await press('Place it')
    expect(inputs()[1].validationMessage).toBe('That is not a realm address')
    const pick = dialog().querySelector('select')!
    pick.value = GARDEN
    pick.dispatchEvent(new Event('change'))
    // A browser does not send the form while a field still has something wrong with it.
    expect(inputs()[1].validationMessage).toBe('')
    await press('Place it')
    expect((await answer)?.to).toBe(GARDEN)
  })

  test.each([
    ['close the window', () => dialog().close()],
    ['change your mind, on a phone without an Escape key', () => press('Cancel')],
  ])('builds nothing when you %s', async (_, leave) => {
    const answer = ask('peergate', known, controls)
    await leave()
    expect(await answer).toBeUndefined()
  })

  test('is more than a sign, which only needs words', async () => {
    const gate = ask('peergate', known, controls)
    expect(inputs()[0].placeholder).toBe('Name of the place')
    dialog().close()
    await gate
    const answer = ask('sign', known, controls)
    // Nothing is left of the question before.
    expect([...dialog().querySelectorAll('h2')].map(h => h.textContent)).toEqual(['Sign'])
    expect(inputs()).toHaveLength(1)
    expect(inputs()[0].placeholder).toBe('What should it say?')
    expect(dialog().querySelector('select')).toBeNull()
    // It takes as many letters as a realm keeps.
    const sign = { id: 'sign', kind: 'sign', text: 'x'.repeat(999) }
    const [kept] = JSON.parse(core.clean_realm(JSON.stringify({ objects: [sign] }))).objects
    expect(inputs()[0].maxLength).toBe(kept.text.length)
    inputs()[0].value = 'Mind the step'
    await press('Place it')
    expect(await answer).toEqual({ text: 'Mind the step' })
  })
})

describe('a question before something is lost', () => {
  const ask = () => sure('Drop <b>old crown</b>?', 'Drop', controls)

  test.each<[string, () => unknown, boolean]>([
    ['Drop', () => press('Drop'), true],
    ['Cancel', () => press('Cancel'), false],
    ['Esc, which closes the window', () => dialog().close(), false],
  ])('is answered with %s', async (_, reply, yes) => {
    const answer = ask()
    expect([dialog().open, controls.enabled]).toEqual([true, false])
    await reply()
    expect([await answer, dialog().open, controls.enabled]).toEqual([yes, false, true])
  })

  test('has the harmless answer first, where the browser puts the focus, and shows names as words', () => {
    void ask()
    expect(dialog().querySelector('h2')?.textContent).toBe('Drop <b>old crown</b>?')
    expect([...dialog().querySelectorAll('button')].map(b => b.textContent)).toEqual(['Cancel', 'Drop'])
  })

  test('is also the name of the window, or those who only hear it would hear no more than "Cancel"', () => {
    void ask()
    const by = dialog().getAttribute('aria-labelledby')
    expect(by ? $(by).textContent : dialog().getAttribute('aria-label')).toBe('Drop <b>old crown</b>?')
  })

  test('comes to an end, even if another window opens before it is answered', async () => {
    const ends: string[] = []
    void ask().then(yes => ends.push(`crown: ${yes}`))
    // An invitation can be ready a few seconds after somebody has asked for it.
    void sure('Leave?', 'Leave', controls).then(yes => ends.push(`leave: ${yes}`))
    for (let i = 0; i < 2; i++) await press('Cancel')
    await new Promise(r => setTimeout(r))
    expect(ends.sort()).toEqual(['crown: false', 'leave: false'])
  })
})

describe('how many of a pile', () => {
  const ask = () => howMany('Split: how many of apples?', 5, 'Split', controls)
  const count = () => dialog().querySelector('input')!
  const step = (name: string) => [...dialog().querySelectorAll('button')].find(b => b.ariaLabel === name)!.click()

  test('is all of them at first, and then what you choose between one and all', async () => {
    const answer = ask()
    expect([count().value, count().ariaLabel]).toEqual(['5', 'Split: how many of apples?'])
    const after = (...ways: string[]) =>
      ways.map(way => {
        step(`One ${way}`)
        return count().value
      })
    expect(after('more', 'less', 'less', 'less', 'less', 'less')).toEqual(['5', '4', '3', '2', '1', '1'])
    // Somebody may have emptied it to type, and then take the buttons all the same.
    count().value = ''
    expect(after('less', 'more')).toEqual(['1', '2'])
    await press('Split')
    expect([await answer, controls.enabled]).toEqual([2, true])
  })

  test.each(['', '0', '6', '2.5'])('is asked for until it is a number that there can be, and not "%s"', async typed => {
    const answered = vi.fn()
    void ask().then(answered)
    count().value = typed
    await press('Split')
    expect([dialog().open, answered.mock.calls]).toEqual([true, []])
  })

  test('is none when you think better of it, with a button or with Esc', async () => {
    for (const leave of [() => press('Cancel'), () => dialog().close()]) {
      const answer = ask()
      await leave()
      expect(await answer).toBeUndefined()
    }
  })
})

describe('for one thumb', () => {
  const server = { session: { address: GARDEN, realm: { name: 'Garden' } }, network: defaultNetwork } as Travel
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(any-pointer: coarse)' }))
    document.body.classList.add('one-hand')
  })
  afterEach(() => {
    document.body.classList.remove('one-hand')
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  const button = (text: string) => [...dialog().querySelectorAll('button')].find(b => b.textContent === text)!
  /** As a finger does it. A key or a gamepad would not have counted the taps. */
  const tap = (e: HTMLElement) =>
    e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))

  test('nothing hears a second tap by accident: no question that has just come, and nothing that was below it', async () => {
    vi.useFakeTimers()
    const below = el('dialog')
    const heard = vi.fn()
    const close = el('button', 'Close', { onclick: heard })
    below.append(close)
    document.body.append(below)
    guard(below)
    // The window is always the same one.
    for (let i = 0; i < 2; i++) {
      const answered = vi.fn()
      const answer = sure('Reset?', 'Reset', controls).then(answered)
      vi.advanceTimersByTime(REST - 1)
      tap(button('Reset'))
      expect(dialog().open).toBe(true)
      vi.advanceTimersByTime(1)
      tap(button('Reset'))
      await answer
      expect(answered.mock.calls).toEqual([[true]])
      tap(close)
      expect(heard).toHaveBeenCalledTimes(i)
      vi.advanceTimersByTime(REST)
      tap(close)
      expect(heard).toHaveBeenCalledTimes(i + 1)
    }
  })

  test('a number is not sent by such a tap either', async () => {
    vi.useFakeTimers()
    const answered = vi.fn()
    void howMany('How many?', 5, 'Drop', controls).then(answered)
    tap(button('Drop'))
    await vi.advanceTimersByTimeAsync(REST)
    expect([dialog().open, answered.mock.calls]).toEqual([true, []])
    tap(button('Drop'))
    await vi.advanceTimersByTimeAsync(0)
    expect(answered.mock.calls).toEqual([[5]])
  })

  test('the buttons of an invitation stay where they are, and what is above them goes on by pages', async () => {
    await moveTo('https://peerrealms.example/')
    void invite(server, controls)
    await soon(() => expect(dialog().open).toBe(true))
    const [title, body, buttons, ...more] = dialog().children
    expect([title.tagName, body.className, buttons.className, more]).toEqual(['H2', 'body', 'stack', []])
    expect([...body.children].map(e => e.tagName)).toEqual(['P', 'IMG', 'CODE'])
    expect([...buttons.children].map(e => e.textContent)).toEqual(['Copy link', 'More', 'Close'])
    // Everything fits, as nothing has a size here.
    expect(button('More').hidden).toBe(true)
    // Browsers would give it to the part that scrolls.
    expect(button('Copy link').autofocus).toBe(true)
  })

  test('with two hands the invitation is as it was', async () => {
    document.body.classList.remove('one-hand')
    await moveTo('https://peerrealms.example/')
    void invite(server, controls)
    await soon(() => expect(dialog().open).toBe(true))
    expect([...dialog().children].map(e => e.tagName)).toEqual(['H2', 'P', 'IMG', 'CODE', 'DIV'])
    expect(button('More')).toBeUndefined()
  })

  test('one can press + several times after typing a number, and the window does not jump away in between', () => {
    vi.useFakeTimers()
    void howMany('How many?', 50, 'Drop', controls)
    const form = dialog().querySelector('form')!
    const count = form.querySelector('input')!
    const more = button('+')
    const down = () => more.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, detail: 1 }))
    vi.advanceTimersByTime(REST)
    count.focus()
    count.value = '10'
    for (let i = 0; i < 4; i++) {
      down()
      if (!i) count.blur()
      vi.advanceTimersByTime(80)
      more.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      tap(more)
      vi.advanceTimersByTime(200)
      expect(form.classList).toContain('writes')
    }
    expect(count.value).toBe('14')
    vi.advanceTimersByTime(100)
    expect([form.classList.contains('writes'), tooEarly()]).toEqual([false, true])
    vi.advanceTimersByTime(REST)
    down()
    tap(more)
    expect(count.value).toBe('15')
  })

  describe('while they write', () => {
    let form: HTMLFormElement
    let name: HTMLInputElement
    let to: HTMLInputElement
    /** The style sheet has the window at the top then, clear of the keyboard of a phone. */
    const isUp = () => form.classList.contains('writes')
    beforeEach(() => {
      vi.useFakeTimers()
      void ask('peergate', [], controls)
      form = dialog().querySelector('form')!
      ;[name, to] = form.querySelectorAll('input')
    })

    test('the window is up, and stays there from one field to the next', () => {
      expect(isUp()).toBe(false)
      for (const field of [name, to, name]) {
        field.focus()
        vi.advanceTimersByTime(5000)
        expect(isUp()).toBe(true)
      }
    })

    // Android gives the focus to a button that is tapped, and Safari to nothing.
    test.each([
      ['a button gets the focus', () => button('Place it').focus()],
      ['nothing gets the focus', () => name.blur()],
    ])('it comes back to the thumb when that is over, but not under the press: %s', (_, leave) => {
      name.focus()
      leave()
      vi.advanceTimersByTime(299)
      expect(isUp()).toBe(true)
      vi.advanceTimersByTime(1)
      expect(isUp()).toBe(false)
      // The thumb still aims at where something was.
      tap(button('Cancel'))
      expect(dialog().open).toBe(true)
      vi.advanceTimersByTime(REST)
      tap(button('Cancel'))
      expect(dialog().open).toBe(false)
    })

    test('nothing waits for a window that has closed meanwhile', () => {
      name.focus()
      name.blur()
      dialog().close()
      vi.advanceTimersByTime(REST)
      expect(tooEarly()).toBe(false)
    })
  })

  /** What has the focus at first, if not just what comes first. */
  const wanted = () => [...dialog().querySelectorAll('button')].filter(b => b.autofocus).map(b => b.textContent)

  // Not every phone shows its keyboard for a field that has the focus without a tap. Up there it would be out of reach.
  test.each(['sign', 'peergate'])('a question is where the thumb is until a field is tapped: %s', kind => {
    void ask(kind, [], controls)
    expect(wanted()).toEqual(['Cancel'])
  })

  test('with two hands they can type at once', () => {
    document.body.classList.remove('one-hand')
    void ask('sign', [], controls)
    expect(wanted()).toEqual([])
  })
})
