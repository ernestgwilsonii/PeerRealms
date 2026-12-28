// @vitest-environment happy-dom
/** The small helpers that everything on the page is made with. */
import { describe, expect, it, vi } from 'vitest'
import { $, attribute, complain, el, write } from '../../../web/src/app/dom.ts'

const evil = '<img src=x onerror=alert(1)>'

it('an element keeps as text what strangers wrote, and takes its other properties as they are', () => {
  const chosen = vi.fn()
  const b = el('button', evil, { type: 'button', className: 'main', onclick: chosen })
  b.click()
  expect([b.textContent, b.children.length, b.type, b.className]).toEqual([evil, 0, 'button', 'main'])
  expect(chosen).toHaveBeenCalledOnce()
  expect(el('p').textContent).toBe('')
})

it('an attribute is there for as long as it has a value, and an empty one is a value', () => {
  const b = el('button')
  const values = [evil, '', undefined, undefined].map(value => {
    attribute(b, 'aria-label', value)
    return b.getAttribute('aria-label')
  })
  expect(values).toEqual([evil, '', null, null])
})

describe('the words on a button', () => {
  /** What somebody sees, in order. */
  const seen = (b: HTMLElement) =>
    [...b.children].filter(e => !(e as HTMLElement).hidden).map(e => `${e.localName} ${e.textContent}`)

  it('are what it does, the key for it, and a line about it, as far as there are any', () => {
    const [full, short] = [el('button'), el('button')]
    write(full, { small: 'Cellar door, 1.5 m away', kbd: 'E', span: evil })
    write(short, { span: 'Jump', kbd: '' })
    expect(seen(full)).toEqual([`span ${evil}`, 'kbd E', 'small Cellar door, 1.5 m away'])
    expect(short.innerHTML).toBe('<span>Jump</span>')
  })

  it('stay in the same pieces while they change, go and come back, or a browser would forget a press on them', () => {
    const b = el('button')
    write(b, { span: 'Open door', kbd: 'E', small: 'Locked' })
    const pieces = [...b.children]
    write(b, { span: 'Close door' })
    expect(seen(b)).toEqual(['span Close door'])
    write(b, { span: 'Open door', kbd: 'X', small: 'Cellar door' })
    expect(seen(b)).toEqual(['span Open door', 'kbd X', 'small Cellar door'])
    expect([...b.children].map(e => pieces.indexOf(e))).toEqual([0, 1, 2])
  })

  it('are not written again when they are the same as before', () => {
    const b = el('button')
    const text = () => b.firstElementChild!.firstChild
    write(b, { span: 'Jump' })
    const before = text()
    write(b, { span: 'Jump' })
    expect(text()).toBe(before)
  })
})

it('a complaint about a field keeps its form from being sent, until somebody types there', () => {
  document.body.innerHTML = '<form><input id="address"></form>'
  const field = $<HTMLInputElement>('address')
  const shown = vi.spyOn(field, 'reportValidity')
  const sent = vi.fn(() => false)
  field.form!.onsubmit = sent
  for (const why of ['That is not an address', 'Nobody lives there']) {
    vi.clearAllMocks()
    complain(field, why)
    expect([field.validationMessage, shown.mock.calls.length]).toEqual([why, 1])
    field.form!.requestSubmit()
    expect(sent).not.toHaveBeenCalled()
    field.dispatchEvent(new Event('input'))
    field.form!.requestSubmit()
    expect(sent).toHaveBeenCalledOnce()
  }
})
