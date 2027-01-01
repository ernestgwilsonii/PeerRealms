/** Rules for every file in the repository, whatever it is about. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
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

it('no command in a document has a comment behind it: Command Prompt and the terminal of a Mac hand it on as more words', () => {
  const behind = (file: string) => {
    let code = false
    return read(file)
      .toString('utf8')
      .split('\n')
      .flatMap((line, i) => {
        if (/^\s*```/.test(line)) code = !code
        else if (code && /\S\s+#\s/.test(line)) return [`${file}:${i + 1} ${line.trim()}`]
        return []
      })
  }
  const documents = files.filter(file => file.endsWith('.md'))
  expect(documents.length).toBeGreaterThan(10)
  expect(documents.flatMap(behind)).toEqual([])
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
  // [text][name] needs a line "[name]: address" somewhere.
  const unnamed = [...text.matchAll(/\]\[([^\]]+)\]/g)].map(m => m[1]).filter(name => !text.includes(`\n[${name}]: `))
  expect([...broken, ...unnamed]).toEqual([])
})

describe('what the documents name', () => {
  /** The code without what programs have written, and the names of all files. */
  const code = files
    .filter(file => !/\.(md|lock)$|^package-lock|^web\/core\//.test(file))
    .flatMap(file => [file, isText(read(file)) ? read(file).toString('utf8') : ''])
    .join('\n')
  const { scripts } = JSON.parse(read('package.json').toString('utf8'))
  /** Belongs to npm, not to this project. */
  const foreign = ['npm.cmd']
  const endings = new Set(files.map(extname))
  /** A file is known by its whole name. Of `session.client.corrections` each part has to be somewhere. */
  const known = (name: string) =>
    foreign.includes(name) ||
    code.includes(name) ||
    (!endings.has(extname(name)) && name.split('.').every(part => code.includes(part)))

  /** Commands, files, and names from the code that a document speaks of although there is no such thing. */
  function missing(text: string) {
    const all = (pattern: RegExp) => [...text.matchAll(pattern)].map(m => m[1])
    return [
      ...all(/npm run ([\w:-]+)/g).filter(name => !Object.hasOwn(scripts, name)),
      ...all(/npm run realms -- (\w+)/g).filter(name => name !== 'help' && !files.includes(`cli/commands/${name}.mjs`)),
      ...all(/(?<![\w./-])((?:\.claude|\.github|cli|crates|docs|host|tests|tools|web)\/[\w./-]*\w)/g).filter(
        path => !path.startsWith('web/dist') && !existsSync(join(root, path)),
      ),
      ...all(/`([A-Za-z_][\w.]*)(?:\([^`]*\))?`/g).filter(name => !known(name)),
    ]
  }

  it('would be missed if it were not there', () => {
    // Put together here, so that this test is not where the name is found.
    const nothing = ['no', 'Such', 'Name'].join('')
    const text = `Run "npm run chekc" or "npm run realms -- fly 3", see web/src/gone.ts, \`${nothing}(1)\`,
      \`session.${nothing}\` and \`session.${nothing}.ts\`, but \`session.client\` is there.`
    expect(missing(text)).toEqual([
      'chekc',
      'fly',
      'web/src/gone.ts',
      nothing,
      `session.${nothing}`,
      `session.${nothing}.ts`,
    ])
  })

  it.each(documents)('exists: %s', file => expect(missing(read(file).toString('utf8'))).toEqual([]))
})
