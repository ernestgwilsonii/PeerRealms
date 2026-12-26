/** Small helpers for the page. The ids are in web/index.html. */

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

/** Makes an element. `text` stays text, never HTML: much of what we show was written by strangers. */
export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { textContent: text }, props)

/** Points at a field and says what is wrong with it, until somebody types there. */
export function complain(field: HTMLInputElement, why: string) {
  field.oninput = () => field.setCustomValidity('')
  field.setCustomValidity(why)
  field.reportValidity()
}
