/**
 * Settings that hold each time, for this copy of the project: a file `.env` beside `package.json`, see `.env.example`.
 * What the terminal says counts more. This has to be the first import of a program, because others read them at once.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const file = fileURLToPath(new URL('../../.env', import.meta.url))
// An old Node.js does not know how, and should get as far as the message that it is too old.
if (existsSync(file)) process.loadEnvFile?.(file)
