/** The scripts of the add-models skill, used as it tells you to. */
import { spawnSync } from 'node:child_process'
import { cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { root } from '../../helpers/core.ts'
import { fence } from '../../helpers/fence.ts'
import { Project } from './project.ts'

const scripts = '.claude/skills/add-models/scripts'
let project: Project

function node(...args: string[]) {
  const options = { cwd: project.folder, encoding: 'utf8', timeout: 40_000 } as const
  const { status, stdout, stderr } = spawnSync(process.execPath, args, options)
  return { code: status, out: stdout, error: stderr }
}

beforeAll(() => {
  project = new Project()
  project.install()
  for (const part of [scripts, 'web/public/models/old_tyre.glb'])
    cpSync(join(root, part), join(project.folder, part), { recursive: true })
})
afterAll(() => project.remove())

it('library.mjs says how big every model is, and what it costs to draw', async () => {
  writeFileSync(join(project.folder, 'web/public/models/fence.glb'), await fence({ once: true }))
  expect(node(`${scripts}/library.mjs`)).toEqual({
    code: 0,
    out: `models/fence.glb: "size": [2.05, 1.72, 1.58], triangles: 6, draw calls: 1
models/old_tyre.glb: "size": [0.6, 0.6, 0.163], triangles: 622, draw calls: 1
`,
    error: '',
  })
})

describe('find.mjs', () => {
  /** Searches a Poly Haven that has these answers and no others, each under the end of its address. */
  function find(words: string[], answers: Record<string, object>) {
    const code = `const answers = ${JSON.stringify(answers)}
      globalThis.fetch = async address => {
        const answer = answers[address.replace('https://api.polyhaven.com/', '')]
        if (!answer) throw new Error('Nobody should ask for ' + address)
        return Response.json(answer)
      }`
    project.write('poly-haven.mjs', code)
    return node('--import', './poly-haven.mjs', `${scripts}/find.mjs`, ...words)
  }

  it('names the models that fit, the most popular first, with their size and what there is to download', () => {
    const { code, out, error } = find(['bench'], {
      'assets?type=models': {
        old_bench: { name: 'Old', tags: [], dimensions: [1160, 500, 890], polycount: 630, download_count: 5 },
        lamp: { name: 'Lamp', tags: ['park'], dimensions: [200, 200, 3000], polycount: 90, download_count: 99 },
        seat: { name: 'Seat', tags: ['Bench'], dimensions: [2000, 600, 800], polycount: 1200, download_count: 7 },
      },
      'files/old_bench': { gltf: { '1k': { gltf: { size: 1e6, include: { 'old.bin': { size: 2e6 } } } } } },
      'files/seat': { gltf: { '1k': { gltf: { size: 4e5 } } } },
    })
    expect({ code, error }).toEqual({ code: 0, error: '' })
    expect(out.split('\n').slice(0, 3)).toEqual([
      '2 of 3 models fit "bench", the most popular first:',
      'seat: 2 x 0.8 x 0.6 m, 1200 polygons, 0.4 MB',
      'old_bench: 1.16 x 0.89 x 0.5 m, 630 polygons, 3.0 MB',
    ])
  })

  it('warns of a surface that lacks a picture', () => {
    const picture = (type: string, size: number) => ({ '1k': { [type]: { size } } })
    const marble = { name: 'Marble', tags: [], dimensions: [3000, 3000], download_count: 1 }
    const whole = { Diffuse: picture('jpg', 5e5), nor_gl: picture('png', 1e6), Rough: picture('jpg', 1e5) }
    const { out } = find(['marble', 'surfaces'], {
      'assets?type=textures': { marble_01: marble, marble_02: { ...marble, download_count: 0 } },
      'files/marble_01': whole,
      'files/marble_02': { ...whole, Rough: undefined },
    })
    expect(out.split('\n').slice(1, 3)).toEqual([
      'marble_01: 3 m per repeat, 1.6 MB',
      'marble_02: 3 m per repeat, 1.5 MB, a picture is missing',
    ])
  })

  it.each([[[]], [['marble', 'tiles']]])('says how it is used when it is called with %j', words => {
    const error = `Usage: node ${scripts}/find.mjs <word> [models|surfaces]\n`
    expect(find(words, {})).toEqual({ code: 1, out: '', error })
  })
})
