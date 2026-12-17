import load from 'local:pdq'
import { header, sha256, inputLimits } from '../input.ts'
import { settings, standard, type Item, type Mark } from './compare.ts'

export async function openPDQ() {
  const library = await load()
  const hashBytes = settings.bits / 8
  return (pixels: Uint8Array, width: number, height: number) => {
    if (
      ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= settings.maxEdge) ||
      pixels.length !== width * height * 3
    )
      throw Error('size')
    const size = pixels.byteLength
    const rounded = Math.ceil(size / 4) * 4
    const length = rounded + hashBytes + 4
    const start = library._malloc(length)
    if (!start) throw Error('memory')
    try {
      const output = start + rounded
      const qualityAt = output + hashBytes
      library.HEAPU8.set(pixels, start)
      if (library._pdq_hash_from_rgb(start, width, height, output, qualityAt) !== 0) throw Error('PDQ')
      const quality = library.HEAP32[qualityAt >>> 2]
      if (!Number.isInteger(quality) || quality < 0 || quality > 100) throw Error('quality')
      return { key: standard(library.HEAPU8.subarray(output, qualityAt)), quality }
    } finally {
      library.HEAPU8.fill(0, start, start + length)
      library._free(start)
    }
  }
}
export type Hash = Awaited<ReturnType<typeof openPDQ>>

export function render(bitmap: ImageBitmap, edge: number = settings.maxEdge, ratio = 1) {
  const width = bitmap.width * ratio
  const height = bitmap.height * ratio
  const zoom = Math.min(1, edge / Math.max(width, height))
  const target = new OffscreenCanvas(
    Math.max(1, Math.round(width * zoom)),
    Math.max(1, Math.round(height * zoom)),
  )
  const canvas = target.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!canvas) throw Error('canvas')
  canvas.imageSmoothingQuality = 'high'
  canvas.fillStyle = 'white'
  canvas.fillRect(0, 0, target.width, target.height)
  canvas.drawImage(
    bitmap,
    (bitmap.width - width) / 2,
    (bitmap.height - height) / 2,
    width,
    height,
    0,
    0,
    target.width,
    target.height,
  )
  return canvas
}
export function rgb(canvas: OffscreenCanvasRenderingContext2D) {
  const { width, height } = canvas.canvas
  const rgba = canvas.getImageData(0, 0, width, height).data
  const data = new Uint8Array(width * height * 3)
  for (let i = 0, k = 0; i < rgba.length; i += 4) {
    data[k++] = rgba[i]
    data[k++] = rgba[i + 1]
    data[k++] = rgba[i + 2]
  }
  rgba.fill(0)
  return data
}

export async function markFile(
  id: string,
  file: File,
  hash: Hash,
  inspect?: (
    data: Uint8Array,
    width: number,
    height: number,
    canvas: OffscreenCanvas,
    mark: Mark,
    digest: string,
  ) => Promise<void>,
): Promise<Item> {
  let bitmap: ImageBitmap | undefined
  let canvas: OffscreenCanvasRenderingContext2D | undefined
  let pixels: Uint8Array | undefined
  let reason: Item['reason'] = 'format'
  try {
    if (file.size > inputLimits.bytes) throw Error('size')
    const data = await file.arrayBuffer()
    header(data)
    const digest = await sha256(data)
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    if (bitmap.width * bitmap.height > inputLimits.pixels) throw Error('size')
    canvas = render(bitmap)
    pixels = rgb(canvas)
    const { width, height } = canvas.canvas
    reason = 'pdq'
    const mark = hash(pixels, width, height)
    if (inspect) await inspect(pixels, width, height, canvas.canvas, mark, digest)
    return { id, digest, mark, reason: null }
  } catch (error) {
    if (error instanceof Error && error.message === 'size') reason = 'size'
    return { id, digest: '', mark: null, reason }
  } finally {
    pixels?.fill(0)
    bitmap?.close()
    if (canvas) canvas.canvas.width = canvas.canvas.height = 1
  }
}
