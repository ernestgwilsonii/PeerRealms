import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { chromiumOptions, engineOf, hearErrors, optionsFor } from '../../../tools/browser.mjs'
import { root } from '../../helpers/core.ts'

describe('Chromium without a window', () => {
  const driver = (platform: NodeJS.Platform) =>
    chromiumOptions([], platform).args.filter((a: string) => a.startsWith('--use-angle'))

  it('reaches the graphics card in the way of each system', () => {
    expect(driver('win32')).toEqual(['--use-angle=d3d11'])
    expect(driver('darwin')).toEqual(['--use-angle=metal'])
    expect(driver('linux')).toEqual([])
  })

  it('gets the switches that a tool adds, besides the usual ones', () => {
    const { args } = chromiumOptions(['--mute-audio'], 'linux')
    expect(args).toEqual([...chromiumOptions([], 'linux').args, '--mute-audio'])
    expect(args).toContain('--enable-gpu')
  })

  it('takes the strong graphics card only when it is asked to', () => {
    onTestFinished(() => void vi.unstubAllEnvs())
    const strong = (gpu: string) => {
      vi.stubEnv('GPU', gpu)
      return chromiumOptions([], 'linux').args.includes('--force_high_performance_gpu')
    }
    expect(['', 'fast'].map(strong)).toEqual([false, true])
  })

  it('is the one of Playwright, unless somebody names the one that they have installed', () => {
    onTestFinished(() => void vi.unstubAllEnvs())
    const channel = (name: string) => {
      vi.stubEnv('CHANNEL', name)
      return chromiumOptions([], 'linux').channel
    }
    expect(['', 'msedge'].map(channel)).toEqual(['chromium', 'msedge'])
  })
})

describe('the browser of the stories', () => {
  const kind = (name: string) => ({ name: () => name, launch: () => {} })
  const playwright = { chromium: kind('chromium'), webkit: kind('webkit'), devices: {} }
  const chosen = (name: string) => {
    onTestFinished(() => void vi.unstubAllEnvs())
    vi.stubEnv('ENGINE', name)
    return engineOf(playwright)
  }

  it('is Chromium, unless somebody asks for the relative of Safari', () => {
    expect(chosen('')).toBe(playwright.chromium)
    expect(chosen('webkit')).toBe(playwright.webkit)
  })

  it('gets the switches of Chromium only when it is that', () => {
    expect(optionsFor(playwright.chromium)).toEqual(chromiumOptions())
    expect(optionsFor(playwright.webkit)).toEqual({})
  })

  it.each(['safari', 'devices'])('says which ones there are when it is none of them: %s', name => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const end = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('ends here')
    })
    onTestFinished(() => {
      said.mockRestore()
      end.mockRestore()
    })
    expect(() => chosen(name)).toThrow('ends here')
    expect(said).toHaveBeenCalledWith(`There is no ENGINE called "${name}". There are chromium, webkit and firefox.`)
    expect(end).toHaveBeenCalledWith(1)
  })
})

it('hears what goes wrong on a page, also what three.js only warns of', () => {
  const page = new EventEmitter()
  const errors = hearErrors(page)
  const say = (text: string) => page.emit('console', { text: () => text })
  const black = 'THREE.AttributeNode: Vertex attribute "colour" not found on geometry.'
  page.emit('pageerror', new Error('nothing is not defined'))
  for (let picture = 0; picture < 3; picture++) say(black)
  say('THREE.WebGPURenderer: WebGPU is not available, running under WebGL2 backend.')
  say('The powerPreference option is currently ignored')
  expect(errors).toEqual(['nothing is not defined', black])
})

describe('taking a picture before the browser is installed', () => {
  const nowhere = join(import.meta.dirname, 'no-browsers')
  const environment = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: nowhere, CHANNEL: '' }

  it.each([
    ['phone', 'chromium'],
    ['webkit', 'webkit'],
  ])('as a %s says how to get %s', (mode, browser) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['tools/shot.mjs', 'http://localhost/', 'shot.png', '1', mode],
      { cwd: root, env: environment, encoding: 'utf8' },
    )
    expect([status, stdout, stderr]).toEqual([
      1,
      '',
      `Playwright's browser is missing. Get it with: npx playwright install ${browser}\n`,
    ])
  })

  it('does not ask for it when an installed one is used', () => {
    const { status, stderr } = spawnSync(
      process.execPath,
      ['tools/shot.mjs', 'http://127.0.0.1:1/', 'shot.png', '1', 'phone'],
      { cwd: root, env: { ...environment, CHANNEL: 'msedge' }, encoding: 'utf8' },
    )
    expect([status, stderr]).toEqual([1, 'http://127.0.0.1:1/ does not answer. Is the game running there?\n'])
  })
})
