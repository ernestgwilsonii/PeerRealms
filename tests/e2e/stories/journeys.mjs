/** Somebody travels all day. Phones close a page that takes more memory with every realm. */
import { setTimeout as wait } from 'node:timers/promises'

export default async function journeys({ check, join }) {
  const ivy = await join('Ivy', 'realm:meadow')
  check('the day begins in the meadow', await ivy.arrives('Meadow Crossroads'))
  const thereAndBack = async () => {
    for (const [address, realm] of [
      ['realm:snow', 'Frostfall'],
      ['realm:meadow', 'Meadow Crossroads'],
    ]) {
      await ivy.page.evaluate(address => {
        globalThis.left ??= []
        left.push(new WeakRef(peerrealms.session.scene))
        return peerrealms.enter(address)
      }, address)
      if (!(await ivy.arrives(realm))) throw new Error(`did not get to ${realm}`)
      await wait(500)
    }
    // On the graphics card, in megabytes.
    return ivy.page.evaluate(() => peerrealms.renderer.info.memory.total / 1e6)
  }
  await thereAndBack()
  const before = await thereAndBack()
  await thereAndBack()
  const after = await thereAndBack()
  check(
    'four more journeys take no more memory',
    after - before < 8,
    `${before.toFixed()} MB, then ${after.toFixed()} MB`,
  )
  await ivy.page.requestGC()
  const [all, remembered] = await ivy.page.evaluate(() => [left.length, left.filter(scene => scene.deref()).length])
  check('the realms behind them are forgotten', remembered < all / 2, `${remembered} of ${all} remembered`)
}
