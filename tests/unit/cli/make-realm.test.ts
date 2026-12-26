/** The scripts of the make-realm skill, used as it tells you to. */
import { spawnSync } from 'node:child_process'
import { cpSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { root } from '../../helpers/core.ts'
import { Project } from './project.ts'

const scripts = '.claude/skills/make-realm/scripts'
let project: Project

function node(...args: string[]) {
  const options = { cwd: project.folder, encoding: 'utf8', timeout: 40_000 } as const
  const { status, stdout, stderr } = spawnSync(process.execPath, args, options)
  return { code: status, out: stdout, error: stderr }
}
const walk = (...args: string[]) => node(`${scripts}/walk.mjs`, ...args)

beforeAll(() => {
  project = new Project()
  project.install()
  cpSync(join(root, scripts), join(project.folder, scripts), { recursive: true })
  cpSync(join(root, scripts, 'starter.mjs'), join(project.folder, 'realms/starter-copy.mjs'))
})
afterAll(() => project.remove())

describe('the starter', () => {
  const make = () => expect(node('realms/starter-copy.mjs')).toMatchObject({ code: 0, error: '' })
  beforeAll(make)

  it('makes a village without mistakes', () => {
    expect(project.run(['check', 'starter-copy'])).toEqual({ code: 0, out: 'starter-copy: fine\n', error: '' })
  })

  it('has doors that people get through, also at a run', () => {
    const houses = ['0,-12', '0,-18', '0,-12', '-9,4', '-15,3', '-9,4', '9,4', '15,3']
    expect(walk('starter-copy', 'run', '3,3', ...houses)).toMatchObject({ code: 0, error: '' })
  })

  it('keeps what people have built', () => {
    const file = 'realms/starter-copy.json'
    const realm = JSON.parse(project.read(file))
    const crate = { id: 'c1', kind: 'crate', pos: [3, 0.5, 8], by: 'ann' }
    project.write(file, JSON.stringify({ ...realm, objects: [crate, ...realm.objects.slice(9)] }))
    make()
    expect(JSON.parse(project.read(file)).objects).toEqual([...realm.objects, crate])
  })
})

describe('the walker', () => {
  const terrain = { height: 0 }
  const orb = { kind: 'orb', pos: [0, 1, 30] }

  it('names what is in the way', () => {
    const rug = { kind: 'cylinder', pos: [0, 0.05, -3], size: [9, 0.1, 2] }
    const wall = { kind: 'box', pos: [0, 1, -5], rot: [0, 30, 0], size: [9, 2, 1] }
    project.write('realms/wall.json', JSON.stringify({ terrain, objects: [orb, rug, wall] }))
    const { code, out } = walk('wall', '0,-9', '0,3')
    expect(code).toBe(1)
    expect(out).toMatch(/ 0,-9: STUCK at .* 0\.\d m ahead: objects\[2\], box at 0, 1, -5\n +0,3: there after /)
  })

  it('names what is thin, and not the kerb in front of it, which stops nobody', () => {
    const kerb = { kind: 'box', pos: [0, 0.05, -4], size: [9, 0.1, 0.1] }
    const table = { kind: 'box', pos: [0, 0.75, -4.6], size: [9, 0.05, 1] }
    project.write('realms/table.json', JSON.stringify({ terrain, objects: [orb, kerb, table] }))
    expect(walk('table', '0,-9').out).toMatch(/ 0,-9: STUCK at .* 0\.\d m ahead: objects\[2\], box at 0, 0.75, -4.6\n/)
  })

  it('says so when there is no such realm, and takes the name of its file too', () => {
    expect(walk('nowhere', '0,3')).toEqual({ code: 1, out: '', error: 'There is no Realm "nowhere" in realms\n' })
    expect(walk('table.json', '0,3').code).toBe(0)
  })

  it.each([['0,-9,5'], ['a,b'], ['1.2.3,4']])('leaves out no place that it cannot read: %s', place => {
    expect(walk('meadow', '3,3', place)).toEqual({ code: 1, out: '', error: expect.stringContaining('Usage: ') })
  })

  it('drives a car over a ramp', () => {
    const objects = [
      { kind: 'car', pos: [2, 0, -3] },
      { kind: 'ramp', pos: [2, 0.9, -40], size: [6, 1.8, 9] },
    ]
    project.write('realms/track.json', JSON.stringify({ terrain, objects }))
    expect(walk('track', 'drive', '2,-80')).toMatchObject({ code: 0, out: expect.stringContaining('at 2, -3') })
    expect(walk('wall', 'drive', '0,3')).toMatchObject({ code: 1, out: expect.stringContaining('there is no car') })
  })
})
