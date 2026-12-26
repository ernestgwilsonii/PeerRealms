import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { shrinkModel } from '../lib/models.mjs'
import { Misuse, Problem } from '../lib/problem.mjs'
import { needProgram, root, run } from '../lib/run.mjs'

export const usage = 'npm run realms -- fetch <id> [name] [--texture size] [--error e]'
export const about = 'add a free photo-scanned model or surface from polyhaven.com'
export const takes = { words: 2, texture: 512, error: 0.01 }

const library = join(root, 'web/public')
const MODEL = 2

export default async function fetchAsset({ words: [id = '', name = id], texture, error }) {
  if (!/^\w+$/.test(id) || !/^[\w-]+$/.test(name))
    throw new Misuse('The id is the last part of a polyhaven.com address.')
  const { type } = await (await download(`https://api.polyhaven.com/info/${id}`)).json()
  const files = await (await download(`https://api.polyhaven.com/files/${id}`)).json()
  const folder = mkdtempSync(join(tmpdir(), 'peerrealms-fetch-'))
  try {
    if (type === MODEL)
      await model(files, folder, name, ['--texture-size', `${texture}`, '--simplify-error', `${error}`])
    else await surface(files, folder, name)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

async function model(files, folder, name, options) {
  const { url, include = {} } = files.gltf['1k'].gltf
  const from = await save(url, folder, 'model.gltf')
  for (const [part, file] of Object.entries(include)) await save(file.url, folder, part)
  const to = `models/${name}.glb`
  shrinkModel(from, join(library, to), options, ['ignore', 'ignore', 'inherit'])
  report(to)
}

/** Colour, bumps and roughness: the three pictures the game uses. */
async function surface(files, folder, name) {
  const ffmpeg = needProgram('ffmpeg')
  const pictures = { Diffuse: '', nor_gl: '_n', Rough: '_r' }
  if (!files.Diffuse) throw new Problem('That is neither a model nor a surface.')
  for (const [kind, ending] of Object.entries(pictures)) {
    const { jpg, png } = files[kind]?.['1k'] ?? {}
    if (!jpg && !png) continue
    const from = await save((jpg ?? png).url, folder, `picture${ending}`)
    const to = `textures/${name}${ending}.webp`
    const size = `scale=${kind === 'Rough' ? 512 : 1024}:-1`
    run(ffmpeg, ['-loglevel', 'error', '-y', '-i', from, '-vf', size, '-quality', '78', join(library, to)])
    report(to)
  }
}

const report = file => console.log(`${file}  ${(statSync(join(library, file)).size / 1024).toFixed(0)} KB`)

/** Only ever from Poly Haven, whatever its lists of files may say. */
async function download(url) {
  const { protocol, hostname } = new URL(url)
  if (protocol !== 'https:' || !/(^|\.)polyhaven\.(com|org)$/.test(hostname))
    throw new Problem(`Unexpected address: ${url}`)
  const reply = await fetch(url, { headers: { 'User-Agent': 'peerrealms/1.0' } }).catch(() => {
    throw new Problem(`${hostname} does not answer. Is this computer online?`)
  })
  if (reply.status === 404) throw new Problem(`polyhaven.com has nothing by that name: ${url}`)
  if (!reply.ok) throw new Problem(`${url} answered ${reply.status}`)
  return reply
}

/** A model's parts name their own folders. They stay inside ours. */
async function save(url, folder, name) {
  const file = join(folder, name)
  if (!file.startsWith(folder + sep)) throw new Problem(`Unexpected file name: ${name}`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, Buffer.from(await (await download(url)).arrayBuffer()))
  return file
}
