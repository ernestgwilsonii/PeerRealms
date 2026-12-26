/** Makes 3D models small enough for phones, with glTF Transform (https://gltf-transform.dev). */
import { dirname, join } from 'node:path'
import { needProgram, run, windows } from './run.mjs'

/**
 * `more` are further options of "gltf-transform optimize".
 * @param {import('node:child_process').StdioOptions} [stdio]
 */
export function shrinkModel(from, to, more, stdio = 'inherit') {
  const found = needProgram('gltf-transform')
  // On Windows npm installs a .cmd file, which Node cannot start. The script it calls lies beside it.
  const script = join(dirname(found), 'node_modules/@gltf-transform/cli/bin/cli.js')
  const [program, ...first] = windows ? [process.execPath, script] : [found]
  const args = [...first, 'optimize', from, to, '--compress', 'meshopt', '--texture-compress', 'webp', ...more]
  run(program, args, { name: 'gltf-transform', stdio })
}
