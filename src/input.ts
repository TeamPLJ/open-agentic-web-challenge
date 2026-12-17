import { JPG } from 'image-size/types/jpg'
import { PNG } from 'image-size/types/png'
import { View } from 'image-size/types/view'

export const inputLimits = {
  bytes: 16 * 1024 * 1024,
  pixels: 20_000_000,
  edge: 8192,
  candidates: 120,
}

export function header(buffer: ArrayBuffer) {
  if (buffer.byteLength > inputLimits.bytes) throw new Error('size')
  if (buffer.byteLength < 4) throw new Error('format')
  const view = new View(buffer)
  const parser = view.u8(0) === 0x89 ? PNG : JPG
  if (!parser.validate(view)) throw new Error('format')
  const { width, height } = parser.calculate(view)
  if (
    !width ||
    !height ||
    width * height > inputLimits.pixels ||
    Math.max(width, height) > inputLimits.edge
  ) {
    throw new Error('size')
  }
  return { width, height }
}

export async function sha256(data: ArrayBuffer) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('')
}
