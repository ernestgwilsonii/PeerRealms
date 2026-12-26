/**
 * "fetch" adds free models and surfaces from the internet. It trusts nobody there: not with addresses, and not with
 * file names. What cannot look right in the game it refuses before it downloads anything.
 */
import { existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import fetchAsset, { takes } from '../../../cli/commands/fetch.mjs'

const add = (id: string, name?: string) => fetchAsset({ ...takes, words: [id, name] })

/** In the place of Poly Haven: it says what something is, and which files it has. Returns what it is asked for. */
function polyHaven(type: number, files: object) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (address: string) => {
    asked.push(address)
    return Response.json(address.includes('/info/') ? { type } : address.includes('/files/') ? files : {})
  })
  return asked
}
/** It says where a model is, and which `parts` it has. */
const library = ({ url = 'https://dl.polyhaven.org/chair.gltf', parts = {} } = {}) =>
  polyHaven(2, { gltf: { '1k': { gltf: { url, include: parts } } } })
/** It has these pictures of a surface. */
const surface = (...pictures: string[]) =>
  polyHaven(
    1,
    Object.fromEntries(pictures.map(p => [p, { '1k': { jpg: { url: `https://dl.polyhaven.org/${p}.jpg` } } }])),
  )
/** All that it may ask for before it knows whether it wants to have this. */
const lists = (id: string) => ['info', 'files'].map(list => `https://api.polyhaven.com/${list}/${id}`)
afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([
  'https://example.org/chair.gltf',
  'https://notpolyhaven.org/chair.gltf',
  'https://polyhaven.org.example.org/chair.gltf',
  'http://dl.polyhaven.org/chair.gltf',
])('takes nothing from %s, even if Poly Haven says that a model or a part of it is there', async url => {
  for (const model of [{ url }, { parts: { 'chair.bin': { url } } }]) {
    const asked = library(model)
    await expect(add('chair')).rejects.toThrow(`Unexpected address: ${url}`)
    expect(asked).not.toContain(url)
  }
})

it('writes no part of a model outside its own folder, whatever the part is called', async () => {
  const name = `peerrealms-was-here-${process.pid}.bin`
  const outside = join(tmpdir(), name)
  onTestFinished(() => rmSync(outside, { force: true }))
  library({ parts: { [`../${name}`]: { url: 'https://dl.polyhaven.org/chair.bin' } } })
  await expect(add('chair')).rejects.toThrow(`Unexpected file name: ../${name}`)
  expect(existsSync(outside)).toBe(false)
})

it.each([
  ['https://polyhaven.com/a/chair', 'chair'],
  ['chair', '../chair'],
  ['chair', 'C:/chair'],
])('asks for names, and not for an address or a path as in "%s %s"', async (id, name) => {
  const asked = library()
  await expect(add(id, name)).rejects.toThrow('The id is the last part of a polyhaven.com address.')
  expect(asked).toEqual([])
})

it.each(['car', 'trees', 'Trees'])('puts nothing in the place of %s.glb, which the game itself loads', async name => {
  const asked = library()
  const file = `models/${name.toLowerCase()}.glb`
  await expect(add('chair', name)).rejects.toThrow(`The game itself loads ${file}. Give this model another name.`)
  expect(asked).toEqual(lists('chair'))
})

it.each([
  [['Diffuse', 'nor_gl'], 'roughness'],
  [['nor_gl', 'Rough'], 'colour'],
  [['Diffuse'], 'bumps and roughness'],
])('takes no surface that has only %s, and says that it lacks its %s', async (pictures, missing) => {
  const asked = surface(...pictures)
  await expect(add('marble_01', 'marble')).rejects.toThrow(`This surface has no picture of its ${missing}, `)
  expect(asked).toEqual(lists('marble_01'))
})

it('takes no surface under a name that the rules would cut, while a model may have a long one', async () => {
  const asked = surface('Diffuse', 'nor_gl', 'Rough')
  const message = '"marble_floor_01" is too long for a surface. A Realm keeps 12 characters of it'
  await expect(add('marble_floor_01')).rejects.toThrow(message)
  expect(asked).toEqual(lists('marble_floor_01'))
  library({ url: 'https://example.org/bench.gltf' })
  await expect(add('modular_street_seating')).rejects.toThrow('Unexpected address')
})

it.each(['wood', 'lawn'])('takes no surface under the name %s, which the page draws by itself', async name => {
  const asked = surface('Diffuse', 'nor_gl', 'Rough')
  await expect(add('marble_01', name)).rejects.toThrow(`The page draws "${name}" by itself`)
  expect(asked).toEqual(lists('marble_01'))
})

it.each(['rock', 'grass'])(
  'puts nothing in the place of the surface %s, which the ground of every realm shows',
  async name => {
    const asked = surface('Diffuse', 'nor_gl', 'Rough')
    await expect(add('marble_01', name)).rejects.toThrow(`There is a surface "${name}" already. Choose another name`)
    expect(asked).toEqual(lists('marble_01'))
  },
)
