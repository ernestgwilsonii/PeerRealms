/** The notices that must travel with every copy of the page, as one text. The page links to it as credits.txt. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, parse } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = file => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n').trim()

/**
 * `packages` are the npm packages inside the page, as Vite lists them.
 *
 * @param {{ name: string, version: string, identifier?: string, text?: string }[]} packages
 */
export function creditsText(packages = []) {
  const parts = [
    ['PeerRealms', read('LICENSE')],
    ...readdirSync(join(root, 'LICENSES'))
      .sort()
      .map(f => [parse(f).name.replaceAll('-', ' '), read(`LICENSES/${f}`)]),
    ...packages.map(p => [`${p.name} ${p.version} (${p.identifier})`, p.text ?? '']),
    ['The compiled core', read('web/core/LICENSES.txt')],
  ]
  const line = '='.repeat(80)
  // The first character tells browsers that this is UTF-8, whatever the web host says.
  return `\uFEFF${[read('CREDITS.md'), ...parts.map(([title, text]) => `${line}\n${title}\n${line}\n\n${text}`)].join('\n\n')}\n`
}
