/** A car in a real simulation, with somebody at the wheel: a host and a page, without a network between them. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { room } from '../../web/src/game/road.ts'
import type { Place, Ride } from '../../web/src/input/ride.ts'
import type { CityPlan } from '../../web/src/shared/city-plan.ts'
import { core, root } from './core.ts'

const STEP = 1 / 60
export interface At extends Place {
  /** Radians, and more is further to the left. */
  heading: number
}

/** The city that comes with the project, with this car alone in it, unless there is traffic. */
export function city(car: At, { cars = 0, more = [] as object[], seed = 0 } = {}) {
  const realm = JSON.parse(readFileSync(join(root, 'realms/city.json'), 'utf8'))
  if (seed) realm.terrain.seed = seed
  Object.assign(realm.city, { cars, people: 0 })
  realm.objects = realm.objects.filter((o: { kind: string }) => o.kind !== 'car')
  return withCar(realm, car, more)
}

/** An empty field of 900 metres. */
export const field = (car: At, more: object[] = []) =>
  withCar(
    {
      peerrealms: 1,
      name: 'Field',
      sky: { time: 12 },
      terrain: { biome: 'city', height: 0, seed: 3, size: 900, flat: 440 },
      objects: [],
    },
    car,
    more,
  )

function withCar(
  realm: { objects: object[]; spawn?: number[]; [more: string]: unknown },
  { x, z, heading }: At,
  more: object[],
) {
  realm.objects.push({ id: 'mine', kind: 'car', pos: [x, 0, z], rot: [0, (heading * 180) / Math.PI, 0] }, ...more)
  // Beside one of its doors. At the other one a wall may be in between, or another car nearer to them than this one.
  for (const side of [2.62, -2.62]) {
    realm.spawn = [x + Math.cos(heading) * side, 1.2, z - Math.sin(heading) * side]
    const driver = new Driver(JSON.stringify(realm))
    if (driver.sits({ x, z })) return driver
    driver.free()
  }
  throw new Error('Nobody gets into that car')
}

export class Driver {
  readonly host: InstanceType<typeof core.Host>
  readonly client: InstanceType<typeof core.Client>
  readonly plan?: CityPlan
  /** What the page knows about the realm. */
  private there: Parameters<typeof room>[0]
  private id: number
  private now = 0

  constructor(realm: string) {
    this.host = new core.Host(realm)
    this.id = this.host.join('', 'Ann', '#fff', 'Female_Adult_01', true)
    const said = this.host.drain() as unknown[]
    const welcome = said.find((m): m is string => typeof m === 'string' && m.includes('"welcome"'))!
    const { realm: clean } = JSON.parse(welcome)
    this.plan = clean.city
    this.client = new core.Client(JSON.stringify(clean))
    const things = new Map<string, { kind: string }>(clean.objects.map((o: { id: string }) => [o.id, o]))
    const cars = { get: (id: string) => (/^traffic/.test(id) || things.get(id)?.kind === 'car' ? id : undefined) }
    const nobody = { afoot: [], taken: () => new Set(), left: new Set() }
    this.there = {
      ...nobody,
      client: this.client,
      realm: clean,
      objects: { things, cars },
    } as unknown as typeof this.there
    this.pass(1)
    const [car] = this.client.cars_near()
    if (car !== undefined) this.host.on_message(this.id, JSON.stringify({ t: 'sit', car, seat: 0, request: 1 }))
    this.pass(0.5)
  }

  sits({ x, z }: Place) {
    const { ride } = this
    return this.client.car().length > 0 && Math.hypot(ride.x - x, ride.z - z) < 1
  }

  /** One step of the simulation: `x` to the right, `z` below 0 for gas. */
  step(x = 0, z = 0, buttons = 0) {
    this.host.on_input(this.id, this.client.step(x, z, 0, buttons))
    if (this.host.step()) this.client.on_snapshot(this.host.snapshot(this.id), this.now)
    this.host.drain()
    this.now += 1000 * STEP
  }

  pass(seconds: number) {
    for (let t = 0; t < seconds; t += STEP) this.step()
  }

  /** Somebody takes a thing away. */
  remove(id: string) {
    this.host.on_message(this.id, JSON.stringify({ t: 'remove', id }))
    this.client.remove(id)
  }

  /** What the page would tell the controls about the car. */
  get ride(): Ride {
    const [, x, y, z] = this.client.view(this.now, 1)
    const [, , heading, speed, pitch, roll] = this.client.car()
    return { x, y, z, heading, pitch, roll, speed, city: this.plan, far: (...way) => room(this.there, ...way) }
  }

  /** The same, and always the same object, as on the page. Whoever keeps it instead of its numbers sees them change. */
  private readonly only = {} as Ride
  get here(): Ride {
    return Object.assign(this.only, this.ride)
  }

  /** The compiled rules do not give their memory back by themselves. */
  free() {
    this.host.free()
    this.client.free()
  }
}
