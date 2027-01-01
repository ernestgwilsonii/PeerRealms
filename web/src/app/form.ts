/**
 * Parts of a window with settings. Each shows what is set and changes it. They are made once and then only told to
 * look again, so nothing is replaced under a finger that is moving a slider.
 */
import { el, say } from './dom.ts'

export interface Part {
  e: HTMLElement
  /** Shows what is set now. */
  sync(): void
}

let count = 0
const unique = () => `field-${++count}`

export interface Option<T> {
  value: T
  text: string
  /** A picture above the words. */
  picture?: () => Element
}

/** One of several, all of them in sight. */
export function choose<T extends string>(label: string, options: Option<T>[], get: () => T, set: (v: T) => void): Part {
  const name = unique()
  const e = el('fieldset', '', { className: 'choose' })
  const inputs = options.map(({ value, text, picture }) => {
    const input = el('input', '', { type: 'radio', name, value, onchange: () => set(value) })
    const line = el('label')
    line.append(input, ...(picture ? [picture()] : []), el('span', text))
    return { input, line }
  })
  e.append(el('legend', label), ...inputs.map(i => i.line))
  return {
    e,
    sync() {
      const now = get()
      for (const { input } of inputs) input.checked = input.value === now
    },
  }
}

export function check(label: string, get: () => boolean, set: (v: boolean) => void): Part {
  const input = el('input', '', { type: 'checkbox', onchange: () => set(input.checked) })
  const e = el('label', '', { className: 'check' })
  e.append(input, el('span', label))
  return {
    e,
    sync() {
      input.checked = get()
    },
  }
}

export const percent = (v: number) => `${Math.round(v * 100)} %`

/** `words` says what a number means. The two buttons are only there for one thumb. See windows.css. */
export function slide(
  label: string,
  [min, max, step]: readonly [number, number, number],
  get: () => number,
  set: (v: number) => void,
  words = percent,
): Part {
  const id = unique()
  const input = el('input', '', { type: 'range', id, min: `${min}`, max: `${max}`, step: `${step}` })
  const value = el('output', '', { htmlFor: id } as object)
  input.oninput = () => set(input.valueAsNumber)
  const by = (text: string, ariaLabel: string, step: 'stepUp' | 'stepDown') =>
    el('button', text, {
      type: 'button',
      ariaLabel,
      onclick: () => {
        input[step]()
        set(input.valueAsNumber)
      },
    })
  const e = el('div', '', { className: 'slide' })
  e.append(
    el('label', label, { htmlFor: id }),
    value,
    input,
    by('−', `${label}: less`, 'stepDown'),
    by('+', `${label}: more`, 'stepUp'),
  )
  return {
    e,
    sync() {
      input.value = String(get())
      say(value, words(get()))
      input.ariaValueText = words(get())
    },
  }
}

export function button(text: string | (() => string), act: () => void, main = false): Part {
  const e = el('button', '', { type: 'button', onclick: act, className: main ? 'main' : '' })
  return {
    e,
    sync() {
      say(e, typeof text === 'string' ? text : text())
    },
  }
}

/** Without any words it takes no room. Small letters are for what most people need not read. */
export const words = (text: string | (() => string), small = true): Part => {
  const e = el('p', '', { className: small ? 'fine' : '' })
  return {
    e,
    sync() {
      const now = typeof text === 'string' ? text : text()
      say(e, now)
      e.hidden = !now
    },
  }
}

/** A part that is only there at times. It is hidden and not taken out, so it is still the same when it comes back. */
export const when = (there: () => boolean, part: Part): Part => ({
  e: part.e,
  sync() {
    const now = there()
    part.e.hidden = !now
    if (now) part.sync()
  },
})
