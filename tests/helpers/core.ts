/** The real compiled Rust core, loaded in Node: tests use the same rules as the game. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as core from '../../web/core/peerrealms_core.js'

export const root = join(import.meta.dirname, '../..')

core.initSync({ module: readFileSync(join(root, 'web/core/peerrealms_core_bg.wasm')) })

export { core }

/** Every kind of object there is, from the list that the rules go by. */
const rules = readFileSync(join(root, 'crates/core/src/manifest.rs'), 'utf8')
export const kinds = [.../pub const KINDS[^;]*?= &\[([^\]]*)\]/.exec(rules)![1].matchAll(/"(\w+)"/g)].map(m => m[1])
