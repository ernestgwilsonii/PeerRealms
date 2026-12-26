/** The skills: guides for coding agents. An agent has to find them, and nothing in them may act by itself. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, test } from 'vitest'
import { root } from '../../helpers/core.ts'

const read = (file: string) => readFileSync(join(root, file), 'utf8')
const skills = readdirSync(join(root, '.claude/skills'))

/** The lines between the dashes at the top, as [name, value], and what follows them. */
function parts(skill: string) {
  const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(`.claude/skills/${skill}/SKILL.md`)) ?? []
  return { fields: (head ?? '').split('\n').map(line => line.split(/: (.*)/).slice(0, 2)), body: body ?? '' }
}

it('there are skills', () => expect(skills).toContain('make-realm'))

describe.each(skills)('the skill %s', skill => {
  const { fields, body } = parts(skill)
  const { name, description = '' } = Object.fromEntries(fields)

  it('has the name of its folder, in small letters', () => {
    expect(name).toBe(skill)
    expect(skill).toMatch(/^[a-z\d]+(-[a-z\d]+)*$/)
  })

  it('says what it does and when to use it, which is all that an agent sees at first', () => {
    expect(description).toMatch(/\. Use when .+\.$/)
    expect(description.length).toBeLessThanOrEqual(1024)
    // These would need quotes, or are not allowed at all.
    expect(description).not.toMatch(/: | #|[<>]|^\W/)
  })

  it('brings no settings, and no commands that would run before anybody has read them', () => {
    expect(fields.map(([field]) => field)).toEqual(['name', 'description'])
    expect(body).not.toMatch(/(^|\s)!`|^```!/m)
  })

  it('is short enough to be read as a whole', () => expect(body.split('\n').length).toBeLessThan(200))
})

test.each(['README.md', 'AGENTS.md'])('%s names every skill', file => {
  const text = read(file)
  expect(skills.filter(skill => !text.includes(`.claude/skills/${skill}/SKILL.md`))).toEqual([])
})
