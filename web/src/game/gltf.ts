/** Loading 3D models. */
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import * as THREE from 'three/webgpu'

export const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

/** One mesh of a model, and every place in it where it stands. */
interface Part {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  matrices: THREE.Matrix4[]
}
interface Model {
  parts: Part[]
  box: THREE.Box3
}
const models = new Map<string, Promise<Model>>()

/**
 * The shape in the pose that the file gives it. Copies are drawn together, which works neither with bones nor with
 * shapes that change: three.js would stop drawing altogether.
 */
function still(m: THREE.Mesh) {
  const changes = Object.keys(m.geometry.morphAttributes).length > 0
  if (!changes && !(m as THREE.SkinnedMesh).isSkinnedMesh) return m.geometry
  const g = m.geometry.clone() // another part may have the same shape in another pose
  const at = new THREE.Vector3()
  const places = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3)
  for (let i = 0; i < places.count; i++) places.setXYZ(i, ...m.getVertexPosition(i, at).toArray())
  g.setAttribute('position', places)
  g.morphAttributes = {}
  g.computeVertexNormals()
  return g
}

/** A file may hold a mesh once and repeat it, such as the posts of a fence. three.js makes instances of that. */
function placesOf(m: THREE.Mesh | THREE.InstancedMesh) {
  if (!('isInstancedMesh' in m)) return [m.matrixWorld.clone()]
  return Array.from({ length: m.count }, (_, i) => m.getMatrixAt(i, new THREE.Matrix4()).premultiply(m.matrixWorld))
}

/**
 * The exact size, or whatever has a slanted part would float above the ground. three.js has this only for meshes that
 * stand once: around instances its box is too large.
 */
function boxAround(parts: Part[]) {
  const box = new THREE.Box3()
  const corner = new THREE.Vector3()
  for (const { geometry, matrices } of parts) {
    const { position } = geometry.attributes
    for (const matrix of matrices)
      for (let i = 0; i < position.count; i++)
        box.expandByPoint(corner.fromBufferAttribute(position, i).applyMatrix4(matrix))
  }
  return box
}

/** Loads a model once, however often it stands in a realm. */
export function loadModel(url: string): Promise<Model> {
  let model = models.get(url)
  if (!model) {
    model = gltf.loadAsync(url).then(({ scene }) => {
      scene.updateMatrixWorld(true)
      const parts: Part[] = []
      scene.traverse(o => {
        const m = o as THREE.Mesh
        if (m.isMesh) parts.push({ geometry: still(m), material: m.material as THREE.Material, matrices: placesOf(m) })
      })
      return { parts, box: boxAround(parts) }
    })
    models.set(url, model)
    model.catch(() => models.delete(url)) // try again next time
  }
  return model
}
