/** What "npm run test:rust" starts. Nothing is compiled here: each command is only written down. */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { root } from '../../helpers/core.ts'

const cargo = vi.hoisted(() => ({
  told: [] as string[],
  /** The folders in which it was looked for first. */
  folders: new Set<string>(),
  /** What comes of a command. */
  answer: (_command: string): object => ({ status: 0 }),
}))
vi.mock(import('node:child_process'), async original => {
  const real = await original()
  const spawnSync = (file: string, args: string[], { env }: { env: NodeJS.ProcessEnv }) => {
    cargo.told.push([file, ...args].join(' '))
    cargo.folders.add(env.PATH!.split(delimiter)[0])
    return cargo.answer(args[0])
  }
  return { ...real, spawnSync } as never
})

beforeEach(() => {
  Object.assign(cargo, { told: [], folders: new Set(), answer: () => ({ status: 0 }) })
  vi.resetModules()
  vi.stubEnv('CARGO_HOME', undefined)
  vi.spyOn(process, 'exit').mockImplementation(code => {
    throw new Error(`exit code ${code}`)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

/** As npm does it. */
async function testRust() {
  const script = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts['test:rust']
  expect(script).toMatch(/^node [\w/-]+\.mjs$/)
  await import(join(root, script.replace('node ', '')))
}

it('finds cargo in its usual folder, also in a terminal that was open when Rust was installed', async () => {
  await testRust()
  expect(cargo.told.map(command => command.split(' ', 2).join(' '))).toEqual([
    'cargo fmt',
    'cargo clippy',
    'cargo clippy',
    'cargo test',
  ])
  expect([...cargo.folders]).toEqual([join(homedir(), '.cargo', 'bin')])
})

it('stops at the first that fails, with its exit code', async () => {
  cargo.answer = command => ({ status: command === 'clippy' ? 101 : 0 })
  await expect(testRust()).rejects.toThrow('exit code 101')
  expect(cargo.told).toHaveLength(2)
})

it('says where to get Rust when there is none', async () => {
  const said = vi.spyOn(console, 'error').mockReturnValue()
  cargo.answer = () => ({ status: null, error: new Error('spawnSync cargo ENOENT') })
  await expect(testRust()).rejects.toThrow('exit code 1')
  expect(said).toHaveBeenCalledExactlyOnceWith('Testing the Rust code needs Rust: https://rustup.rs')
})
