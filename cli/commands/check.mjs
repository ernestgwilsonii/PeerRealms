import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { Problem } from '../lib/problem.mjs'
import { fileName, readRealms, realmsDir } from '../lib/realm-files.mjs'
import { root } from '../lib/run.mjs'
import { oneLine } from '../lib/words.mjs'

export const usage = 'npm run realms -- check [realm ...]'
export const about = 'say what in your Realm files is left out, changed, missing, buried or hanging in the air'
export const takes = { words: Infinity }

/** One mistake is often made many times. More lines than this about one Realm help nobody. */
const MOST = 20

/** The name of the Realm that somebody means, who types its name or the path to its file. */
function nameOf(word) {
  const realms = realmsDir()
  // npm runs this in the project folder; INIT_CWD is where the person typed it.
  const file = resolve(process.env.INIT_CWD ?? '.', word)
  const folder = dirname(file)
  // In another folder, a file of the same name is another Realm.
  const isHere = () => existsSync(folder) && realpathSync.native(folder) === realpathSync.native(realms)
  if (/[\\/]/.test(word) && !isHere())
    throw new Problem(`Only Realms in ${realms} can be checked. Copy ${file} there first, under a new name.`)
  return basename(file, '.json')
}

export default async function check({ words }) {
  // Only now: it loads the rules and the surfaces, which the help does not need.
  const { mistakes } = await import('../lib/realm-check.mjs')
  const realms = realmsDir()
  const broken = []
  const ids = readRealms(realms, why => broken.push(why)).map(r => r.id)
  const known = {
    hasRealm: id => ids.includes(id),
    // Windows and Macs also find Robot.glb under the name robot.glb. The page does not.
    hasModel: url => {
      const file = join(root, 'web/public', url)
      return existsSync(file) && readdirSync(dirname(file)).includes(basename(file))
    },
  }

  const wanted = words.map(nameOf)
  const about = id => broken.filter(why => why.startsWith(`Left out ${fileName(id)}:`))
  for (const id of wanted)
    if (!ids.includes(id) && !about(id).length) throw new Problem(`There is no Realm "${id}" in ${realms}`)

  const concerned = wanted.length ? wanted.flatMap(about) : broken
  for (const why of concerned) console.log(oneLine(why))
  let total = concerned.length
  for (const id of ids.filter(id => !wanted.length || wanted.includes(id))) {
    const found = mistakes(readFileSync(join(realms, `${id}.json`), 'utf8'), known)
    console.log(found.length ? `${id}:` : `${id}: fine`)
    for (const line of found.slice(0, MOST)) console.log(`  ${oneLine(line)}`)
    if (found.length > MOST) console.log(`  and ${found.length - MOST} more`)
    total += found.length
  }
  if (total) throw new Problem(`To put right: ${total}`)
}
