/**
 * Builds web/public/models/car.glb from the Khronos "Car Concept" sample
 * (CC BY 4.0, Eric Chadwick / Darmstadt Graphics Group; Khronos logos removed).
 *   node tools/car.mjs [CarConcept.glb]
 * 180,000 triangles in 90 parts become three meshes: body, glass and one wheel.
 * Vertex data: colour; uv = roughness, metalness; uv1 = takes the paint colour, glows.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { quantize, reorder, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { Matrix3, Matrix4, Vector3 } from 'three'

const SOURCE =
  'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb'
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const data = process.argv[2] ? readFileSync(process.argv[2]) : Buffer.from(await (await fetch(SOURCE)).arrayBuffer())
const src = await io.readBinary(new Uint8Array(data))

const skip = /License|Emblem|Floormat|Wipers|BrakePad|Engine|HoodInterior|PedalAccel|PedalBrake/
const parts = { body: [], glass: [], wheel: [] }
const average = new Map()
async function colour(mat) {
  if (!mat) return [0.03, 0.03, 0.03]
  const [r, g, b] = mat.getBaseColorFactor(),
    tex = mat.getBaseColorTexture()
  if (!tex) return [r, g, b]
  if (!average.has(tex)) {
    const { channels } = await sharp(tex.getImage()).stats()
    average.set(
      tex,
      channels.slice(0, 3).map(c => (c.mean / 255) ** 2.2),
    )
  }
  const t = average.get(tex)
  return [r * t[0], g * (t[1] ?? t[0]), b * (t[2] ?? t[0])]
}

async function collect(node, inWheel) {
  const name = node.getName()
  if (skip.test(name)) return
  if (/^Wheel(Front|Rear)[LR]$/.test(name) && name !== 'WheelFrontL') return // one wheel serves for all four
  const wheel = inWheel ?? (name === 'WheelFrontL' ? node : undefined)
  for (const p of node.getMesh()?.listPrimitives() ?? []) {
    const mat = p.getMaterial(),
      kind = mat?.getName() ?? ''
    if (/License|Floormat/.test(kind)) continue
    const glass = kind === 'Glass'
    // Nose towards -Z, the direction players face.
    const m = new Matrix4().makeRotationY(Math.PI).multiply(new Matrix4().fromArray(node.getWorldMatrix()))
    if (wheel) {
      const c = new Vector3().setFromMatrixPosition(
        new Matrix4().makeRotationY(Math.PI).multiply(new Matrix4().fromArray(wheel.getWorldMatrix())),
      )
      m.premultiply(new Matrix4().makeTranslation(-c.x, -c.y, -c.z))
    }
    const nm = new Matrix3().getNormalMatrix(m),
      v = new Vector3()
    const P = p.getAttribute('POSITION'),
      N = p.getAttribute('NORMAL'),
      n = P.getCount()
    const pos = new Float32Array(n * 3),
      nor = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      v.fromArray(P.getElement(i, []))
        .applyMatrix4(m)
        .toArray(pos, i * 3)
      v.fromArray(N.getElement(i, []))
        .applyMatrix3(nm)
        .normalize()
        .toArray(nor, i * 3)
    }
    const index = p.getIndices()
      ? new Uint32Array(p.getIndices().getArray())
      : Uint32Array.from({ length: n }, (_, i) => i)
    if (m.determinant() < 0)
      for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]
    const paint = /Paint 1/.test(kind) ? 1 : 0
    const glow = /Headlight/.test(kind) ? 1 : /Brakelight/.test(kind) ? 0.5 : 0
    const c = paint
      ? [1, 1, 1]
      : /Paint 2/.test(kind)
        ? [0.012, 0.012, 0.014]
        : /Headlight/.test(kind)
          ? [1, 0.95, 0.85]
          : /Brakelight/.test(kind)
            ? [0.9, 0.02, 0.01]
            : await colour(mat)
    const rough = paint ? 0.22 : (mat?.getRoughnessFactor() ?? 0.8),
      metal = paint ? 0.35 : (mat?.getMetallicFactor() ?? 0)
    parts[wheel ? 'wheel' : glass ? 'glass' : 'body'].push({
      name,
      pos,
      nor,
      index,
      c,
      rm: [rough, metal],
      pg: [paint, glow],
    })
  }
  for (const child of node.listChildren()) await collect(child, wheel)
}
for (const n of src.getRoot().listScenes()[0].listChildren()) await collect(n)

const doc = new Document(),
  buffer = doc.createBuffer(),
  scene = doc.createScene()
function add(name, list, ratio, error) {
  const total = list.reduce((a, p) => a + p.pos.length / 3, 0)
  const pos = new Float32Array(total * 3),
    nor = new Float32Array(total * 3),
    col = new Float32Array(total * 3),
    uv = new Float32Array(total * 2),
    uv1 = new Float32Array(total * 2)
  const index = []
  let at = 0
  for (const p of list) {
    const [small] = MeshoptSimplifier.simplify(
      p.index,
      p.pos,
      3,
      Math.max(24, Math.floor((p.index.length * ratio) / 3) * 3),
      error,
      ['ErrorAbsolute'],
    )
    for (const i of small) index.push(at + i)
    pos.set(p.pos, at * 3)
    nor.set(p.nor, at * 3)
    for (let i = 0; i < p.pos.length / 3; i++) {
      col.set(
        p.c.map(x => Math.min(1, x)),
        (at + i) * 3,
      )
      uv.set(p.rm, (at + i) * 2)
      uv1.set(p.pg, (at + i) * 2)
    }
    at += p.pos.length / 3
  }
  const acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer)
  const prim = doc
    .createPrimitive()
    .setMaterial(doc.createMaterial(name))
    .setIndices(acc('SCALAR', new Uint32Array(index)))
    .setAttribute('POSITION', acc('VEC3', pos))
    .setAttribute('NORMAL', acc('VEC3', nor))
    .setAttribute('COLOR_0', acc('VEC3', col))
    .setAttribute('TEXCOORD_0', acc('VEC2', uv))
    .setAttribute('TEXCOORD_1', acc('VEC2', uv1))
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)))
  console.log(`${name}: ${index.length / 3} triangles`)
}
add('body', parts.body, 0.1, 0.006)
add('glass', parts.glass, 0.1, 0.006)
add('wheel', parts.wheel, 0.07, 0.006)
add(
  'bodyFar',
  parts.body.filter(p => !/^Interior/.test(p.name)),
  0.02,
  0.04,
)
add('wheelFar', parts.wheel, 0.01, 0.04)
await doc.transform(weld(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14 }))
doc
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER })
const glb = await io.writeBinary(doc)
writeFileSync(resolve(import.meta.dirname, '../web/public/models/car.glb'), glb)
console.log(`car.glb  ${Math.round(glb.length / 1024)} KB`)
const wheelAt = n => {
  let r
  src
    .getRoot()
    .listNodes()
    .forEach(x => {
      if (x.getName() === n) r = x.getWorldTranslation()
    })
  return r
}
console.log(
  'wheels',
  ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'].map(n =>
    wheelAt(n)
      .map(v => +v.toFixed(3))
      .join(),
  ),
  'seats',
  ['InteriorSeatsColor1', 'InteriorSeatsColor2', 'InteriorSteeringWheel01'].map(n =>
    wheelAt(n)
      .map(v => +v.toFixed(2))
      .join(),
  ),
)
const box = [9, 9, 9, -9, -9, -9]
for (const p of parts.body)
  for (let i = 0; i < p.pos.length; i++) {
    box[i % 3] = Math.min(box[i % 3], p.pos[i])
    box[3 + (i % 3)] = Math.max(box[3 + (i % 3)], p.pos[i])
  }
console.log(
  'box',
  box.map(v => +v.toFixed(2)),
)
