import { serverPort } from '../lib/ports.mjs'
import { Misuse } from '../lib/problem.mjs'
import { startNode } from '../lib/run.mjs'

export const usage = 'npm run realms -- bots <address> [how many] [seconds]'
export const about = 'send test players somewhere and check the connection'
export const takes = { words: 3 }

export default function bots({ words }) {
  const [address = '', ...numbers] = words
  if (!/^(wss?|p2p):/.test(address))
    throw new Misuse(`Bots need the address of a Realm, such as ws://localhost:${serverPort()}/ws/meadow`)
  for (const n of numbers) if (!(n > 0)) throw new Misuse(`"${n}" is not a number of bots or seconds.`)
  startNode('host/bots.mjs', words)
}
