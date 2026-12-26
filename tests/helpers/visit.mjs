/**
 * Somebody who visits a realm twice, from a process of their own: node visit.mjs <relay> <address>
 * They build something, and come back to remove it again. They also try to remove the object "sign", which was there
 * before them. The first answer to each is sent to whoever started this. Each time they give another name and another
 * key, and say that they are an admin.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { RTCPeerConnection } from '../../host/lib/webrtc.mjs'
import { connectP2p, defaultNetwork } from '../../web/src/net/p2p.ts'
import { Visitor } from './visitor.ts'

const [relay, address] = process.argv.slice(2)
const network = { ...defaultNetwork, relays: [relay], iceServers: [] }

async function enter(name, key) {
  const hello = { name, color: '#ff8800', key, admin: 'yes' }
  return new Visitor(await connectP2p(address, hello, network, 15_000, RTCPeerConnection))
}

/** Does it again and again until there is an answer. Nobody can do a thing before their first step has arrived. */
async function ask(visitor, act, ...answers) {
  for (;;) {
    const answer = visitor.heard.find(message => answers.includes(message.t))
    if (answer) return answer
    if (visitor.told('welcome')) {
      visitor.walk()
      act()
    }
    await wait(50)
  }
}

const first = await enter('Eve', 'one key')
const { obj } = await ask(first, () => first.build('mine'), 'add')
const theirs = await ask(first, () => first.say({ t: 'remove', id: 'sign' }), 'del', 'note')
first.link.close()

const again = await enter('Adam', 'another key')
const own = await ask(again, () => again.say({ t: 'remove', id: obj.id }), 'del', 'note')
process.send({ own: own.t, theirs: theirs.t })
