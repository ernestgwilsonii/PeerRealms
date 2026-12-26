import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { chromiumOptions, hearErrors } from '../../../tools/browser.mjs'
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

  it.each([
    ['phone', 'chromium'],
    ['webkit', 'webkit'],
  ])('as a %s says how to get %s', (mode, browser) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['tools/shot.mjs', 'http://localhost/', 'shot.png', '1', mode],
      { cwd: root, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: nowhere }, encoding: 'utf8' },
    )
    expect([status, stdout, stderr]).toEqual([
      1,
      '',
      `Playwright's browser is missing. Get it with: npx playwright install ${browser}\n`,
    ])
  })
})
