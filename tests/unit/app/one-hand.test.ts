/** The style sheet for one hand. What it looks like has to be looked at, but whom it is for can be read. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { root } from '../../helpers/core.ts'

const read = (file: string) => readFileSync(join(root, 'web', file), 'utf8')

/** Only a comma outside of all brackets begins another one. */
function split(selectors: string) {
  const all = ['']
  let depth = 0
  for (const c of selectors) {
    if (c === '(') depth++
    if (c === ')') depth--
    if (c === ',' && !depth) all.push('')
    else all[all.length - 1] += c
  }
  return all.map(selector => selector.trim())
}

/** Every selector in it, and what it stands in. */
function selectorsOf(css: string) {
  const found: { selector: string; within: string[] }[] = []
  const within: string[] = []
  let words = ''
  for (const c of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (!'{};'.includes(c)) {
      words += c
      continue
    }
    const name = words.trim()
    words = ''
    if (c === '}') within.pop()
    if (c !== '{') continue
    if (!name.startsWith('@')) for (const selector of split(name)) found.push({ selector, within: [...within] })
    within.push(name)
  }
  return found
}

it('can tell what a style sheet is about', () => {
  const css =
    '/* a, b { */ .a :is(b, :not(c, d) e), .d { top: 0; } @media (x) { @media (y) { .e { top: 0 } } } .f { top: 0 }'
  expect(selectorsOf(css)).toEqual([
    { selector: '.a :is(b, :not(c, d) e)', within: [] },
    { selector: '.d', within: [] },
    { selector: '.e', within: ['@media (x)', '@media (y)'] },
    { selector: '.f', within: [] },
  ])
})

it('changes nothing for two hands, and nothing without a touch screen', () => {
  const all = selectorsOf(read('src/one-hand.css'))
  expect(all.length).toBeGreaterThan(50)
  expect(all.filter(({ selector }) => !/^\.one-hand(?![\w-])/.test(selector))).toEqual([])
  expect(all.filter(({ within }) => within[0] !== '@media (any-pointer: coarse)')).toEqual([])
})

it('comes after the others, whose rules it has to win against', () => {
  const sheets = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(([, file]) => file)
  expect(sheets.length).toBeGreaterThan(1)
  expect(sheets.at(-1)).toBe('./src/one-hand.css')
})

it('knows both hands by what the page says about them', () => {
  const css = read('src/one-hand.css')
  const hands = [...css.matchAll(/\[data-hand="?(\w+)"?\]/g)].map(([, hand]) => hand)
  expect(new Set(hands)).toEqual(new Set(['left', 'right']))
  expect(read('src/main.ts')).toMatch(/classList\.toggle\('one-hand'/)
})
