/** The Realm files in a folder. The start page lists them, and so does `npm run realms -- list`. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isRealmName } from '../../web/src/shared/realm-name.ts'
import { oneLine, quoted } from './words.mjs'

const project = join(import.meta.dirname, '../..')
/** Those that come with the project. */
export const examplesDir = join(project, 'realms')
/** Yours. PEERREALMS_DIR can name another folder for them, seen from the folder of the project. */
export const realmsDir = () => {
  // Command Prompt takes the space before && for a part of it.
  const other = process.env.PEERREALMS_DIR?.trim()
  return other ? resolve(project, other) : examplesDir
}

/** The file of a Realm in a warning. Strangers choose the names of files too, and those can be whole sentences. */
export const fileName = id => (isRealmName(id) ? `${id}.json` : quoted(`${id}.json`))

/**
 * Every Realm in the folder, as { id, realm }. One bad file must not hide the others:
 * it is left out, and `warn` hears why.
 */
export function readRealms(dir = realmsDir(), warn = console.warn) {
  const files = readdirSync(dir).filter(f => f.endsWith('.json'))
  const ids = files.map(f => f.slice(0, -'.json'.length)).sort()
  return ids.flatMap(id => {
    try {
      if (!isRealmName(id)) throw new Error('its name may hold 1 to 40 small letters, digits and hyphens')
      const realm = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      if (realm?.constructor !== Object) throw new Error('there is no Realm in it')
      return [{ id, realm }]
    } catch (e) {
      warn(oneLine(`Left out ${fileName(id)}: ${e.message}`))
      return []
    }
  })
}

/** What the start page shows of each Realm. The central server gives the same list at /api/realms. */
export const realmList = (dir = realmsDir(), warn = console.warn) =>
  readRealms(dir, warn).map(({ id, realm }) => ({
    id,
    address: `realm:${id}`,
    name: realm.name ?? 'New realm',
    description: realm.description ?? '',
    biome: realm.terrain?.biome ?? 'meadow',
  }))

/** A Realm as text with one object on each line: easy to read, and small differences in git. */
export function realmText({ objects, ...rest }) {
  const lines = objects.map(o => `    ${JSON.stringify(o)}`).join(',\n')
  return JSON.stringify(rest, null, 2).replace(/\n}$/, `,\n  "objects": [\n${lines}\n  ]\n}\n`)
}
