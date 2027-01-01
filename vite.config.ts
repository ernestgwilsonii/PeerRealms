import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, normalizePath, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import { ports } from './cli/lib/ports.mjs'
import { examplesDir, realmList, realmsDir } from './cli/lib/realm-files.mjs'
import { creditsText } from './tools/credits.mjs'

/** Where the central server behind the page listens. "npm run dev" says so, if there is one. */
const central = () => process.env.PEERREALMS_SERVER ?? ''

/**
 * Ships the Realm files with the site, so it also works with no server at all. A finished page has those of the project:
 * it may go online, and nobody should have to remember a setting of this terminal then.
 */
export function realms(from = realmsDir(), shipped = examplesDir): Plugin {
  let to = ''
  /** On your own computer they come straight from the folder, so a saved file is there with the next page load. */
  const offer = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use('/realms', (req, res, next) => {
      const file = (req.url ?? '').split('?')[0].slice(1)
      if (!/^[\w-]+\.json$/.test(file)) return next()
      res.setHeader('content-type', 'application/json')
      if (file === 'index.json') {
        return void res.end(JSON.stringify(realmList(from, why => server.config.logger.warn(why))))
      }
      if (!existsSync(join(from, file))) {
        res.statusCode = 404
        return void res.end()
      }
      res.end(readFileSync(join(from, file)))
    })
  }
  return {
    name: 'realms',
    configResolved({ root, build }) {
      to = resolve(root, build.outDir, 'realms')
    },
    configurePreviewServer: offer,
    configureServer(server) {
      offer(server)
      // A central server moves everyone to the new version. Without one, the page has to load it.
      if (central()) return
      const folder = `${normalizePath(from)}/`
      server.watcher.add(from)
      server.watcher.on('all', (_, file) => {
        if (normalizePath(file).startsWith(folder)) server.ws.send({ type: 'full-reload' })
      })
    },
    closeBundle() {
      const list = realmList(shipped, why => this.warn(why))
      mkdirSync(to, { recursive: true })
      for (const { id } of list) cpSync(join(shipped, `${id}.json`), join(to, `${id}.json`))
      writeFileSync(join(to, 'index.json'), JSON.stringify(list))
    },
  }
}

/** A slip in the network settings stops the build. Players would only notice that they cannot connect. */
export function network(file = join(import.meta.dirname, 'web/public/network.json')): Plugin {
  return {
    name: 'network',
    buildStart() {
      try {
        JSON.parse(readFileSync(file, 'utf8'))
      } catch (e) {
        this.error(`Cannot use the network settings in ${file}: ${(e as Error).message}`)
      }
    },
  }
}

/** Vite lists the npm packages inside the page, with their licences, in a file of this name. */
const packages = 'packages.json'

/** Other people's work travels with its notices: credits.txt, which the start page links to. */
export function credits(): Plugin {
  return {
    name: 'credits',
    configureServer(server) {
      server.middlewares.use('/credits.txt', (_, res) => {
        res.setHeader('content-type', 'text/plain; charset=utf-8')
        res.end(creditsText())
      })
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const list = bundle[packages]
        if (list?.type !== 'asset') return this.error('Vite did not list the packages')
        delete bundle[packages]
        this.emitFile({ type: 'asset', fileName: 'credits.txt', source: creditsText(JSON.parse(String(list.source))) })
      },
    },
  }
}

export default defineConfig({
  root: 'web',
  base: './',
  plugins: [network(), realms(), credits()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    license: { fileName: packages },
  },
  server: {
    port: ports.page,
    strictPort: true, // never drift onto, or get confused with, another app
    // Without a central server the page falls back to the Realm files above.
    proxy: central() ? { '/api': central(), '/ws/': { target: central(), ws: true } } : {},
  },
  // Otherwise it would copy the proxy, and at the port of the server pass every question on to itself.
  preview: { proxy: {} },
})
