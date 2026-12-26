/** Finding, starting and stopping other programs. */
import { execFileSync, spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, delimiter, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { Problem } from './problem.mjs'
import { oneLine } from './words.mjs'

// An old Node.js does not know import.meta.dirname, and should get as far as the message that it is too old.
export const root = resolve(fileURLToPath(import.meta.url), '../../..')
export const windows = process.platform === 'win32'

/** A terminal that was already open when Rust was installed does not know where cargo is. */
const cargo = join(process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'bin')
export const env = { ...process.env, PATH: cargo + delimiter + process.env.PATH }

/** Programs that `npm install` does not bring. */
const sources = {
  cloudflared: 'Get it from https://github.com/cloudflare/cloudflared/releases',
  ffmpeg: 'Get it from https://ffmpeg.org/download.html',
  'gltf-transform': 'Install it with: npm install --global @gltf-transform/cli',
}

function isProgram(file) {
  try {
    accessSync(file, constants.X_OK)
    return statSync(file).isFile()
  } catch {
    return false
  }
}

/** Looks through the folders of PATH, as a terminal does. Undefined when the program is not there. */
export function findProgram(name, path = env.PATH) {
  const names = windows ? [`${name}.exe`, `${name}.cmd`] : [name]
  const folders = path.split(delimiter).filter(Boolean)
  return folders.flatMap(dir => names.map(n => join(dir, n))).find(isProgram)
}

/** Where a program is. When it is missing, the message says where to get it. */
export function needProgram(name) {
  const file = findProgram(name)
  if (!file) throw new Problem(`${name} is missing. ${sources[name]}`)
  return file
}

/**
 * Runs a program to its end. It says itself what went wrong; a failure only adds which program it was. Where its output
 * is not shown (`stdio`), because it repeats what a stranger's file says, a failure adds the end of it, on one line.
 * @param {import('node:child_process').ExecFileSyncOptions & { name?: string }} [options]
 */
export function run(file, args, options = {}) {
  const { name = basename(file), ...rest } = options
  try {
    execFileSync(file, args, { cwd: root, env, stdio: 'inherit', ...rest })
  } catch (e) {
    const said = `${e.stdout ?? ''}`.trim()
    throw new Problem(`${name} stopped with an error${said && `: ${oneLine(JSON.stringify(said.slice(-300)))}`}.`)
  }
}

/** Runs one of this project's own scripts to its end. */
export const runNode = (script, args = []) =>
  run(process.execPath, [join(root, script), ...args], { name: basename(script) })

const running = new Set()
let listening = false
let ending = false

/**
 * Starts a program that runs beside this command. When either ends, so does the other.
 * `ended` is called first when it was the program.
 * @param {import('node:child_process').SpawnOptions & { ended?: () => void }} [options]
 */
export function start(file, args = [], options = {}) {
  const { ended = () => {}, ...rest } = options
  if (!listening) listenForStop()
  const child = spawn(file, args, { cwd: root, env, stdio: 'inherit', ...rest })
  running.add(child)
  child.on('exit', code => {
    // One that `end` has stopped is no longer in the list.
    if (!running.delete(child) || ending) return
    ended()
    stop(code ?? 1)
  })
  child.on('error', e => {
    running.delete(child)
    console.error(`${basename(file)} did not start: ${e.message}`)
    stop(1)
  })
  return child
}

/** Ends one of these programs while the command goes on. */
export async function end(child) {
  running.delete(child)
  if (child.exitCode !== null || child.signalCode !== null) return
  const gone = new Promise(done => child.on('exit', done))
  child.kill()
  await gone
}

/** Starts one of this project's own scripts beside this command. */
export const startNode = (script, args = [], options = {}) =>
  start(process.execPath, [join(root, script), ...args], options)

function listenForStop() {
  listening = true
  // Ctrl+C reaches the other programs as well. A host uses it to tell its visitors, which takes a moment.
  process.on('SIGINT', () => stop(0, 2000))
  process.on('SIGTERM', () => stop())
  process.on('exit', () => {
    for (const child of running) child.kill('SIGKILL')
  })
}

/** Ends the programs that this command started, and then the command. `patience` is how long they may take, in ms. */
export async function stop(code = 0, patience = 0) {
  if (ending) return
  ending = true
  const gone = Promise.all([...running].map(child => new Promise(done => child.on('exit', done))))
  await Promise.race([gone, sleep(patience)])
  for (const child of running) child.kill()
  await Promise.race([gone, sleep(2000)])
  process.exit(code)
}

/** Opens a page in the usual browser. Where there is none, nothing happens. */
export function openBrowser(url) {
  const opener = { win32: 'explorer.exe', darwin: 'open' }[process.platform] ?? 'xdg-open'
  spawn(opener, [url], { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref()
}
