import { join } from 'node:path'
import { build, hasRust } from '../lib/build.mjs'
import { lanAddresses, showQr } from '../lib/phones.mjs'
import { serverPort } from '../lib/ports.mjs'
import { practiceRealms } from '../lib/practice.mjs'
import { Problem } from '../lib/problem.mjs'
import { openBrowser, root } from '../lib/run.mjs'
import { another, needPort, orStop, startServer } from '../lib/server.mjs'

export const usage = 'npm start -- [--lan] [--port n] [--no-open] [--practice]'
export const about =
  'run the central server; --lan lets phones on your Wi-Fi in, --practice plays on copies, with a place to try the controls'
export const takes = {
  lan: false,
  open: true,
  practice: false,
  port: () => serverPort(),
}

export default async function serve({ lan, open, port, practice }) {
  const rust = hasRust()
  if (lan && !rust)
    throw new Problem(
      'Letting phones on your Wi-Fi in takes the central server, and that needs Rust: https://rustup.rs',
    )
  if (practice && !rust)
    throw new Problem('The practice ground takes the central server, and that needs Rust: https://rustup.rs')
  const again = `npm start -- ${lan ? '--lan ' : ''}${practice ? '--practice ' : ''}--port`
  // Whoever practises has copies, and gets in nobody's way.
  await needPort(port, (practice ? another : orStop)(again), lan ? '0.0.0.0' : '127.0.0.1')
  build()
  const other = practice ? { realms: practiceRealms() } : {}
  if (rust) await startServer({ port, bind: lan ? '0.0.0.0' : '127.0.0.1', ...other })
  else await servePage(port)

  const here = `http://localhost:${port}/`
  console.log(`\nOn this computer:  ${here}`)
  if (open) openBrowser(here)
  if (practice)
    console.log(
      'To try the controls, choose "Practice Ground". To drive with one hand, "Practice Street". For weapons,\n' +
        '"Practice Range". Nothing you build is kept.',
    )
  if (lan) await showLan(port)
  else if (rust) console.log('Phones on your Wi-Fi: npm start -- --lan   Anyone, anywhere: npm run realms -- share')
  else
    console.log(
      'There is no central server without Rust. Realms run inside the browser tab of each visitor instead.\n' +
        'To be in one Realm together, press Invite there, or run: npm run host -- meadow\n' +
        'If you do want the central server, get Rust: https://rustup.rs',
    )
}

/** Any web server can hand out the built page. Vite brings one. */
async function servePage(port) {
  const { preview } = await import('vite')
  await preview({
    root: join(root, 'web'),
    configFile: join(root, 'vite.config.ts'),
    logLevel: 'warn',
    preview: { port, host: '127.0.0.1', strictPort: true },
  })
}

async function showLan(port) {
  for (const ip of lanAddresses()) {
    console.log(`On your Wi-Fi:     http://${ip}:${port}/`)
    await showQr(`http://${ip}:${port}/`)
  }
  console.log(`If a phone cannot connect, let peerrealms-server (port ${port}) through this computer's firewall.`)
}
