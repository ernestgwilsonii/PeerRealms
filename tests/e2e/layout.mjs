/** Whether the buttons fit: on every screen, on both sides, whatever is going on. */

/**
 * Screens to try, upright and lying on their side, as somebody holds a phone. `covered` is made up so that no edge is
 * like the one across from it: what is measured from the wrong side shows then.
 */
export const screens = [
  { width: 320, height: 568, covered: {} },
  { width: 390, height: 664, covered: { bottom: 12 } },
  { width: 390, height: 844, covered: { top: 47, bottom: 34 } },
  { width: 430, height: 932, covered: { top: 59, bottom: 34, left: 8 } },
  // An iPhone 17 Pro Max with the game on its Home Screen, here and below.
  { width: 440, height: 956, covered: { top: 62, bottom: 34 } },
  { width: 568, height: 320, covered: { left: 20, bottom: 21 } },
  { width: 844, height: 390, covered: { left: 59, bottom: 21 } },
  { width: 844, height: 390, covered: { right: 59, bottom: 21 } },
  { width: 874, height: 292, covered: { left: 62, right: 62, bottom: 20 } },
  { width: 932, height: 430, covered: { left: 12, right: 59, bottom: 21 } },
  { width: 956, height: 440, covered: { left: 62, right: 62, bottom: 21 } },
]

/** Few sentences of the game are longer than this one. */
const LONG = 'The controller is gone. It may have switched itself off. Turn it on, then press any of its buttons twice.'

/** Runs in the page: what is wrong with the buttons and words that you see, and with `long`, if the game says that. */
export function clashes({ covered, wide, high, long }) {
  const { left, top, right, bottom } = { left: 0, top: 0, right: 0, bottom: 0, ...covered }
  /** @type {NodeListOf<HTMLElement>} */
  const parts = document.querySelectorAll('#hud button, #where, #map, #log')
  const seen = [...parts]
    .filter(e => e.checkVisibility())
    .map(e => ({ e, name: e.dataset.slot || e.id || e.textContent, r: e.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0)
  const found = innerWidth === wide && innerHeight === high ? [] : [`the page is ${innerWidth} x ${innerHeight}`]
  const cross = document.getElementById('cross').getBoundingClientRect()
  for (const [i, { e, name, r }] of seen.entries()) {
    if (r.left < left || r.top < top || r.right > wide - right + 0.5 || r.bottom > high - bottom + 0.5)
      found.push(`${name} is under the edge: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`)
    for (const other of seen.slice(i + 1)) {
      const { r: q } = other
      if (
        Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 &&
        Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1
      )
        found.push(`${name} and ${other.name} lie on each other`)
    }
    if (e.tagName !== 'BUTTON') continue
    // With the ticks that it has round it for whoever aims.
    const near = ([from, to], [first, last]) => first < to + 12 && last > from - 12
    if (near([cross.left, cross.right], [r.left, r.right]) && near([cross.top, cross.bottom], [r.top, r.bottom]))
      found.push(`${name} lies on the crosshair`)
    if (r.width < 47.5 || r.height < 47.5) found.push(`${name} is only ${r.width} x ${r.height}`)
    // What is drawn and what a finger hits have to be the same, in the middle and near all four sides.
    const points = [
      [0.5, 0.5],
      [0.5, 0.08],
      [0.5, 0.92],
      [0.08, 0.5],
      [0.92, 0.5],
    ].map(([x, y]) => [r.left + x * r.width, r.top + y * r.height])
    const misses = points.filter(([x, y]) => document.elementFromPoint(x, y)?.closest('button') !== e)
    if (misses.length) found.push(`a finger on ${name} hits something else at ${misses.length} of 5 points`)
    // Words stay inside the rim, whatever letters this system has.
    const rim = e.clientLeft + 1
    const tight = [...e.children]
      .map(words => ({ said: words.textContent, q: words.getBoundingClientRect() }))
      .filter(({ q }) => q.width && (q.left < r.left + rim || q.right > r.right - rim))
    for (const { said } of tight) found.push(`the words on ${name} do not fit: ${said}`)
    if (e.scrollHeight > r.height + 1) found.push(`the words on ${name} are too high: ${e.textContent}`)
  }
  const hint = document.getElementById('hint')
  const said = hint.textContent
  hint.textContent = long
  const r = hint.getBoundingClientRect()
  hint.textContent = said
  if (r.left < left || r.top < top || r.right > wide - right || r.bottom > high - bottom)
    found.push(`what the game says is under the edge: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`)
  return found
}

/**
 * Runs in the page: the fields that you write in whose letters are too small. Safari zooms into those on an iPhone, and
 * does not go back. Then everything lies beside the finger that touches it.
 */
export const zoomed = () =>
  [...document.querySelectorAll('input, select, textarea')]
    .filter(e => !['checkbox', 'range', 'color'].includes(e.getAttribute('type')))
    .filter(e => Number.parseFloat(getComputedStyle(e).fontSize) < 16)
    .map(e => e.id || e.outerHTML)

/** Runs in the page: what a thumb can touch in this window that is too small, or too near to the next thing. */
export function cramped(root) {
  const all = document.querySelector(root).querySelectorAll('button, a, select, input, label:has(input)')
  const seen = [...all]
    // A box to tick is as good as its whole line.
    .filter(e => e.checkVisibility() && !['checkbox', 'radio'].includes(e.getAttribute('type')))
    .filter(e => e.tagName !== 'LABEL' || e.querySelector('[type="checkbox"], [type="radio"]'))
    .map(e => ({
      name: (e.textContent || e.getAttribute('aria-label') || e.id).slice(0, 30),
      r: e.getBoundingClientRect(),
    }))
  const small = seen.filter(({ r }) => r.width < 47.5 || r.height < 47.5)
  const near = seen.flatMap(({ name, r }, i) =>
    seen.slice(i + 1).flatMap(({ name: other, r: q }) => {
      const x = Math.max(r.left - q.right, q.left - r.right, 0)
      const y = Math.max(r.top - q.bottom, q.top - r.bottom, 0)
      return Math.hypot(x, y) < 7.5 ? [`${name} and ${other} are ${Math.hypot(x, y).toFixed(1)} apart`] : []
    }),
  )
  return [...small.map(({ name, r }) => `${name} is only ${r.width.toFixed(0)} x ${r.height.toFixed(0)}`), ...near]
}

/**
 * Tries all screens with the stick on either side, or in the left hand and in the right one. `named` says what is going
 * on. Leaves the phone upright. The letters of an iPhone are wider than those of the computers that run this, so here
 * they are a little apart.
 */
export async function fits(check, fingers, named) {
  const { page } = fingers
  const wider = await page.addStyleTag({ content: '#pads button { letter-spacing: 0.05em }' })
  for (const { width, height, covered } of screens) {
    const wrong = []
    await fingers.hold(width, height, covered)
    for (const side of ['left', 'right']) {
      await page.evaluate(side => {
        const { layout, preferences, held } = peerrealms.controls
        if (preferences.only) preferences.changeOne({ hand: side })
        else if (layout.side !== side) preferences.swap(held)
      }, side)
      await page.waitForTimeout(120)
      const found = await page.evaluate(clashes, { covered, wide: width, high: height, long: LONG })
      wrong.push(...found.map(what => `${side}: ${what}`))
    }
    check(`${named}, everything fits on ${width} x ${height}`, !wrong.length, wrong)
  }
  await wider.evaluate(e => e.remove())
  await fingers.hold(390, 844, { top: 47, bottom: 34 })
  await page.evaluate(() => {
    const { preferences } = peerrealms.controls
    if (!preferences.only) preferences.change({ side: { upright: 'left', sideways: 'left' } })
  })
  await page.waitForTimeout(120)
}
