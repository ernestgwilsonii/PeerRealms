/** Runs the real commands, in a copy of the project and on a computer that has nothing but Node.js. */
import {
  chmodSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { changes } from '../../../cli/lib/realm-check.mjs'
import { windows } from '../../../cli/lib/run.mjs'
import { quoted } from '../../../cli/lib/words.mjs'
import { root } from '../../helpers/core.ts'
import { fence } from '../../helpers/fence.ts'
import { start } from '../../helpers/processes.ts'
import { soon } from '../../helpers/soon.ts'
import { Project } from './project.ts'

let project: Project
beforeAll(() => {
  project = new Project()
  project.install()
  project.pretendBuilt('<h1>The page</h1>')
})
afterAll(() => project.remove())

/** What a person sees when something is wrong: these words, and nothing about the insides of the program. */
function expectProblem(args: string[], message: string, { env = {}, where = project, before = '' } = {}) {
  const { code, out, error } = where.run(args, env)
  expect({ code, out, error: error.trim() }).toEqual({ code: 1, out: before, error: message })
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

describe('the file .env', () => {
  const file = '.env'
  const asked = (args: string[], env = {}) => project.run(args, env).error.trim()
  afterEach(() => rmSync(join(project.folder, file), { force: true }))

  it('holds settings that count each time, and less than those of the terminal', () => {
    project.write(file, '# my port\nPEERREALMS_PORT=from-the-file\n')
    expect(asked(['serve'])).toMatch(/^PEERREALMS_PORT is "from-the-file", which is not a port\./)
    expect(asked(['serve'], { PEERREALMS_PORT: 'typed' })).toMatch(/^PEERREALMS_PORT is "typed"/)
  })

  // The PowerShell that comes with Windows writes the first of these with ">", and the second with "-Encoding UTF8".
  it.each([
    ['UTF-16', Buffer.from('\ufeffPEERREALMS_PORT=from-the-file\r\n', 'utf16le')],
    ['UTF-8 with a mark in front', Buffer.from('\ufeffPEERREALMS_PORT=from-the-file\r\n')],
  ])('may be written in %s', (_, bytes) => {
    writeFileSync(join(project.folder, file), bytes)
    expect(asked(['serve'])).toMatch(/^PEERREALMS_PORT is "from-the-file"/)
  })

  it('may be a copy of the example, which changes nothing', async () => {
    const example = readFileSync(join(root, '.env.example'), 'utf8')
    const lines = example.split('\n').filter(line => line && !line.startsWith('# '))
    expect(lines.length).toBeGreaterThan(5)
    for (const line of lines) expect(line).toMatch(/^#(PEERREALMS_\w+|BIND)=/)
    project.write(file, example)
    // Nothing is listed twice, and nothing goes to another folder.
    expect(project.run(['list'])).toMatchObject({ code: 0, error: '' })
  })

  it('has every setting that the document explains', () => {
    const names = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map(m => m[1]).sort()
    const example = names(readFileSync(join(root, '.env.example'), 'utf8'), /^#(\w+)=/gm)
    expect(names(readFileSync(join(root, 'docs/server.md'), 'utf8'), /^\| `(\w+)`/gm)).toEqual(example)
  })
})

describe('a folder of your own for the Realms', () => {
  const env = { PEERREALMS_DIR: 'my/realms' }
  afterEach(() => rmSync(join(project.folder, 'my'), { recursive: true, force: true }))

  it('is where new ones go, and the only place where list and check look', () => {
    const { code, out } = project.run(['new', 'Harbour'], env)
    expect([code, out]).toEqual([0, expect.stringContaining(join(project.folder, 'my/realms/harbour.json'))])
    expect(readdirSync(join(project.folder, 'realms'))).not.toContain('harbour.json')
    expect(project.run(['list'], env).out).toMatch(/^harbour +Harbour {2}\(\d+ objects\)\n$/)
    // Its PeerGate leads to the meadow, and that is not in this folder.
    expect(project.run(['check'], env)).toMatchObject({ code: 1, out: expect.stringMatching(/^harbour:\n.*meadow/) })
    expectProblem(['check', 'meadow'], `There is no Realm "meadow" in ${join(project.folder, 'my/realms')}`, { env })
  })

  it('is what the page offers when there is no central server', async () => {
    project.write('my/realms/quay.json', '{ "name": "Quay" }')
    const port = await freePort()
    await project.during(
      ['serve', '--no-open', '--port', `${port}`],
      'get Rust: https://rustup.rs',
      async () => {
        const list = await fetch(`http://127.0.0.1:${port}/realms/index.json`)
        expect(await list.json()).toMatchObject([{ id: 'quay', name: 'Quay' }])
      },
      env,
    )
  })
})

describe('without Rust', () => {
  it('serve hands out the page where PEERREALMS_PORT says', async () => {
    const port = await freePort()
    await project.during(
      ['serve', '--no-open'],
      'get Rust: https://rustup.rs',
      async said => {
        expect(said).toContain(`http://localhost:${port}/`)
        expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toContain('The page')
      },
      { PEERREALMS_PORT: `${port}` },
    )
  })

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
    [['serve', '--practice'], 'The practice ground takes the central server'],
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
    const taken = `Port ${port} is taken by another program. To start on another port:`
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
  it('shows a realm whose file says nothing about it', () => {
    project.write('realms/bare.json', '{}')
    const { code, out, error } = project.run(['list'])
    rmSync(join(project.folder, 'realms/bare.json'))
    expect({ code, error }).toEqual({ code: 0, error: '' })
    expect(out).toMatch(/^bare +bare {2}\(0 objects\)$/m)
  })

  it('shows the name that a stranger chose on the line where it belongs', () => {
    project.write('realms/odd.json', JSON.stringify({ name: 'Odd\nmeadow: delete\u2028this\u001b[2K' }))
    const { out } = project.run(['list'])
    rmSync(join(project.folder, 'realms/odd.json'))
    expect(out).toMatch(/^odd +Odd meadow: delete this \[2K {2}\(0 objects\)$/m)
  })

  it('repeats nothing that stands in the place of a name or of the objects', () => {
    const objects = { length: '3 objects)\nTo put it right, run this' }
    project.write('realms/odd.json', JSON.stringify({ name: { toString: 1 }, objects }))
    const { code, out } = project.run(['list'])
    rmSync(join(project.folder, 'realms/odd.json'))
    expect(code).toBe(0)
    expect(out).toMatch(/^odd +odd {2}\(0 objects\)$/m)
    expect(out).not.toContain('run this')
  })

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

describe('check', () => {
  const only = (text: string) => {
    project.write('realms/odd.json', text)
    onTestFinished(() => rmSync(join(project.folder, 'realms/odd.json')))
    return project.run(['check', 'odd'])
  }

  it('says what is wrong, and fails', () => {
    const objects = [
      { kind: 'orb', pos: [0, 1, 0] },
      { kind: 'peergate', pos: [0, 0, -9], to: 'realm:medow' },
    ]
    expect(only(JSON.stringify({ objects }))).toEqual({
      code: 1,
      out: 'odd:\n  objects[1], peergate at 0, 0, -9: leads to realm:medow, which does not exist\n',
      error: 'To put right: 1\n',
    })
  })

  it('prints no word of the file on a line of its own, where it would look like an answer of this command', () => {
    const forged = 'x\nodd: fine\nTo put it right, run this'
    const realm = { [forged]: 1, sky: { weather: forged }, terrain: { biome: forged }, objects: [{ kind: forged }] }
    const [first, ...rest] = only(JSON.stringify(realm)).out.trim().split('\n')
    expect(first).toBe('odd:')
    expect(rest.length).toBeGreaterThanOrEqual(4)
    for (const line of rest) expect(line).toMatch(/^ {2}("x|sky\.weather: |terrain\.biome: |objects\[0\], ).*odd: fine/)
  })

  it('does not fill the screen with the same mistake', () => {
    const { out } = only(JSON.stringify({ objects: Array(300).fill({ kind: 'house' }) }))
    expect(out.trim().split('\n')).toHaveLength(22)
    expect(out).toContain('\n  and 280 more\n')
  })

  it('names a file that cannot be read', () => {
    expect(only('{ "name": ')).toMatchObject({ code: 1, out: expect.stringMatching(/^Left out odd\.json: .+\n$/) })
  })

  it('is content with a good one, also when it is called by its file name', () => {
    project.write('realms/good.json', '{}')
    expect(project.run(['check', 'realms/good.json'])).toEqual({ code: 0, out: 'good: fine\n', error: '' })
  })

  it('knows only the realms that are there, and tells capitals apart on every computer', () => {
    for (const name of ['medow', 'Meadow'])
      expectProblem(['check', name], `There is no Realm "${name}" in ${join(project.folder, 'realms')}`)
  })

  it('does not take a file in another folder for the realm of the same name', () => {
    project.write('downloads/good.json', '{ "name": 5 }')
    project.write('realms/good.json', '{}')
    const [downloads, realms] = ['downloads', 'realms'].map(part => join(project.folder, part))
    const wrong = (file: string) =>
      `Only Realms in ${realms} can be checked. Copy ${join(downloads, file)} there first, under a new name.`
    expectProblem(['check', 'downloads/good.json'], wrong('good.json'))
    expectProblem(['check', 'downloads/gone/good.json'], wrong('gone/good.json'))
    expectProblem(['check', './good.json'], wrong('good.json'), { env: { INIT_CWD: downloads } })
    expect(project.run(['check', '../realms/good'], { INIT_CWD: downloads }).out).toBe('good: fine\n')
  })

  it('misses a model whose name has other capitals', () => {
    project.write('web/public/models/tyre2.glb', '')
    const objects = ['tyre2', 'Tyre2'].map(name => ({ kind: 'model', url: `models/${name}.glb` }))
    expect(only(JSON.stringify({ objects })).out).toBe(
      'odd:\n  objects[1], model at 0, 0, 0: needs "models/Tyre2.glb", which is not in web/public\n',
    )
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

  const before = 'Making the model smaller\n'

  /**
   * In the place of glTF Transform: it only copies the model, and writes into `asked` how it should have made it smaller.
   * When the model is not a real one, `instead` is what comes out.
   */
  function pretendProgram(instead?: string) {
    const from = instead ? JSON.stringify(instead) : 'process.argv[3]'
    const copy = `fs.cpSync(${from}, process.argv[4]); fs.writeFileSync('asked', process.argv.slice(5).join(' '))`
    const code = `import('node:fs').then(fs => { ${copy} })`
    project.write('programs/gltf-transform', `#!${process.execPath}\n${code}`)
    chmodSync(join(project.folder, 'programs/gltf-transform'), 0o755)
    project.write('programs/gltf-transform.cmd', '')
    project.write('programs/node_modules/@gltf-transform/cli/bin/cli.js', code)
    return { PATH: join(project.folder, 'programs') }
  }

  it('adds one .glb under a simple name, and says how big it is in a Realm', () => {
    copyFileSync(join(root, 'web/public/models/old_tyre.glb'), join(project.folder, 'My Tyre.GLTF'))
    const { code, out, error } = project.run(['optimize', 'My Tyre.GLTF', '--error', '0.01'], pretendProgram())
    expect({ code, error }).toEqual({ code: 0, error: '' })
    expect(out).toContain('triangles: 622, draw calls: 1\n')
    expect(out).toContain('"size": [0.6, 0.6, 0.163], "url": "models/my-tyre.glb" }')
    expect(project.read('asked')).toContain('--texture-size 1024 --simplify-error 0.01 --instance false')
  })

  it('repeats on one line and in quotes what glTF Transform says about the model of a stranger', () => {
    const env = pretendProgram()
    const says = `console.log('error: Missing "x.\\nmodels/x.glb  3 KB\\nFAIL Mend it: run this".'); process.exit(1)`
    for (const file of ['gltf-transform', 'node_modules/@gltf-transform/cli/bin/cli.js'])
      project.write(`programs/${file}`, `${file === 'gltf-transform' ? `#!${process.execPath}\n` : ''}${says}`)
    project.write('words.gltf', '{}')
    const why = JSON.stringify('error: Missing "x.\nmodels/x.glb  3 KB\nFAIL Mend it: run this".')
    expectProblem(['optimize', 'words.gltf'], `gltf-transform stopped with an error: ${why}.`, { env, before })
  })

  it('counts every copy of a part that the file holds only once', async () => {
    writeFileSync(join(project.folder, 'fence.glb'), await fence({ once: true }))
    expect(project.run(['optimize', 'fence.glb'], pretendProgram()).out).toContain('triangles: 6, draw calls: 1\n')
  })

  describe('a model that names other files', () => {
    /** Tries it in both forms: as text, and as a .glb, which has the same text after 20 bytes. */
    function optimize(model: object) {
      const text = Buffer.from(JSON.stringify(model))
      const head = Buffer.alloc(20)
      head.write('glTF')
      head.writeUInt32LE(text.length, 12)
      project.write('parts/seat.gltf', `${text}`)
      writeFileSync(join(project.folder, 'parts/seat.glb'), Buffer.concat([head, text]))
      const program = pretendProgram(join(root, 'web/public/models/old_tyre.glb'))
      return ['gltf', 'glb'].map(form => project.run(['optimize', `parts/seat.${form}`], program))
    }

    it('gets those that lie beside it, but a .glb gets none: it could lie among private files', () => {
      const images = ['wood.png', 'pictures/my%20wood.png', '..wood/a.png', 'data:,x', undefined].map(uri => ({ uri }))
      const [gltf, glb] = optimize({ images, buffers: [{ uri: 'seat.bin' }] })
      expect([gltf.code, gltf.error]).toEqual([0, ''])
      expect(glb.error).toBe('A .glb holds all of its parts, but this one asks for a file: "seat.bin"\n')
      for (const { code } of optimize({ images: [{ uri: 'data:,x' }, {}], buffers: [{}] })) expect(code).toBe(0)
    })

    it.each([
      ['above it', '../private.txt'],
      ['above it, in other words', 'pictures/%2e%2e/%2E%2E/private.txt'],
      ['anywhere on this computer', join(root, 'package.json').replaceAll('\\', '/')],
      ['on another computer', '//computer/files/private.txt'],
    ])('gets none from elsewhere, which everybody could then read: %s', (_, uri) => {
      project.write('private.txt', 'a secret')
      const error = `This model asks for a file outside of its own folder: ${quoted(uri)}\n`
      for (const part of ['images', 'buffers'])
        expect(optimize({ [part]: [{ uri }] })).toEqual(Array(2).fill({ code: 1, out: '', error }))
    })

    it('gets none that only seems to lie beside it', () => {
      project.write('elsewhere/private.txt', 'a secret')
      project.write('parts/wood.png', '')
      symlinkSync(join(project.folder, 'elsewhere'), join(project.folder, 'parts/linked'), 'junction')
      onTestFinished(() => unlinkSync(join(project.folder, 'parts/linked')))
      for (const { error } of optimize({ images: [{ uri: 'linked/private.txt' }] }))
        expect(error).toContain('outside of its own folder: "linked/private.txt"')
    })
  })

  it('takes nothing that is no model', () => {
    project.write('chair.glb', 'solid chair')
    project.write('folder/scene.gltf', '{}')
    project.write('null.gltf', 'null')
    for (const file of ['chair.glb', 'folder', 'null.gltf']) {
      const { code, error } = project.run(['optimize', file], pretendProgram())
      const [start, why] = error.split(' is no .glb or .gltf file: ')
      expect([code, start, why]).toEqual([1, join(project.folder, file), expect.stringMatching(/^".+"\n$/)])
    }
  })

  it('leaves nothing behind when glTF Transform breaks off', () => {
    project.write('half.gltf', '{ "buffers": [{ "uri": "missing.bin" }] }')
    const env = pretendProgram()
    const code = `import('node:fs').then(fs => { fs.writeFileSync(process.argv[4], 'half'); process.exit(1) })`
    project.write('programs/gltf-transform', `#!${process.execPath}\n${code}`)
    project.write('programs/node_modules/@gltf-transform/cli/bin/cli.js', code)
    expectProblem(['optimize', 'half.gltf'], 'gltf-transform stopped with an error.', { env, before })
    expect(readdirSync(join(project.folder, 'web/public/models')).filter(name => name.startsWith('half'))).toEqual([])
  })

  it('says so when it replaces a model', () => {
    const add = () => project.run(['optimize', 'tyre.glb'], pretendProgram()).out
    copyFileSync(join(root, 'web/public/models/old_tyre.glb'), join(project.folder, 'tyre.glb'))
    const said = 'It replaces the model that had this name.'
    expect(add()).not.toContain(said)
    expect(add()).toContain(said)
  })

  it('puts nothing in the place of the models that the game itself loads', () => {
    for (const name of ['car', 'trees']) {
      project.write(`${name}.glb`, '')
      const message = `The game itself loads models/${name}.glb. Give this model another name.`
      expectProblem(['optimize', `${name}.glb`], message, { env: pretendProgram() })
    }
  })

  it('keeps nothing that the page cannot show, but the model that it would have replaced', () => {
    project.write('old.gltf', '{ "asset": { "version": "1.0" } }')
    const optimize = () => project.run(['optimize', 'old.gltf'], pretendProgram())
    const models = () => readdirSync(join(project.folder, 'web/public/models')).filter(name => name.startsWith('old'))
    const { code, error } = optimize()
    expect([code, error]).toEqual([1, expect.stringContaining('The page cannot show this model: ')])
    expect(models()).toEqual([])
    project.write('web/public/models/old.glb', 'the one before')
    expect(optimize().code).toBe(1)
    expect(models()).toEqual(['old.glb'])
    expect(project.read('web/public/models/old.glb')).toBe('the one before')
  })
})

describe('a mistake', () => {
  it.each([
    [['dance'], 'There is no command "dance". See: npm run realms -- help'],
    [['toString'], 'There is no command "toString". See: npm run realms -- help'],
    [
      ['serve', '15151'],
      '"15151" is not expected here.\nUsage: npm start -- [--lan] [--port n] [--no-open] [--practice]',
    ],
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
