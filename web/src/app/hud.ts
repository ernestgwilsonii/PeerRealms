/** Words over the game: hints, chat, the cover between realms, and the line of numbers under the realm's name. */
import type { Session } from '../game/session.ts'
import { $, el } from './dom.ts'

let hintTimer: ReturnType<typeof setTimeout>
export function hint(text: string, ms = 2600) {
  $('hint').textContent = text
  $('hint').classList.add('on')
  clearTimeout(hintTimer)
  hintTimer = setTimeout(() => $('hint').classList.remove('on'), ms)
}

/** These words are no longer true. Others that have taken their place stay. */
export function unsaid(text: string) {
  if ($('hint').textContent === text) hint('', 0)
}

/** A line of chat, or a remark when nobody said it. */
export function log(text: string, name = '', color = '') {
  const line = el('p')
  if (name) {
    const who = el('b')
    who.style.color = color
    // Each by itself, or a name in Hebrew or Arabic pulls the marks and numbers after it to its other side.
    who.append(el('bdi', name), ': ')
    line.append(who, el('bdi', text))
  } else {
    line.className = 'note'
    line.textContent = text
  }
  $('log').append(line)
  while ($('log').children.length > 7) $('log').firstChild!.remove()
  setTimeout(() => line.remove(), 20_000)
}

/**
 * Covers the screen while realms change, or uncovers it. Done when nothing shows through. With `stop`, a button
 * comes up after a moment, for whoever does not want to wait any longer.
 */
export async function fade(on: boolean, text = '', stop?: () => void) {
  if (on) $('fade-text').textContent = text
  $('stop').hidden = !stop
  $('stop').onclick = stop ?? null
  $('fade').classList.toggle('on', on)
  await new Promise(r => setTimeout(r, on ? 280 : 0))
}

/** Names the realm you have just entered. */
export function showRealm(s: Session) {
  $('realm-name').textContent = s.realm.name
  $('map').hidden = !s.town
  $('log').replaceChildren()
}

/** `speed` in metres per second when you are in a car, and its gear when you drive it. */
export function statsLine(fps: number, ping: number, players: number, speed?: number, gear?: 'D' | 'R') {
  const kmh = `${Math.round(Math.abs(speed ?? 0) * 3.6)} km/h`
  if (speed !== undefined) return gear ? `${gear === 'R' ? 'Reverse' : 'Drive'} · ${kmh}` : kmh
  // What matters most comes first: on a narrow screen there is no room for the end.
  return `${players} player${players === 1 ? '' : 's'} · ${fps} fps · ${ping} ms`
}

/** The numbers under the name of the realm. */
export function showStatus(s: Session, fps: number, gear?: 'D' | 'R') {
  $('stats').textContent = statsLine(fps, s.ping, s.players.size, s.driving && (s.objects.mine?.speed ?? 0), gear)
}

/** The crosshair of a weapon, `open` so many pixels wide. Without a number it is only the dot. */
export function crosshair(open?: number) {
  const cross = $('cross')
  cross.classList.toggle('armed', open !== undefined)
  if (open !== undefined) cross.style.setProperty('--open', open.toFixed(1))
}

/** Your shot has hit a target. */
export function showHit() {
  const cross = $('cross')
  cross.classList.remove('hit')
  void cross.offsetWidth // or a second hit would not start it again
  cross.classList.add('hit')
  // Or it would start again each time the game comes back from behind a window.
  cross.onanimationend = () => cross.classList.remove('hit')
}

/** A short word about you in the middle of the picture: that you cannot stand up here, for example. */
export function state(text: string) {
  const line = $('state')
  if (line.textContent !== text) line.textContent = text
}
