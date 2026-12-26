/** What a picture costs. All but the last function run in the page, so they can use nothing from out here. */

/** Before the page loads: counts the shaders that are made, and puts an ear in front of the loudspeaker. */
export function watch() {
  globalThis.shaders = 0
  const count = (type, name) => {
    const make = type?.prototype[name]
    if (!make) return
    type.prototype[name] = function (...args) {
      globalThis.shaders++
      return make.apply(this, args)
    }
  }
  count(globalThis.GPUDevice, 'createRenderPipeline')
  count(globalThis.GPUDevice, 'createRenderPipelineAsync')
  count(globalThis.WebGL2RenderingContext, 'linkProgram')
  const { connect } = AudioNode.prototype
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      globalThis.ear ??= new AnalyserNode(to.context, { fftSize: 32768 })
      connect.call(this, globalThis.ear)
    }
    return connect.call(this, to, ...rest)
  }
}

/** Waits until nothing new is made any more. The first pictures take far longer, because all shaders are made for them. */
export async function settle() {
  let [before, same] = [-1, 0]
  for (const start = performance.now(); same < 20 && performance.now() - start < 8000; ) {
    await new Promise(requestAnimationFrame)
    same = globalThis.shaders === before ? same + 1 : 0
    before = globalThis.shaders
  }
}

/** Who draws how much, how long each of so many pictures takes, and how loud it is. */
export async function measure(pictures) {
  const { renderer, quality } = peerrealms
  const { info, backend } = /** @type {any} */ (renderer)
  // Things have no names of their own, so each is called after where the session keeps it.
  const names = new Map()
  const visit = (what, path, depth = 0) => {
    if (!what || typeof what !== 'object' || depth > 5 || ArrayBuffer.isView(what)) return
    if (what.isNode || what.isMaterial || what.isBufferGeometry || what.isTexture || what.isScene) return
    if (what.isObject3D) return void (names.has(what) || names.set(what, path.replace(/\.(mesh|group)$/, '')))
    const inside = what instanceof Map || Array.isArray(what) ? what.entries() : Object.entries(what)
    for (const [key, value] of inside) visit(value, path ? `${path}.${key}` : key, depth + 1)
  }
  const { scenery, objects, town, self, avatars } = /** @type {any} */ (peerrealms.session)
  visit({ scenery, objects, town, self, avatars }, '')
  const nameOf = thing => (thing ? (names.get(thing) ?? nameOf(thing.parent)) : 'the rest')

  const { reset, update } = info
  const [cpu, gpu] = [[], []]
  let [drawn, last, timer, shadows, lastShadows] = [new Map(), new Map(), undefined, 0, 0]
  await new Promise(done => {
    setTimeout(done, 15_000, undefined)
    info.update = function (thing, count, copies) {
      const row = drawn.get(nameOf(thing)) ?? { calls: 0, triangles: 0 }
      row.calls++
      row.triangles += (count / 3) * copies
      drawn.set(nameOf(thing), row)
      if (renderer.getRenderTarget()?.depthTexture?.name.startsWith('Shadow')) shadows++
      return update.call(this, thing, count, copies)
    }
    // Called at the start of every picture.
    info.reset = function () {
      if (timer) backend.endTimer(timer).then(time => time && gpu.push(time.delta))
      if (drawn.size) [last, lastShadows] = [drawn, shadows]
      drawn = new Map()
      shadows = 0
      reset.apply(this)
      timer = backend.beginTimer()
      const start = performance.now()
      queueMicrotask(() => cpu.push(performance.now() - start))
      if (cpu.length > pictures) done(undefined)
    }
  })
  Object.assign(info, { reset, update })

  const heard = new Float32Array(globalThis.ear?.fftSize ?? 1)
  globalThis.ear?.getFloatTimeDomainData(heard)
  return {
    level: quality.name,
    driver: backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
    parts: [...last].map(([name, row]) => ({ name, ...row })),
    shadows: lastShadows,
    gpu,
    cpu,
    shaders: globalThis.shaders,
    loudness: Math.sqrt(heard.reduce((all, value) => all + value ** 2, 0) / heard.length),
  }
}

/** What `measure` has found, in two lines for people. */
export function inWords({ level, driver, parts, shadows, gpu, cpu, shaders, loudness }) {
  const sum = key => parts.reduce((all, part) => all + part[key], 0)
  const thousand = n => `${Math.round(n / 1000)} k`
  const median = all => all.sort((a, b) => a - b)[all.length >> 1]?.toFixed(1) ?? '?'
  const most = parts.sort((a, b) => b.triangles - a.triangles).slice(0, 6)
  return [
    `${level} ${driver}, ${sum('calls')} calls (${shadows} for shadows), ${thousand(sum('triangles'))} triangles, ` +
      `gpu ${median(gpu)} ms, cpu ${median(cpu)} ms, ${shaders} new shaders, ` +
      `loudness ${Math.round(loudness * 1000)} of 1000`,
    `most: ${most.map(({ name, triangles, calls }) => `${name} ${thousand(triangles)} in ${calls}`).join(', ')}`,
  ]
}
