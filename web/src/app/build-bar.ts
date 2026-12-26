/** Build mode, and the bar at the bottom with the pieces to choose from. */
import type * as THREE from 'three/webgpu'
import { type Builder, palette } from '../game/build.ts'
import { isTouch } from '../game/quality.ts'
import { $, el } from './dom.ts'
import { hint } from './hud.ts'
import type { Travel } from './travel.ts'

export class BuildBar {
  private builder: Builder
  private travel: Travel
  private camera: THREE.Camera

  constructor(builder: Builder, travel: Travel, camera: THREE.Camera) {
    this.builder = builder
    this.travel = travel
    this.camera = camera
    $('palette').append(this.pieces(), this.tools())
  }

  private pieces() {
    const bar = el('div', '', { id: 'pieces' })
    for (const piece of palette) {
      const b = el('button')
      b.append(el('b', piece.icon), piece.name)
      b.onclick = () => {
        this.builder.piece = piece
        for (const other of bar.children) other.setAttribute('aria-pressed', String(other === b))
      }
      b.setAttribute('aria-pressed', String(piece === this.builder.piece))
      bar.append(b)
    }
    return bar
  }

  private tools() {
    const bar = el('div', '', { id: 'tools' })
    const color = el('input', '', { type: 'color', value: this.builder.color, title: 'Colour', ariaLabel: 'Colour' })
    color.oninput = () => {
      this.builder.color = color.value
    }
    bar.append(
      color,
      el('button', 'Turn', { onclick: () => this.turn() }),
      el('button', 'Remove', { onclick: () => this.remove() }),
      el('button', 'Place', { onclick: () => this.place() }),
    )
    return bar
  }

  get on() {
    return this.builder.on
  }

  /** Starts or stops building. A realm where you may not build stays in walking mode. */
  set(on: boolean) {
    this.builder.on = on && !!this.travel.session?.canBuild
    $('palette').hidden = !this.on
    $('hud').classList.toggle('building', this.on)
    $('b-build').setAttribute('aria-pressed', String(this.on))
    if (this.on && !isTouch)
      hint(
        'Choose a piece · click to aim, and again to place · right-click to remove · R to turn · Esc frees the mouse',
        6000,
      )
  }

  turn() {
    this.builder.turn = (this.builder.turn + 45) % 360
  }

  place() {
    if (this.travel.session) void this.builder.place(this.travel.session)
  }

  remove() {
    if (this.travel.session) this.builder.remove(this.travel.session, this.camera)
  }
}
