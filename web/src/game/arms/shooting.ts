/** Shots: where they go, and what everybody sees of them. The host passes them on, and pushes what can be pushed. */
import * as THREE from 'three/webgpu'
import { eye_height, shot_range } from '../../../core/peerrealms_core.js'
import type { Avatar } from '../avatars.ts'
import { surfaceOf } from '../materials.ts'
import type { Session } from '../session.ts'
import type { Thing } from '../types.ts'
import { Effects } from './effects.ts'
import type { Fires } from './held.ts'
import type { Ground } from './sounds.ts'

/** So many shots can begin in one picture. While a page is hidden there are none, and others go on firing. */
const AT_ONCE = 30
/** The end of somebody else's shot can be so far beside a surface as you see it, in metres: things move. */
const ABOUT = 0.5
/** And you see them so far from where they fired, at most. */
const BEHIND = 30

export interface Struck {
  /** Where it ends, in the realm. */
  at: THREE.Vector3
  /** Which way the surface there faces. Nothing at all is hit without one. */
  normal?: THREE.Vector3
  /** What is hit, if it is not the ground. */
  thing?: Thing
}
interface Shot extends Struck {
  by: Avatar
  what: Fires
  land?: () => void
}

/** What a surface sounds like. The first one that fits. */
const sounds: [RegExp, Ground][] = [
  [/metal|pad|car|lamp/, 'metal'],
  [/wood|crate|tree/, 'wood'],
  [/stone|rock|concrete|brick|plaster|glass|building|asphalt|tile/, 'stone'],
]
/** The colour of the dust, where nothing says what colour it is. */
const earth: Record<string, string> = {
  desert: '#d9b98a',
  snow: '#f4f8ff',
  city: '#a7a7a5',
  neon: '#6a5a8c',
  island: '#e3cf9d',
}

const way = new THREE.Vector3()
const from = new THREE.Vector3()
const eyes = new THREE.Vector3()
const aside = new THREE.Vector3()

export class Shooting {
  readonly effects = new Effects()
  /** Fired since the last picture. They start when the hands are where they belong. */
  private fresh: Shot[] = []
  private s: Session

  constructor(s: Session) {
    this.s = s
    s.scene.add(this.effects.group)
  }

  /** What a shot from here would hit. What you have taken or opened is still there for the others, but not for you. */
  private strike(from: THREE.Vector3, way: THREE.Vector3, max: number): Struck {
    const { client, objects } = this.s
    const found = client.strike(from.x, from.y, from.z, way.x, way.y, way.z, max, [...objects.hidden])
    if (!found) return { at: from.clone().addScaledVector(way, max) }
    const [far, x, y, z, id]: [number, number, number, number, string] = JSON.parse(found)
    return {
      at: from.clone().addScaledVector(way, far),
      // Whoever is inside something has no surface before them.
      normal: far ? new THREE.Vector3(x, y, z) : undefined,
      thing: objects.things.get(id),
    }
  }

  /**
   * You fire at what is behind the crosshair, and get to know what that is when the shot arrives there. `high` is how far
   * your eyes are above your middle. A shot lands beside the middle of the crosshair by up to `stray`, in radians.
   */
  fire(what: Fires, camera: THREE.Camera, high: number, stray: number, land?: (hit: Struck) => void) {
    const { s } = this
    if (!s.self) return
    eyes.copy(s.position).y += high
    camera.getWorldDirection(way)
    const [turn, by] = [Math.random() * 2 * Math.PI, stray * Math.sqrt(Math.random())]
    aside.set(Math.cos(turn), Math.sin(turn), 0).applyQuaternion(camera.quaternion)
    way.addScaledVector(aside, by).normalize()
    // Not from the camera, or you would hit what is behind you.
    from.copy(camera.position).addScaledVector(way, Math.max(0, eyes.clone().sub(camera.position).dot(way)))
    const range = shot_range()
    const aim = this.strike(from, way, range).at
    // The camera sees past what is right in front of you. The shot does not go past it.
    way.subVectors(aim, eyes)
    const far = way.length()
    const hit = this.strike(eyes, way.normalize(), Math.min(range, far + 0.1))
    s.client.end_emote()
    s.send({ t: 'shot', at: hit.at.toArray() })
    this.start(s.self, what, hit, land && (() => land(hit)))
  }

  /** Somebody else has fired, and it has ended there. */
  seen(by: Avatar, what: Fires, at: THREE.Vector3Tuple) {
    eyes.copy(by.group.position).y += eye_height(by.crouches)
    way.set(...at).sub(eyes)
    // A host can say anything.
    if (!(way.length() < shot_range() + BEHIND)) return
    // Only near its end. They stood a little elsewhere when they fired, and from here a table can be in the way.
    const before = Math.min(way.length(), ABOUT)
    from.set(...at).addScaledVector(way.normalize(), -before)
    const hit = this.strike(from, way, before + ABOUT)
    this.start(by, what, hit.normal ? hit : { at: new THREE.Vector3(...at) })
  }

  private start(by: Avatar, what: Fires, hit: Struck, land?: () => void) {
    by.jump()
    this.fresh.push({ by, what, ...hit, land })
    // The oldest go. Yours are never among them, because they begin in the next picture.
    if (this.fresh.length > AT_ONCE) this.fresh.shift()
  }

  /** For each picture, once everybody is in their place. `height` is that of the picture, in points. */
  update(dt: number, camera: THREE.PerspectiveCamera, height: number) {
    const { s } = this
    for (const { by, what, at, normal, thing, land } of this.fresh.splice(0)) {
      // They have just left, and nobody knows any more where their hands were.
      if (!by.group.parent) continue
      const muzzle = by.muzzle(from)
      s.events?.fires(what, muzzle, by === s.self)
      this.effects.fire({
        what,
        from: muzzle,
        to: at,
        normal,
        moves: thing?.net !== undefined,
        there: thing && (() => s.objects.shows(thing.id)),
        // The trunk of a tree is thinner than the simulation knows, so marks there stay as small as they are.
        solid: (at, way, far) =>
          thing?.kind !== 'tree' && s.client.ray(at.x, at.y, at.z, way.x, way.y, way.z, far).length > 0,
        dust: thing ? thing.color || undefined : (earth[s.realm.terrain.biome] ?? '#8a7a58'),
        land: () => {
          if (normal) s.events?.lands(this.ground(thing), at)
          land?.()
        },
      })
    }
    this.effects.update(dt, camera, height)
  }

  private ground(thing?: Thing): Ground {
    if (!thing) return 'ground'
    if (thing.id.startsWith('target')) return 'target'
    const surface = `${thing.kind} ${surfaceOf(thing.material)}`
    return sounds.find(([like]) => like.test(surface))?.[1] ?? 'stone'
  }

  dispose() {
    this.effects.dispose()
  }
}
