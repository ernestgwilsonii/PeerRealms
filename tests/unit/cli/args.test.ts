import { describe, expect, it } from 'vitest'
import { needDashes, readArgs } from '../../../cli/lib/args.mjs'
import { Misuse } from '../../../cli/lib/problem.mjs'

const takes = { words: 2, lan: false, open: true, port: 15150, biome: 'meadow' }
const usual = { words: [], lan: false, open: true, port: 15150, biome: 'meadow' }

describe('what is typed after a command', () => {
  it('may be nothing: every option has its usual value', () => {
    expect(readArgs([], takes)).toEqual(usual)
    expect(takes.words).toBe(2)
  })

  it('may mix words and options in any order', () => {
    const expected = { ...usual, words: ['My Realm', 'two'], lan: true, port: 8000, biome: 'snow' }
    expect(readArgs(['My Realm', '--lan', '--port', '8000', 'two', '--biome', 'snow'], takes)).toEqual(expected)
    expect(readArgs(['--biome=snow', '--port=8000', 'My Realm', 'two', '--lan'], takes)).toEqual(expected)
  })

  it('can switch off what is usually on', () => {
    expect(readArgs(['--no-open'], takes)).toEqual({ ...usual, open: false })
  })

  it('spares us the question for the usual number, which may itself be a mistake', () => {
    let asked = 0
    const takes = {
      port() {
        asked++
        return 8000
      },
    }
    expect(readArgs(['--port', '9000'], takes)).toEqual({ words: [], port: 9000 })
    expect(asked).toBe(0)
    expect(readArgs([], takes)).toEqual({ words: [], port: 8000 })
    expect(() => readArgs(['--port', 'http'], takes)).toThrow('--port needs a number, not "http".')
  })

  it('may hold an equals sign inside a value', () => {
    expect(readArgs(['--biome=a=b'], takes).biome).toBe('a=b')
  })

  it.each([
    [['--prot', '80'], 'There is no option --prot.'],
    [['--lan=yes'], 'There is no option --lan=yes.'],
    [['--no-port'], 'There is no option --no-port.'],
    [['--words'], 'There is no option --words.'],
    [['--toString'], 'There is no option --toString.'],
    [['--'], 'There is no option --.'],
    [['--port'], '--port needs a value.'],
    [['--port='], '--port needs a value.'],
    [['--port', '--lan'], '--port needs a value.'],
    [['--port', 'http'], '--port needs a number, not "http".'],
    [['one', 'two', 'three'], '"three" is not expected here.'],
  ])('is refused when it is a mistake: %s', (typed, message) => {
    expect(() => readArgs(typed, takes)).toThrow(message)
    expect(() => readArgs(typed, takes)).toThrow(Misuse)
  })

  it('must be nothing at all for a command that takes nothing', () => {
    expect(readArgs([])).toEqual({ words: [] })
    expect(() => readArgs(['meadow'])).toThrow('"meadow" is not expected here.')
    expect(() => readArgs(['--lan'])).toThrow('There is no option --lan.')
  })
})

describe('without the two dashes, npm keeps the options', () => {
  // What npm 11 leaves behind after "npm start --lan", "npm start --no-open" and "npm start --port=8000".
  it.each([
    ['lan', { npm_config_long: 'true', npm_config_all: 'true', npm_config_yes: '' }],
    ['open', { npm_config_open: '' }],
    ['port', { npm_config_port: '8000' }],
  ])('--%s is missed', (option, env) => {
    expect(() => needDashes(takes, env)).toThrow(`npm kept --${option} for itself.`)
    expect(() => needDashes(takes, env)).toThrow(Misuse)
  })

  it('is nothing to complain about when there was none, or when it means something else', () => {
    needDashes(takes, { npm_config_user_agent: 'npm/11', npm_config_yes: '' })
    needDashes(undefined, { npm_config_port: '8000' })
  })
})
