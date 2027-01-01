/**
 * Shows what the controls take in, what they make of it, and what comes of that in the simulation, to find out where
 * something goes wrong. It is off until somebody switches it on, and nothing of it leaves the page. Names and what
 * people write are not in it.
 */
import type { Session } from '../game/session.ts'
import { actionIds, actions } from '../input/actions.ts'
import type { Alone } from '../input/alone.ts'
import { DEAD, pace } from '../input/axes.ts'
import { moving } from '../input/context.ts'
import { type Controls, RUN } from '../input/controls.ts'
import { type Rect, views } from '../input/layout.ts'
import { $, el } from './dom.ts'
import { put } from './overlay.ts'
import type { Play } from './play.ts'

/** Milliseconds between two updates of the text. */
const EVERY = 100
const DEGREES = 180 / Math.PI

const n = (v: number, digits = 2) => (v < 0 ? '' : '+') + v.toFixed(digits)
const at = ({ x, y }: { x: number; y: number }) => `${Math.round(x)},${Math.round(y)}`
/** What goes on by itself for a single hand. */
const on = ({ stride, cruise, guide: { goal, turning } }: Alone) =>
  [
    stride.going && `walks on ${stride.going}`,
    cruise.keep && `keeps ${n(cruise.keep, 1)} m/s`,
    cruise.waits && `waits ${cruise.waits}`,
    goal && (goal.far ? 'to the horizon' : `to ${goal.x.toFixed(1)} ${goal.z.toFixed(1)}`),
    turning && `turns ${turning.side < 0 ? 'left' : 'right'}`,
  ]
    .filter(Boolean)
    .join(', ') || 'nothing by itself'

export class Diagnostics {
  /** Also without the setting, because the address of the page asks for it. */
  always = false
  private box?: { all: HTMLElement; text: HTMLElement; marks: HTMLElement }
  private counts: Record<string, number> = {}
  private view = { yaw: 0, pitch: 0 }
  private before?: { x: number; y: number; z: number; at: number }
  private speed = 0
  private drawnAt = 0
  private controls: Controls
  private play: Play
  private stop?: AbortController

  constructor(controls: Controls, play: Play) {
    this.controls = controls
    this.play = play
  }

  /** For each picture. */
  frame(s?: Session, now = performance.now()) {
    if (!this.always && !this.controls.preferences.now.diagnostics) return this.hide()
    const box = this.show()
    if (now - this.drawnAt < EVERY) return
    this.drawnAt = now
    if (s?.position) this.measure(s, now)
    box.text.textContent = this.lines(s, now).join('\n')
    this.mark(box.marks)
  }

  private hide() {
    this.box?.all.remove()
    this.box = undefined
    this.stop?.abort()
    this.stop = undefined
  }

  private show() {
    if (this.box) return this.box
    const all = el('div', '', { id: 'debug', ariaHidden: 'true' })
    const [text, marks] = [el('pre'), el('div')]
    all.append(marks, text)
    document.body.append(all)
    this.box = { all, text, marks }
    this.counts = {}
    this.stop = new AbortController()
    const count = ({ type }: Event) => {
      this.counts[type] = (this.counts[type] ?? 0) + 1
    }
    // What the browser really tells, before anybody makes anything of it.
    for (const type of [
      'pointerdown',
      'pointerup',
      'pointercancel',
      'lostpointercapture',
      'touchstart',
      'touchend',
      'click',
    ])
      $('play').addEventListener(type, count, { capture: true, passive: true, signal: this.stop.signal })
    return this.box
  }

  private measure({ position: { x, y, z } }: Session, now: number) {
    const { before } = this
    if (before) this.speed = Math.hypot(x - before.x, z - before.z) / Math.max(0.001, (now - before.at) / 1000)
    this.before = { x, y, z, at: now }
  }

  private lines(s: Session | undefined, now: number) {
    const { controls, play, counts, view } = this
    const { intents, viewport, look, touch, using, held, told, pads, preferences, moves, alone } = controls
    const { width, height, safe } = viewport.stage
    const { visualViewport: v } = globalThis
    const turned = { yaw: (look.yaw - view.yaw) * -DEGREES, pitch: (look.pitch - view.pitch) * DEGREES }
    this.view = { yaw: look.yaw, pitch: look.pitch }
    const holds = actionIds.filter(id => actions[id].kind === 'hold' && intents.holds(id))
    const { move, turn } = intents
    const pushed = Math.hypot(move.value.x, move.value.y)
    const way = pushed && DEAD + pushed * (1 - DEAD)
    const { current } = play.interact.choice
    const { last, body } = play
    const bodies = Object.entries(body).flatMap(([what, on]) => (on ? [what] : []))
    return [
      `screen ${width}x${height} ${held}, safe ${safe.top} ${safe.right} ${safe.bottom} ${safe.left}`,
      `window ${innerWidth}x${innerHeight}, seen ${v ? `${Math.round(v.width)}x${Math.round(v.height)} at ${at({ x: v.offsetLeft, y: v.offsetTop })} x${v.scale.toFixed(2)}` : '?'}, dots ${devicePixelRatio}`,
      `context ${intents.context}, round ${intents.round}, by ${using.device}, mouse ${controls.mouse.state}`,
      ...(pads.active
        ? [
            `controller ${pads.active.id}, in ${preferences.half === 'both' ? 'both hands' : `the ${preferences.half} hand`}`,
          ]
        : []),
      `events ${
        Object.entries(counts)
          .map(([type, count]) => `${type} ${count}`)
          .join(', ') || 'none yet'
      }`,
      ...[...touch.fingers].map(
        f =>
          `finger ${f.id}: ${f.role}${f.control ? ` ${f.control.id}` : ''}${f.looks ? ' looks' : ''} ${at(f.from)} > ${at(f.at)}${f.round === intents.round ? '' : ' (old)'}`,
      ),
      `move ${n(move.value.x)} ${n(move.value.y)} by ${move.device ?? 'nobody'}${intents.rim ? ', rim' : ''} (${pace(way, (told.buttons & RUN) > 0)}), turn ${n(turn.value.x)} ${n(turn.value.y)}`,
      `look yaw ${n(-look.yaw * DEGREES, 1)} (${n(turned.yaw, 1)}), pitch ${n(look.pitch * DEGREES, 1)} (${n(turned.pitch, 1)}), ${look.late.toFixed(0)} ms after a finger`,
      `held ${holds.join(', ') || 'nothing'}, last ${last ? `${last.id} by ${last.device}, ${((now - last.at) / 1000).toFixed(1)} s ago` : 'none'}`,
      `target ${current ? `${current.id} ${current.distance.toFixed(1)} m` : 'none'}, asked ${play.interact.requests.asked?.what ?? 'nothing'}`,
      `sent x ${n(told.x)} z ${n(told.z)} buttons ${told.buttons}, step ${told.step}`,
      ...(moves ? [`one hand ${moves}, ${on(alone)}`] : []),
      s
        ? `body ${bodies.join(' ') || 'in the air'}, ${this.speed.toFixed(1)} m/s, seat ${s.driving?.seat ?? 'none'}`
        : 'no realm',
    ]
  }

  private mark(marks: HTMLElement) {
    const { layout, touch, viewport, enabled, intents } = this.controls
    const figure = this.controls.figure()
    const { width, height, safe } = viewport.stage
    const zone = (r: Rect, name: string) => {
      const e = el('div', '', { className: `zone ${name}` })
      put(e, r)
      return e
    }
    const dot = ({ x, y }: { x: number; y: number }) => zone({ x: x - 22, y: y - 22, w: 44, h: 44 }, 'finger')
    marks.replaceChildren(
      zone(
        { x: safe.left, y: safe.top, w: width - safe.left - safe.right, h: height - safe.top - safe.bottom },
        'safe',
      ),
      ...(enabled && this.play.onScreen
        ? [
            ...(moving(intents.context) ? [zone(layout.region, 'walk')] : []),
            ...[...views(layout), ...(figure ? [figure] : [])].map(r => zone(r, 'free')),
            ...Object.values(layout.places).map(r => zone(r, 'button')),
          ]
        : []),
      ...[...touch.fingers].map(finger => dot(finger.at)),
    )
  }
}
