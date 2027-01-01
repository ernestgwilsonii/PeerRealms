/**
 * Settings that hold each time, for this copy of the project: a file `.env` beside `package.json`, see `.env.example`.
 * What the terminal says counts more. This has to be the first import of a program, because others read them at once.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as util from 'node:util'

/** Not with process.loadEnvFile: the PowerShell of Windows writes UTF-16, or a mark in front, and that finds nothing there. */
export function readSettings(file, env = process.env) {
  const bytes = readFileSync(file)
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe
  const text = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(bytes)
  // An old Node.js does not know how, and should get as far as the message that it is too old.
  for (const [name, value] of Object.entries(util.parseEnv?.(text) ?? {})) env[name] ??= value
}

const file = fileURLToPath(new URL('../../.env', import.meta.url))
if (existsSync(file)) readSettings(file)
