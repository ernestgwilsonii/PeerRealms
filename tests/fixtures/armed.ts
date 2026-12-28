/**
 * For whoever tries the controls with their own hands: `npm start -- --practice` puts this into the page. In the Realm
 * "Armoury" it gives them the small armoury of the tests, tied to the things that stand there. Only they see what they
 * open, take and hit: a Realm that really has weapons would decide all of it in its Host, for everybody.
 */
import type { Pull } from '../../web/src/input/trigger.ts'
import type { Inside } from '../../web/src/main.ts'
import { Armoury, Player } from './armoury.ts'

/** From how near they can reach something, in metres. */
const REACH = 3

/** "open:door" is about the thing "door". */
const about = (target: string) => target.split(':')[1]

export class Visitor extends Player {
  private page: Inside
  private hits = 0
  private hidden = new Map<string, boolean>()

  constructor(page: Inside) {
    super(new Armoury(), 'You')
    this.page = page
  }

  /** What is near enough, and how far you look past it. */
  override targets() {
    const { session, controls } = this.page
    return super.targets().flatMap(target => {
      const thing = session?.objects.things.get(about(target.id))
      if (!session || !thing) return []
      const [x, z] = [thing.pos[0] - session.position.x, thing.pos[2] - session.position.z]
      const distance = Math.hypot(x, z)
      const aside = Math.atan2(-x, -z) - controls.yaw
      return distance > REACH
        ? []
        : { ...target, distance, off: Math.abs(Math.atan2(Math.sin(aside), Math.cos(aside))) }
    })
  }

  override step(pull: Pull) {
    const { lit } = this
    const { length } = this.shots
    super.step(pull)
    const { session, camera, play } = this.page
    if (this.lit !== lit) play.interact.tell(`The lamp is ${this.lit ? 'on' : 'off'}`)
    if (this.shots.length === length) return
    const ahead = camera.getWorldDirection(camera.position.clone())
    if (session?.objects.pick(camera.position, ahead, 100)?.id === 'target') this.hits++
    play.interact.tell(`${this.hits} of ${this.shots.length} shots have hit the target`)
  }

  /** What is open, taken or carried is not to be seen where it was. */
  show() {
    const there = super.targets().map(({ id }) => id)
    const gone = {
      lid: there.includes('close:chest'),
      door: there.includes('close:door'),
      barrel: !there.includes('carry:barrel'),
      ...Object.fromEntries(['key', 'lamp', 'crown'].map(id => [id, !there.includes(`take:${id}`)])),
    }
    for (const [id, hidden] of Object.entries(gone)) {
      if (this.hidden.get(id) === hidden) continue
      this.hidden.set(id, hidden)
      this.page.session?.objects.hide(id, hidden)
    }
  }
}

/** Call it now and then. Whoever comes back finds everything as it was at first. */
export function arm(page: Inside) {
  const { session, controls } = page
  const mine = controls.mechanics instanceof Visitor ? controls.mechanics : undefined
  if (session?.realm?.name !== 'Armoury') {
    if (mine) controls.mechanics = undefined
    return
  }
  const visitor = mine ?? new Visitor(page)
  controls.mechanics = visitor
  visitor.show()
}
