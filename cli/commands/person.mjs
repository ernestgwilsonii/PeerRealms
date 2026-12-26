import { Misuse } from '../lib/problem.mjs'
import { startNode } from '../lib/run.mjs'

export const usage = 'npm run realms -- person <id> [name]'
export const about = 'add a realistic character from Microsoft Rocketbox'
export const takes = { words: 2 }

export default function person({ words }) {
  if (!words.length)
    throw new Misuse(`Which character? Female_Adult_01 to 17 or Male_Adult_01 to 21, for example: Female_Adult_05 Kim
What they look like: https://github.com/microsoft/Microsoft-Rocketbox/tree/master/Assets/Avatars/Adults`)
  startNode('tools/people.mjs', words)
}
