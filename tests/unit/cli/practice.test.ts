/** The page for trying the controls by hand: the usual one, and besides it the armoury of the tests. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it, onTestFinished, vi } from 'vitest'
import { practicePage } from '../../../cli/lib/practice.mjs'

it('is a copy that arms whoever comes to the Armoury, and goes when the command ends', async () => {
  const listen = vi.spyOn(process, 'on')
  const built = mkdtempSync(join(tmpdir(), 'peerrealms-built-'))
  onTestFinished(() => {
    listen.mockRestore()
    rmSync(built, { recursive: true })
  })
  const usual = '<body>\n<script type="module" src="./assets/index.js"></script>\n</body>\n'
  mkdirSync(join(built, 'assets'))
  writeFileSync(join(built, 'index.html'), usual)
  writeFileSync(join(built, 'assets/index.js'), 'the game')

  const folder = practicePage(built)
  const read = (file: string) => readFileSync(join(folder, file), 'utf8')
  const page = read('index.html')
  const game = read('assets/index.js')
  // A browser reads the same files. It would refuse what is TypeScript, or has the name of it.
  const { arm } = await import(pathToFileURL(join(folder, 'practice/armed.js')).href)
  const names = [...read('practice/armed.js').matchAll(/from '(.*)'/g)].map(m => m[1])
  for (const [event, clean] of listen.mock.calls) if (event === 'exit') clean()

  expect(game).toBe('the game')
  // After the game itself, which it needs.
  expect(page.indexOf('./practice/armed.js')).toBeGreaterThan(page.indexOf('./assets/index.js'))
  expect(page).toContain('setInterval(() => arm(peerrealms), 100)')
  expect(names).toEqual(['./armoury.js'])
  expect(arm).toBeInstanceOf(Function)
  expect(existsSync(folder)).toBe(false)
  expect(readFileSync(join(built, 'index.html'), 'utf8')).toBe(usual)
})
