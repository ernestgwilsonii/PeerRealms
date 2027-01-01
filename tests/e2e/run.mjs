/**
 * Plays the stories in real browsers. They need a graphics card, a site with a central server, and the internet,
 * where peers find each other (or a relay of your own in PEERREALMS_RELAY).
 *
 *   npm run test:e2e -- [story ...]                 starts a server for them, with a copy of the Realms
 *   node tests/e2e/run.mjs <site> [story ...]       plays on a server that runs already, and keeps what they build
 *
 * Without a story, all of them.
 * PICTURES names a folder that gets a few screenshots.
 */
import { join as path } from 'node:path'
import { Player } from './player.mjs'

const all = [
  'central-server',
  'servers',
  'journeys',
  'cars',
  'taps',
  'thumbs',
  'one-thumb',
  'one-lap',
  'in-the-way',
  'phone',
  'settings',
  'options',
  'own-keys',
  'desk',
  'no-mouse',
  'gamepad',
  'phone-pad',
  'armoury',
  'range',
  'only-thumbs',
  'only-keys',
  'only-gamepad',
  'one-stick',
  'one-arrows',
  'one-tap',
  'left-half',
  'right-half',
  'rates',
  'seats',
  'held',
  'long',
  'city',
  'browser-tab',
  'computers',
]
const [site, ...wanted] = process.argv.slice(2)
const unknown = wanted.filter(story => !all.includes(story))
if (!site || unknown.length) {
  console.error(
    `${unknown.length ? `There is no story "${unknown[0]}".` : 'Which site?'} The stories: ${all.join(', ')}`,
  )
  process.exit(1)
}

let failed = 0
function check(what, ok, more = '') {
  if (!ok) failed++
  console.log(ok ? 'ok  ' : 'FAIL', what, typeof more === 'string' ? more : JSON.stringify(more))
}

for (const story of wanted.length ? wanted : all) {
  console.log(`\n${story}`)
  const players = []
  const join = async (name, address, screen) => {
    const player = await Player.open(site, name, address, screen)
    players.push(player)
    return player
  }
  const picture = (player, name) =>
    process.env.PICTURES && player.page.screenshot({ path: path(process.env.PICTURES, `${name}.png`) })
  try {
    const { default: play } = await import(`./stories/${story}.mjs`)
    await play({ site, check, join, picture })
  } catch (e) {
    check('the story reaches its end', false, e.stack)
    for (const player of players) {
      console.log(`     ${player.name} sees`, await player.shows().catch(() => 'nothing: the page has gone'))
      await picture(player, `${story}-ends-${player.name}`)
    }
  }
  for (const { name, errors, browser } of players) {
    if (errors.length) check(`${name}'s page has no errors`, false, errors)
    await browser.close()
  }
}
console.log(failed ? `\n${failed} FAILED` : '\neverything passed')
process.exit(failed ? 1 : 0)
