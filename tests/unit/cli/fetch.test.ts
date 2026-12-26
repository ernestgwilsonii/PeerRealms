/** "fetch" adds free models from the internet. It trusts nobody there: not with addresses, and not with file names. */
import { existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import fetchAsset, { takes } from '../../../cli/commands/fetch.mjs'

const add = (id: string, name?: string) => fetchAsset({ ...takes, words: [id, name] })

/** In the place of Poly Haven: it says where a model is, and which `parts` it has. Returns what it is asked for. */
function library({ url = 'https://dl.polyhaven.org/chair.gltf', parts = {} } = {}) {
  const asked: string[] = []
  const files = { gltf: { '1k': { gltf: { url, include: parts } } } }
  vi.stubGlobal('fetch', async (address: string) => {
    asked.push(address)
    return Response.json(address.includes('/info/') ? { type: 2 } : address.includes('/files/') ? files : {})
  })
  return asked
}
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
