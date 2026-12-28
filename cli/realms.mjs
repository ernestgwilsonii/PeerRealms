#!/usr/bin/env node
/** One command for everything. People start it through npm: `npm run realms -- help` */
// First of all, because what is imported after it may already look at a setting.
import './lib/settings.mjs'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { needDashes, readArgs } from './lib/args.mjs'
import { Misuse, Problem } from './lib/problem.mjs'
import { root, stop } from './lib/run.mjs'

/** Each is a file in commands/. The help shows them in this order. */
const commands = [
  'dev',
  'serve',
  'share',
  'host',
  'new',
  'list',
  'check',
  'bots',
  'relay',
  'person',
  'fetch',
  'optimize',
  'build',
  'core',
  'test',
]
const load = name => import(`./commands/${name}.mjs`)

async function help() {
  console.log('PeerRealms commands:\n')
  for (const { usage, about } of await Promise.all(commands.map(load))) console.log(`  ${usage}\n      ${about}`)
  console.log('\nPEERREALMS_PORT is the port of the server when none is typed. docs/server.md has all settings.')
}

async function runCommand(name, typed) {
  if (!commands.includes(name)) throw new Problem(`There is no command "${name}". See: npm run realms -- help`)
  if (!existsSync(join(root, 'node_modules'))) throw new Problem('The packages this needs are missing. Run: npm ci')
  const { default: command, takes, usage } = await load(name)
  try {
    needDashes(takes)
    await command(readArgs(typed, takes))
  } catch (e) {
    if (e instanceof Misuse) throw new Problem(`${e.message}\nUsage: ${usage}`)
    throw e
  }
}

const [name = 'help', ...typed] = process.argv.slice(2)
try {
  // The browser and these commands share some .ts files. Older versions of Node.js cannot run those.
  if (!process.features.typescript) throw new Problem('PeerRealms needs Node.js 22.18 or newer: https://nodejs.org')
  if (name === 'help' || typed.includes('--help')) await help()
  else await runCommand(name, typed)
} catch (e) {
  if (!(e instanceof Problem)) throw e
  console.error(e.message)
  await stop(1)
}
