/** A model file made for the tests: six posts in a row, each a triangle that leans more than the one before. */
import { Document, Logger, NodeIO } from '@gltf-transform/core'
import { EXTMeshGPUInstancing } from '@gltf-transform/extensions'
import { instance } from '@gltf-transform/functions'
import { Euler, Quaternion } from 'three/webgpu'

const turned = (x: number, y: number, z: number) => new Quaternion().setFromEuler(new Euler(x, y, z)).toArray()

/**
 * The file holds every post, or with `once` only one and the places where it stands. Both look the same: a hundred
 * times too large, and a node around it all that turns and shrinks it.
 */
export async function fence({ once }: { once: boolean }) {
  const doc = new Document().setLogger(new Logger(Logger.Verbosity.SILENT))
  const corners = doc.createAccessor().setType('VEC3').setBuffer(doc.createBuffer())
  corners.setArray(new Float32Array([-10, 0, 0, 10, 0, 0, 0, 100, 0]))
  const post = doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', corners))
  const scene = doc.createScene()
  for (let i = 0; i < 6; i++) {
    const place = doc.createNode().setTranslation([i * 50, 0, 0])
    scene.addChild(place.setRotation(turned(0, 0, i * 0.2)).setMesh(post))
  }
  if (once) await doc.transform(instance())
  const around = doc
    .createNode()
    .setScale([0.01, 0.01, 0.01])
    .setRotation(turned(0.3, 0.7, 0.5))
  for (const node of scene.listChildren()) around.addChild(node)
  scene.addChild(around)
  return new NodeIO().registerExtensions([EXTMeshGPUInstancing]).writeBinary(doc)
}
