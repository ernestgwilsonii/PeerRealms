/** Getting from realm to realm: connecting, going in, coming back after a lost connection, and PeerGates. */
import * as THREE from 'three/webgpu'
import { clean_address } from '../../core/peerrealms_core.js'
import type { PeerGate } from '../game/peergate.ts'
import { type Events, Session } from '../game/session.ts'
import type { Controls } from '../input/controls.ts'
import type { Link } from '../net/link.ts'
import { connectP2p, defaultNetwork, type Network, parseP2p, relaysIn } from '../net/p2p.ts'
import { isOurs, TabHost } from '../net/tab-host.ts'
import { connectWs } from '../net/ws.ts'
import { absolute, localName, onServer, serverOf } from './address.ts'
import { $ } from './dom.ts'
import { fade, hint, log } from './hud.ts'
import type { Sound } from './sound.ts'
import { claim, keyFor, type Place, remember, savedRealm, saveRealm, type Visitor } from './store.ts'
import type { View } from './view.ts'

/** A realm that has let you in. `host` is there when it runs in this very tab. */
interface Arrival {
  session: Session
  host?: TabHost
}

/** The PeerGate you are near, connected ahead of time so that walking through is instant. */
interface Warm {
  gate: PeerGate
  address: string
  since: number
  arrival?: Arrival
}

const ELSEWHERE = new Error('This realm is open in another tab')

/** How near a PeerGate must be, in metres, before we connect. */
const NEAR = 13
/**
 * To make the realm behind it takes so long that a moving view stops for a moment. So we wait until you have not looked
 * around for so long, in milliseconds, unless you are as near as this, in metres.
 */
const [RESTS, HERE] = [250, 6]
/** Nothing in a realm moves faster by itself, in metres per second. */
const FASTEST = 60
/** A short way to where the host puts you is shown as a glide, which takes so long, in milliseconds. */
const GLIDE = 500

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** What follows the # in the address bar. */
function showAddress(address: string) {
  try {
    history.replaceState(null, '', address ? `#${address}` : location.pathname + location.search)
  } catch {
    /* Safari refuses when this happens very often */
  }
}

export class Travel {
  /** The realm you are in, or were in last. */
  session?: Session
  /** Set while the realm you are in runs in this tab. */
  hosted?: TabHost
  /** Between realms: nothing is drawn and nobody walks. */
  busy = false
  network: Network = defaultNetwork
  /** Whether this site has a central server. Without one, "realm:x" opens in this tab. */
  hasServer = false
  /** What runs in this tab: the realm you are in, and any where friends stayed when you went on. */
  private running = new Map<string, Promise<TabHost>>()
  onEntered: (s: Session) => void = () => {}
  onFailed: (why: string) => void = () => {}
  /** The host answers something that you asked it for. */
  onAnswer: Events['answer'] = () => {}
  private warm?: Warm
  /** The PeerGate we put up ourselves, and the realm it leads back to. */
  private wayBack?: { gate: PeerGate; place: Place }
  /** Addresses that did not answer, and when to try them again. */
  private retry = new Map<string, number>()
  /** Where you were in the last picture, and when that was. */
  private last = new THREE.Vector3()
  private lastAt = 0
  /** Until then you may be on your way back to the start. */
  private put = 0
  private view: View
  private controls: Controls
  private sound: Sound
  private hello: () => Visitor

  constructor(view: View, controls: Controls, sound: Sound, hello: () => Visitor) {
    this.view = view
    this.controls = controls
    this.sound = sound
    this.hello = hello
  }

  /** Whether friends are in a realm that runs in this tab, also one that you have left. It closes with the page. */
  get hasGuests() {
    // Without them, one runs only while you are in it, or near a PeerGate that leads there.
    const alone = [this.hosted, this.warm?.arrival?.host].filter(host => host?.runner.links.size === 1)
    return this.running.size > alone.length
  }

  private async connect(address: string): Promise<{ link: Link; host?: TabHost }> {
    const { admin, ...visitor } = this.hello()
    const you = { ...visitor, key: '' }
    // A peer-to-peer host knows you by your connection, and needs no key.
    if (address.startsWith('p2p:')) return { link: await connectP2p(address, you, this.network) }
    const name = localName(address)
    const ours = serverOf(location)
    const url = onServer(name && this.hasServer && address.startsWith('realm:') ? ours + name : address)
    if (url) {
      you.key = keyFor(url.host)
      // The admin key is for this site's own server, and no other may hear it.
      return { link: await connectWs(url.href, url.href.startsWith(ours) ? { ...you, admin } : you) }
    }
    if (!name) throw new Error('That is not a realm address')
    const host = await this.host(name)
    return { link: host.sit(you), host }
  }

  /** Runs a realm right here in the tab, or gives the one that is running already. */
  private host(name: string) {
    let host = this.running.get(name)
    if (!host) {
      const over = () => void this.running.delete(name)
      host = this.start(name, over)
      host.catch(over)
      this.running.set(name, host)
    }
    return host
  }

  /** One that was made in this browser, or one that this site offers. */
  private async start(name: string, onClose: () => void) {
    const letGo = savedRealm(name) && (await claim(name))
    if (letGo === undefined) throw ELSEWHERE
    let json = savedRealm(name)
    if (!json) {
      const file = await fetch(`realms/${name}.json`).catch(() => undefined)
      if (!file?.ok) throw new Error(file ? 'No such realm' : 'The realm could not be loaded. Are you online?')
      json = await file.text()
    }
    let told = false
    const save = (saved: string) => {
      if (letGo) {
        if (saveRealm(name, saved)) return
        hint('Your browser has no room to keep this. Press "Save file" on the start page.', 8000)
      } else if (!told) {
        told = true
        hint(
          `${JSON.parse(saved).name} is not saved. To keep what you build, make your own realm on the start page.`,
          8000,
        )
      }
    }
    try {
      return new TabHost(name, json, save, () => {
        onClose()
        if (letGo) letGo()
      })
    } catch (e) {
      if (letGo) letGo()
      throw new Error(`That realm file is broken: ${(e as Error).message}`)
    }
  }

  /** Connects and waits to be let in. Leaves nothing running when that fails. */
  private async open(address: string): Promise<Arrival> {
    const room = parseP2p(address)?.room
    const made = room && savedRealm(room)
    if (room && (made || this.running.has(room)) && (await isOurs(address))) {
      // Your own realm, by the address for friends. It runs here, unless another tab was first. Then you visit that.
      const home = await this.open(`${made ? 'mine' : 'realm'}:${room}`).catch(e => {
        if (e !== ELSEWHERE) throw e
      })
      if (home) return home
    }
    const { link, host } = await this.connect(address)
    const arrival = { session: new Session(address, link), host }
    try {
      await arrival.session.ready
      return arrival
    } catch (e) {
      arrival.session.leave()
      throw e
    }
  }

  /** The same behind the cover, where you can have enough of waiting. Whoever answers after that is let go. */
  private patiently(address: string): Promise<Arrival> {
    return new Promise((there, failed) => {
      let waiting = true
      void fade(true, 'Travelling…', () => {
        waiting = false
        failed(new Error('')) // you know why
      })
      this.open(address).then(a => (waiting ? there(a) : a.session.leave()), failed)
    })
  }

  /** Goes to a realm. `from` puts up a PeerGate that leads back; `ready` is a connection already made. */
  async enter(address: string, from?: Place, ready?: Arrival) {
    if (this.busy) return
    const { session: before } = this
    if (before && [before.address, this.hosted?.address].includes(address)) {
      if (before.closed) from ??= this.wayBack?.place
      else if (!ready) return this.onEntered(before) // you are there
    }
    this.busy = true
    try {
      await fade(true, 'Travelling…')
      if (ready?.session.closed) ready = undefined // it broke while the screen went dark
      ready ??= await this.patiently(address)
      if (this.warm?.arrival !== ready) this.coolDown()
      this.warm = undefined
      const { session: next, host } = ready
      void fade(true, `Entering ${next.realm.name}…`)
      next.build(this.view.renderer, this.view.quality)
      if (from) next.addReturnGate(from.address, from.name)
      this.session = next
      this.hosted = host
      this.wayBack = from && { gate: next.objects.gates.get('back')!, place: from }
      this.listen(next)
      this.controls.reborn(0)
      await this.view.prepare(next)
      before?.dispose()
      this.view.forget()
      this.arrive(next)
    } catch (e) {
      if (ready?.session !== this.session) ready?.session.leave()
      this.onFailed((e as Error).message)
    } finally {
      this.busy = false
      void fade(false)
    }
  }

  private arrive(s: Session) {
    this.onEntered(s)
    const { hosted } = this
    // One made in this browser has no address that leads to it, until friends can come in.
    const mine = s.address.startsWith('mine:')
    showAddress(mine ? '' : s.address)
    if (!mine) remember({ address: s.address, name: s.realm.name, relays: relaysIn(location.href) })
    if (hosted && globalThis.crypto?.subtle)
      hosted.open(this.network).then(
        address => mine && hosted === this.hosted && showAddress(address),
        e => console.warn('could not open to the network', e),
      )
    if (s.realm.description) hint(s.realm.description, 5000)
  }

  private listen(s: Session) {
    s.scenery.weather.onThunder = (delay, loud) => this.sound.thunder(delay, loud)
    s.events = {
      chat: (name, color, text) => log(text, name, color),
      came: name => log(`${name} joined`),
      left: name => log(`${name} left`),
      note: text => hint(text),
      orb: (mine, score) => {
        if (!mine) return
        hint(`✨ ${score}`)
        this.sound.tone(880, 0.12)
        this.sound.tone(1320, 0.18, 0.07)
      },
      answer: (request, why) => this.onAnswer(request, why),
      horn: car => this.sound.horn(car.group.position.distanceTo(s.position)),
      fires: (what, at, mine) => this.sound.weapons?.fire(what, ...(mine ? [] : this.heard(s, at))),
      lands: (on, at) => this.sound.weapons?.land(on, ...this.heard(s, at)),
    }
    s.onClosed = (why, reload) => void this.comeBack(s, why, reload)
  }

  /** A dropped connection or an updated realm: try to get back in by yourself. */
  private async comeBack(s: Session, why: string, reload: boolean) {
    // The menu needs no connection, and "Back to ..." makes a new one. While you are arriving it is open as well.
    if (s !== this.session || (!this.busy && !$('home').hidden)) return
    let enough = false
    const giveUp = () => {
      enough = true
      void fade(false)
      this.onFailed(why)
    }
    const elsewhere = () => enough || s !== this.session
    // Whether somebody's computer is there takes much longer to find out.
    const most = s.address.startsWith('p2p:') ? 3 : 6
    for (let tries = 0; tries < most; ) {
      await fade(true, reload ? 'Loading the new version…' : `${why}\nReconnecting…`, this.busy ? undefined : giveUp)
      await wait(reload ? 250 : Math.min(8000, 700 * 2 ** tries))
      if (elsewhere()) return
      // Not while nobody is looking, and not before the journey under way has ended.
      if (document.hidden || this.busy) continue
      tries++
      const arrival = await this.open(s.address).catch(() => undefined)
      if (arrival && !elsewhere() && !this.busy) return void this.enter(s.address, undefined, arrival)
      arrival?.session.leave()
      if (elsewhere()) return
    }
    giveUp()
  }

  /** How to write one of this site's addresses in the realm you are in, where "realm:x" may mean something else. */
  spellOut(address: string) {
    const here = this.session?.address.startsWith('realm:')
    return this.hasServer && !here ? absolute(address, serverOf(location)) : address
  }

  /** Where a PeerGate leads, or empty when it leads nowhere. */
  private destination(gate: PeerGate, s: Session) {
    // Ours holds a whole address already, and may lead to a realm in this browser.
    if (gate === this.wayBack?.gate) return this.wayBack.place.address
    // All others are the work of strangers.
    return absolute(clean_address(gate.thing.to ?? ''), s.address)
  }

  /** Every frame: gets the nearest PeerGate ready, and takes you through when you step into it. */
  gates(s: Session) {
    const now = performance.now()
    if (this.warm?.arrival?.session.closed) this.shut(this.warm)
    let nearest: PeerGate | undefined
    let address = ''
    let best = NEAR
    for (const gate of s.objects.gates.values()) {
      const d = gate.group.position.distanceTo(s.position)
      if (d >= best) continue
      const to = this.destination(gate, s)
      if (to) {
        best = d
        nearest = gate
        address = to
      } else if (gate.state !== 'closed') gate.set('closed')
    }
    if (nearest && this.warm?.gate !== nearest) {
      const unseen = best < HERE || now - this.controls.look.looked > RESTS
      if (unseen && (this.retry.get(address) ?? 0) < now) this.warmUp(nearest, address)
    } else if (this.warm && !nearest && now - this.warm.since > 6000) this.coolDown()
    const { warm, last } = this
    // Whoever was put somewhere else has not walked there, and through no PeerGate in between.
    const walked = now > this.put && last.distanceTo(s.position) < 1 + (FASTEST * (now - this.lastAt)) / 1000
    if (walked && warm?.arrival && warm.gate.crossed(last, s.position))
      this.pass(s, warm.gate, warm.address, warm.arrival)
    last.copy(s.position)
    this.lastAt = now
  }

  /** Back to where people arrive in this realm. */
  respawn() {
    const { session } = this
    if (!session) return
    session.send({ t: 'respawn' })
    this.controls.reborn()
    this.put = performance.now() + session.ping + GLIDE
  }

  /** Whether a PeerGate leads anywhere at all. */
  leads(gate: PeerGate) {
    return !!this.session && !!this.destination(gate, this.session)
  }

  /** Through a PeerGate without walking into it. */
  through(gate: PeerGate) {
    const s = this.session
    const address = s && this.destination(gate, s)
    if (address) this.pass(s, gate, address, this.warm?.gate === gate ? this.warm.arrival : undefined)
  }

  private pass(s: Session, gate: PeerGate, address: string, ready?: Arrival) {
    this.sound.tone(220, 0.5)
    this.sound.tone(330, 0.6, 0.1)
    this.sound.tone(495, 0.7, 0.2)
    const from = gate === this.wayBack?.gate ? undefined : { address: s.address, name: s.realm.name }
    void this.enter(address, from, ready)
  }

  private warmUp(gate: PeerGate, address: string) {
    this.coolDown()
    const warm: Warm = { gate, address, since: performance.now() }
    this.warm = warm
    gate.set('checking')
    this.open(address).then(
      arrival => {
        if (this.warm !== warm) return arrival.session.leave() // you walked on
        warm.arrival = arrival
        gate.set('open')
      },
      () => this.shut(warm),
    )
  }

  /** How far away something is, and on which side you hear it, from -1 on your left to 1. */
  private heard({ position }: Session, at: THREE.Vector3): [far: number, side: number] {
    const { yaw } = this.controls
    const [x, z] = [at.x - position.x, at.z - position.z]
    return [position.distanceTo(at), (x * Math.cos(yaw) - z * Math.sin(yaw)) / Math.max(1, Math.hypot(x, z))]
  }

  private coolDown() {
    this.warm?.gate.set('idle')
    this.warm?.arrival?.session.leave()
    this.warm = undefined
  }

  /** Nobody there: the PeerGate says so, and we leave it alone for a while. */
  private shut(warm: Warm) {
    if (this.warm === warm) this.coolDown()
    else if (this.warm?.address === warm.address) return // a later attempt is under way
    warm.gate.set('closed')
    this.retry.set(warm.address, performance.now() + 15_000)
  }
}
