/** Windows over the game: inviting people, and the questions some pieces ask when you build them. */
import QRCode from 'qrcode'
import { isTouch } from '../game/quality.ts'
import type { Controls } from '../input/controls.ts'
import { findsRelay, linkTo, publicLink, relaysIn } from '../net/p2p.ts'
import { parseAddress } from './address.ts'
import { $, attribute, complain, el } from './dom.ts'
import { hint } from './hud.ts'
import { arrives, byOneThumb, guard, more } from './pages.ts'
import type { Place } from './store.ts'
import type { Travel } from './travel.ts'

/** What is being asked now, until the browser has said that its window is closed. */
const asking = new WeakMap<HTMLDialogElement, Promise<void>>()

/** Shows a window and waits until it is closed. You stand still meanwhile. */
export async function show(controls: Controls, fill: (d: HTMLDialogElement, close: () => void) => void) {
  const d = $<HTMLDialogElement>('dialog')
  // One thing at a time: whatever comes while something else is asked waits for its turn.
  while (asking.has(d)) await asking.get(d)
  controls.release()
  d.replaceChildren()
  fill(d, () => d.close())
  attribute(d, 'aria-label', d.querySelector('h2')?.textContent ?? undefined)
  const answered = new Promise<void>(done => {
    const closed = () => {
      asking.delete(d)
      // What was below it lies under the thumb now.
      arrives()
      controls.refresh()
      done()
    }
    d.addEventListener('close', closed, { once: true })
  })
  asking.set(d, answered)
  guard(d)
  arrives()
  d.showModal()
  controls.refresh()
  await answered
}

/** So long after its last field the window comes back down. The press that ended the writing is over by then. */
const PRESS = 300

/** What somebody fills in. For one thumb it goes up while they write: the keyboard of a phone covers the lower half. */
function fields() {
  const form = el('form', '', { className: 'stack' })
  let soon: ReturnType<typeof setTimeout>
  const settle = () => {
    // Not at once: it must not jump away under the thumb that presses a button of it, once or several times.
    clearTimeout(soon)
    soon = setTimeout(() => {
      if (form.querySelector('input:focus') || !form.closest('dialog[open]')) return
      form.classList.remove('writes')
      arrives()
    }, PRESS)
  }
  form.addEventListener('focusin', ({ target }) => {
    if ((target as Element).matches('input')) form.classList.add('writes')
  })
  form.addEventListener('focusout', settle)
  form.addEventListener('pointerup', () => {
    if (form.classList.contains('writes')) settle()
  })
  return form
}

/** Asks before something that cannot be undone. False when the player thinks better of it. */
export async function sure(question: string, yes: string, controls: Controls) {
  let answer = false
  await show(controls, (d, close) => {
    const buttons = el('div', '', { className: 'stack' })
    const agree = () => {
      answer = true
      close()
    }
    // The harmless one comes first, and has the focus.
    buttons.append(el('button', 'Cancel', { onclick: close }), el('button', yes, { className: 'main', onclick: agree }))
    d.append(el('h2', question), buttons)
  })
  return answer
}

/** How many of a pile. Undefined when the player thinks better of it. */
export async function howMany(question: string, most: number, yes: string, controls: Controls) {
  let answer: number | undefined
  await show(controls, (d, close) => {
    const form = fields()
    const count = el('input', '', {
      type: 'number',
      inputMode: 'numeric',
      required: true,
      min: '1',
      max: String(most),
      value: String(most),
      ariaLabel: question,
    })
    const step = (by: number) => () => {
      count.value = String(Math.max(1, Math.min(most, (count.valueAsNumber || 1) + by)))
    }
    const row = el('div', '', { className: 'row' })
    row.append(
      el('button', '−', { type: 'button', ariaLabel: 'One less', onclick: step(-1) }),
      count,
      el('button', '+', { type: 'button', ariaLabel: 'One more', onclick: step(1) }),
    )
    form.append(
      row,
      el('button', yes, { className: 'main' }),
      el('button', 'Cancel', { type: 'button', onclick: close }),
    )
    form.onsubmit = e => {
      e.preventDefault()
      answer = count.valueAsNumber
      close()
    }
    d.append(el('h2', question), form)
  })
  return answer
}

const fine = (text: string) => el('p', text, { className: 'fine' })

/** Copies what an element says. False when the browser does not allow it: then it is selected, for people to copy. */
async function copy(from: HTMLElement) {
  try {
    await navigator.clipboard.writeText(from.textContent!)
    return true
  } catch {
    // Without https there is only the old way.
    getSelection()?.selectAllChildren(from)
    return document.execCommand('copy')
  }
}

/**
 * What brings someone else to this exact realm: a link to this page or, where that leads nobody else, to the page that
 * everybody can open. Without such a page it is the address.
 */
export async function invite(travel: Travel, controls: Controls) {
  const s = travel.session!
  let address = s.address
  let found = true
  if (travel.hosted) {
    hint('Opening your realm to friends…', 8000)
    try {
      address = await travel.hosted.open(travel.network)
      found = await findsRelay(travel.network)
    } catch (e) {
      return hint((e as Error).message, 6000)
    }
  }
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname)
  const p2p = address.startsWith('p2p:')
  const elsewhere = local && p2p ? await publicLink(travel.network, address) : ''
  const url = elsewhere || linkTo(location.origin + location.pathname, address, relaysIn(location.href))
  const link = el('code', local && p2p && !elsewhere ? address : url)
  const qr = local && !elsewhere ? '' : await QRCode.toDataURL(url, { margin: 1, width: 480 })
  await show(controls, (d, close) => {
    d.append(el('h2', `Invite people to ${s.realm.name}`))
    // For one thumb all of it goes on by pages, above buttons that stay.
    const all = byOneThumb() ? el('div', '', { className: 'body' }) : d
    if (all !== d) d.append(all)
    if (qr) {
      const picture = el('img', '', { src: qr, alt: 'QR code for the invite link' })
      all.append(fine('Scan with a phone camera, or send the link.'), picture, link)
      if (p2p)
        all.append(
          fine('To link here from another realm, build a PeerGate there and give it this address:'),
          el('code', address),
        )
    } else {
      const advice = p2p
        ? 'Friends can paste this address into "Visit a friend\'s realm" on a page of their own, or build a PeerGate to it:'
        : 'Start it with "npm start -- --lan" for phones on your Wi-Fi, or with "npm run realms -- share" for everybody.'
      all.append(fine(`This page runs on your own computer, and a link to it only works here. ${advice}`), link)
    }
    if (!found) all.append(fine('No relay answers at the moment. Until one does, nobody can find this realm.'))
    const canShare = 'share' in navigator && isTouch
    const what = link.textContent === url ? 'link' : 'address'
    // Browsers would rather give the focus to a part that scrolls.
    const share = el('button', canShare ? 'Share link' : `Copy ${what}`, { className: 'main', autofocus: true })
    share.onclick = async () => {
      if (canShare) return void navigator.share({ title: s.realm.name, url }).catch(() => {})
      share.textContent = (await copy(link)) ? 'Copied' : `Now copy the selected ${what}`
    }
    const buttons = el('div', '', { className: 'stack' })
    buttons.append(share, ...(all === d ? [] : [more(all)]), el('button', 'Close', { onclick: close }))
    buttons.style.marginTop = '1rem'
    d.append(buttons)
  })
}

/** What a sign should say, or where a PeerGate should lead. Undefined when you change your mind. */
export async function ask(kind: string, known: Place[], controls: Controls) {
  let answer: { text?: string; to?: string } | undefined
  await show(controls, (d, close) => {
    const gate = kind === 'peergate'
    const form = fields()
    const text = el('input', '', { maxLength: 80, placeholder: gate ? 'Name of the place' : 'What should it say?' })
    const to = el('input', '', {
      placeholder: 'Link or address of the other realm',
      autocapitalize: 'none',
      spellcheck: false,
    })
    form.append(text)
    if (gate) {
      const pick = el('select', '', { ariaLabel: 'A realm you know' })
      pick.append(
        el('option', 'Choose a realm you know…', { value: '' }),
        ...known.map(p => el('option', p.name, { value: p.address })),
      )
      pick.onchange = () => {
        to.value = pick.value
        to.setCustomValidity('')
        if (pick.value) text.value ||= pick.selectedOptions[0].textContent!
      }
      form.append(pick, to)
    }
    form.append(
      el('button', 'Place it', { className: 'main' }),
      // Not a field: not every phone shows its keyboard before a tap, and up there it would be out of a thumb's reach.
      el('button', 'Cancel', { type: 'button', autofocus: byOneThumb(), onclick: close }),
    )
    form.onsubmit = e => {
      e.preventDefault()
      const address = parseAddress(to.value)
      if (gate && !address) return complain(to, 'That is not a realm address')
      answer = { text: text.value, ...(address ? { to: address } : {}) }
      close()
    }
    d.append(el('h2', gate ? 'PeerGate to another realm' : 'Sign'), form)
  })
  return answer
}
