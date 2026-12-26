/** Text in the realm: names over heads, the titles of PeerGates, the writing on signs. */
import * as THREE from 'three/webgpu'

interface Style {
  color?: string
  /** Colour of a rounded plate behind the words. */
  bg?: string
}

/** Words as a picture, cut to their length. */
export function lettering(text: string, { color = '#fff', bg }: Style = {}) {
  const c = document.createElement('canvas')
  const g = c.getContext('2d')!
  const px = 44
  const font = `600 ${px}px system-ui, sans-serif`
  g.font = font
  c.width = Math.min(1024, Math.ceil(g.measureText(text).width) + 44)
  c.height = px + 30
  g.font = font
  if (bg) {
    g.fillStyle = bg
    g.beginPath()
    g.roundRect(0, 0, c.width, c.height, 20)
    g.fill()
  }
  g.fillStyle = color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 20)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** Words that float in the air and always face you. `size` is their height in metres. */
export function label(text: string, { size = 0.34, ...style }: Style & { size?: number } = {}) {
  const map = lettering(text, style)
  const s = new THREE.Sprite(
    new THREE.SpriteNodeMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false } as any),
  )
  s.scale.set((size * map.image.width) / map.image.height, size, 1)
  return s
}
