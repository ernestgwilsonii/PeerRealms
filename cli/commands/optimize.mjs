import { existsSync } from 'node:fs'
import { parse, resolve } from 'node:path'
import { addModel, needFreeName } from '../lib/models.mjs'
import { Misuse, Problem } from '../lib/problem.mjs'

export const usage = 'npm run realms -- optimize <file.glb> [--texture size] [--error e]'
export const about = 'shrink a 3D model and add it to the library'
export const takes = { words: 1, texture: 1024, error: 0.0001 }

export default async function optimize({ words: [model], texture, error }) {
  if (!model) throw new Misuse('Which model?')
  // npm runs this in the project folder; INIT_CWD is where the person typed it.
  const from = resolve(process.env.INIT_CWD ?? '.', model)
  if (!existsSync(from)) throw new Problem(`There is no file ${from}`)
  const name = parse(from)
    .name.toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
  needFreeName(name)
  await addModel(from, name, { texture, error })
}
