import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Problem } from '../../../cli/lib/problem.mjs'
import { env, findProgram, needProgram, run, windows } from '../../../cli/lib/run.mjs'
import { root } from '../../helpers/core.ts'

describe('finding a program', () => {
  let empty = ''
  let full = ''
  let tool = ''
  beforeAll(() => {
    empty = mkdtempSync(join(tmpdir(), 'peerrealms-empty-'))
    full = mkdtempSync(join(tmpdir(), 'peerrealms-full-'))
    tool = join(full, windows ? 'tool.exe' : 'tool')
    writeFileSync(tool, '')
    chmodSync(tool, 0o755)
  })
  afterAll(() => {
    for (const folder of [empty, full]) rmSync(folder, { recursive: true })
  })

  it('looks in every folder of the path, in order', () => {
    expect(findProgram('tool', [empty, full].join(delimiter))).toBe(tool)
    expect(findProgram('tool', [join(empty, 'missing'), '', full].join(delimiter))).toBe(tool)
  })

  it('finds nothing when it is in none of them', () => {
    expect(findProgram('tool', empty)).toBeUndefined()
    expect(findProgram('tool', '')).toBeUndefined()
  })

  it('does not mistake a folder for a program', () => {
    mkdirSync(join(empty, windows ? 'full.exe' : 'full'))
    expect(findProgram('full', empty)).toBeUndefined()
  })

  it.skipIf(windows)('does not mistake a text file for a program', () => {
    writeFileSync(join(empty, 'notes'), '', { mode: 0o644 })
    expect(findProgram('notes', empty)).toBeUndefined()
  })
})

describe('a program that is missing', () => {
  const path = env.PATH
  afterEach(() => {
    env.PATH = path
  })

  it.each([
    ['cloudflared', 'https://github.com/cloudflare/cloudflared/releases'],
    ['ffmpeg', 'https://ffmpeg.org/download.html'],
    ['gltf-transform', 'npm install --global @gltf-transform/cli'],
  ])('%s comes with the place to get it', (name, place) => {
    env.PATH = ''
    expect(() => needProgram(name)).toThrow(Problem)
    expect(() => needProgram(name)).toThrow(place)
  })
})

describe('running a program to its end', () => {
  it('goes on when it went well', () => {
    expect(() => run(process.execPath, ['-e', ''])).not.toThrow()
  })

  it.each([
    ['fails', process.execPath, ['-e', 'process.exit(3)'], 'the baker stopped with an error.'],
    ['cannot be started', 'no-such-program', [], 'the baker stopped with an error.'],
  ])('is a problem with a name when it %s', (_, file, args, message) => {
    expect(() => run(file, args, { name: 'the baker' })).toThrow(new Problem(message))
  })
})

/** Each test runs a small command of its own, because the end of one program is the end of the command. */
describe('programs that run beside a command', () => {
  const library = JSON.stringify(pathToFileURL(join(root, 'cli/lib/run.mjs')).href)
  const script = (code: string) => ['--input-type=module', '-e', `import { end, start, stop } from ${library}\n${code}`]
  /** Returns only when every program has ended, because they all share its output. */
  const command = (code: string) => spawnSync(process.execPath, script(code), { encoding: 'utf8', timeout: 20_000 })
  const forever = `start(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])`

  it('all end when one of them does, with its exit code', () => {
    const { status, error } = command(`${forever}; start(process.execPath, ['-e', 'process.exit(7)'])`)
    expect([status, error]).toEqual([7, undefined])
  })

  it('all end when one of them cannot be started, and it is named', () => {
    const { status, stderr } = command(`${forever}; start('no-such-program')`)
    expect([status, stderr]).toEqual([1, expect.stringMatching(/^no-such-program did not start: .+\n$/)])
  })

  it('all end when the command itself breaks', () => {
    const { status, error } = command(`${forever}; setTimeout(() => { throw new Error('broken') }, 200)`)
    expect([status, error]).toEqual([1, undefined])
  })

  it('go on when the command has ended one of them, and then starts another in its place', () => {
    const { status, stdout, error } = command(`
      const old = ${forever}
      ${forever}
      await end(old)
      console.log('ended', old.exitCode ?? old.signalCode)
      await end(old)
      setTimeout(() => start(process.execPath, ['-e', 'console.log("the new one"); process.exitCode = 5']), 300)`)
    expect([status, stdout, error]).toEqual([5, expect.stringMatching(/^ended \w+\nthe new one\n$/), undefined])
  })

  it('may finish what they are doing first, if the command waits for that', () => {
    const slow = `setTimeout(() => { console.log('goodbye'); process.exit(3) }, 300)`
    const { status, stdout } = command(`start(process.execPath, ['-e', ${JSON.stringify(slow)}]); stop(0, 15_000)`)
    expect([status, stdout]).toEqual([0, 'goodbye\n'])
  })

  it('are ended by force when they do not listen', () => {
    const deaf = `process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('ready')`
    const { status, error } = command(
      `start(process.execPath, ['-e', ${JSON.stringify(deaf)}], { stdio: ['ignore', 'pipe', 'inherit'] })
         .stdout.once('data', () => stop())`,
    )
    expect([status, error]).toEqual([0, undefined])
  })

  it('say why they ended, unless the command ended them', () => {
    const ended = `ended: () => console.log('the tunnel closed')`
    expect(command(`start(process.execPath, ['-e', ''], { ${ended} })`).stdout).toBe('the tunnel closed\n')
    expect(command(`start(process.execPath, ['-e', ''], { ${ended} }); stop(0, 15_000)`).stdout).toBe('')
  })

  // Windows has no way to press Ctrl+C from another program.
  it.skipIf(windows)('hear Ctrl+C themselves, and have time to say goodbye', async () => {
    const host = `process.on('SIGINT', () => setTimeout(() => { console.log('goodbye'); process.exit() }, 300))
      setInterval(() => {}, 1000)
      console.log('open')`
    const child = spawn(process.execPath, script(`start(process.execPath, ['-e', ${JSON.stringify(host)}])`), {
      detached: true, // a group of its own, as in a terminal, so that the keys reach both
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    let said = ''
    child.stdout.on('data', text => (said += text))
    await once(child.stdout, 'data')
    process.kill(-child.pid!, 'SIGINT')
    const [code] = await once(child, 'close')
    expect([code, said]).toEqual([0, 'open\ngoodbye\n'])
  })
})
