/**
 * What the commands start on a computer that has everything: for whom, and with which Realms. Here nothing is
 * built and no program runs. What would have been started is written down, as you would type it.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readArgs } from '../../../cli/lib/args.mjs'
import { examplesDir } from '../../../cli/lib/realm-files.mjs'
import { root } from '../../helpers/core.ts'
import { soon } from '../../helpers/soon.ts'

const computer = vi.hoisted(() => ({
  rust: true,
  /** The port that another program has, and whether that one is PeerRealms itself. */
  taken: 0,
  ours: false,
  /** For whom ports were tried, and what would have been said about a taken one. */
  tried: [] as { host?: string; advice: string }[],
  built: false,
  started: [] as string[],
  /** What each of them prints, in the pieces in which it arrives. */
  says: [] as string[],
}))
vi.mock(import('../../../cli/lib/run.mjs'), async original => {
  const real = await original()
  const start = (file: string, args: string[] = [], { env = {} }: { env?: NodeJS.ProcessEnv } = {}) => {
    // "npm run dev" runs a copy of the server, with a name of its own.
    const name = basename(file).replace(/^dev-server.*/, 'server')
    const settings = env.PEERREALMS_SERVER ? [`PEERREALMS_SERVER=${env.PEERREALMS_SERVER}`] : []
    computer.started.push([...settings, name, ...args].join(' '))
    const stderr = { on: (_: string, hear: (text: string) => void) => computer.says.forEach(hear) }
    return { stdout: { on() {} }, stderr }
  }
  const openBrowser = (page: string) => void computer.started.push(`browser ${page}`)
  const needProgram = (name: string) => name
  return { ...real, start, startNode: start, openBrowser, needProgram } as never
})
vi.mock(import('../../../cli/lib/build.mjs'), async original => {
  const build = () => {
    computer.built = true
  }
  const all = { build, buildServer: build, refreshCore: build }
  return { ...(await original()), ...all, serverFile: 'server', hasRust: () => computer.rust }
})
vi.mock(import('../../../cli/lib/server.mjs'), async original => ({
  ...(await original()),
  async needPort(port: number, advise: (free: number, ours: boolean) => string, host?: string) {
    computer.tried.push({ host, advice: advise(port + 1, computer.ours) })
    if (port === computer.taken) throw new Error('taken')
  },
}))
vi.mock('playwright', () => ({
  chromium: { name: () => 'chromium', launch() {}, executablePath: () => process.execPath },
}))
vi.mock('qrcode', () => ({ default: { toString: async (link: string) => `QR code of ${link}` } }))
// "npm run dev" copies the server, and then looks after the Rust code for ever.
vi.mock(import('node:fs'), async original => ({ ...(await original()), copyFileSync() {} }))
vi.mock('node:timers/promises', () => ({ setTimeout: () => new Promise(() => {}) }))

let home = ''
beforeEach(() => {
  Object.assign(computer, { rust: true, taken: 0, ours: false, tried: [], built: false, says: [] })
  home = mkdtempSync(join(tmpdir(), 'peerrealms-home-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  // Whoever runs these tests may have a port or a folder of their own.
  vi.stubEnv('PEERREALMS_PORT', undefined)
  vi.stubEnv('PEERREALMS_DIR', undefined)
  // Every server answers at once.
  vi.stubGlobal('fetch', async () => new Response())
  vi.spyOn(console, 'log').mockReturnValue()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true })
})

/** Runs a command with what is typed after it, and returns what it started. */
async function run(name: string, ...typed: string[]) {
  computer.started = []
  const { default: command, takes } = await import(`../../../cli/commands/${name}.mjs`)
  await command(readArgs(typed, takes))
  return computer.started
}
/** With --proxy the server also answers under other names than localhost, for a tunnel or for Vite. */
const server = (bind: string, more = '', port = 15150) =>
  `server --bind ${bind} --port ${port} --realms ${examplesDir}${more}`
/** The page that reloads as you save, and where it finds that server. */
const vite = (port = 15160) => `PEERREALMS_SERVER=http://127.0.0.1:${port - 10} vite.js --port ${port}`

describe('who gets in', () => {
  it('to "npm start" is this computer only, and your Wi-Fi with --lan', async () => {
    expect(await run('serve')).toEqual([server('127.0.0.1'), 'browser http://localhost:15150/'])
    expect(await run('serve', '--lan', '--no-open')).toEqual([server('0.0.0.0')])
  })

  it('to "npm run dev" is this computer only, and your Wi-Fi with --lan, through Vite', async () => {
    expect(await run('dev')).toEqual([server('127.0.0.1'), vite(), 'browser http://localhost:15160/'])
    expect(await run('dev', '--lan', '--no-open')).toEqual([server('127.0.0.1', ' --proxy'), `${vite()} --host`])
  })

  it('to "npm run dev" is the same without Rust, and the page hears of no server', async () => {
    computer.rust = false
    expect(await run('dev', '--no-open')).toEqual(['vite.js --port 15160'])
    expect(await run('dev', '--lan', '--no-open')).toEqual(['vite.js --port 15160 --host'])
  })

  it('to a shared link is whoever has it, but nobody beside the tunnel', async () => {
    const [behind, tunnel] = await run('share')
    expect(behind).toBe(server('127.0.0.1', ' --proxy'))
    expect(tunnel).toMatch(/^cloudflared tunnel .* --url http:\/\/127\.0\.0\.1:15150$/)
    // Without settings of its own it would open a tunnel that is already set up here, for something else.
    const settings = join(home, '.peerrealms', 'quick-tunnel.yml')
    expect(tunnel).toContain(` --config ${settings} `)
    expect(readFileSync(settings, 'utf8')).toBe('')
  })
})

it('"npm run dev" can run several times, for a copy each, and every page finds its own server', async () => {
  expect(await run('dev', '--port', '15180')).toEqual([
    server('127.0.0.1', '', 15170),
    vite(15180),
    'browser http://localhost:15180/',
  ])
  expect(computer.tried[0].advice).toBe(
    'Stop that one, or, if it does not run in this folder, start on another port: npm run dev -- --port 15200',
  )
  await run('dev', '--port', '65530')
  expect(computer.tried.at(-1)?.advice).toMatch(/npm run dev -- --port 65510$/)
})

it.each([5, 65_540, 6000, 6010])('"npm run dev" at %i is told that it takes two ports', async page => {
  const both = `This takes port ${page} for the page and ${page - 10} for its server, and one of them cannot be used.`
  await expect(run('dev', '--port', `${page}`)).rejects.toThrow(both)
  expect([computer.built, computer.started, computer.tried]).toEqual([false, [], []])
})

describe('PEERREALMS_PORT', () => {
  beforeEach(() => vi.stubEnv('PEERREALMS_PORT', '15157'))

  it('moves the server, and with it every address that is shown, opened or shared', async () => {
    expect(await run('serve')).toEqual([server('127.0.0.1', '', 15157), 'browser http://localhost:15157/'])
    const shown = vi.mocked(console.log).mock.calls.flat().join('\n')
    expect(shown).toContain('http://localhost:15157/')
    const [behind, tunnel] = await run('share')
    expect(behind).toBe(server('127.0.0.1', ' --proxy', 15157))
    expect(tunnel).toMatch(/ --url http:\/\/127\.0\.0\.1:15157$/)
  })

  it('moves the page of "npm run dev" along, which finds its server there', async () => {
    expect(await run('dev', '--no-open')).toEqual([server('127.0.0.1', '', 15157), vite(15167)])
  })

  it.each(['15157', 'eighty'])('counts less than what is typed, also when it is %s', async setting => {
    vi.stubEnv('PEERREALMS_PORT', setting)
    expect(await run('serve', '--port', '8000', '--no-open')).toEqual([server('127.0.0.1', '', 8000)])
  })

  it('does not move the browser tests or a relay, which have ports of their own', async () => {
    const listen = vi.spyOn(process, 'on')
    const [behind] = await run('test', 'cars')
    for (const [event, clean] of listen.mock.calls) if (event === 'exit') clean()
    expect(behind).toContain(' --port 7799 ')
    expect(await run('relay')).toEqual(['relay.mjs 7790'])
  })

  it.each(['serve', 'dev', 'share'])('that is no port stops %s before anything happens', async name => {
    vi.stubEnv('PEERREALMS_PORT', 'eighty')
    await expect(run(name)).rejects.toThrow('PEERREALMS_PORT is "eighty", which is not a port.')
    expect([computer.built, computer.started, computer.tried]).toEqual([false, [], []])
  })
})

it('PEERREALMS_DIR gives a server Realms of its own, so that several can run side by side', async () => {
  // Command Prompt leaves a space there.
  vi.stubEnv('PEERREALMS_DIR', '../others ')
  const others = resolve(root, '../others')
  expect(await run('serve', '--no-open')).toEqual([`server --bind 127.0.0.1 --port 15150 --realms ${others}`])
  vi.stubEnv('PEERREALMS_DIR', '')
  expect(await run('serve', '--no-open')).toEqual([server('127.0.0.1')])
})

it('a relay for this computer only tries its port nowhere else, or the firewall could ask about it', async () => {
  vi.stubEnv('BIND', undefined)
  expect(await run('relay')).toEqual(['relay.mjs 7790'])
  vi.stubEnv('BIND', '127.0.0.1')
  await run('relay')
  expect(computer.tried).toMatchObject([{ host: '0.0.0.0' }, { host: '127.0.0.1' }])
})

it('"npm start -- --lan" on a taken port tells you how to let phones in on another one', async () => {
  await run('serve', '--lan')
  expect(computer.tried).toMatchObject([{ advice: 'To start on another port: npm start -- --lan --port 15151' }])
})

describe('beside a PeerRealms that is already running', () => {
  beforeEach(() => {
    computer.ours = true
  })

  it.each([
    ['serve', 'npm start -- --port 15151'],
    ['share', 'npm run realms -- share --port 15151'],
  ])('%s warns that two would write into the same Realm files', async (name, command) => {
    await run(name)
    expect(computer.tried).toMatchObject([
      {
        advice: `Stop that one with Ctrl+C. Or run both, each with Realm files of its own (see docs/server.md): ${command}`,
      },
    ])
  })

  it('there is nothing to warn of with --practice, which plays on copies', async () => {
    const listen = vi.spyOn(process, 'on')
    await run('serve', '--practice')
    for (const [event, clean] of listen.mock.calls) if (event === 'exit') clean()
    expect(computer.tried).toMatchObject([{ advice: 'To start on another port: npm start -- --practice --port 15151' }])
  })
})

describe('the link that "share" shows', () => {
  const shown = () => vi.mocked(console.log).mock.calls.flat().join('\n')

  it('is the one that the tunnel gets, and phones can scan it', async () => {
    computer.says = ['INF |  https://quick-red-', 'fox.trycloudflare.com  |']
    await run('share')
    expect(shown()).toContain('\n  https://quick-red-fox.trycloudflare.com\n')
    await soon(() => expect(shown()).toContain('QR code of https://quick-red-fox.trycloudflare.com'))
  })

  it('is not the address that cloudflared names when it gets none', async () => {
    const why = 'Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com: no such host'
    computer.says = [`failed to request quick Tunnel: ${why}`]
    await run('share')
    expect(shown()).toBe('')
  })
})

it('the browser tests build in a copy of your Realms, and throw it away', async () => {
  const listen = vi.spyOn(process, 'on')
  const [behind, players] = await run('test', 'cars')
  const [start, folder] = behind.split(' --realms ')
  const copied = readdirSync(folder)
  const grounds = readdirSync('tests/e2e/stories').map(story => `practice-${story.replace('.mjs', '.json')}`)
  // The command ends.
  for (const [event, clean] of listen.mock.calls) if (event === 'exit') clean()
  expect([start, players]).toEqual(['server --bind 127.0.0.1 --port 7799', 'run.mjs http://127.0.0.1:7799/ cars'])
  expect(folder).not.toBe(examplesDir)
  // With those that only the tests have, and a practice ground for each story.
  expect(copied).toEqual([...readdirSync(examplesDir), ...readdirSync('tests/fixtures/realms'), ...grounds].sort())
  expect(existsSync(folder)).toBe(false)
})

it('"npm start -- --practice" plays on copies as well', async () => {
  const listen = vi.spyOn(process, 'on')
  const [behind] = await run('serve', '--lan', '--practice', '--no-open')
  const [start, folder] = behind.split(' --realms ')
  const copied = readdirSync(folder)
  for (const [event, clean] of listen.mock.calls) if (event === 'exit') clean()
  expect(start).toBe('server --bind 0.0.0.0 --port 15150')
  expect(folder).not.toBe(examplesDir)
  expect(copied).toEqual([...readdirSync(examplesDir), ...readdirSync('tests/fixtures/realms')].sort())
  expect(existsSync(folder)).toBe(false)
  expect(computer.tried).toMatchObject([
    { advice: 'To start on another port: npm start -- --lan --practice --port 15151' },
  ])
})

describe('a taken port is found before anything is built, which can take minutes', () => {
  it.each([
    ['serve', 15150],
    ['share', 15150],
    ['dev', 15150],
    ['dev', 15160],
    ['test', 7799],
  ])('by %s, which needs %i', async (name, port) => {
    computer.taken = port
    await expect(run(name)).rejects.toThrow('taken')
    expect([computer.built, computer.started]).toEqual([false, []])
  })
})
