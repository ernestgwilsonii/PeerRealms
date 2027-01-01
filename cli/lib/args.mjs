import { Misuse } from './problem.mjs'

/**
 * npm keeps options for itself unless two dashes stand before them, and all that is left is a trace in the
 * environment. It takes --lan for -l -a -n.
 */
export function needDashes(takes = {}, env = process.env) {
  const kept = name =>
    name === 'lan' ? env.npm_config_long && env.npm_config_all : env[`npm_config_${name}`] !== undefined
  const lost = Object.keys(takes).find(kept)
  if (lost) throw new Misuse(`npm kept --${lost} for itself. Two dashes before the options tell it not to.`)
}

/**
 * Sorts what was typed after a command into words and options. `takes` names the options, each with the
 * value it has when nobody types it. That value also says what may follow the option:
 *
 *   true or false  nothing: --lan switches an option on, --no-open switches one off
 *   a number       a number
 *   a function     a number too. It gives the usual one, and is asked only when nobody types another
 *   text           any text
 *
 * `takes.words` is how many plain words the command understands. Left out, it understands none.
 *
 *   readArgs(['My', 'Realm', '--biome', 'snow'], { words: 9, biome: 'meadow' })
 *   gives { words: ['My', 'Realm'], biome: 'snow' }
 *
 * @param {string[]} typed
 * @param {{ words?: number, [option: string]: unknown }} [takes]
 * @returns {Record<string, any>}
 */
export function readArgs(typed, { words: most = 0, ...options } = {}) {
  const found = { words: [] }
  const rest = [...typed]
  while (rest.length) {
    const word = rest.shift()
    const [, no, name, inline] = /^--(no-)?([^=]*)(?:=(.*))?$/s.exec(word) ?? []
    const usual = Object.hasOwn(options, name) ? options[name] : undefined
    if (name === undefined) found.words.push(word)
    else if (typeof usual === 'boolean' && inline === undefined) found[name] = !no
    else if (usual === undefined || typeof usual === 'boolean' || no) throw new Misuse(`There is no option ${word}.`)
    else {
      const value = inline ?? (rest[0]?.startsWith('--') ? '' : rest.shift())
      if (!value) throw new Misuse(`--${name} needs a value.`)
      found[name] = typeof usual === 'string' ? value : Number(value)
      if (Number.isNaN(found[name])) throw new Misuse(`--${name} needs a number, not "${value}".`)
    }
  }
  if (found.words.length > most) throw new Misuse(`"${found.words[most]}" is not expected here.`)
  for (const [name, usual] of Object.entries(options)) found[name] ??= typeof usual === 'function' ? usual() : usual
  return found
}
