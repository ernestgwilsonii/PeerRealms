/** Rules for every file in the repository, whatever it is about. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from '../../helpers/core.ts'

/** Everything git keeps, or would keep if you added it now. */
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(file => file && existsSync(join(root, file)))
const read = (file: string) => readFileSync(join(root, file))
/** Git tells pictures and models from text in the same way. */
const isText = (bytes: Buffer) => !bytes.subarray(0, 8000).includes(0)

/** Where something is, for the person who has to change it. */
const places = (file: string, text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map(m => `${file}:${text.slice(0, m.index).split('\n').length} ${m[0]}`)

it('there are files to check, the compiled core included', () => {
  expect(files).toContain('web/core/peerrealms_core_bg.wasm')
  expect(files).toContain('web/core/peerrealms_core.js')
})

it('nothing contains an em dash: use a colon, a comma, brackets or a new sentence', () => {
  // Made from its number, so that this test does not find itself.
  const dash = new RegExp(String.fromCharCode(0x2014), 'g')
  const found = files.flatMap(file => {
    const bytes = read(file)
    return isText(bytes) ? places(file, bytes.toString('utf8'), dash) : []
  })
  expect(found).toEqual([])
})

describe('the home folder of whoever made a file', () => {
  /** On Windows, also inside JSON, where \ is written twice; on Linux and macOS; and seen from Git Bash or WSL. */
  const home = /(?:\b[a-z]:[\\/]+|(?<![\w.-])\/(?:mnt\/)?(?:[a-z]\/)?)(?:users|home)[\\/]+\w[\w.-]*/gi
  /** In a compiled file, texts follow each other without a gap. So anything can stand in front. */
  const packed = /[\\/](?:users|home)[\\/]+\w[\w.-]*/gi

  // Written with a gap, so that this test does not find itself.
  it.each([
    String.raw`C:\U|sers\ann\project`,
    String.raw`"c:\\u|sers\\ann\\project"`,
    'C:/U|sers/ann/project',
    '/h|ome/ann/project',
    'path=/U|sers/ann/project',
    'file:///h|ome/ann/project',
    '/mnt/c/U|sers/ann',
    '/c/U|sers/ann',
  ])('would be found in %s', text => expect(text.replace('|', '').match(home)).toHaveLength(1))

  it.each(['./home/ann.ts', 'https://example.com/home/ann', 'web/src/app/home.ts', '/home', 'C:\\Windows\\x'])(
    'is not seen in %s',
    text => expect(text.match(home)).toBeNull(),
  )

  it.each([String.raw`a None valueC:\U|sers\ann\project`, 'a None value/h|ome/ann/project'])(
    'would be found in the middle of a compiled file: %s',
    text => expect(text.replace('|', '').match(packed)).toHaveLength(1),
  )

  it('is in no file, not even in the compiled core', () => {
    const found = files.flatMap(file => {
      const bytes = read(file)
      return places(file, bytes.toString('latin1'), isText(bytes) ? home : packed)
    })
    expect(found).toEqual([])
  })
})

const documents = files.filter(file => file.endsWith('.md'))

/** What GitHub calls the headings of a document in links. The second "Setup" would be "setup-1". */
function headings(text: string) {
  const seen = new Map<string, number>()
  return [...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^#{1,6} +(.+)$/gm)].map(([, heading]) => {
    const name = heading
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .replaceAll(' ', '-')
    const times = seen.get(name) ?? 0
    seen.set(name, times + 1)
    return times ? `${name}-${times}` : name
  })
}

it('headings are found as GitHub names them', () => {
  const text = "# Play & join\n```\n# a comment\n```\n## What's `new`?\n### [Link](x.md) 2.0\n## Play & join\n"
  expect(headings(text)).toEqual(['play--join', 'whats-new', 'link-20', 'play--join-1'])
})

it.each(documents)('every link in %s to a file or a heading leads somewhere', file => {
  const text = read(file).toString('utf8')
  const links = [...text.matchAll(/\]\(([^)\s]+)|(?:href|src)="([^"]+)"/g)].map(m => m[1] ?? m[2])
  const broken = links.filter(link => {
    if (/^[a-z]+:/i.test(link)) return false
    const [path, heading] = decodeURI(link).split('#')
    // A link that starts with / counts from the top of the repository.
    const target = path
      ? join(root, path.startsWith('/') ? '' : dirname(file), path.replace(/\?.*/, ''))
      : join(root, file)
    if (!existsSync(target)) return true
    return !!heading && target.endsWith('.md') && !headings(readFileSync(target, 'utf8')).includes(heading)
  })
  expect(broken).toEqual([])
})
