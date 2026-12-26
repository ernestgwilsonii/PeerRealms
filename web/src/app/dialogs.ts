/** Windows over the game: inviting people, and the questions some pieces ask when you build them. */
import QRCode from 'qrcode'
import type { Controls } from '../game/controls.ts'
import { isTouch } from '../game/quality.ts'
import { findsRelay, linkTo, publicLink, relaysIn } from '../net/p2p.ts'
import { parseAddress } from './address.ts'
import { $, complain, el } from './dom.ts'
import { hint } from './hud.ts'
import type { Place } from './store.ts'
import type { Travel } from './travel.ts'

/** Shows a window and waits until it is closed. You stand still meanwhile. */
function show(controls: Controls, fill: (d: HTMLDialogElement, close: () => void) => void): Promise<void> {
  const d = $<HTMLDialogElement>('dialog')
  controls.release()
  controls.enabled = false
  d.replaceChildren()
  fill(d, () => d.close())
  d.showModal()
  return new Promise(done => {
    d.onclose = () => {
      controls.enabled = !!$('home').hidden
      done()
    }
  })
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
    if (qr) {
      const picture = el('img', '', { src: qr, alt: 'QR code for the invite link' })
      d.append(fine('Scan with a phone camera, or send the link.'), picture, link)
      if (p2p)
        d.append(
          fine('To link here from another realm, build a PeerGate there and give it this address:'),
          el('code', address),
        )
    } else {
      const advice = p2p
        ? 'Friends can paste this address into "Visit a friend\'s realm" on a page of their own, or build a PeerGate to it:'
        : 'Start it with "npm start -- --lan" for phones on your Wi-Fi, or with "npm run realms -- share" for everybody.'
      d.append(fine(`This page runs on your own computer, and a link to it only works here. ${advice}`), link)
    }
    if (!found) d.append(fine('No relay answers at the moment. Until one does, nobody can find this realm.'))
    const canShare = 'share' in navigator && isTouch
    const what = link.textContent === url ? 'link' : 'address'
    const share = el('button', canShare ? 'Share link' : `Copy ${what}`, { className: 'main' })
    share.onclick = async () => {
      if (canShare) return void navigator.share({ title: s.realm.name, url }).catch(() => {})
      share.textContent = (await copy(link)) ? 'Copied' : `Now copy the selected ${what}`
    }
    const buttons = el('div', '', { className: 'stack' })
    buttons.append(share, el('button', 'Close', { onclick: close }))
    buttons.style.marginTop = '1rem'
    d.append(buttons)
  })
}

/** What a sign should say, or where a PeerGate should lead. Undefined when you change your mind. */
export async function ask(kind: string, known: Place[], controls: Controls) {
  let answer: { text?: string; to?: string } | undefined
  await show(controls, (d, close) => {
    const gate = kind === 'peergate'
    const form = el('form', '', { className: 'stack' })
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
      el('button', 'Cancel', { type: 'button', onclick: close }),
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
