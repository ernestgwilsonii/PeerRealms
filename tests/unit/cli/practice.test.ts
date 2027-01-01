/** The Realms for trying the controls by hand, and for the browser tests: copies, so that nothing built there is kept. */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { practiceRealms } from '../../../cli/lib/practice.mjs'
import { examplesDir } from '../../../cli/lib/realm-files.mjs'

it('copies all Realms, adds a practice ground for each story, and throws them away when the command ends', () => {
  const listen = vi.spyOn(process, 'on')
  const yours = mkdtempSync(join(tmpdir(), 'peerrealms-yours-'))
  writeFileSync(join(yours, 'harbour.json'), '{}')
  vi.stubEnv('PEERREALMS_DIR', yours)
  onTestFinished(() => {
    listen.mockRestore()
    vi.unstubAllEnvs()
    rmSync(yours, { recursive: true })
  })
  const own = readdirSync(examplesDir)

  const folder = practiceRealms(['jumping'])
  const there = readdirSync(folder)
  const read = (file: string) => readFileSync(join(folder, file), 'utf8')
  const [ground, forStory] = ['practice.json', 'practice-jumping.json'].map(read)
  const before = readFileSync(join(examplesDir, own[0]), 'utf8')
  writeFileSync(join(folder, own[0]), 'built on')
  for (const [event, clean] of listen.mock.calls) if (event === 'exit') clean()

  expect(there).toEqual(expect.arrayContaining([...own, 'harbour.json']))
  expect(forStory).toBe(ground)
  expect(readFileSync(join(examplesDir, own[0]), 'utf8')).toBe(before)
  expect(existsSync(folder)).toBe(false)
})
