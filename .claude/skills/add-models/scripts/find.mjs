/**
 * Looks for free models and surfaces on polyhaven.com. It only asks for lists: nothing is downloaded.
 *   node .claude/skills/add-models/scripts/find.mjs bench              models
 *   node .claude/skills/add-models/scripts/find.mjs marble surfaces    surfaces for floors and walls
 */
const [word, kind = 'models'] = process.argv.slice(2)
if (!word || !['models', 'surfaces'].includes(kind)) {
  console.error('Usage: node .claude/skills/add-models/scripts/find.mjs <word> [models|surfaces]')
  process.exit(1)
}

async function ask(what) {
  const reply = await fetch(`https://api.polyhaven.com/${what}`, { headers: { 'User-Agent': 'peerrealms/1.0' } })
  if (!reply.ok) throw new Error(`${reply.url} answered ${reply.status}`)
  return reply.json()
}

/** What "npm run realms -- fetch" would download. A surface without one of its three pictures looks wrong. */
function parts(files) {
  const picture = map => files[map]?.['1k']?.jpg ?? files[map]?.['1k']?.png
  if (kind === 'surfaces') return ['Diffuse', 'nor_gl', 'Rough'].map(picture)
  const { gltf } = files.gltf['1k']
  return [gltf, ...Object.values(gltf.include ?? {})]
}

const all = Object.entries(await ask(`assets?type=${kind === 'models' ? 'models' : 'textures'}`))
const words = ([id, { name, tags, category }]) => [id, name, category, ...tags].join(' ').toLowerCase()
const found = all.filter(asset => words(asset).includes(word.toLowerCase()))
found.sort(([, a], [, b]) => b.download_count - a.download_count)
console.log(`${found.length} of ${all.length} ${kind} fit "${word}", the most popular first:`)
for (const [id, { dimensions, polycount }] of found.slice(0, 15)) {
  const files = parts(await ask(`files/${id}`))
  const [width, length, height] = dimensions.map(millimetres => Number((millimetres / 1000).toFixed(2)))
  const size = kind === 'models' ? `${width} x ${height} x ${length} m, ${polycount} polygons` : `${width} m per repeat`
  const megabytes = files.reduce((sum, file) => sum + (file?.size ?? 0), 0) / 1e6
  console.log(`${id}: ${size}, ${megabytes.toFixed(1)} MB${files.includes(undefined) ? ', a picture is missing' : ''}`)
}
console.log('Look: https://polyhaven.com/a/<id> or only https://cdn.polyhaven.com/asset_img/thumbs/<id>.png?width=512')
