import { existsSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { shrinkModel } from '../lib/models.mjs'
import { Misuse, Problem } from '../lib/problem.mjs'
import { root } from '../lib/run.mjs'

export const usage = 'npm run realms -- optimize <file.glb>'
export const about = 'shrink a 3D model and add it to the library'
export const takes = { words: 1 }

export default function optimize({ words: [model] }) {
  if (!model) throw new Misuse('Which model?')
  // npm runs this in the project folder; INIT_CWD is where the person typed it.
  const from = resolve(process.env.INIT_CWD ?? '.', model)
  if (!existsSync(from)) throw new Problem(`There is no file ${from}`)
  const name = basename(from)
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, '-')
  shrinkModel(from, join(root, 'web/public/models', name), ['--texture-size', '1024'])
  console.log(`\nUse it in a Realm file:\n  { "kind": "model", "pos": [0, 0, 0], "url": "models/${name}" }`)
}
