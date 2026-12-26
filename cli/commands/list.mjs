import { readRealms, realmsDir } from '../lib/realm-files.mjs'
import { oneLine } from '../lib/words.mjs'

export const usage = 'npm run realms -- list'
export const about = 'your Realms'

export default function list() {
  for (const { id, realm } of readRealms(realmsDir, why => console.warn(oneLine(why)))) {
    // A stranger's file may hold anything there, such as { "length": "some words" } in the place of the list.
    const name = typeof realm.name === 'string' ? realm.name : id
    const count = Array.isArray(realm.objects) ? realm.objects.length : 0
    console.log(`${id.padEnd(20)} ${oneLine(name)}  (${count} objects)`)
  }
}
