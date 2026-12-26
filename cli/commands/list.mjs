import { readRealms } from '../lib/realm-files.mjs'

export const usage = 'npm run realms -- list'
export const about = 'your Realms'

export default function list() {
  for (const { id, realm } of readRealms())
    console.log(`${id.padEnd(20)} ${realm.name ?? id}  (${realm.objects?.length ?? 0} objects)`)
}
