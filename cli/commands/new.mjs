import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { biomes, isBiome, newRealm, slugify } from '../../web/src/shared/new-realm.ts'
import { isRealmName } from '../../web/src/shared/realm-name.ts'
import { Misuse, Problem } from '../lib/problem.mjs'
import { realmsDir, realmText } from '../lib/realm-files.mjs'

const choices = biomes.join(', ')

export const usage = 'npm run realms -- new "Name" [--biome b]'
export const about = `make a Realm file; the biomes are ${choices}`
export const takes = { words: Infinity, biome: 'meadow' }

export default function make({ words, biome }) {
  const name = words.join(' ').trim()
  if (!name) throw new Misuse('A new Realm needs a name.')
  if (!isBiome(biome)) throw new Problem(`There is no biome "${biome}". Choose one of these: ${choices}`)
  const id = slugify(name)
  if (id === 'index') throw new Problem('No Realm can have the file name index.json. The file can hold another name.')
  if (!isRealmName(id))
    throw new Problem(
      `"${name}" gives no file name. Use some letters a to z or digits; the file can hold another name.`,
    )
  const file = join(realmsDir(), `${id}.json`)
  if (existsSync(file)) throw new Problem(`There already is a Realm in ${file}`)
  const realm = newRealm({ name, biome, gate: { to: 'realm:meadow', text: 'Meadow Crossroads' } })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, realmText(realm))
  console.log(`Made ${file}
Walk around in it:                       npm run dev
Let friends in, and keep what is built:  npm run host -- ${id}
PeerGates in your other Realms reach it as realm:${id}`)
}
