import { startNode } from '../lib/run.mjs'
import { needPort } from '../lib/server.mjs'

export const usage = 'npm run realms -- relay [port]'
export const about = 'run your own signalling relay, where peers find each other'
export const takes = { words: 1 }

export default async function relay({ words: [port = '7790'] }) {
  const advice = `To start on another port: npm run realms -- relay ${Number(port) + 1}`
  await needPort(port, advice, process.env.BIND ?? '0.0.0.0')
  startNode('host/relay.mjs', [port])
}
