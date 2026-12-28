// @vitest-environment happy-dom
/** The parts of the window with the settings: each shows what is set, and changes it at once. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { button, check, choose, type Part, slide, words } from '../../../web/src/app/form.ts'

const set = vi.fn()
/** What is set at the moment, as the settings keep it. */
let now: unknown

beforeEach(() => {
  set.mockReset()
  document.body.replaceChildren()
})

/** Puts it on the page, as the window does. */
function shown(part: Part) {
  document.body.append(part.e)
  part.sync()
  return part
}
/** The settings take over what is chosen, and then every part has to look again. */
const takes = (part: Part) =>
  set.mockImplementation(v => {
    now = v
    part.sync()
  })
const inputs = ({ e }: Part) => [...e.querySelectorAll('input')]
/** What a screen reader calls each field, and what a finger can press besides the field itself. */
const names = (part: Part) => inputs(part).map(input => [...input.labels!].map(label => label.textContent).join())
/** A finger on a slider: the browser tells about every step. */
function drag(input: HTMLInputElement, to: number) {
  input.value = String(to)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('one of several', () => {
  const stick = () =>
    choose(
      'The stick',
      [
        { value: 'floating', text: 'follows your thumb', picture: () => document.createElement('svg') },
        { value: 'fixed', text: 'stays in its place' },
      ],
      () => now as string,
      set,
    )
  const chosen = (part: Part) => inputs(part).map(input => input.checked)
  beforeEach(() => {
    now = 'floating'
  })

  it('says what it is about, what there is to choose and what is set', () => {
    const part = shown(stick())
    expect(part.e.querySelector('legend')!.textContent).toBe('The stick')
    expect(names(part)).toEqual(['follows your thumb', 'stays in its place'])
    expect(chosen(part)).toEqual([true, false])
    // The picture is above the words, and only where there is one.
    const pieces = [...part.e.querySelectorAll('label')].map(label => [...label.children].map(e => e.localName))
    expect(pieces.join(' or ')).toBe('input,svg,span or input,span')
  })

  it('changes once, as soon as somebody presses the words', () => {
    const part = shown(stick())
    takes(part)
    part.e.querySelectorAll('span')[1].click()
    expect(set.mock.calls).toEqual([['fixed']])
    expect(chosen(part)).toEqual([false, true])
  })

  it('leaves another question with the same answers alone', () => {
    const [upright, sideways] = [stick(), stick()].map(shown)
    inputs(upright)[1].click()
    expect([upright, sideways].map(chosen)).toEqual([
      [false, true],
      [true, false],
    ])
  })
})

it('a tick shows what is set, and changes when somebody presses the box or the words', () => {
  now = true
  const part = shown(check('Vibration', () => now as boolean, set))
  takes(part)
  const [box] = inputs(part)
  expect([names(part), box.checked]).toEqual([['Vibration'], true])
  box.click()
  expect(box.checked).toBe(false)
  part.e.querySelector('span')!.click()
  expect(set.mock.calls).toEqual([[false], [true]])
  expect(box.checked).toBe(true)
})

describe('a slider', () => {
  const size = (say?: (v: number) => string) => slide('Size', [0.2, 4, 0.05], () => now as number, set, say)
  const said = (part: Part) => part.e.querySelector('output')!.textContent

  it.each([
    [0.35, '35 %', undefined],
    // Computers make a little less of this one.
    [1.15, '115 %', undefined],
    [2, '2 metres', (v: number) => `${v} metres`],
  ])('says %f as "%s", to eyes and to ears', (v, says, say) => {
    now = v
    const part = shown(size(say))
    const [{ min, max, step, valueAsNumber, ariaValueText }] = inputs(part)
    expect({ min, max, step, valueAsNumber }).toEqual({ min: '0.2', max: '4', step: '0.05', valueAsNumber: v })
    expect([said(part), ariaValueText]).toEqual([says, says])
  })

  it('follows a finger with a number for every step, and nothing is replaced under it', () => {
    now = 1
    const part = shown(size())
    takes(part)
    const [input] = inputs(part)
    const pieces = [...part.e.children]
    input.focus()
    for (const to of [1.05, 1.1, 1.3]) {
      drag(input, to)
      expect([input.valueAsNumber, said(part)]).toEqual([to, `${Math.round(to * 100)} %`])
    }
    expect(set.mock.calls).toEqual([[1.05], [1.1], [1.3]])
    expect([...part.e.children]).toEqual(pieces)
    expect(document.activeElement).toBe(input)
  })

  it('has a name of its own, also beside another one', () => {
    now = 1
    const all = [size(), size()].map(shown)
    const ids = all.flatMap(inputs).map(input => input.id)
    expect(new Set(ids).size).toBe(2)
    expect(all.flatMap(names)).toEqual(['Size', 'Size'])
    expect(all.map(({ e }) => e.querySelector('output')!.getAttribute('for'))).toEqual(ids)
  })
})

it('shows what is really set after a wish that the settings did not take', () => {
  now = 1
  const options = ['1', '2'].map(value => ({ value, text: value }))
  const parts = [
    choose('a', options, () => String(now), set),
    check('b', () => now === 1, set),
    slide('c', [0, 4, 1], () => now as number, set),
  ].map(shown)
  const all = () => parts.flatMap(inputs).map(input => (input.type === 'range' ? input.value : input.checked))
  const [, second, box, slider] = parts.flatMap(inputs)
  second.click()
  box.click()
  drag(slider, 3)
  expect(all()).toEqual([false, true, false, '3'])
  for (const part of parts) part.sync()
  expect(all()).toEqual([true, false, true, '1'])
})

it('a button acts once for each press, sends no form, and shows which one matters most', () => {
  const all = [button('Swap', set), button('Save', set, true)].map(part => shown(part).e as HTMLButtonElement)
  all[0].click()
  expect(set).toHaveBeenCalledTimes(1)
  expect(all.map(e => [e.textContent, e.className, e.type])).toEqual([
    ['Swap', '', 'button'],
    ['Save', 'main', 'button'],
  ])
})

it('a button writes its words anew only when they are others', () => {
  now = 'On'
  const part = shown(button(() => now as string, set))
  const piece = part.e.firstChild
  part.sync()
  expect(part.e.firstChild).toBe(piece)
  now = 'Off'
  part.sync()
  expect(part.e.textContent).toBe('Off')
})

it('a sentence says what is true now', () => {
  now = 'left'
  const parts = [words('Nothing is sent.'), words(() => `The stick is on the ${now}.`)].map(shown)
  now = 'right'
  for (const part of parts) part.sync()
  expect(parts.map(({ e }) => e.textContent)).toEqual(['Nothing is sent.', 'The stick is on the right.'])
})

it('what strangers have written stays text, for example the name of a gamepad', () => {
  const evil = '<img src=x onerror=alert(1)>'
  const slider = [() => 1, set, () => evil] as const
  const parts = [
    choose(evil, [{ value: 'a', text: evil }], () => 'a', set),
    check(evil, () => true, set),
    slide(evil, [0, 1, 1], ...slider),
    button(evil, set),
    words(evil),
  ].map(shown)
  expect(document.querySelector('img')).toBeNull()
  expect(parts.map(({ e }) => e.textContent!.split(evil).length - 1)).toEqual([2, 1, 2, 1, 1])
})
