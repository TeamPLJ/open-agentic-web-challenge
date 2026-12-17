import { rgb, type Hash } from './pdq.ts'
import { rotation, rotations } from './directions.ts'

export function turns(
  image: OffscreenCanvas,
  hash: Hash,
  inspect?: (pixels: Uint8Array, w: number, h: number) => void,
) {
  return rotations.map((direction) => {
    const { matrix, width, height } = rotation(direction, image.width, image.height)
    const plane = new OffscreenCanvas(width, height)
    const ctx = plane.getContext('2d', { alpha: false, willReadFrequently: true })
    if (!ctx) throw Error('canvas')
    let pixels: Uint8Array | undefined
    try {
      ctx.setTransform(...matrix)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(image, 0, 0)
      pixels = rgb(ctx)
      if (direction === 'mirror') inspect?.(pixels, width, height)
      const mark = hash(pixels, width, height)
      return { direction, mark }
    } finally {
      pixels?.fill(0)
      plane.width = plane.height = 1
    }
  })
}
