/** Starts the page: makes its parts, connects them, and opens the realm in the address bar. */
import init from '../core/peerrealms_core.js'
import { parseAddress } from './app/address.ts'
import { BuildBar } from './app/build-bar.ts'
import { ControlsWindow } from './app/controls-window.ts'
import { Diagnostics } from './app/diagnostics.ts'
import { ask } from './app/dialogs.ts'
import { $ } from './app/dom.ts'
import { hearEveryFinger } from './app/focus.ts'
import { Home, hello } from './app/home.ts'
import { showRealm } from './app/hud.ts'
import { Loop } from './app/loop.ts'
import { Play } from './app/play.ts'
import { Sound } from './app/sound.ts'
import { settle, store, visited } from './app/store.ts'
import { Travel } from './app/travel.ts'
import { needsWebGL, View } from './app/view.ts'
import { Builder } from './game/build.ts'
import { pickQuality } from './game/quality.ts'
import { Controls } from './input/controls.ts'
import { defaultNetwork, relaysIn } from './net/p2p.ts'

const NOWHERE = 'That link does not lead to a realm'

const params = new URLSearchParams(location.search)
settle()
// "quality-auto" is what an earlier visit found that this device can hold.
const quality = pickQuality(params.get('quality') ?? '', store.get('quality'), store.get('quality-auto'))
const view = new View($<HTMLCanvasElement>('view'), quality, needsWebGL(navigator, params.has('webgl')))
const controls = new Controls({ root: $('play'), probe: $('safe'), shelf: store })
const sound = new Sound()
const travel = new Travel(view, controls, sound, hello)
const home = new Home(travel, controls, params.get('name') ?? store.get('name'))
const builder = new Builder()
const bar = new BuildBar(builder, travel, view.camera)
const settings = new ControlsWindow(controls)
const play = new Play(controls, travel, home, bar, settings)
const loop = new Loop(travel, view, controls, builder, sound, play)
loop.bot = params.has('bot')
const diagnostics = new Diagnostics(controls, play)
diagnostics.always = params.has('debug')
loop.onFrame = s => diagnostics.frame(s)
hearEveryFinger()

// The camera, the picture and the buttons all go by the same size, at the same moment.
controls.onSize = stage => view.resize(stage)
view.resize(controls.viewport.stage)
controls.preferences.watch(({ contrast }) => void document.body.classList.toggle('contrast', contrast))
travel.onEntered = s => {
  home.close()
  showRealm(s)
  play.arrived()
}
travel.onFailed = why => home.failed(why)
builder.ask = kind => {
  const known = [...home.listed, ...visited()]
    .filter((p, i, all) => p.address !== travel.session?.address && all.findIndex(q => q.address === p.address) === i)
    .map(({ name, address }) => ({ name, address: travel.spellOut(address) }))
  return ask(kind, known, controls)
}
view.onTooSlow = () => {
  const chosen = params.has('quality') || store.get('quality')
  if (travel.session && !chosen) view.lower(travel.session)
}
addEventListener('hashchange', () => {
  const address = parseAddress(location.hash)
  if (address) void travel.enter(address)
  else home.failed(NOWHERE)
})
// The driver was reset, or a phone needed the memory for something else. A new page gets the graphics card back.
view.renderer.onDeviceLost = info => {
  console.error('The graphics card is gone:', info)
  if (performance.now() > 20_000) location.reload()
  else home.open('The graphics card stopped working. Reload the page to try again.')
}

/** Says it in words that help, and leaves the details for the browser console. */
const because = (why: string) => (e: unknown) => {
  console.error(e)
  throw new Error(why)
}

/** A JSON file of this site, or undefined. Static hosts answer an unknown address with a web page. */
const json = (url: string) =>
  fetch(url)
    .then(r => r.json())
    .catch(() => undefined)

let stuck = 0
async function start() {
  // A graphics driver that never answers must not leave a blank page.
  stuck = window.setTimeout(() => {
    if (params.has('webgl')) return home.open('The graphics driver is not responding. Try restarting the browser.')
    params.set('webgl', '1')
    location.search = String(params)
  }, 12_000)
  await Promise.all([
    view.renderer
      .init()
      .then(() => clearTimeout(stuck))
      .catch(because('This browser cannot show 3D graphics. Try another one, or turn on its hardware acceleration.')),
    Promise.all([init(), home.characters(view.quality.name)]).catch(
      because('Something could not be loaded. Check your connection, then reload the page.'),
    ),
  ])
  view.begin()

  const network = await fetch('network.json')
    .then(r => r.json())
    .catch(e => console.error('network.json cannot be read, so the usual relays and servers are used:', e))
  travel.network = { ...defaultNetwork, ...network }
  const relays = relaysIn(location.href)
  if (relays.length) travel.network.relays = relays
  const live = await json('api/realms')
  travel.hasServer = Array.isArray(live)
  home.listed = travel.hasServer ? live : ((await json('realms/index.json')) ?? [])

  loop.start()
  $('places').removeAttribute('inert')
  const there = parseAddress(location.hash)
  if (there && store.get('name')) return void travel.enter(there)
  home.invited = there
  home.open(location.hash && !there ? NOWHERE : '')
}
start().catch(e => {
  clearTimeout(stuck)
  home.open(e.message)
})

/** For the browser console, and for the tests that play in real browsers. */
const inside = {
  get session() {
    return travel.session
  },
  get fps() {
    return view.resolution?.fps
  },
  renderer: view.renderer,
  camera: view.camera,
  controls,
  play,
  builder,
  enter: travel.enter.bind(travel),
  quality: view.quality,
  get address() {
    return travel.hosted?.address || travel.session?.address
  },
}
export type Inside = typeof inside
Object.assign(globalThis, { peerrealms: inside })
