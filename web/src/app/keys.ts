/** What the keys, the mouse and the buttons over the game do. Walking and looking are in game/controls.ts. */
import type { Controls } from '../game/controls.ts'
import type { BuildBar } from './build-bar.ts'
import { firstPerson } from './camera.ts'
import { invite } from './dialogs.ts'
import { $ } from './dom.ts'
import type { Home } from './home.ts'
import type { Travel } from './travel.ts'

const emotes = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6']

export function bindKeys(controls: Controls, travel: Travel, home: Home, bar: BuildBar) {
  /** Into the nearest car, or out of this one. */
  const use = () => travel.session?.send({ t: 'use' })
  const build = () => {
    bar.set(!bar.on)
    // You need the mouse to choose a piece.
    if (bar.on) controls.release()
  }

  controls.onKey = code => {
    if (code === 'KeyE') use()
    else if (code === 'KeyB') build()
    else if (code === 'KeyR') bar.turn()
    else if (code === 'KeyX') bar.remove()
    else if (code === 'KeyV') controls.zoom = firstPerson(controls) ? 5.5 : 0
    else if (code === 'KeyM') home.open()
    else if (code === 'Enter' || code === 'KeyT') {
      controls.release()
      $('chat-text').focus()
    } else if (code === 'Backspace') travel.session?.send({ t: 'respawn' })
    else if (emotes.includes(code)) travel.session?.playEmote(emotes.indexOf(code))
  }
  controls.onClick = button => {
    if (button === 0) bar.place()
    if (button === 2) bar.remove()
  }

  $('use').onclick = use
  $('b-build').onclick = build
  $('b-share').onclick = () => void invite(travel, controls)
  $('b-menu').onclick = () => home.open()
  // A button keeps the focus after a click, and the space bar would press it again. Pressed by a key, it may keep it.
  $('hud').addEventListener('click', e => {
    if (e.detail) (e.target as HTMLElement).closest('button')?.blur()
  })
  addEventListener('keydown', e => {
    if ($('home').hidden || !travel.session || !['KeyM', 'Escape'].includes(e.code)) return
    // The M that has just opened the menu is used up, and in a text field it is a letter.
    if (!e.defaultPrevented && !(e.target as HTMLElement).closest('input, select')) home.resume()
  })
  const line = $<HTMLInputElement>('chat-text')
  line.onkeydown = e => {
    if (e.code === 'Escape') line.blur()
  }
  $('chat').onsubmit = e => {
    e.preventDefault()
    if (line.value.trim()) travel.session?.send({ t: 'chat', text: line.value })
    line.value = ''
    line.blur()
  }
}
