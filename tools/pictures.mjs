/** Finished pictures: how bright they are, and several of them in one. */
import sharp from 'sharp'

/** Of the upper and of the lower half of a picture, from 0 to 255. */
export async function brightness(picture) {
  const { width, height } = await sharp(picture).metadata()
  const half = async top => {
    const area = { left: 0, top, width, height: height >> 1 }
    // `stats` looks at a picture as it comes in, so it has to be grey already, or this would be the red in it.
    const grey = await sharp(picture).extract(area).greyscale().toBuffer()
    return Math.round((await sharp(grey).stats()).channels[0].mean)
  }
  return [await half(0), await half(height >> 1)]
}

/** All pictures side by side, in rows of `most`, each `width` wide and with its `wish` below. */
export async function together(pictures, width, most) {
  const tiles = pictures.map(async ({ wish, picture }) => {
    const words = wish.replace(/[&<]/g, sign => `&#${sign.charCodeAt(0)};`)
    const label = `<svg width="${width}" height="26">
      <text x="8" y="18" font-family="sans-serif" font-size="15" fill="white">${words}</text></svg>`
    const small = await sharp(picture).resize({ width }).extend({ bottom: 26, background: '#000' }).toBuffer()
    return sharp(small)
      .composite([{ input: Buffer.from(label), gravity: 'south' }])
      .toBuffer()
  })
  const images = await Promise.all(tiles)
  const { height } = await sharp(images[0]).metadata()
  const columns = Math.min(images.length, most)
  const size = { width: columns * width, height: Math.ceil(images.length / columns) * height }
  return sharp({ create: { ...size, channels: 3, background: '#000' } }).composite(
    images.map((input, i) => ({ input, left: (i % columns) * width, top: Math.floor(i / columns) * height })),
  )
}
