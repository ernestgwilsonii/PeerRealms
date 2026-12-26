/** Two computers open realms with "npm run host" and join them by PeerGates. No server of ours takes part. */
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as path } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { rideTogether, shareCity } from '../together.mjs'

/** It has its own key and its own realm files. */
class Computer {
  folder = mkdtempSync(path(tmpdir(), 'peerrealms-computer-'))

  /** Opens realms, given as { name: file }, and returns their addresses. */
  async open(realms) {
    for (const [name, file] of Object.entries(realms))
      writeFileSync(path(this.folder, `${name}.json`), JSON.stringify(file))
    this.host = fork(path(import.meta.dirname, '../../../host/host.mjs'), Object.keys(realms), {
      env: { ...process.env, PEERREALMS_HOME: this.folder, PEERREALMS_DIR: this.folder },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    const [{ addresses }] = await once(this.host, 'message', { signal: AbortSignal.timeout(20_000) })
    return addresses
  }

  async close() {
    if (this.host?.exitCode === null) {
      this.host.kill()
      await once(this.host, 'exit')
    }
    rmSync(this.folder, { recursive: true, force: true, maxRetries: 5 })
  }
}

const flat = { terrain: { biome: 'meadow', height: 0 }, spawn: [0, 1, 6] }
const gateTo = (text, to) => ({ kind: 'peergate', pos: [0, 0, -6], text, to })

export default async function computers({ check, join }) {
  const [one, two] = [new Computer(), new Computer()]
  try {
    const [there] = await two.open({
      there: { name: 'Computer Two', ...flat, objects: [gateTo('Next door', 'realm:next')] },
      next: { name: 'Next Door', ...flat },
    })
    const [here, town] = await one.open({
      here: { name: 'Computer One', ...flat, objects: [gateTo('Computer Two', there)] },
      town: { name: 'Home Town', spawn: [0, 1, 20], city: { blocks: 3, cars: 30, people: 60 } },
    })
    await wait(1500)

    const tess = await join('Tess', here)
    check('a visitor joins computer one', await tess.arrives('Computer One'), here)
    await wait(2500)
    check('and walks into computer two', await tess.walksThrough('Computer Two', 'Computer Two'))
    await wait(2500)
    check('and on to another realm there', await tess.walksThrough('Next door', 'Next Door'))

    const { address } = await tess.look()
    const uma = await join('Uma', address)
    check('a friend joins them there', await uma.arrives('Next Door'), address)
    await tess.say({ t: 'place', obj: { kind: 'car', pos: [6, 0, 20], rot: [0, -90, 0] } })
    const carIsThere = () => peerrealms.session.objects.cars.size > 0
    check('a car built by one appears for both', (await tess.sees(carIsThere)) && (await uma.sees(carIsThere)))
    await rideTogether(check, tess, uma)
    check('no server is in between', address.startsWith('p2p:') && (await uma.look()).address.startsWith('p2p:'))

    const [vic, val] = [await join('Vic', town), await join('Val', town)]
    check(
      'two friends enter a city on computer one',
      (await vic.arrives('Home Town')) && (await val.arrives('Home Town')),
    )
    await wait(3000)
    await shareCity(check, vic, val)
  } finally {
    await Promise.all([one.close(), two.close()])
  }
}
