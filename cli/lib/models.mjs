/** Makes 3D models small enough for phones, with glTF Transform (https://gltf-transform.dev). */
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { Problem } from './problem.mjs'
import { needProgram, root, run, windows } from './run.mjs'
import { quoted } from './words.mjs'

/** The game draws all cars and trees with these two. On Windows and Macs Trees.glb would be the same file. */
export function needFreeName(name) {
  const file = `models/${name.toLowerCase()}.glb`
  if (['models/car.glb', 'models/trees.glb'].includes(file))
    throw new Problem(`The game itself loads ${file}. Give this model another name.`)
}

/**
 * A model may name files that belong to it, and glTF Transform takes in whatever it names. One from a stranger could
 * name a private file of this computer, which everybody would then get with the model. So all of them must lie beside it,
 * and a .glb, which usually comes alone and lies among the downloads, may name none.
 */
function needOwnFiles(from) {
  let isGlb
  let uris
  try {
    const bytes = readFileSync(from)
    // In a .glb the text begins after 20 bytes, and four of them say how long it is.
    isGlb = bytes.toString('latin1', 0, 4) === 'glTF'
    const text = isGlb ? bytes.subarray(20, 20 + bytes.readUInt32LE(12)) : bytes
    const { buffers, images } = JSON.parse(new TextDecoder().decode(text))
    uris = [...(buffers ?? []), ...(images ?? [])].map(part => part.uri)
  } catch (e) {
    // It may also be a folder, or too large for Node.js.
    throw new Problem(`${from} is no .glb or .gltf file: ${quoted(e.message)}`)
  }
  const folder = realpathSync(dirname(from))
  const isBeside = file => {
    const way = relative(folder, file)
    return !isAbsolute(way) && !/^\.\.([\\/]|$)/.test(way)
  }
  for (const uri of uris) {
    if (!uri || `${uri}`.startsWith('data:')) continue
    const file = resolve(folder, plain(`${uri}`))
    // First by its name alone: to look at a file on another computer, Windows would sign in there.
    if (!isBeside(file) || (existsSync(file) && !isBeside(realpathSync(file))))
      throw new Problem(`This model asks for a file outside of its own folder: ${quoted(uri)}`)
    if (isGlb) throw new Problem(`A .glb holds all of its parts, but this one asks for a file: ${quoted(uri)}`)
  }
}

/** A name without the % signs that stand for letters. One that makes no sense stays as it is. */
function plain(uri) {
  try {
    return decodeURIComponent(uri)
  } catch {
    return uri
  }
}

/**
 * Puts a smaller copy of the model `from` into the library, and says how to use it.
 * `texture` is the longest side of its pictures in pixels, `error` how far its surface may move, as a part of its size.
 */
export async function addModel(from, name, { texture, error }) {
  const url = `models/${name}.glb`
  const to = join(root, 'web/public', url)
  // The model that has this name now stays until it is certain that the page can show the new one.
  const made = join(root, 'web/public/models', `${name}.new.glb`)
  const found = needProgram('gltf-transform')
  needOwnFiles(from)
  // On Windows npm installs a .cmd file, which Node cannot start. The script it calls lies beside it.
  const script = join(dirname(found), 'node_modules/@gltf-transform/cli/bin/cli.js')
  const [program, ...first] = windows ? [process.execPath, script] : [found]
  const args = [...first, 'optimize', from, made, '--compress', 'meshopt', '--texture-compress', 'webp']
  args.push('--texture-size', `${texture}`, '--simplify-error', `${error}`)
  // Equal parts become one shape. Instances would take a draw call of their own.
  args.push('--instance', 'false')
  console.log('Making the model smaller')
  try {
    // What it prints repeats words of the model as they are. When it fails, they are shown in quotes.
    run(program, args, { name: 'gltf-transform', stdio: ['ignore', 'pipe', 'inherit'] })
  } catch (e) {
    rmSync(made, { force: true })
    throw e
  }

  const { size, triangles, calls } = await measure(made).catch(e => {
    rmSync(made)
    throw new Problem(`The page cannot show this model: ${quoted(e.message)}`)
  })
  const replaced = existsSync(to)
  renameSync(made, to)
  const kilobytes = (statSync(to).size / 1024).toFixed(0)
  console.log(`\n${url}  ${kilobytes} KB, triangles: ${triangles}, draw calls: ${calls}`)
  if (replaced) console.log('It replaces the model that had this name.')
  console.log(`Use it in a Realm file. It is ${size[1]} m high. If that is wrong, change all three numbers alike:`)
  // A Realm keeps no side below 0.05. With a 0 the thing is drawn as it is, and is not solid.
  const sides = Math.max(...size) < 0.05 ? size : size.map(side => (side < 0.05 ? 0 : side))
  console.log(`  { "kind": "model", "pos": [0, 0, 0], "size": [${sides.join(', ')}], "url": "${url}" }`)
}

/** Loads a finished model as the page does, and says how big it is in metres and what it costs to draw. */
export async function measure(file) {
  const { gltf, loadModel } = await import('../../web/src/game/gltf.ts')
  const { Texture, Vector3 } = await import('three/webgpu')
  // Pictures need a browser, and change nothing about the shapes. All that the page can show are .webp by now.
  gltf.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new Texture() }))
  const { buffer, byteOffset, byteLength } = readFileSync(file)
  gltf.loadAsync = () => gltf.parseAsync(buffer.slice(byteOffset, byteOffset + byteLength), '')
  const { parts, box } = await loadModel(file)
  const corners = parts.map(
    ({ geometry, matrices }) => (geometry.index ?? geometry.attributes.position).count * matrices.length,
  )
  return {
    size: Array.from(box.getSize(new Vector3()), metres => Number(metres.toPrecision(3))),
    triangles: corners.reduce((sum, count) => sum + count, 0) / 3,
    calls: parts.length,
  }
}
