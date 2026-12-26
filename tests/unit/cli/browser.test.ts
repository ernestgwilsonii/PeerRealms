import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chromiumOptions } from '../../../tools/browser.mjs'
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
