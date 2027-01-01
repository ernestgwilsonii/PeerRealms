/** The start page: who you are, where you can go, making a realm of your own, and settings. */
import { clean_realm } from '../../core/peerrealms_core.js'
import { loadPeople, person } from '../game/avatars.ts'
import type { Quality } from '../game/quality.ts'
import type { Controls } from '../input/controls.ts'
import { linkTo, relaysIn } from '../net/p2p.ts'
import { type Biome, newRealm, slugify } from '../shared/new-realm.ts'
import { parseAddress } from './address.ts'
import { $, complain, el } from './dom.ts'
import type { Part } from './form.ts'
import { question } from './hands.ts'
import { hint } from './hud.ts'
import { arrives, guard, more } from './pages.ts'
import { introduce, type Place, random, savedRealm, savedRealms, saveRealm, store, visited } from './store.ts'
import type { Travel } from './travel.ts'

/** A realm this site offers. */
export interface Listed extends Place {
  description: string
  biome: string
}

/** After this long without another choice the page starts again, in milliseconds. */
const PAUSE = 800

const dots: Record<string, string> = {
  meadow: '#7fb554',
  island: '#2fb4c9',
  desert: '#e2a660',
  snow: '#dfe9f5',
  neon: '#b04dff',
  city: '#8c97a8',
}

/** You, as filled in on the start page. */
export const hello = () => introduce($<HTMLInputElement>('name').value, $<HTMLInputElement>('color').value)

export class Home {
  listed: Listed[] = []
  /** Where the link you followed leads. Forgotten once you are in a realm. */
  invited = ''
  /** Somebody wants to set up the controller that the browser does not know. */
  onSetUp: () => void = () => {}
  private travel: Travel
  private controls: Controls
  private question: Part & { begin(): void }

  constructor(travel: Travel, controls: Controls, name: string) {
    this.travel = travel
    this.controls = controls
    // Nobody should have to look for this one. All other wishes are in a window of their own.
    this.question = question(controls, () => this.onSetUp())
    $('hand').append(this.question.e)
    // Nothing is hidden here, as it is in a list: half of a question is better than a gap where it should be.
    const next = more($('home'), false)
    $('home').after(next)
    for (const e of [$('home'), next]) guard(e)
    controls.preferences.watch(() => this.refresh())
    $<HTMLInputElement>('name').value = name
    $<HTMLInputElement>('color').value = store.get('color')
    $('resume').onclick = () => this.resume()
    $('join').onsubmit = e => {
      e.preventDefault()
      const field = $<HTMLInputElement>('address')
      const link = field.value.trim()
      const address = parseAddress(link)
      if (address) this.visit(address, /^https?:/.test(link) ? relaysIn(link) : undefined)
      else complain(field, 'That is not a realm link or address')
    }
    $('create').onsubmit = e => {
      e.preventDefault()
      this.create()
    }
    this.settings()
  }

  get isOpen() {
    return !$('home').hidden
  }

  /** The phone may be held the other way round now, and have other wishes then. Or somebody has taken up a controller. */
  refresh() {
    this.question.sync()
  }

  /** `error` says why you are back here, when it was not your own idea. */
  open(error = '') {
    const s = this.travel.session
    const already = this.isOpen
    if (!already) {
      // They have pressed Menu, and a second tap must not press what lies there now.
      arrives()
      this.question.begin()
    }
    $('home').hidden = false
    this.controls.release()
    this.controls.refresh()
    $('hud').hidden = true
    $('error').hidden = !error
    $('error').textContent = error
    // Whoever only had a look at the menu wants to go back. Whoever comes for the first time answers the question before.
    const back = s && !this.invited ? $('hand') : $('b-controls')
    if (back.previousElementSibling !== $('resume')) back.before($('error'), $('resume'))
    $('resume').hidden = !s && !this.invited
    $('resume').textContent = this.invited ? 'Join this realm' : s ? `Back to ${s.realm.name}` : ''
    this.list()
    if (!already) $('resume').focus()
    if (error) $('error').scrollIntoView({ block: 'center' })
  }

  /** To the realm you were invited to, or back to the one you are in, even if the connection has ended meanwhile. */
  resume() {
    const s = this.travel.session
    if (this.invited) void this.travel.enter(this.invited)
    else if (s?.closed) void this.travel.enter(s.address)
    else if (s) {
      this.close()
      this.controls.play()
    }
  }

  close() {
    this.invited = ''
    if (this.isOpen) arrives()
    $('home').hidden = true
    $('hud').hidden = false
    this.controls.refresh()
  }

  /** A realm would not let you in, or you gave up waiting: then `why` is empty. In another realm, a hint is enough. */
  failed(why: string) {
    const s = this.travel.session
    if (!s || s.closed || this.isOpen) this.open(why)
    else if (why) hint(why)
  }

  /** Goes to a realm whose host waits at these relays. Without any, that is at those of the page. */
  private visit(address: string, relays = relaysIn(location.href)) {
    // Those in use are in the page's address, or else in its network.json.
    const inUse = [relaysIn(location.href), this.travel.network.relays].map(String)
    if (!address.startsWith('p2p:') || inUse.includes(String(relays))) return void this.travel.enter(address)
    // The page reads them when it starts, so it has to start again. It should still know you then, and how to draw.
    hello()
    const page = new URL(location.href)
    for (const option of ['relay', 'name']) page.searchParams.delete(option)
    const link = linkTo(page.href, address, relays)
    // Friends in a realm of this tab would lose it with the page, so then the other one gets a tab of its own.
    if (!this.travel.hasGuests || !window.open(link)) location.assign(link)
  }

  private list() {
    const here = new Set(this.listed.map(p => p.address))
    const before = visited().filter(p => !here.has(p.address))
    $('realms').replaceChildren(
      ...this.listed.map(p => this.button(p)),
      ...before.slice(0, 5).map(p => this.button({ ...p, description: 'Visited before', biome: '' })),
    )
    // On a central server, whoever picks the same realm is in the same one.
    $('copies').hidden = this.travel.hasServer || !this.listed.length
    $('mine').replaceChildren(
      ...savedRealms().map(({ slug, name, biome }) => {
        const row = el('div', '', { className: 'row' })
        row.append(
          this.button({ address: 'mine:' + slug, name, description: 'Made in this browser', biome }),
          el('button', 'Save file', { onclick: () => download(slug, savedRealm(slug)) }),
        )
        return row
      }),
    )
  }

  private button({ address, name, description, biome, relays }: Listed) {
    const b = el('button', '', { className: 'realm', onclick: () => this.visit(address, relays) })
    b.style.setProperty('--c', dots[biome] ?? '#888')
    b.append(el('i'), el('b', name), el('span', description))
    return b
  }

  private create() {
    const name = $<HTMLInputElement>('new-name').value.trim() || 'My realm'
    const biome = $<HTMLSelectElement>('new-biome').value as Biome
    const file = newRealm({ name, author: hello().name, biome })
    // The random end keeps it from replacing an older realm with the same name.
    const slug = `${slugify(name, 30) || 'realm'}-${random(2)}`
    saveRealm(slug, clean_realm(JSON.stringify(file)))
    void this.travel.enter('mine:' + slug)
  }

  private settings() {
    const graphics = $<HTMLSelectElement>('graphics')
    graphics.value = store.get('quality')
    let soon: ReturnType<typeof setTimeout>
    graphics.onchange = () => {
      store.remove('quality-auto')
      if (graphics.value) store.set('quality', graphics.value)
      else store.remove('quality')
      // With keys or a gamepad they pass all the others on the way to the one they want.
      clearTimeout(soon)
      soon = setTimeout(() => location.reload(), PAUSE)
    }
    const sound = $<HTMLInputElement>('sound')
    sound.checked = store.get('sound') !== 'off'
    sound.onchange = () => store.set('sound', sound.checked ? 'on' : 'off')
  }

  /** Shows the characters to choose from, and loads yours before you enter. */
  async characters(quality: Quality['name']) {
    const people = await loadPeople(quality)
    if (!people.some(p => p.id === store.get('look')))
      store.set('look', people[Math.floor(Math.random() * people.length)].id)
    for (const p of people) {
      const pick = el('input', '', { type: 'radio', name: 'look', value: p.id, checked: p.id === store.get('look') })
      pick.onchange = () => {
        store.set('look', p.id)
        void person(p.id)
      }
      const label = el('label', '', { title: p.name })
      label.append(pick, el('img', '', { src: `people/${p.id}.webp`, alt: p.name, width: 72, height: 72 }))
      $('looks').append(label)
    }
    await person(store.get('look'))
  }
}

function download(name: string, json: string) {
  const a = el('a', '', {
    href: URL.createObjectURL(new Blob([json], { type: 'application/json' })),
    download: `${name}.json`,
  })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
