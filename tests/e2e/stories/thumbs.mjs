/**
 * What two thumbs have to manage: walk round something while one keeps it in view, let go of either one first, and all
 * that in the six ways to hold a phone. This is the first thing to try on a real phone as well.
 */
import { setTimeout as wait } from 'node:timers/promises'
import { Fingers, phone } from '../fingers.mjs'
import { apart } from '../player.mjs'

/** Turned to a side, a phone covers more of one edge than of the other. */
const ways = [
  { how: 'upright', width: 390, height: 844, covered: { top: 47, bottom: 34 } },
  { how: 'turned left', width: 844, height: 390, covered: { left: 59, bottom: 21 } },
  { how: 'turned right', width: 844, height: 390, covered: { right: 59, bottom: 21 } },
]
const [WALKS, LOOKS] = [1, 2]
const deg = rad => `${((rad * 180) / Math.PI).toFixed(1)} degrees`

/** Where you are and look, where the PeerGate is, and where on the screen the thumbs go. */
const look = page =>
  page.evaluate(() => {
    const { controls, session, camera } = peerrealms
    const gate = session.objects.gates.get('gate').group.position
    const to = gate.clone().setY(gate.y + 1.5)
    const seen = to.clone().project(camera)
    const { rest, radius, region, lane } = controls.layout
    const [dx, dz] = [gate.x - session.position.x, gate.z - session.position.z]
    return {
      place: session.position.toArray(),
      yaw: controls.yaw,
      pitch: controls.pitch,
      /** How far the PeerGate is beside the middle of where you look. */
      off: Math.atan2(Math.sin(Math.atan2(-dx, -dz) - controls.yaw), Math.cos(Math.atan2(-dx, -dz) - controls.yaw)),
      /** From where you see it. */
      from: Math.atan2(-dx, -dz),
      inPicture: Math.abs(seen.x) < 1 && seen.z < 1,
      stick: [rest.x, rest.y],
      radius,
      region,
      free: [lane.x + lane.w / 2, lane.y + lane.h / 2],
    }
  })

export default async function thumbs({ check, join, picture }) {
  const tia = await join('Tia', 'realm:practice-thumbs', phone(390, 844))
  check('a phone enters the practice ground', await tia.arrives('Practice Ground'))
  const { page } = tia
  const fingers = await Fingers.of(tia)
  const now = () => look(page)

  for (const { how, width, height, covered } of ways)
    for (const side of ['left', 'right']) {
      const name = `${how}, stick on the ${side}`
      await fingers.hold(width, height, covered)
      await page.evaluate(side => {
        const { controls } = peerrealms
        if (controls.layout.side !== side) controls.preferences.swap(controls.held)
      }, side)
      await tia.respawns()
      const start = await now()
      const { stick, radius, free } = start
      const edge = d => [stick[0] + d * radius, stick[1]]

      // Sideways only, and turning only.
      await fingers.put(WALKS, stick)
      await fingers.move(WALKS, edge(1))
      await wait(700)
      await fingers.lift(WALKS)
      await wait(300)
      const aside = await now()
      const [sx, , sz] = aside.place.map((v, i) => v - start.place[i])
      check(`${name}: walking sideways turns nothing`, aside.yaw === start.yaw && aside.pitch === start.pitch)
      check(`${name}: to the right is to the right`, sx > 2 && Math.abs(sz) < 0.05, [sx, sz])
      await fingers.put(LOOKS, free)
      await fingers.drag(LOOKS, 60, 40)
      await fingers.lift(LOOKS)
      await wait(100)
      const turned = await now()
      check(`${name}: a drag to the right turns right, and down is down`, turned.yaw < 0 && turned.pitch < aside.pitch)
      check(`${name}: turning walks nowhere`, apart(turned.place, aside.place) < 0.02)

      // Round the PeerGate, with an eye on it, and up and down on the way. First it has to come into view.
      const worst = { off: 0, jump: 0, lost: false }
      const [heights, sides] = [[], []]
      const eye = 25
      await fingers.put(WALKS, stick)
      await fingers.put(LOOKS, free)
      for (let i = 0; i < eye + 80; i++) {
        if (i === eye) await fingers.move(WALKS, edge(-0.8))
        if (i === eye + 50) await fingers.move(WALKS, edge(0.8))
        const { off, from, pitch, inPicture } = await now()
        if (i > eye) {
          worst.off = Math.max(worst.off, Math.abs(off))
          worst.lost ||= !inPicture
          heights.push(pitch)
          sides.push(from)
        }
        const [x, y] = fingers.down.get(LOOKS)
        const to = [x - Math.max(-25, Math.min(25, off * 60)), y + (i % 20 < 10 ? 9 : -9)]
        // Too far away from where the thumb began: it is lifted, and put down there again.
        if (Math.abs(to[0] - free[0]) > 60) {
          // The view is a moment behind the thumb. What is still to come has to come before that.
          await wait(120)
          const { yaw } = await now()
          await fingers.lift(LOOKS)
          await fingers.put(LOOKS, free)
          const { yaw: after } = await now()
          worst.jump = Math.max(worst.jump, Math.abs(after - yaw))
        } else await fingers.move(LOOKS, to)
        await wait(30)
      }
      const [round, up] = [sides, heights].map(all => Math.max(...all) - Math.min(...all))
      check(`${name}: you walk round the PeerGate`, round > 0.7, deg(round))
      check(`${name}: it stays in view all the way`, worst.off < 0.25 && !worst.lost, `${deg(worst.off)} aside at most`)
      check(`${name}: while you look up and down`, up > 0.3, deg(up))
      check(`${name}: a thumb that comes back does not make it jump`, worst.jump < 0.001, deg(worst.jump))
      if (side === 'left') await picture(tia, `thumbs-${how.replace(' ', '-')}`)

      // Either thumb can go first.
      await fingers.lift(LOOKS)
      await wait(120)
      const alone = await now()
      await wait(300)
      const still = await now()
      check(`${name}: without the looking thumb you walk on`, apart(alone.place, still.place) > 0.5)
      check(`${name}: and look where you did`, alone.yaw === still.yaw)
      await fingers.put(LOOKS, free)
      await fingers.lift(WALKS)
      await wait(400)
      const stands = await now()
      await fingers.drag(LOOKS, -50, 0)
      const looks = await now()
      check(`${name}: without the walking thumb you stand`, apart(stands.place, looks.place) < 0.05)
      check(`${name}: and go on looking around`, looks.yaw > stands.yaw + 0.2, deg(looks.yaw - stands.yaw))
      await fingers.lift(LOOKS)

      // The other way round: the looking thumb comes first, and leaves first.
      await tia.respawns(Math.PI)
      const first = await now()
      await fingers.put(LOOKS, free)
      await fingers.drag(LOOKS, 40, 0)
      const looked = await now()
      await fingers.put(WALKS, stick)
      await fingers.move(WALKS, edge(0.8))
      await fingers.drag(LOOKS, -40, 0, 400)
      await wait(120)
      const walked = await now()
      const turns = [looked.yaw - first.yaw, walked.yaw - looked.yaw]
      check(`${name}: looking first turns, and walking comes on top`, turns[0] < -0.2 && turns[1] > 0.2, turns.map(deg))
      const ways = [apart(first.place, looked.place), apart(looked.place, walked.place)]
      check(`${name}: they walk only then`, ways[0] < 0.02 && ways[1] > 0.8, ways)
      await fingers.lift(LOOKS)
      await wait(200)
      const on = await now()
      check(`${name}: and walk on when it is lifted`, apart(walked.place, on.place) > 0.5 && on.yaw === walked.yaw)
      await fingers.lift(WALKS)
    }
}
