/** Small helpers for the page. The ids are in web/index.html. */

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

/** Makes an element. `text` stays text, never HTML: much of what we show was written by strangers. */
export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { textContent: text }, props)

/** Sets an attribute, or takes it away. */
export const attribute = (e: Element, name: string, value?: string) =>
  value === undefined ? e.removeAttribute(name) : e.setAttribute(name, value)

/** Changes the words only when they are others. Whoever hears the page would be told the same thing again. */
export function say(e: Element, text: string) {
  if (e.textContent !== text) e.textContent = text
}

/**
 * The words on a button, each in a piece of its own, which stays while the words change. A browser forgets a press
 * when the piece that was pressed is gone by the time you let go, and an iPhone forgets the whole finger.
 */
export function write(b: HTMLElement, words: Partial<Record<'span' | 'kbd' | 'small', string>>) {
  for (const tag of ['span', 'kbd', 'small'] as const) {
    const text = words[tag] ?? ''
    let piece = b.querySelector<HTMLElement>(tag)
    if (!piece) {
      if (!text) continue
      piece = el(tag)
      // Without the space, a screen reader makes one word of two.
      if (b.firstChild) b.append(' ')
      b.append(piece)
    }
    say(piece, text)
    piece.hidden = !text
  }
}

/** Points at a field and says what is wrong with it, until somebody types there. */
export function complain(field: HTMLInputElement, why: string) {
  field.oninput = () => field.setCustomValidity('')
  field.setCustomValidity(why)
  field.reportValidity()
}
