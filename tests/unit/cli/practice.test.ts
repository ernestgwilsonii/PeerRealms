/** The Realms for trying the controls by hand, and for the browser tests: copies, so that nothing built there is kept. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { practiceRealms } from '../../../cli/lib/practice.mjs'
import { realmsDir } from '../../../cli/lib/realm-files.mjs'

it('copies all Realms, adds a practice ground for each story, and throws them away when the command ends', () => {
  const listen = vi.spyOn(process, 'on')
  onTestFinished(() => listen.mockRestore())
  const own = readdirSync(realmsDir)

  const folder = practiceRealms(['jumping'])
  const there = readdirSync(folder)
  const read = (file: string) => readFileSync(join(folder, file), 'utf8')
  const [ground, forStory] = ['practice.json', 'practice-jumping.json'].map(read)
  const before = readFileSync(join(realmsDir, own[0]), 'utf8')
  writeFileSync(join(folder, own[0]), 'built on')
  for (const [event, clean] of listen.mock.calls) if (event === 'exit') clean()

  expect(there).toEqual(expect.arrayContaining(own))
  expect(forStory).toBe(ground)
  expect(readFileSync(join(realmsDir, own[0]), 'utf8')).toBe(before)
  expect(existsSync(folder)).toBe(false)
})
