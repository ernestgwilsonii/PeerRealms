/** The people in web/public/people, as tools/people.mjs has made them. */
import { readdirSync } from 'node:fs'
import { NodeIO, type Primitive } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { expect, test } from 'vitest'

const FOLDER = 'web/public/people'
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })

/** How much each bone moves each point of the body, from 0 to 1. */
function holds(body: Primitive) {
  const bones = body.getAttribute('JOINTS_0')!
  const weights = body.getAttribute('WEIGHTS_0')!
  return Array.from({ length: bones.getCount() }, (_, i) => {
    const by = new Map<number, number>()
    const weight = weights.getElement(i, [])
    for (const [k, bone] of bones.getElement(i, []).entries()) by.set(bone, (by.get(bone) ?? 0) + weight[k])
    return by
  })
}

// Knees and elbows have some such places. With the weights on the wrong bones there are twice as many, and the clothes
// tear open when somebody ducks. The lighter body for the distance has the same points.
test.each(readdirSync(FOLDER).filter(f => /_Adult_\d+\.glb$/.test(f)))(
  'points next to each other follow the same bones: %s',
  async file => {
    const meshes = (await io.read(`${FOLDER}/${file}`)).getRoot().listMeshes()
    const [near, far] = ['near', 'far'].map(name => meshes.find(m => m.getName() === name)!.listPrimitives()[0])
    expect(far.getAttribute('JOINTS_0')!.getArray()).toEqual(near.getAttribute('JOINTS_0')!.getArray())
    const by = holds(near)
    const corners = [...near.getIndices()!.getArray()!]
    const apart = corners.filter((a, i) => {
      const b = corners[i % 3 === 2 ? i - 2 : i + 1]
      const shared = [...by[a]].reduce((sum, [bone, weight]) => sum + Math.min(weight, by[b].get(bone) ?? 0), 0)
      return shared < 0.25
    })
    expect(apart.length / corners.length).toBeLessThan(0.04)
  },
)
