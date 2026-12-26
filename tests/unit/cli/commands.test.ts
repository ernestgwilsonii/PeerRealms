/** Runs the real commands, in a copy of the project and on a computer that has nothing but Node.js. */
import { chmodSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { windows } from '../../../cli/lib/run.mjs'
import { root } from '../../helpers/core.ts'
import { start } from '../../helpers/processes.ts'
import { soon } from '../../helpers/soon.ts'
import { changes } from '../shared/changes.ts'
import { Project } from './project.ts'

let project: Project
beforeAll(() => {
  project = new Project()
  project.install()
  project.pretendBuilt('<h1>The page</h1>')
})
afterAll(() => project.remove())

/** What a person sees when something is wrong: these words, and nothing about the insides of the program. */
function expectProblem(args: string[], message: string, { env = {}, where = project } = {}) {
  const { code, out, error } = where.run(args, env)
  expect({ code, out, error: error.trim() }).toEqual({ code: 1, out: '', error: message })
}

describe('straight after git clone', () => {
  let clone: Project
  beforeAll(() => {
    clone = new Project()
  })
  afterAll(() => clone.remove())

  it.each(['dev', 'serve', 'host', 'list'])('%s asks for them to be installed', command => {
    expectProblem([command], 'The packages this needs are missing. Run: npm ci', { where: clone })
  })

  it('the help already works', () => {
    expect(clone.run(['help'])).toMatchObject({ code: 0, error: '' })
  })
})

const { engines, scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

it('an old Node.js is told which version it takes', () => {
  // This switch makes any version as unable to run .ts files as the old ones are.
  const env = { NODE_OPTIONS: '--no-experimental-strip-types' }
  const needed = engines.node.replace('>=', '')
  for (const command of ['help', 'list'])
    expectProblem([command], `PeerRealms needs Node.js ${needed} or newer: https://nodejs.org`, { env })
})

describe('the help', () => {
  const files = readdirSync(join(root, 'cli/commands')).map(f => f.replace('.mjs', ''))
  const load = async (name: string) => (await import(`../../../cli/commands/${name}.mjs`)) as { usage: string }

  it('shows every command', async () => {
    const { out } = project.run([])
    expect(files.length).toBeGreaterThan(10)
    for (const file of files) expect(out).toContain((await load(file)).usage)
    expect(project.run(['new', '--help']).out).toBe(out)
  })

  it.each(files)('says how to start %s, and that is right', async name => {
    // "npm run realms -- new" and "npm start" are both looked up in package.json, as npm would.
    const [, script, first] = /^npm (?:run )?(\S+)(?: -- (\w+))?/.exec((await load(name)).usage)!
    const started = scripts[script].replace('node cli/realms.mjs', '').trim()
    expect(started || first).toBe(name)
  })
})

describe('without Rust', () => {
  it('serve hands out the page, and says where realms run and how friends join', async () => {
    const port = await freePort()
    await project.during(
      ['serve', '--no-open', '--port', `${port}`],
      'If you do want the central server, get Rust: https://rustup.rs',
      async said => {
        expect(said).toContain(`http://localhost:${port}/`)
        expect(said).toContain('Realms run inside the browser tab of each visitor')
        expect(said).toContain('press Invite')
        expect(said).toContain('npm run host -- meadow')
        const page = await fetch(`http://127.0.0.1:${port}/`)
        expect(await page.text()).toContain('The page')
        // The page asks this to find out whether there is a server. It must not hear of one, not even of
        // another PeerRealms that happens to run on this computer.
        const list = await fetch(`http://127.0.0.1:${port}/api/realms`)
        expect([list.status, await list.text()]).toEqual([200, expect.stringContaining('The page')])
        expect(await othersGetIn(port)).toBe(false)
      },
    )
  })

  // On Windows a pretend program would have to be a real .exe.
  it.skipIf(windows)('or with one that is too old, which is said once', () => {
    project.write('old/bin/cargo', '#!/bin/sh\necho "cargo 1.75.0 (1d8b05cdd 2023-11-20)"\n')
    chmodSync(join(project.folder, 'old/bin/cargo'), 0o755)
    const oldest = /^rust-version = "(.*)"/m.exec(project.read('Cargo.toml'))![1]
    const { code, out, error } = project.run(['build'], { CARGO_HOME: join(project.folder, 'old') })
    expect({ code, error }).toEqual({
      code: 0,
      error: `Rust 1.75 is too old and is not used. "rustup update" brings ${oldest} or newer.\n`,
    })
    expect(out).toContain('The central server needs Rust')
  })

  it.each([
    [['serve', '--lan'], 'Letting phones on your Wi-Fi in takes the central server'],
    [['share'], 'A public link leads to the central server'],
    [['test'], 'The browser tests play on the central server'],
  ])('%s explains that it cannot', (args, why) => expectProblem(args, `${why}, and that needs Rust: https://rustup.rs`))

  it('the core cannot be compiled', () => {
    expectProblem(['core'], 'Compiling the core needs Rust: https://rustup.rs')
  })

  it('build notices changed Rust code by what it says, not by its date or its line ends', () => {
    const source = 'crates/core/src/lib.rs'
    const before = project.read(source)
    const warning = 'The rules in crates/core have changed, but compiling them needs Rust: https://rustup.rs'
    // As some editors on Windows save it.
    project.write(source, before.replaceAll(/\r?\n/g, '\r\n'))
    expect(project.run(['build'])).toMatchObject({ code: 0, error: '' })
    project.write(source, `${before}// one more line\n`)
    expect(project.run(['build'])).toMatchObject({ code: 0, error: `${warning}\n` })
    project.write(source, before)
  })
})

describe('a port that is taken', () => {
  const other = createServer()
  beforeAll(() => new Promise<void>(ready => other.listen(0, '127.0.0.1', ready)))
  afterAll(() => other.close())

  it('is named, with a way around it', () => {
    const { port } = other.address() as AddressInfo
    const taken = `Port ${port} is taken by another program. Choose another one:`
    expectProblem(['serve', '--port', `${port}`], `${taken} npm start -- --port ${port + 1}`)
    expectProblem(['relay', `${port}`], `${taken} npm run realms -- relay ${port + 1}`)
  })
})

describe('new', () => {
  it('makes a realm that the core accepts as it is, with a PeerGate to the meadow', () => {
    const { code, out } = project.run(['new', "Ann's", 'Café', '--biome', 'island'])
    expect(code).toBe(0)
    expect(out).toContain('npm run host -- ann-s-cafe')
    const text = project.read('realms/ann-s-cafe.json')
    expect(changes(text)).toEqual([])
    const file = JSON.parse(text)
    expect(file).toMatchObject({ name: "Ann's Café", terrain: { biome: 'island' } })
    expect(file.objects).toContainEqual(expect.objectContaining({ kind: 'peergate', to: 'realm:meadow' }))
    expect(project.run(['list']).out).toMatch(/^ann-s-cafe +Ann's Café {2}\(6 objects\)$/m)
  })

  it('never replaces a realm', () => {
    const before = project.read('realms/meadow.json')
    expectProblem(['new', 'Meadow'], `There already is a Realm in ${join(project.folder, 'realms', 'meadow.json')}`)
    expect(project.read('realms/meadow.json')).toBe(before)
  })

  it('names the biomes when it does not know one', () => {
    const choices = 'meadow, island, desert, snow, neon, city'
    expectProblem(['new', 'Jungle', '--biome', 'jungle'], `There is no biome "jungle". Choose one of these: ${choices}`)
  })

  it.each(['東京', '!!!'])('needs a name that can be a file name, unlike %s', name => {
    expectProblem(
      ['new', name],
      `"${name}" gives no file name. Use some letters a to z or digits; the file can hold another name.`,
    )
  })

  it('leaves the file name of the list alone', () => {
    const why = 'No Realm can have the file name index.json. The file can hold another name.'
    expectProblem(['new', 'Index'], why)
  })

  it('makes nothing when npm has kept the biome for itself', () => {
    const typed = ['new', 'Two Dashes', 'island'] // npm run realms new "Two Dashes" --biome island
    const { code, error } = project.run(typed, { npm_config_biome: 'true' })
    expect([code, error]).toEqual([1, expect.stringMatching(/^npm kept --biome for itself\. .*\nUsage: .* -- new/)])
    expect(project.run(['list']).out).not.toContain('Two Dashes')
  })

  it('needs a name', () => {
    expectProblem(['new'], 'A new Realm needs a name.\nUsage: npm run realms -- new "Name" [--biome b]')
  })
})

it('host hands the names on, and fails when hosting does', () => {
  const { code, error } = project.run(['host', 'no-such-realm'])
  expect([code, error]).toEqual([1, expect.stringContaining('no-such-realm')])
})

it('relay with BIND=127.0.0.1 lets in only this computer, such as a web server that adds https', async () => {
  const relay = start('host/relay.mjs', ['0'], { BIND: '127.0.0.1' })
  onTestFinished(relay.stop)
  await soon(() => expect(relay.said).toContain('signalling relay on ws://localhost:'))
  expect(await othersGetIn(/localhost:(\d+)/.exec(relay.said)![1])).toBe(false)
})

describe('list', () => {
  it('leaves out a broken file, and says why', () => {
    project.write('realms/broken.json', '{ "name": ')
    const { code, out, error } = project.run(['list'])
    rmSync(join(project.folder, 'realms/broken.json'))
    expect(code).toBe(0)
    expect(out).toContain('Meadow Crossroads')
    expect(out).not.toContain('broken')
    expect(error).toMatch(/^Left out broken\.json: .+\n$/)
  })
})

describe('optimize', () => {
  it('looks for the model where the person typed the command', () => {
    project.write('elsewhere/chair.glb', '')
    const elsewhere = join(project.folder, 'elsewhere')
    expectProblem(['optimize', 'chair.glb'], `There is no file ${join(project.folder, 'chair.glb')}`)
    expectProblem(
      ['optimize', 'chair.glb'],
      'gltf-transform is missing. Install it with: npm install --global @gltf-transform/cli',
      { env: { INIT_CWD: elsewhere } },
    )
  })
})

describe('a mistake', () => {
  it.each([
    [['dance'], 'There is no command "dance". See: npm run realms -- help'],
    [['toString'], 'There is no command "toString". See: npm run realms -- help'],
    [['serve', '7778'], '"7778" is not expected here.\nUsage: npm start -- [--lan] [--port n] [--no-open]'],
    [['serve', '--port', '99999'], '99999 is not a port. Choose a number from 1 to 65535.'],
    [['relay', 'abc'], 'abc is not a port. Choose a number from 1 to 65535.'],
    [['list', '--all'], 'There is no option --all.\nUsage: npm run realms -- list'],
  ])('is explained: %s', (args, message) => expectProblem(args, message))

  it.each([['bots'], ['bots', 'meadow'], ['bots', 'ws://localhost/ws/x', 'many'], ['person'], ['fetch'], ['optimize']])(
    'is answered with the usage: %s %s %s',
    (...typed) => {
      const { code, error } = project.run(typed.filter(Boolean))
      expect([code, error]).toEqual([1, expect.stringMatching(/^(.+\n){1,2}Usage: npm run realms -- .+\n$/)])
    },
  )
})

/**
 * Whether a server lets in more than this computer. It then listens at every address, and one of them is
 * 127.0.0.2. A Mac does not have that one, and never finds anybody there.
 */
const othersGetIn = (port: number | string) =>
  fetch(`http://127.0.0.2:${port}/`, { signal: AbortSignal.timeout(1000) }).then(
    () => true,
    () => false,
  )

async function freePort() {
  const server = createServer()
  await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready))
  const { port } = server.address() as AddressInfo
  await new Promise(closed => server.close(closed))
  return port
}
