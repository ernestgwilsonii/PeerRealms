/** The streets of a city, painted onto the ground by the shader. */
import { color, float, fwidth, hash, mix, vec2, vec3 } from 'three/tsl'
import { type CityPlan, lampsOf, laneOf, pitchOf } from '../shared/city-plan.ts'
import { bumps as rough } from './noise.ts'

/** Lines, crossings and worn lanes wherever a street runs, and the light of its lamps at night. `p` is the place. */
export function streets(c: CityPlan, ground: any, p: any, night: number): { color: any; light?: any } {
  const pitch = pitchOf(c),
    half = c.road / 2
  // Distance to the nearest street in each direction.
  const q: any = p.div(pitch).add(c.blocks / 2)
  const off: any = q.sub(q.round()).mul(pitch),
    d: any = off.abs()
  const px: any = fwidth(p).length().max(0.004)
  const line = (v: any, at: number, w: number) =>
    v
      .sub(at)
      .abs()
      .sub(w / 2)
      .div(px)
      .add(0.5)
      .clamp(0, 1)
      .oneMinus()
      .mul(float(w).div(px).min(1))
  const on = d.step(half) as any // 1 beyond the street
  let paint: any = float(0),
    worn: any = float(0)
  for (const [across, along, other] of [
    [d.x, d.y, on.x.oneMinus()],
    [d.y, d.x, on.y.oneMinus()],
  ] as any[]) {
    const here = other.mul(along.step(half)) // on this street, not in the crossing
    const from = along.sub(half)
    const lanes = from.step(6.6)
    const yellow = line(across, 0.14, 0.1).mul(lanes)
    const edge = line(across, half - 2.35, 0.1)
      .mul(lanes)
      .mul(along.div(1.2).fract().step(0.5))
    const zebra = from
      .step(1.2)
      .mul(from.step(4.4).oneMinus())
      .mul(across.div(0.95).fract().sub(0.5).abs().sub(0.25).div(px).add(0.5).clamp(0, 1))
      .mul(across.step(half - 0.5).oneMinus())
    const stop = from
      .step(5.3)
      .mul(from.step(5.7).oneMinus())
      .mul(across.step(half - 0.6).oneMinus())
    paint = paint.max(zebra.max(edge).max(stop.mul(0.95)).max(yellow.mul(1.001)).mul(here))
    worn = worn.max(across.sub(laneOf(c)).abs().smoothstep(0.3, 1.5).oneMinus().mul(here))
  }
  const gone = rough(p.mul(0.9)).mul(0.5).add(0.5).smoothstep(0.1, 0.35).mul(0.6).add(0.4)
  const gutter = d.x.sub(half).abs().min(d.y.sub(half).abs()).smoothstep(0, 0.5).mul(0.35).add(0.65)
  // Repairs: darker squares here and there.
  const tile = p.div(vec2(5.3, 7.1)).floor(),
    patch = hash(tile.x.add(tile.y.mul(71)).add(5000)).step(0.93)
  const tar = ground.mul(0.72).mul(worn.mul(-0.14).add(1)).mul(patch.mul(-0.22).add(1)).mul(gutter)
  const painted = mix(
    tar,
    mix(vec3(0.72, 0.72, 0.7), vec3(0.8, 0.56, 0.14), line(d.x, 0.14, 0.1).max(line(d.y, 0.14, 0.1))),
    paint.mul(gone).mul(0.85),
  )
  if (!night) return { color: painted }

  const b: any = off
    .abs()
    .sub(pitch / 2)
    .abs() // from the middle of the block
  const { row, along } = lampsOf(c)
  let pool: any = float(0)
  // The lamps lean out over the street.
  for (const spot of along.flatMap(at => [vec2(row + 1.5, at), vec2(at, row + 1.5)]))
    pool = pool.add(b.sub(spot).length().div(8.5).pow(2).add(1).reciprocal().pow(2))
  return { color: painted, light: pool.mul(color(0xffb46a)).mul(night * 1.1) }
}
