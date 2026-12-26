/**
 * Lets pages and Hosts of two ages meet, without a browser or a network:
 *   node .claude/skills/change-rules/scripts/meet.mjs [Realm file] [git commit]
 * New is web/core as it is now. Old is web/core in that commit, or in the last one when you name none.
 * Somebody stands, walks, runs and jumps for five seconds each, 100 ms away from the Host.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { builtCore, coreFingerprint } from '../../../../tools/core-fingerprint.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const [file, commit = 'HEAD'] = process.argv.slice(2)

const now = name => readFileSync(join(root, 'web/core', name))
const then = name =>
  execFileSync('git', ['show', `${commit}:web/core/${name}`], { cwd: root, maxBuffer: 1e8, stdio: 'pipe' })

/** A copy of the core that knows nothing of the other one. */
async function load(read) {
  const folder = mkdtempSync(join(tmpdir(), 'peerrealms-meet-'))
  try {
    writeFileSync(join(folder, 'core.mjs'), read('peerrealms_core.js'))
    const core = await import(pathToFileURL(join(folder, 'core.mjs')).href)
    core.initSync({ module: read('peerrealms_core_bg.wasm') })
    return core
  } finally {
    rmSync(folder, { recursive: true })
  }
}

/** Steps on the way between page and Host, in each direction. */
const DELAY = 6
const ways = { stands: [0, 0], walks: [-1, 0], runs: [1, 2], jumps: [-1, 1] }

function visit(realm, page, host) {
  const there = new host.Host(realm)
  const id = there.join('key', 'Ann', '', '', false)
  const me = new page.Client(JSON.stringify(JSON.parse(there.drain()[1]).realm))
  const [up, down] = [[], []]
  let [time, sent, refused] = [0, 0, 0]
  const move = (steps, ahead, buttons) => {
    const before = me.corrections()
    for (const end = time + steps; time < end; time++) {
      up.push(me.step(0, ahead, 0, buttons))
      if (time >= DELAY) there.on_input(id, up.shift())
      down.push(there.step() ? there.snapshot(id) : undefined)
      const snapshot = time >= DELAY ? down.shift() : undefined
      if (!snapshot) continue
      sent++
      if (!me.on_snapshot(snapshot, (time * 1000) / 60)) refused++
    }
    return me.corrections() - before
  }
  move(60, 0, 0) // arriving counts as one
  const counts = Object.entries(ways).map(([way, [ahead, buttons]]) => [way, move(300, ahead, buttons)])
  return { ...Object.fromEntries(counts), 'cannot read': `${refused} of ${sent}` }
}

try {
  const realm = file ? readFileSync(file, 'utf8') : '{"terrain":{"height":0}}'
  const [fresh, old] = [await load(now), await load(then)]
  if (builtCore()?.source !== coreFingerprint())
    console.warn('web/core is older than crates/core. First run: npm run build:core -- --fast')
  if (now('peerrealms_core_bg.wasm').equals(then('peerrealms_core_bg.wasm')))
    console.warn(`web/core is the same as in ${commit}, so there is no old and new to compare.`)
  console.log('How often the Host puts somebody elsewhere than their page did, and snapshots their page cannot read:')
  console.table({
    'new page, new Host': visit(realm, fresh, fresh),
    'old page, new Host': visit(realm, old, fresh),
    'new page, old Host': visit(realm, fresh, old),
  })
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
