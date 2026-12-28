/**
 * Realistic people from Microsoft Rocketbox (MIT licence), made small enough for phones.
 *   node tools/people.mjs                      rebuild the standard set and the moves
 *   node tools/people.mjs Female_Adult_05 Kim  add one more person
 * Each person becomes one mesh with one material, so a player costs one draw call.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, prune, quantize, reorder, resample, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

// The loaders of three.js expect a browser.
const element = { addEventListener() {}, removeEventListener() {}, style: {} }
Object.assign(globalThis, { window: globalThis, document: { createElementNS: () => element } })
const THREE = await import('three')
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js')
const { TGALoader } = await import('three/addons/loaders/TGALoader.js')

const REPO = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/'
const OUT = resolve(import.meta.dirname, '../web/public/people')
const CACHE = process.env.PEOPLE_CACHE ?? join(homedir(), '.cache/peerrealms-people')
const standard = {
  Female_Adult_01: 'Rosa',
  Male_Adult_04: 'Theo',
  Female_Adult_04: 'Ingrid',
  Male_Adult_10: 'Marco',
  Female_Adult_09: 'Claire',
  Male_Adult_12: 'Andre',
  Female_Adult_12: 'Jade',
  Male_Adult_17: 'Sam',
}
const still = 'Animations/all_animations_max_motextr_static/',
  moving = 'Animations/all_animations_max_motextr_xy/'
const moves = {
  Idle: still + '$_idle_breathe_01',
  Walk: moving + '$_walk_neutral',
  Jog: moving + '$_run_neutral',
  Run: moving + '$_run_fast_01',
  Sit: still + '$_sit_chair_idle_neutral_01',
  Wave: still + '$_wave_01',
  Dance: still + '$_dancing_neutral',
  Cheer: still + '$_cheer_01',
  Yes: still + '$_gestic_listen_accept_01',
  No: still + '$_gestic_listen_deny_01',
  Clap: still + '$_claphands_01',
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

/** Returns the file, or undefined when the library has none (not everyone has every texture). */
async function get(path) {
  const file = join(CACHE, path)
  if (existsSync(file)) return readFileSync(file)
  const r = await fetch(REPO + path, { headers: { 'user-agent': 'peerrealms' } })
  if (r.status === 404) return
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  const data = Buffer.from(await r.arrayBuffer())
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
  return data
}
const bytes = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length)
const fbx = async path => {
  const data = await get(path)
  if (!data) throw new Error(`No such file in Rocketbox: ${path}`)
  return new FBXLoader().parse(bytes(data), '')
}
async function save(doc, name, compress = true) {
  if (compress)
    doc
      .createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER })
  const glb = await io.writeBinary(doc)
  writeFileSync(join(OUT, name), glb)
  console.log(`${name}  ${Math.round(glb.length / 1024)} KB`)
}

/** Body, head and hair textures side by side in one square image. */
async function atlas(dir, prefix, kind, cell) {
  const layers = []
  for (const [i, part] of ['body', 'head', 'opacity'].entries()) {
    if (part === 'opacity' && kind === 'normal') continue
    const data = await get(`${dir}/Textures/${prefix}_${part}_${kind}.tga`)
    if (!data) continue
    const t = new TGALoader().parse(bytes(data))
    let img = sharp(Buffer.from(t.data), { raw: { width: t.width, height: t.height, channels: 4 } }).resize(cell, cell)
    if (part !== 'opacity') img = img.removeAlpha().ensureAlpha()
    layers.push({ input: await img.png().toBuffer(), left: (i % 2) * cell, top: (i >> 1) * cell })
  }
  const background = kind === 'normal' ? { r: 128, g: 128, b: 255, alpha: 1 } : { r: 60, g: 45, b: 35, alpha: 0 }
  return sharp({ create: { width: cell * 2, height: cell * 2, channels: 4, background } })
    .composite(layers)
    .webp({ quality: 82, alphaQuality: 80 })
    .toBuffer()
}

async function person(id, name) {
  const dir = `Avatars/Adults/${id}`
  const g = await fbx(`${dir}/Export/${id}.fbx`)
  g.updateMatrixWorld(true)
  let src
  g.traverse(o => {
    if (o instanceof THREE.SkinnedMesh) src = o
  })
  const mats = [].concat(src.material).map(m => m.name)
  const prefix = mats[0].split('_')[0]
  const geo = src.geometry,
    n = geo.attributes.position.count
  const uv = new Float32Array(n * 2)
  for (const { start, count, materialIndex } of geo.groups) {
    const cell = Math.max(
      0,
      ['body', 'head', 'opacity'].findIndex(k => mats[materialIndex].toLowerCase().includes(k)),
    )
    for (let i = start; i < start + count; i++) {
      const inside = v => Math.min(0.999, Math.max(0.001, v))
      uv[i * 2] = (inside(geo.attributes.uv.getX(i)) + (cell % 2)) / 2
      uv[i * 2 + 1] = (inside(1 - geo.attributes.uv.getY(i)) + (cell >> 1)) / 2
    }
  }

  const doc = new Document(),
    buffer = doc.createBuffer()
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  const joints = new Map()
  const skin = doc.createSkin('skin')
  const inverse = []
  const joint = b => {
    if (!joints.has(b))
      joints.set(
        b,
        doc
          .createNode(b.name)
          .setTranslation(b.position.toArray())
          .setRotation(b.quaternion.toArray())
          .setScale(b.scale.toArray()),
      )
    // The hips move no skin themselves, but everything hangs from them.
    if (b.parent?.isBone) joint(b.parent)
    return joints.get(b)
  }
  src.skeleton.bones.forEach((b, i) => {
    skin.addJoint(joint(b))
    inverse.push(...new THREE.Matrix4().multiplyMatrices(src.skeleton.boneInverses[i], src.bindMatrix).elements)
  })
  skin.setInverseBindMatrices(acc('MAT4', new Float32Array(inverse)))
  const root = doc.createNode('person').setScale([0.01, 0.01, 0.01])
  for (const [b, node] of joints) (joints.get(b.parent) ?? root).addChild(node)

  const tex = async (kind, cell) =>
    doc
      .createTexture(kind)
      .setMimeType('image/webp')
      .setImage(await atlas(dir, prefix, kind, cell))
  doc.createExtension(EXTTextureWebP).setRequired(true)
  const mat = doc
    .createMaterial('person')
    .setRoughnessFactor(0.75)
    .setMetallicFactor(0)
    .setAlphaMode('MASK')
    .setAlphaCutoff(0.4)
    .setBaseColorTexture(await tex('color', 1024))
    .setNormalTexture(await tex('normal', 512))
  const prim = doc
    .createPrimitive()
    .setMaterial(mat)
    .setAttribute('POSITION', acc('VEC3', new Float32Array(geo.attributes.position.array)))
    .setAttribute('NORMAL', acc('VEC3', new Float32Array(geo.attributes.normal.array)))
    .setAttribute('TEXCOORD_0', acc('VEC2', uv))
    .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(geo.attributes.skinIndex.array)))
    .setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(geo.attributes.skinWeight.array)))
  const near = doc.createMesh('near').addPrimitive(prim)
  doc.createScene().addChild(root)
  root.addChild(doc.createNode('near').setMesh(near).setSkin(skin))
  await doc.transform(weld(), reorder({ encoder: MeshoptEncoder }))

  // A lighter version for people further away: same vertices, fewer triangles.
  const pos = prim.getAttribute('POSITION'),
    index = new Uint32Array(prim.getIndices().getArray())
  const [far] = MeshoptSimplifier.simplify(
    index,
    new Float32Array(pos.getArray()),
    3,
    Math.floor((index.length * 0.22) / 3) * 3,
    0.03,
  )
  const light = prim.clone().setIndices(acc('SCALAR', new Uint16Array(far)))
  // With one list of bones for both, quantize() would sort it twice, and clothes tear where knees and elbows bend.
  light.setAttribute('JOINTS_0', prim.getAttribute('JOINTS_0').clone())
  root.addChild(doc.createNode('far').setMesh(doc.createMesh('far').addPrimitive(light)).setSkin(skin))
  await doc.transform(quantize({ quantizePosition: 14, quantizeTexcoord: 14, quantizeNormal: 10 }))
  await save(doc, `${id}.glb`)
  console.log(`  ${index.length / 3} triangles near, ${far.length / 3} far`)

  const shot = await get(`${dir}/${id}.png`)
  const face = await sharp(shot).trim().toBuffer({ resolveWithObject: true })
  const w = face.info.width,
    top = Math.round(face.info.height * 0.5)
  const side = Math.min(w, top)
  await sharp(face.data)
    .extract({ left: Math.round((w - side) / 2), top: 0, width: side, height: side })
    .resize(160, 160)
    .webp({ quality: 80 })
    .toFile(join(OUT, `${id}.webp`))
  return { id, name, moves: id.startsWith('Female') ? 'women' : 'men' }
}

/** Gestures play for three seconds, so find the part of a long recording where most happens. */
function liveliest(clip, seconds) {
  const limbs = clip.tracks.filter(t => /(UpperArm|Forearm|Thigh|Calf|Head|Spine1)\.quaternion$/.test(t.name))
  const frames = limbs[0].times.length,
    span = Math.min(frames, Math.round((seconds / clip.duration) * (frames - 1)) + 1)
  const energy = Array.from({ length: frames - 1 }, (_, i) =>
    limbs.reduce((sum, { values: v }) => {
      let dot = 0
      for (let k = 0; k < 4; k++) dot += v[i * 4 + k] * v[i * 4 + 4 + k]
      return sum + Math.acos(Math.min(1, Math.abs(dot)))
    }, 0),
  )
  let best = 0,
    most = -1
  for (let i = 0; i + span <= frames; i += 5) {
    const e = energy.slice(i, i + span - 1).reduce((a, b) => a + b, 0)
    if (e > most) {
      most = e
      best = i
    }
  }
  return [best, best + span]
}

async function moveSet(file, letter) {
  const doc = new Document(),
    buffer = doc.createBuffer()
  const scene = doc.createScene(),
    nodes = new Map()
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  const add = (name, tracks) => {
    const anim = doc.createAnimation(name)
    for (const [bone, path, times, values] of tracks) {
      if (!nodes.has(bone)) {
        nodes.set(bone, doc.createNode(bone))
        scene.addChild(nodes.get(bone))
      }
      const s = doc
        .createAnimationSampler()
        .setInput(acc('SCALAR', times))
        .setOutput(acc(path === 'rotation' ? 'VEC4' : 'VEC3', values))
        .setInterpolation('LINEAR')
      anim
        .addSampler(s)
        .addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(bone)).setTargetPath(path).setSampler(s))
    }
  }
  for (const [name, path] of Object.entries(moves)) {
    const g = await fbx(path.replace('$', letter) + '.max.fbx')
    const clip = g.animations[0]
    const tracks = []
    let speed = 0
    const [from, to] =
      path.startsWith(moving) || name === 'Idle' ? [0, Infinity] : name === 'Sit' ? [0, 150] : liveliest(clip, 4)
    for (const t of clip.tracks) {
      const dot = t.name.lastIndexOf('.'),
        bone = t.name.slice(0, dot),
        prop = t.name.slice(dot + 1)
      if (/Footsteps|MotionExtraction|Nub|Eye|Lip|Mouth|Jaw|Cheek|Brow|Tongue|Nose|Bip01_M/i.test(bone)) continue
      const size = t.getValueSize()
      const times = new Float32Array(t.times.slice(from, to).map(x => x - t.times[from])),
        v = new Float32Array(t.values.slice(from * size, to * size))
      if (prop === 'quaternion') tracks.push([bone, 'rotation', times, v])
      if (prop === 'position' && bone === 'Bip01') {
        // The game moves the player, so take the travel out and remember its speed.
        const end = v.length - 3,
          dur = times.at(-1)
        const dx = v[end] - v[0],
          dz = v[end + 2] - v[2]
        if (path.startsWith(moving)) speed = Math.hypot(dx, dz) / 100 / dur
        const x0 = v[0],
          z0 = v[2]
        for (let i = 0; i < times.length; i++) {
          const k = path.startsWith(moving) ? times[i] / dur : 0
          v[i * 3] -= x0 + dx * k
          v[i * 3 + 2] -= z0 + dz * k
        }
        tracks.push([bone, 'translation', times, v])
      }
    }
    add(speed ? `${name}@${speed.toFixed(2)}` : name, tracks)
    console.log(`  ${letter} ${name} ${clip.duration.toFixed(1)}s ${speed ? speed.toFixed(2) + ' m/s' : ''}`)
    if (name === 'Jog') {
      // The library has no jump: hold the moment of the run when both feet are off the ground.
      const [, , times, v] = tracks.find(t => t[1] === 'translation')
      let best = 0
      for (let i = 0; i < times.length; i++) if (v[i * 3 + 1] > v[best * 3 + 1]) best = i
      add(
        'Jump',
        tracks.map(([bone, path, tt, vals]) => {
          const n = path === 'rotation' ? 4 : 3
          const i = Math.min(tt.length - 1, best),
            one = vals.slice(i * n, i * n + n)
          return [bone, path, new Float32Array([0, 1]), new Float32Array([...one, ...one])]
        }),
      )
    }
  }
  await doc.transform(resample({ tolerance: 0.002 }), dedup(), quantize(), prune({ keepLeaves: true }))
  await save(doc, file)
}

mkdirSync(OUT, { recursive: true })
const listFile = join(OUT, 'people.json')
const [one, as] = process.argv.slice(2)
if (one) {
  if (!/^(Fem|M)ale_Adult_\d\d$/.test(one)) {
    console.error(
      'Choose one from Female_Adult_01 to Female_Adult_17, or from Male_Adult_01 to Male_Adult_21. Pictures:',
    )
    console.error('https://github.com/microsoft/Microsoft-Rocketbox/tree/master/Assets/Avatars/Adults')
    process.exit(1)
  }
  const list = JSON.parse(readFileSync(listFile, 'utf8')).filter(p => p.id !== one)
  list.push(await person(one, as ?? one.replaceAll('_', ' ')))
  writeFileSync(listFile, JSON.stringify(list, null, 1) + '\n')
} else {
  await moveSet('women.glb', 'f')
  await moveSet('men.glb', 'm')
  const list = []
  for (const [id, name] of Object.entries(standard)) list.push(await person(id, name))
  writeFileSync(listFile, JSON.stringify(list, null, 1) + '\n')
}
