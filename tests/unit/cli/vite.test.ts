/** What a real Vite hands out with the settings of this project: while you develop, and as the finished page. */
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer, get, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { build, createLogger, createServer as createVite, type InlineConfig, preview, type ServerOptions } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocket, WebSocketServer } from 'ws'
import config, { credits, network, realms } from '../../../vite.config.ts'
import { root } from '../../helpers/core.ts'
import { soon } from '../../helpers/soon.ts'

let folder = ''
let files = ''
beforeAll(() => {
  folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'peerrealms-vite-')))
  files = join(folder, 'realms')
  mkdirSync(files)
  writeFileSync(join(folder, 'index.html'), '<!doctype html><title>The page</title>')
  writeFileSync(join(files, 'good.json'), '{ "name": "Good" }')
  writeFileSync(join(files, 'broken.json'), '{ "name": ')
})
afterAll(() => rmSync(folder, { recursive: true, maxRetries: 5 }))
const list = [{ id: 'good', address: 'realm:good', name: 'Good', description: '', biome: 'meadow' }]

let warnings: string[] = []
const customLogger = createLogger('silent')
customLogger.warn = why => warnings.push(why)
/** Vite with nothing but what a test gives it. It prints nothing, and its warnings land in our list. */
const plain = { configFile: false, customLogger, logLevel: 'silent' } as const
beforeEach(() => {
  warnings = []
})

const closers: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const close of closers.splice(0)) await close()
})

/** Opens a server at any free port of this computer, and returns the port. */
async function listen(server: Server) {
  await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready))
  closers.push(() => new Promise(closed => server.close(closed)))
  return (server.address() as AddressInfo).port
}

/** Starts Vite without a port of its own, and returns how to ask it for a page. */
async function develop(config: InlineConfig) {
  const vite = await createVite({
    cacheDir: join(folder, 'cache'),
    customLogger,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
    ...config,
  })
  const port = await listen(createServer(vite.middlewares))
  closers.push(() => vite.close())
  return (page: string) => fetch(`http://127.0.0.1:${port}/${page}`)
}

describe('one broken realm file', () => {
  it('does not hide the others while you develop', async () => {
    const ask = await develop({ configFile: false, root: folder, plugins: [realms(files)] })
    expect(await (await ask('realms/index.json')).json()).toEqual(list)
    expect(warnings).toEqual([expect.stringMatching(/^Left out broken\.json: /)])
    expect(await (await ask('realms/good.json')).json()).toEqual({ name: 'Good' })
    expect((await ask('realms/missing.json')).status).toBe(404)
  })

  it('does not hide the others on the finished site, and is not part of it', async () => {
    const site = join(folder, 'finished')
    const plugins = [realms(files, files)]
    await build({ ...plain, root: folder, plugins, build: { outDir: 'finished' } })
    expect(JSON.parse(readFileSync(join(site, 'realms/index.json'), 'utf8'))).toEqual(list)
    expect(JSON.parse(readFileSync(join(site, 'realms/good.json'), 'utf8'))).toEqual({ name: 'Good' })
    expect(existsSync(join(site, 'realms/broken.json'))).toBe(false)
    expect(warnings).toEqual([expect.stringContaining('Left out broken.json: ')])
  })
})

it('the finished page has the Realms of the project, wherever yours are: it may be meant for everybody', async () => {
  vi.stubEnv('PEERREALMS_DIR', files)
  await build({ ...plain, root: folder, plugins: [realms()], build: { outDir: 'for-everybody' } })
  vi.unstubAllEnvs()
  const shipped = readdirSync(join(folder, 'for-everybody/realms')).filter(file => file !== 'index.json')
  expect(shipped).toEqual(readdirSync(join(root, 'realms')))
})

it('no other file of your computer is mistaken for a Realm, whatever is asked for', async () => {
  writeFileSync(join(folder, 'private.json'), '{ "password": "1234" }')
  const ask = await develop({ configFile: false, root: files, plugins: [realms(files)] })
  const { hostname, port } = new URL((await ask('')).url)
  for (const file of ['../private.json', '..%2fprivate.json', '..%5cprivate.json', 'x/../../private.json']) {
    // Unlike "fetch", this sends an address with dots as it is.
    const [reply]: IncomingMessage[] = await once(get({ hostname, port, path: `/realms/${file}` }), 'response')
    expect(reply.statusCode, file).toBe(404)
    expect(await text(reply), file).not.toContain('1234')
  }
})

describe('a Realm file that somebody saves', () => {
  const save = (text: string) => writeFileSync(join(files, 'good.json'), text)
  afterEach(() => {
    save('{ "name": "Good" }')
    vi.unstubAllEnvs()
  })

  it.each([
    ['is loaded by the page, as there is no central server that would send it', ''],
    ['is left to the central server', 'http://127.0.0.1:15150'],
  ])('%s', async (_, central) => {
    vi.stubEnv('PEERREALMS_SERVER', central)
    const server = { middlewareMode: true, ws: false, watch: { usePolling: true, interval: 20 } } as const
    const cacheDir = join(folder, 'cache')
    // The page lies beside the Realms, as in this project, so that Vite does not watch them by itself.
    const page = mkdtempSync(join(folder, 'page-'))
    const vite = await createVite({ ...plain, root: page, cacheDir, plugins: [realms(files)], server })
    closers.push(() => vite.close())
    const told = vi.spyOn(vite.ws, 'send').mockReturnValue()
    const noticed = vi.fn()
    vite.watcher.on('all', noticed)
    // With a central server Vite need not watch them. But if it saw nothing, its silence would prove nothing.
    if (central) vite.watcher.add(files)
    await soon(() => {
      // Again and again, as Vite does not say from when on it watches the folder.
      save('{ "name": "Better" }')
      expect(noticed.mock.calls.flat()).toContain(join(files, 'good.json'))
    })
    if (central) expect(told).not.toHaveBeenCalled()
    else expect(told).toHaveBeenCalledWith({ type: 'full-reload' })
  })

  it('is there with the next page load when the finished page is shown', async () => {
    const shown = { port: 0, host: '127.0.0.1' }
    await build({ ...plain, root: folder, plugins: [realms(files)] })
    const site = await preview({ ...plain, root: folder, plugins: [realms(files)], preview: shown })
    closers.push(() => site.close())
    save('{ "name": "Better" }')
    const page = `http://127.0.0.1:${(site.httpServer.address() as AddressInfo).port}`
    expect(await (await fetch(`${page}/realms/good.json`)).json()).toEqual({ name: 'Better' })
    expect((await fetch(`${page}/realms/missing.json`)).status).toBe(404)
  })
})

it('a slip in the network settings stops the build and names the file', async () => {
  const file = join(folder, 'network.json')
  writeFileSync(file, '{ "relays": [], }')
  const making = build({ ...plain, root: folder, plugins: [network(file)] })
  await expect(making).rejects.toThrow(/Cannot use the network settings in .*network\.json/)
})

describe("other people's work", () => {
  it('is credited while you develop', async () => {
    const ask = await develop({ configFile: false, root: folder, plugins: [credits()] })
    const reply = await ask('credits.txt')
    expect(reply.headers.get('content-type')).toContain('text/plain')
    expect(await reply.text()).toContain('Microsoft Rocketbox')
  })

  it('is credited on the finished site, with the npm packages that are in it', async () => {
    const site = join(folder, 'credited')
    const three = JSON.stringify(join(root, 'node_modules/three/src/math/Vector2.js'))
    writeFileSync(join(folder, 'code.js'), `import { Vector2 } from ${three}; console.log(new Vector2())`)
    writeFileSync(join(folder, 'code.html'), '<!doctype html><script type="module" src="./code.js"></script>')
    await build({
      ...plain,
      root: folder,
      plugins: [credits()],
      build: { ...config.build, outDir: site, rolldownOptions: { input: join(folder, 'code.html') } },
    })
    expect(readFileSync(join(site, 'credits.txt'), 'utf8')).toMatch(/\nthree [\d.]+ \(MIT\)\n/)
    expect(readdirSync(site).sort()).toEqual(['assets', 'code.html', 'credits.txt'])
  })
})

describe('"npm run dev"', () => {
  /** Starts Vite as it does, but at any free port, and returns where it listens. */
  async function open(server: ServerOptions = {}) {
    const here = { ...config.server, port: 0, ws: false, watch: null, ...server } as const
    const vite = await createVite({ ...plain, root: folder, cacheDir: join(folder, 'cache'), server: here })
    closers.push(() => vite.close())
    await vite.listen()
    return vite.httpServer!.address() as AddressInfo
  }

  it('lets in only this computer', async () => {
    const { address } = await open()
    expect(['127.0.0.1', '::1']).toContain(address)
  })

  it('is at port 15160 and never moves to the next one, where you would not look for the page', async () => {
    expect(config.server!.port).toBe(15160)
    const port = await listen(createServer())
    await expect(open({ port, host: '127.0.0.1' })).rejects.toThrow(`Port ${port} is already in use`)
  })

  it('passes on to the central server what the page asks it, and what is said in a Realm', async () => {
    const central = createServer((question, reply) => reply.end(`asked for ${question.url}`))
    new WebSocketServer({ server: central }).on('connection', (visitor, { url }) => visitor.send(`welcome to ${url}`))
    vi.stubEnv('PEERREALMS_SERVER', `http://127.0.0.1:${await listen(central)}`)
    vi.resetModules()
    const { default: now } = await import('../../../vite.config.ts')
    vi.unstubAllEnvs()
    const { port } = await open({ host: '127.0.0.1', proxy: now.server!.proxy })

    expect(await (await fetch(`http://127.0.0.1:${port}/api/realms`)).text()).toBe('asked for /api/realms')
    const visitor = new WebSocket(`ws://127.0.0.1:${port}/ws/meadow`, { handshakeTimeout: 20_000 })
    const [heard] = await once(visitor, 'message')
    visitor.terminate()
    expect(String(heard)).toBe('welcome to /ws/meadow')
  })
})

it('without a central server, the page that asks for one gets a page back and no error', async () => {
  const ask = await develop({ configFile: join(root, 'vite.config.ts'), root: join(root, 'web') })
  const reply = await ask('api/realms')
  expect([reply.status, await reply.text()]).toEqual([200, expect.stringContaining('<title>')])
  expect(warnings).toEqual([])
})
