/** Taking things out of a realm for good. */
import type * as THREE from 'three/webgpu'

/**
 * three.js keeps whatever it has drawn, and with it the whole realm, until it hears that the thing is gone.
 * Shapes and materials stay: others may use them as well.
 */
export function drop(thing: THREE.Object3D) {
  thing.removeFromParent()
  thing.traverse(o => o.dispose())
}

/** The same for a thing that has its own pictures, shapes and materials: they go with it. */
export function erase(thing: THREE.Object3D) {
  drop(thing)
  thing.traverse(o => {
    const { isMesh, geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>
    material?.map?.dispose()
    material?.dispose()
    if (isMesh) geometry.dispose() // all sprites have the same one
  })
}
