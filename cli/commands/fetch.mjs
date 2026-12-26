import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { addModel, needFreeName } from '../lib/models.mjs'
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
    if (type === MODEL) await model(files, folder, name, { texture, error })
    else await surface(files, folder, name)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

async function model(files, folder, name, options) {
  needFreeName(name)
  const { url, include = {} } = files.gltf['1k'].gltf
  const from = await save(url, folder, 'model.gltf')
  for (const [part, file] of Object.entries(include)) await save(file.url, folder, part)
  await addModel(from, name, options)
}

/** The three pictures the game uses: what each shows, its name at Poly Haven, and how its file name ends here. */
const pictures = [
  ['colour', 'Diffuse', ''],
  ['bumps', 'nor_gl', '_n'],
  ['roughness', 'Rough', '_r'],
]

async function surface(files, folder, name) {
  const source = kind => files[kind]?.['1k']?.jpg ?? files[kind]?.['1k']?.png
  const missing = pictures.filter(([, kind]) => !source(kind)).map(([what]) => what)
  if (missing.length === pictures.length) throw new Problem('That is neither a model nor a surface.')
  if (missing.length)
    throw new Problem(
      `This surface has no picture of its ${missing.join(' and ')}, which the game needs. Choose another.`,
    )
  await needShortName(name)
  await needNewSurface(name)
  // The ground and the materials of every Realm use some of them.
  const there = join(library, `textures/${name}.webp`)
  if (existsSync(there))
    throw new Problem(`There is a surface "${name}" already. Choose another name, or delete ${there}`)
  const ffmpeg = needProgram('ffmpeg')
  for (const [, kind, ending] of pictures) {
    const from = await save(source(kind).url, folder, `picture${ending}`)
    const size = `scale=${kind === 'Rough' ? 512 : 1024}:-1`
    const to = join(folder, `${name}${ending}.webp`)
    run(ffmpeg, ['-loglevel', 'error', '-y', '-i', from, '-vf', size, '-quality', '78', to])
  }
  // Only now that all three are there: one or two alone are of no use.
  for (const [, , ending] of pictures) {
    const file = `${name}${ending}.webp`
    copyFileSync(join(folder, file), join(library, 'textures', file))
    report(`textures/${file}`)
  }
}

/** The rules cut a long name when they read a Realm, and by half a name the page finds no surface. */
async function needShortName(name) {
  // Only now: it loads the rules, which the help does not need.
  const { clean_realm } = await import('../../host/lib/core.mjs')
  const [{ material }] = JSON.parse(clean_realm(JSON.stringify({ objects: [{ kind: 'box', material: name }] }))).objects
  if (material !== name)
    throw new Misuse(
      `"${name}" is too long for a surface. A Realm keeps ${material.length} characters of it, and would show plaster.`,
    )
}

/** The page draws wood, metal and some others without pictures, and would never show the ones that come now. */
async function needNewSurface(name) {
  const { isPhoto, photos, surfaceOf } = await import('../../web/src/game/materials.ts')
  if (isPhoto(name) ? photos[name].lawn : surfaceOf(name) === name)
    throw new Problem(`The page draws "${name}" by itself, without these pictures. Choose another name.`)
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
