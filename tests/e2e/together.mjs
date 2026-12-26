/** What two players have to agree on, whoever hosts the realm. */
import { setTimeout as wait } from 'node:timers/promises'
import { apart } from './player.mjs'

/** Two friends in one car: it takes both of them along. */
export async function rideTogether(check, driver, passenger, car) {
  check('both get into the car', (await driver.getsIn(car)) && (await passenger.getsIn(car)))
  const seats = [await driver.seat(), await passenger.seat()]
  check('one drives, the other rides', seats[0] === 0 && seats[1] === 1, seats)
  const { place: start } = await driver.look()
  await driver.hold(['KeyW'], 1500)
  await wait(1500)
  const [{ place: end }, { place: beside }] = [await driver.look(), await passenger.look()]
  check('the car drives', apart(start, end) > 8, [start, end])
  check('the passenger comes too', apart(end, beside) < 2.5, [end, beside])
}

/** A city is laid out by each browser for itself, but its traffic comes from the host. */
export async function shareCity(check, one, other) {
  const look = player =>
    player.page.evaluate(() => {
      const { objects, position } = peerrealms.session
      const buildings = [...objects.things.values()].filter(thing => thing.kind === 'building')
      const traffic = [...objects.cars].filter(([id]) => id.startsWith('traffic'))
      return {
        buildings: buildings.map(b => b.pos.map(v => v.toFixed(1)).join()).sort(),
        cars: Object.fromEntries(
          traffic
            .filter(([, car]) => car.group.position.distanceTo(position) < 120)
            .map(([id, car]) => [id, car.group.position.toArray()]),
        ),
      }
    })
  const [mine, theirs] = await Promise.all([look(one), look(other)])
  await wait(4000)
  const later = await look(one)

  const same = mine.buildings.join(' ') === theirs.buildings.join(' ')
  check('both see the same buildings', same && mine.buildings.length > 20, [mine.buildings.length])

  const both = Object.keys(mine.cars).filter(id => theirs.cars[id])
  const gaps = both.map(id => apart(mine.cars[id], theirs.cars[id])).sort((a, b) => a - b)
  const middle = gaps[Math.floor(gaps.length / 2)]
  const moved = Object.keys(mine.cars).filter(id => later.cars[id] && apart(mine.cars[id], later.cars[id]) > 5)
  const news = `${both.length} cars in sight of both, half within ${middle?.toFixed(1)} m, ${moved.length} moving`
  check('both see the same traffic, moving', both.length >= 3 && middle < 4 && moved.length > 0, news)
}
