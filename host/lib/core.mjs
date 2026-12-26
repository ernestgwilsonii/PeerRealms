/** The compiled Rust core, loaded for Node. */
import { readFileSync } from 'node:fs'
import { initSync } from '../../web/core/peerrealms_core.js'

initSync({ module: readFileSync(new URL('../../web/core/peerrealms_core_bg.wasm', import.meta.url)) })

export { Client, clean_realm, Host } from '../../web/core/peerrealms_core.js'
