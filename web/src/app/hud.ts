/** Words over the game: hints, chat, the cover between realms, and the line of numbers under the realm's name. */
import { isTouch } from '../game/quality.ts'
import type { Session } from '../game/session.ts'
import { $, el } from './dom.ts'

let hintTimer: ReturnType<typeof setTimeout>
export function hint(text: string, ms = 2600) {
  $('hint').textContent = text
  $('hint').classList.add('on')
  clearTimeout(hintTimer)
  hintTimer = setTimeout(() => $('hint').classList.remove('on'), ms)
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
  $('b-build').hidden = !s.canBuild
  $('map').hidden = !s.town
  $('log').replaceChildren()
}

/** `speed` in metres per second when you are in a car. */
export function statsLine(fps: number, ping: number, players: number, speed?: number) {
  const last =
    speed === undefined ? `${players} player${players === 1 ? '' : 's'}` : `${Math.round(Math.abs(speed) * 3.6)} km/h`
  return `${fps} fps · ${ping} ms · ${last}`
}

/** The numbers, and what the car buttons would do right now. */
export function showStatus(s: Session, fps: number) {
  const car = s.driving
  const use = $('use')
  use.hidden = !car && !s.client.car_near()
  use.textContent = (car ? 'Get out' : 'Drive') + (isTouch ? '' : ' (E)')
  $('jump').textContent = car ? 'Brake' : 'Jump'
  $('stats').textContent = statsLine(fps, s.ping, s.players.size, car && (s.objects.mine?.speed ?? 0))
}
