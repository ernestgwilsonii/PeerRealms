import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { loadIdentity } from '../../../host/lib/identity.mjs'

let home: string
let file: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'peerrealms-identity-'))
  file = join(home, 'identity.key')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

test('a computer makes its identity once and keeps it', async () => {
  const folder = join(home, 'not', 'there', 'yet')
  const first = await loadIdentity(folder)
  expect(first.userId).toMatch(/^[A-Za-z0-9]{22}$/)
  expect((await loadIdentity(folder)).userId).toBe(first.userId)
})

test('another folder means another identity', async () => {
  const [one, two] = [await loadIdentity(join(home, 'one')), await loadIdentity(join(home, 'two'))]
  expect(one.userId).not.toBe(two.userId)
})

test('two hosts started together end up with the same identity', async () => {
  const [one, two] = await Promise.all([loadIdentity(home), loadIdentity(home)])
  expect(two.userId).toBe(one.userId)
  expect((await loadIdentity(home)).userId).toBe(one.userId)
})

test('a file that was opened in an editor still works', async () => {
  const { userId } = await loadIdentity(home)
  writeFileSync(file, `\ufeff${readFileSync(file, 'utf8')}\r\n`)
  expect((await loadIdentity(home)).userId).toBe(userId)
})

test.each([
  ['empty', ''],
  ['cut off', 'trystero_uk_1'],
  ['something else', 'hello'],
])('an identity file that is %s stops the host and is left alone', async (_, text) => {
  writeFileSync(file, text)
  await expect(loadIdentity(home)).rejects.toThrow(`Cannot use the identity in ${file}`)
  expect(readFileSync(file, 'utf8')).toBe(text)
})

test('an identity that cannot be read stops the host and is left alone', async () => {
  // Nobody can read a folder as a file, whatever the system and whoever they are.
  mkdirSync(file)
  await expect(loadIdentity(home)).rejects.toThrow('It is half of every address you have given out')
  expect(statSync(file).isDirectory()).toBe(true)
})

test('without a place to keep it, no identity is made up for the day', async () => {
  const taken = join(home, 'a-file')
  writeFileSync(taken, '')
  await expect(loadIdentity(taken)).rejects.toThrow(`Cannot keep an identity in ${taken}`)
})

test.skipIf(process.platform === 'win32')('nobody else on the computer can read the identity', async () => {
  await loadIdentity(home)
  expect(statSync(file).mode & 0o777).toBe(0o600)
})
