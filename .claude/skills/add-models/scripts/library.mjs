/** The models that are already in the library, with the full `size` of each in metres and what it costs to draw. */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { measure } from '../../../../cli/lib/models.mjs'
import { quoted } from '../../../../cli/lib/words.mjs'

// three.js repeats words of the model when it warns.
const { warn } = console
console.warn = words => warn(quoted(words))

const library = join(import.meta.dirname, '../../../../web/public/models')
for (const file of readdirSync(library).filter(name => name.endsWith('.glb'))) {
  try {
    const { size, triangles, calls } = await measure(join(library, file))
    console.log(`models/${file}: "size": [${size.join(', ')}], triangles: ${triangles}, draw calls: ${calls}`)
  } catch (e) {
    console.log(`models/${file}: the page cannot show this one: ${quoted(e.message)}`)
  }
}
