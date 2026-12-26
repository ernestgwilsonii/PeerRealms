/** This computer's identity: the second half of the address of every realm it hosts. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createUserIdentity, exportUserIdentity, importUserIdentity } from '@trystero-p2p/nostr'
import { Problem } from './problem.mjs'

const usual = () => process.env.PEERREALMS_HOME ?? join(homedir(), '.peerrealms')

/** Loads the identity kept in a folder, or makes one if there is none. */
export async function loadIdentity(home = usual()) {
  const file = join(home, 'identity.key')
  const saved = await read(file)
  if (saved) return saved
  const id = await createUserIdentity()
  try {
    mkdirSync(home, { recursive: true })
    writeFileSync(file, exportUserIdentity(id), { mode: 0o600, flag: 'wx' })
    return id
  } catch (e) {
    // Another host, started at the same moment, may have been first. Both have to use the same one.
    const theirs = await read(file)
    if (theirs) return theirs
    throw new Problem(`Cannot keep an identity in ${home}: ${e.message}`)
  }
}

/** Undefined when there is none. One that is there but does not work is never passed over. */
async function read(file) {
  try {
    return await importUserIdentity(readFileSync(file, 'utf8').trim())
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return undefined
    throw new Problem(
      `Cannot use the identity in ${file}: ${e.message}. It is half of every address you have given out, ` +
        'so it was left as it is. Put back a copy of it, or delete it to start again with new addresses.',
    )
  }
}
