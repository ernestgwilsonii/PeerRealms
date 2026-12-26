import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { runRealm } from '../../../host/lib/open-realm.mjs'
import { pair } from '../../../web/src/net/link.ts'
import { Visitor } from '../../helpers/visitor.ts'

/** Windows refuses to say anything about a file that another program is just replacing. */
let refuse = false
vi.mock(import('node:fs'), async original => {
  const fs = await original()
  const statSync = (...args: Parameters<typeof fs.statSync>) => {
    if (refuse) throw new Error('EPERM: operation not permitted, stat')
    return fs.statSync(...args)
  }
  return { ...fs, statSync: statSync as typeof fs.statSync }
})

const ann = { name: 'Ann', color: '#ff8800', look: '', key: '' }
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

let folder: string
let file: string
let realm: ReturnType<typeof runRealm>
/** What the person who hosts it is told. */
let news: string[]
let edits: number

/** Changes the file as an editor would. Each edit has a time of its own, however fast the test is. */
function edit(text: string) {
  writeFileSync(file, text)
  const time = 1_700_000_000 + ++edits
  utimesSync(file, time, time)
}
const version = (name: string) => JSON.stringify({ name, terrain: { height: 0 }, rules: { build: 'everyone' } })
const onDisk = () => JSON.parse(readFileSync(file, 'utf8'))
const signs = () => onDisk().objects.map((o: { text: string }) => o.text)

/** Somebody new, who has stepped inside. */
async function visit() {
  const [mine, theirs] = pair()
  const visitor = new Visitor(mine)
  realm.attach(theirs, ann, 'ann')
  await pass(100)
  visitor.walk()
  await pass(20)
  return visitor
}

beforeEach(() => {
  refuse = false
  vi.useFakeTimers()
  folder = mkdtempSync(join(tmpdir(), 'peerrealms-realm-'))
  file = join(folder, 'home.json')
  news = []
  edits = 0
  edit(version('First'))
  realm = runRealm(file, (text: string) => news.push(text))
})
afterEach(() => {
  void realm.close()
  vi.useRealTimers()
  rmSync(folder, { recursive: true, force: true })
})

test('what people build ends up in the file', async () => {
  const visitor = await visit()
  visitor.build('hello')
  await pass(1600)
  expect(onDisk().name).toBe('First')
  expect(signs()).toEqual(['hello'])
})

test('our own save is not mistaken for an edit', async () => {
  const visitor = await visit()
  visitor.build('hello')
  await pass(4000)
  expect(signs()).toEqual(['hello'])
  expect(visitor.told('reload')).toBeUndefined()
})

test('editing the file brings everyone to the new version', async () => {
  const before = await visit()
  edit(version('Second'))
  await pass(800)
  expect(before.told('reload')).toBeDefined()
  expect(before.closed).not.toBe('')
  expect((await visit()).told('welcome').realm.name).toBe('Second')
  expect(news).toContain('file changed, reloaded')
})

test('an edit with a mistake keeps the old version going, and is not overwritten', async () => {
  const visitor = await visit()
  const mistake = version('Second').slice(0, -1)
  edit(mistake)
  await pass(800)
  expect(visitor.told('reload')).toBeUndefined()
  expect(visitor.closed).toBe('')
  expect((await visit()).told('welcome').realm.name).toBe('First')
  expect(news.filter(text => text.startsWith('keeping the old version'))).toHaveLength(1)

  // Somebody builds before it is mended: the work in the file is still there to be mended.
  visitor.build('meanwhile')
  await pass(2500)
  expect(readFileSync(file, 'utf8')).toBe(mistake)

  edit(version('Second'))
  await pass(800)
  expect((await visit()).told('welcome').realm.name).toBe('Second')
})

test('an edit made just before a save is not overwritten either', async () => {
  const visitor = await visit()
  visitor.build('hello')
  // The save is due 1500 ms from now. Changes to the file are looked for every 500 ms, last at 1500 ms on the clock.
  await pass(1450)
  edit(version('Second'))
  await pass(100)
  expect(onDisk().name).toBe('Second')
  await pass(500)
  expect(visitor.told('reload')).toBeDefined()
  expect(onDisk()).toEqual(JSON.parse(version('Second')))
})

test('a save that fails is reported once and tried again', async () => {
  const visitor = await visit()
  // A folder in its way: on any system, this cannot be written over.
  mkdirSync(`${file}.tmp`)
  visitor.build('hello')
  await pass(4000)
  expect(onDisk().objects).toBeUndefined()
  expect(news.filter(text => text.startsWith('could not save'))).toHaveLength(1)

  rmdirSync(`${file}.tmp`)
  await pass(600)
  expect(signs()).toEqual(['hello'])
  expect(news.at(-1)).toBe('saved after all')
})

test('a file that was deleted comes back when somebody builds', async () => {
  const visitor = await visit()
  rmSync(file)
  await pass(1000)
  expect(visitor.closed).toBe('')
  visitor.build('hello')
  await pass(1600)
  expect(signs()).toEqual(['hello'])
})

test('a file that cannot be looked at for a moment does not stop the realm', async () => {
  const visitor = await visit()
  refuse = true
  await pass(1000)
  refuse = false
  expect(visitor.closed).toBe('')
  edit(version('Second'))
  await pass(800)
  expect((await visit()).told('welcome').realm.name).toBe('Second')
})

test('closing saves, says goodbye and leaves nothing running', async () => {
  const visitor = await visit()
  visitor.build('last')
  await pass(20)
  const closed = realm.close()
  expect(signs()).toEqual(['last'])
  await pass(300)
  await closed
  expect(visitor.told('bye')).toBeDefined()
  expect(vi.getTimerCount()).toBe(0)
})

test('a realm stands still while nobody is there', async () => {
  const first = await visit()
  first.link.close()
  await pass(60_000)
  // A minute has 3600 steps. These few were taken during the first visit.
  expect((await visit()).told('welcome').tick).toBeLessThan(20)
})

test('the host is told how many are there', async () => {
  const visitor = await visit()
  await visit()
  visitor.link.close()
  await pass(20)
  expect(news).toEqual(['1 connected', '2 connected', '1 connected'])
})

test('a file that is not a realm is refused in one line that names it', () => {
  edit('{ "name": "First", }')
  expect(() => runRealm(file, () => {})).toThrow(`${file} is not a realm: `)
  expect(() => runRealm(file, () => {})).not.toThrow('\n')
})
