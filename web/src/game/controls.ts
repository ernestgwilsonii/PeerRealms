/** Keyboard + mouse, touch, and gamepad, merged into one intent. */
import { isTouch } from './quality.ts'

export const JUMP = 1
export const RUN = 2

/** The keys that the game keeps to itself. The browser would scroll, search, or type a T into the chat that T opens. */
const ours = /^(Key|Digit|Arrow|Space|Enter|Backspace)/

export class Controls {
  yaw = 0
  pitch = -0.18
  zoom = 5.5
  enabled = false
  /** When the player last looked around, so the chase camera can wait. */
  looked = 0
  private padUse = false
  keys = new Set<string>()
  onKey: (code: string) => void = () => {}
  onClick: (button: number) => void = () => {}
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }
  private look = { id: -1, x: 0, y: 0 }
  private touchJump = false

  constructor(el: HTMLElement) {
    const turn = (dx: number, dy: number, k: number) => {
      this.looked = performance.now()
      this.yaw -= dx * k
      this.pitch = Math.max(-1.45, Math.min(1.2, this.pitch - dy * k))
    }
    addEventListener('keydown', e => {
      const at = e.target as HTMLElement
      // Ctrl, Alt and Cmd mean the browser, not the game.
      if (!this.enabled || e.ctrlKey || e.altKey || e.metaKey || at.closest('input, textarea, select')) return
      // Whoever plays without a mouse presses the buttons with these.
      if (at.closest('button') && ['Enter', 'Space'].includes(e.code)) return
      if (ours.test(e.code)) e.preventDefault()
      if (!e.repeat) this.onKey(e.code)
      this.keys.add(e.code)
    })
    addEventListener('keyup', e => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    if (!isTouch) {
      el.addEventListener('mousedown', e => {
        if (!this.enabled) return
        if (document.pointerLockElement !== el) return void el.requestPointerLock()?.catch?.(() => {})
        this.onClick(e.button)
      })
      el.addEventListener('contextmenu', e => e.preventDefault())
      addEventListener('mousemove', e => {
        if (document.pointerLockElement === el) turn(e.movementX, e.movementY, 0.0022)
      })
      el.addEventListener(
        'wheel',
        e => {
          this.zoom = Math.max(0, Math.min(14, this.zoom + Math.sign(e.deltaY) * 0.8))
        },
        { passive: true },
      )
    }

    // Left half of the screen: a stick that appears under your thumb. Right: look.
    const base = document.getElementById('stick')!
    const knob = base.firstElementChild as HTMLElement
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || !this.enabled) return
      el.setPointerCapture(e.pointerId)
      if (e.clientX < innerWidth * 0.42 && this.stick.id < 0) {
        this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 }
        base.style.cssText = `display:block;left:${e.clientX}px;top:${e.clientY}px`
        knob.style.transform = ''
      } else if (this.look.id < 0) this.look = { id: e.pointerId, x: e.clientX, y: e.clientY }
    })
    el.addEventListener('pointermove', e => {
      if (e.pointerId === this.stick.id) {
        let dx = e.clientX - this.stick.ox,
          dy = e.clientY - this.stick.oy
        const d = Math.hypot(dx, dy),
          max = 56
        if (d > max) {
          dx *= max / d
          dy *= max / d
        }
        this.stick.x = dx / max
        this.stick.y = dy / max
        knob.style.transform = `translate(${dx}px,${dy}px)`
      } else if (e.pointerId === this.look.id) {
        turn(e.clientX - this.look.x, e.clientY - this.look.y, 0.0058)
        this.look.x = e.clientX
        this.look.y = e.clientY
      }
    })
    const up = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) {
        this.stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 }
        base.style.display = 'none'
      }
      if (e.pointerId === this.look.id) this.look.id = -1
    }
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    const jump = document.getElementById('jump')!
    jump.addEventListener('pointerdown', e => {
      e.preventDefault()
      this.touchJump = true
    })
    for (const t of ['pointerup', 'pointercancel', 'pointerleave'])
      jump.addEventListener(t, () => {
        this.touchJump = false
      })
  }

  release() {
    this.keys.clear()
    this.touchJump = false
    if (document.pointerLockElement) document.exitPointerLock()
  }

  /** Sampled once per simulation step. */
  read() {
    if (!this.enabled) return { x: 0, z: 0, buttons: 0 }
    const k = (...c: string[]) => (c.some(c => this.keys.has(c)) ? 1 : 0)
    let x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft') + this.stick.x
    let z = k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp') + this.stick.y
    let buttons = 0
    if (k('Space') || this.touchJump) buttons |= JUMP
    if (k('ShiftLeft', 'ShiftRight') || Math.hypot(this.stick.x, this.stick.y) > 0.92) buttons |= RUN
    const pad = navigator.getGamepads?.()[0]
    if (pad) {
      const dead = (v: number) => (Math.abs(v) < 0.14 ? 0 : v)
      x += dead(pad.axes[0])
      z += dead(pad.axes[1])
      this.yaw -= dead(pad.axes[2] ?? 0) * 0.045
      this.pitch = Math.max(-1.45, Math.min(1.2, this.pitch - dead(pad.axes[3] ?? 0) * 0.032))
      if (dead(pad.axes[2] ?? 0) || dead(pad.axes[3] ?? 0)) this.looked = performance.now()
      if (pad.buttons[2]?.pressed && !this.padUse) this.onKey('KeyE')
      this.padUse = !!pad.buttons[2]?.pressed
      if (pad.buttons[0]?.pressed) buttons |= JUMP
      if (pad.buttons[10]?.pressed || pad.buttons[7]?.pressed) buttons |= RUN
    }
    const l = Math.hypot(x, z)
    if (l > 1) {
      x /= l
      z /= l
    }
    return { x, z, buttons }
  }
}
