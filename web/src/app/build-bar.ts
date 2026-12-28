/** Build mode, and the bar at the bottom of a computer's screen with the pieces to choose from. */
import type * as THREE from 'three/webgpu'
import { type Builder, type Piece, palette } from '../game/build.ts'
import { $, el } from './dom.ts'
import type { Travel } from './travel.ts'

export class BuildBar {
  private builder: Builder
  private travel: Travel
  private camera: THREE.Camera
  private field = el('input', '', { type: 'color', title: 'Colour', ariaLabel: 'Colour' })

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
      b.onclick = () => this.choose(piece)
      b.setAttribute('aria-pressed', String(piece === this.builder.piece))
      bar.append(b)
    }
    return bar
  }

  get piece() {
    return this.builder.piece
  }

  choose(piece: Piece) {
    this.builder.piece = piece
    for (const [i, b] of [...$('pieces').children].entries()) {
      b.setAttribute('aria-pressed', String(palette[i] === piece))
      // Not all of them fit on the screen at once.
      if (palette[i] === piece) b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }

  /** Of the pieces that can have any, as "#rrggbb". */
  get color() {
    return this.builder.color
  }
  set color(color: string) {
    this.builder.color = color
    this.field.value = color
  }

  /** The next piece, or the one before. */
  step(by: number) {
    this.choose(palette[(palette.indexOf(this.piece) + by + palette.length) % palette.length])
  }

  private tools() {
    const bar = el('div', '', { id: 'tools' })
    this.field.value = this.color
    this.field.oninput = () => {
      this.color = this.field.value
    }
    bar.append(
      this.field,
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
