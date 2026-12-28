/**
 * What the page needs that Node does not have. Realms, rules, sessions, controls and the page itself
 * are the real ones. Only the network, the graphics card and the loading of models are stand-ins.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three/webgpu'
import { vi } from 'vitest'
import { store } from '../../../web/src/app/store.ts'
import { Controls } from '../../../web/src/input/controls.ts'
import { HostRunner } from '../../../web/src/net/host-runner.ts'
import { type Hello, type Link, pair } from '../../../web/src/net/link.ts'
import { core, root } from '../../helpers/core.ts'
import { StandInWorker } from '../../helpers/worker.ts'

/** What the controls of this page listen to. */
const listeners: { at: EventTarget; how: Parameters<typeof removeEventListener> }[] = []

/** The body of the real web/index.html, without its script. The page before stops listening, as in a browser. */
export function openPage() {
  for (const { at, how } of listeners.splice(0)) at.removeEventListener(...how)
  const html = readFileSync(join(root, 'web/index.html'), 'utf8')
  document.body.innerHTML = html.split(/<\/?body>/)[1].replace(/<script.*<\/script>/, '')
}

/** The controls as web/src/main.ts makes them, for a page that is open. */
export function controlsOfPage() {
  const spies = [globalThis, document].map(at => {
    const listen = at.addEventListener
    return vi.spyOn(at, 'addEventListener').mockImplementation((...how: Parameters<typeof listen>) => {
      listeners.push({ at, how })
      listen.apply(at, how)
    })
  })
  const [root, probe] = ['play', 'safe'].map(id => document.getElementById(id)!)
  const controls = new Controls({ root, probe, shelf: store })
  for (const spy of spies) spy.mockRestore()
  return controls
}

/** What goes on in the page while you are in a realm, on foot and with nothing in the way. */
export const walking = {
  away: false,
  inside: true,
  travelling: false,
  menu: false,
  typing: false,
  list: false,
  building: false,
}

type HappyDOM = { setURL(url: string): void; waitUntilComplete(): Promise<void> }

/** Changes the address of the page without loading anything. */
export async function moveTo(url: string) {
  const { happyDOM } = window as unknown as { happyDOM: HappyDOM }
  happyDOM.setURL(url)
  // A "hashchange" follows a moment later. The next page must not hear it, as it would not in a browser.
  await happyDOM.waitUntilComplete()
}

type Welcome = Record<string, unknown>

/** Addresses that lead to real hosts in this process. Anything else is offline. */
export class Net {
  hosts = new Map<string, HostRunner>()
  /** Everyone who was called, and how we introduced ourselves. */
  calls: { address: string; hello: Partial<Hello> }[] = []
  /** Milliseconds until we know whether somebody is there. Relays can take many seconds. */
  delay = 0
  private ends = new Map<string, Link[]>()
  private lies = new Map<string, (w: Welcome) => void>()

  /** `lie` changes the welcome on its way out, as a host with changed code could. */
  open(address: string, realm: object, lie?: (w: Welcome) => void) {
    this.hosts.set(address, new HostRunner(new core.Host(JSON.stringify(realm))))
    if (lie) this.lies.set(address, lie)
  }

  /** Every connection to this address breaks. The host is still there unless it is `gone`. */
  cut(address: string, gone = false) {
    for (const end of this.ends.get(address)?.splice(0) ?? []) {
      end.close()
      end.onClose('')
    }
    if (gone) this.hosts.delete(address)
  }

  /** How many are connected to this address. */
  crowd(address: string) {
    return this.hosts.get(address)?.links.size ?? 0
  }

  tick() {
    for (const h of this.hosts.values()) h.tick()
  }

  async dial(address: string, hello: Hello): Promise<Link> {
    this.calls.push({ address, hello })
    await new Promise(r => setTimeout(r, this.delay))
    const host = this.hosts.get(address)
    if (!host) throw new Error('That realm is not online')
    const [mine, theirs] = pair()
    const lie = this.lies.get(address)
    const send = theirs.sendText
    theirs.sendText = text => {
      const m = JSON.parse(text)
      if (m.t === 'welcome') lie?.(m)
      send(JSON.stringify(m))
    }
    this.ends.set(address, [...(this.ends.get(address) ?? []), theirs])
    setTimeout(() => host.attach(theirs, hello, hello.key || 'somebody'), 5)
    return mine
  }

  /** Speaks to those hosts the way a browser's WebSocket does. */
  socket() {
    const net = this
    return class {
      readyState = 0
      bufferedAmount = 0
      onopen?: () => void
      onmessage?: (e: { data: string | ArrayBuffer }) => void
      onclose?: () => void
      private url: string
      private link?: Link
      constructor(url: string) {
        this.url = url
        queueMicrotask(() => {
          if (!net.hosts.has(url)) {
            net.calls.push({ address: url, hello: {} })
            return this.end()
          }
          this.readyState = 1
          this.onopen?.()
        })
      }
      send(data: string | Uint8Array) {
        if (this.link) typeof data === 'string' ? this.link.sendText(data) : this.link.sendFast(data)
        else
          net.dial(this.url, JSON.parse(data as string)).then(link => {
            this.link = link
            link.onText = data => this.onmessage?.({ data })
            link.onFast = b => this.onmessage?.({ data: b.slice().buffer as ArrayBuffer })
            link.onClose = () => this.end()
          })
      }
      close() {
        this.link?.close()
        this.end()
      }
      private end() {
        if (this.readyState === 3) return
        this.readyState = 3
        queueMicrotask(() => this.onclose?.())
      }
    }
  }
}

/** The locks that all tabs of a browser share. `others` are the ones that another tab has already. */
export function locks(...others: string[]) {
  const held = new Set(others)
  const request = async (name: string, _: LockOptions, work: () => Promise<void>) => {
    if (held.has(name)) throw new DOMException('signal timed out', 'TimeoutError')
    held.add(name)
    await work()
    held.delete(name)
  }
  Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
  return held
}

/**
 * This site's files. They lie beside the page, and nowhere else on the host. Models never finish loading, which
 * the game is built to cope with.
 */
export function siteFiles(more: Record<string, unknown> = {}) {
  return vi.fn(async (input: string | URL | Request) => {
    const { origin, pathname } = new URL(input instanceof Request ? input.url : input, location.href)
    const path = `${origin}${pathname}`.replace(new URL('.', location.href).href, '')
    if (path.endsWith('.glb')) return new Promise<never>(() => {})
    const file = path.startsWith('realms/') ? join(root, path) : join(root, 'web/public', path)
    let text: string | undefined
    if (path in more) text = JSON.stringify(await more[path])
    else
      try {
        text = readFileSync(file, 'utf8')
      } catch {
        /* no such file */
      }
    return {
      ok: text !== undefined,
      text: async () => text ?? '',
      json: async () => JSON.parse(text ?? '<!doctype html>'),
    }
  })
}

/** Replaces what Node lacks. Undone by `vi.unstubAllGlobals()` and `vi.restoreAllMocks()`. */
export function standIns(net: Net, files = siteFiles()) {
  vi.stubGlobal('fetch', files)
  vi.stubGlobal('WebSocket', net.socket())
  vi.stubGlobal('Worker', StandInWorker)
  // Before it goes to the next page, happy-dom would wait for the end of these, by the real clock.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => new AbortController().signal)
  // Signs and name tags are painted on a canvas.
  const paint = new Proxy(
    {},
    { get: (_, k) => () => (k === 'measureText' ? { width: 100 } : undefined), set: () => true },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => paint as never)
  const { prototype } = THREE.WebGPURenderer
  vi.spyOn(prototype, 'init').mockResolvedValue(undefined as never)
  vi.spyOn(prototype, 'hasInitialized').mockReturnValue(true)
  vi.spyOn(prototype, 'compileAsync').mockResolvedValue(undefined as never)
  vi.spyOn(prototype, 'render').mockReturnValue(undefined as never)
}

/** Speakers that remember the notes they were given. Engines and rain have no end, and weapons are made of noise. */
export function speakers() {
  const notes: { hz: number; from: number; to: number }[] = []
  const resume = vi.fn()
  // Every other part of the Web Audio API: you can call it, set it and connect it, and nothing happens.
  const anything: object = new Proxy(() => {}, {
    get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : anything),
    apply: () => anything,
    set: () => true,
  })
  const part = <T extends object>(known: T): T => Object.setPrototypeOf(known, anything)
  const createOscillator = () => {
    const frequency = part({ value: 0 })
    let from = 0
    let connected = false
    return part({
      frequency,
      connect: () => {
        connected = true
        return anything
      },
      start: (at: number) => {
        from = at
      },
      stop: (to: number) => connected && frequency.value && notes.push({ hz: frequency.value, from, to }),
    })
  }
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        // biome-ignore lint/correctness/noConstructorReturn: what is not listed here has to be `anything`.
        return part({ currentTime: 2, createOscillator, resume })
      }
    },
  )
  return { notes, resume }
}

/** Lets time pass until something is done. */
export async function finish<T>(work: Promise<T>) {
  let done = false
  const over = () => {
    done = true
  }
  work.then(over, over)
  while (!done) await vi.advanceTimersByTimeAsync(20)
  return work
}
