/**
 * Grows the trees: node tools/trees.mjs  ->  web/public/models/trees.glb + web/public/textures/tree_*.webp
 * EZ-Tree (MIT, Daniel Greenheck) makes them in a browser page; here each one is cut down to
 * three versions: near, mid, and a flat picture for the distance. Every tree is 1 unit tall.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { quantize, reorder, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { chromiumOptions, needBrowser } from './browser.mjs'

const root = join(import.meta.dirname, '..'),
  pub = join(root, 'web/public')
/** name -> preset, seed, how many leaf cards near and mid, bark triangles near and mid */
const species = {
  oak: { preset: 'Oak Medium', near: 1500, mid: 300, bark: [2600, 420] },
  ash: { preset: 'Ash Medium', near: 1500, mid: 300, bark: [2600, 420] },
  aspen: { preset: 'Aspen Medium', near: 1200, mid: 260, bark: [2000, 360] },
  pine: { preset: 'Pine Medium', near: 1700, mid: 420, bark: [1500, 260] },
}
const files = {
  '/three.module.js': 'node_modules/three/build/three.module.js',
  '/three.core.js': 'node_modules/three/build/three.core.js',
  '/ez.js': 'node_modules/@dgreenheck/ez-tree/build/ez-tree.es.js',
}
needBrowser(chromium)
const browser = await chromium.launch(chromiumOptions())
const page = await browser.newPage()
page.on('pageerror', e => console.error(e.message))
await page.route('http://bake.localhost/**', r => {
  const f = files[new URL(r.request().url()).pathname]
  r.fulfill(
    f
      ? { contentType: 'text/javascript', body: readFileSync(join(root, f)) }
      : {
          contentType: 'text/html',
          body: '<script type="importmap">{"imports":{"three":"/three.module.js"}}</script>',
        },
  )
})
await page.goto('http://bake.localhost/')
const grown = await page.evaluate(async species => {
  const THREE = await import('three')
  // @ts-expect-error This is an address on the page above, not a file.
  const { Tree } = await import('/ez.js')
  const png = (img, size) => {
    const c = document.createElement('canvas')
    c.width = c.height = size
    c.getContext('2d').drawImage(img, 0, 0, size, size)
    return c.toDataURL('image/png').split(',')[1]
  }
  const gl = new THREE.WebGLRenderer({
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
    antialias: true,
  })
  gl.setSize(1024, 1024, false)
  const out = {}
  for (const [name, s] of Object.entries(species)) {
    const t = new Tree()
    t.loadPreset(s.preset)
    const maps = [t.branchesMesh.material.map, t.branchesMesh.material.normalMap, t.leavesMesh.material.map]
    for (let i = 0; i < 200 && maps.some(m => m && !(m.image?.width > 0)); i++)
      await new Promise(r => setTimeout(r, 50))
    const grab = m => ({
      pos: [...m.geometry.attributes.position.array],
      nor: [...m.geometry.attributes.normal.array],
      uv: [...m.geometry.attributes.uv.array],
      idx: [...m.geometry.index.array],
    })
    const box = new THREE.Box3().setFromObject(t.branchesMesh).union(new THREE.Box3().setFromObject(t.leavesMesh))
    const h = box.max.y,
      half = Math.max(h / 2, -box.min.x, box.max.x)
    // A picture for the distance: colour only, light is added in the game.
    const scene = new THREE.Scene()
    const leaves = t.leavesMesh.geometry.clone(),
      p = leaves.attributes.position,
      col = new Float32Array(p.count * 3)
    const mid = new THREE.Vector3(0, h * 0.6, 0),
      v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      const k = 0.4 + 0.75 * Math.min(1, v.fromBufferAttribute(p, i).sub(mid).length() / (h * 0.42))
      col.set([k, k, k], i * 3)
    }
    leaves.setAttribute('color', new THREE.BufferAttribute(col, 3))
    scene.add(
      new THREE.Mesh(t.branchesMesh.geometry, new THREE.MeshBasicMaterial({ map: maps[0], color: 0x999999 })),
      new THREE.Mesh(
        leaves,
        new THREE.MeshBasicMaterial({ map: maps[2], alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true }),
      ),
    )
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 1000)
    cam.position.set(0, half, 400)
    cam.lookAt(0, half, 0)
    gl.setClearColor(0x000000, 0)
    gl.render(scene, cam)
    out[name] = {
      bark: grab(t.branchesMesh),
      leaves: grab(t.leavesMesh),
      h,
      wide: (half * 2) / h,
      card: gl.domElement.toDataURL('image/png').split(',')[1],
      tex: {
        bark: png(maps[0].image, 512),
        bark_n: maps[1] ? png(maps[1].image, 512) : '',
        leaf: png(maps[2].image, 512),
      },
      tint: [t.options.bark.tint, t.options.leaves.tint],
    }
  }
  return out
}, species)
await browser.close()

/** Paint colour into the see-through part, so edges do not go dark when the picture shrinks. */
async function bleed(b64, size) {
  const { data, info } = await sharp(Buffer.from(b64, 'base64'))
    .resize(size, size)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  let r = 0,
    g = 0,
    b = 0,
    n = 0
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 200) {
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      n++
    }
  const solid = await sharp(data, { raw: info }).blur(6).raw().toBuffer()
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255,
      sa = solid[i + 3] / 255
    const near = [solid[i], solid[i + 1], solid[i + 2]],
      mean = [r / n, g / n, b / n]
    for (let c = 0; c < 3; c++) data[i + c] = data[i + c] * a + (near[c] * sa + mean[c] * (1 - sa)) * (1 - a)
  }
  return sharp(data, { raw: info }).webp({ quality: 82, alphaQuality: 90, exact: true })
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
const doc = new Document(),
  buffer = doc.createBuffer(),
  scene = doc.createScene()
const info = {}
for (const [name, s] of Object.entries(species)) {
  const g = grown[name],
    k = 1 / g.h
  info[name] = +g.wide.toFixed(3)
  await (await bleed(g.card, 512)).toFile(join(pub, `textures/tree_${name}_card.webp`))
  await (await bleed(g.tex.leaf, 512)).toFile(join(pub, `textures/tree_${name}_leaf.webp`))
  await sharp(Buffer.from(g.tex.bark, 'base64'))
    .resize(512, 512)
    .webp({ quality: 78 })
    .toFile(join(pub, `textures/tree_${name}_bark.webp`))
  const add = (part, pos, nor, uv, col, idx) => {
    const A = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer)
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', A('VEC3', Float32Array.from(pos)))
      .setAttribute('NORMAL', A('VEC3', Float32Array.from(nor)))
      .setAttribute('TEXCOORD_0', A('VEC2', Float32Array.from(uv)))
      .setIndices(A('SCALAR', Uint32Array.from(idx)))
    if (col) prim.setAttribute('COLOR_0', A('VEC3', Float32Array.from(col)))
    scene.addChild(doc.createNode(`${name}_${part}`).setMesh(doc.createMesh(`${name}_${part}`).addPrimitive(prim)))
    console.log(name, part, idx.length / 3, 'triangles')
  }
  const bark = g.bark.pos.map(v => v * k)
  // Trunk and big limbs come first in the list, twigs last.
  for (const [i, n] of s.bark.entries())
    add(i ? 'bark_mid' : 'bark', bark, g.bark.nor, g.bark.uv, null, g.bark.idx.slice(0, n * 3))
  const cards = g.leaves.pos.length / 12
  for (const [part, want] of Object.entries({ leaves: s.near, leaves_mid: s.mid })) {
    const n = Math.min(want, cards),
      grow = Math.min(2.4, Math.sqrt(cards / n) ** 0.85)
    const pos = [],
      nor = [],
      uv = [],
      col = [],
      idx = []
    for (let c = 0; c < n; c++) {
      const q = Math.floor(((c + 0.5) / n) * cards) * 4,
        mid = [0, 0, 0]
      for (let i = 0; i < 4; i++) for (let a = 0; a < 3; a++) mid[a] += g.leaves.pos[(q + i) * 3 + a] / 4
      const base = pos.length / 3
      for (let i = 0; i < 4; i++) {
        const v = [0, 1, 2].map(a => (mid[a] + (g.leaves.pos[(q + i) * 3 + a] - mid[a]) * grow) * k)
        pos.push(...v)
        uv.push(g.leaves.uv[(q + i) * 2], g.leaves.uv[(q + i) * 2 + 1])
        // Lit as one round crown rather than thousands of flat cards; darker deep inside.
        const d = [v[0], v[1] - 0.5, v[2]],
          len = Math.hypot(...d) || 1
        nor.push(d[0] / len, d[1] / len, d[2] / len)
        const shade = 0.42 + 0.7 * Math.min(1, Math.hypot(v[0], v[1] - 0.6, v[2]) / 0.42)
        col.push(shade, shade, shade)
      }
      // Same corner order as the generator uses.
      const at = g.leaves.idx.slice((q / 4) * 6, (q / 4) * 6 + 6).map(i => i - q + base)
      idx.push(...at)
    }
    add(
      part,
      pos,
      nor,
      uv,
      col.map(c => Math.min(1, c)),
      idx,
    )
  }
}
scene.setExtras({ wide: info })
doc
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await doc.transform(weld(), reorder({ encoder: MeshoptEncoder }), quantize())
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const glb = await io.writeBinary(doc)
writeFileSync(join(pub, 'models/trees.glb'), glb)
console.log(`trees.glb ${Math.round(glb.length / 1024)} KB, crown widths`, info)
