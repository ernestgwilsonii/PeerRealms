import { startNode } from '../lib/run.mjs'

export const usage = 'npm run host -- <realm> [more realms]'
export const about = 'open Realms peer to peer from this computer, no server'
export const takes = { words: Infinity }

export default function host({ words }) {
  startNode('host/host.mjs', words)
}
