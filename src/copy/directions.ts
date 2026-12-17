import { difference, settings, type Mark } from './compare.ts'
import type { Evidence } from './partial.ts'

export const labels = {
  mirror: '좌우 반전',
  vertical: '상하 반전',
  right: '오른쪽 90도 회전',
  reverse: '180도 회전',
  left: '왼쪽 90도 회전',
  transpose: '좌우 반전 후 왼쪽 90도 회전',
  transverse: '좌우 반전 후 오른쪽 90도 회전',
} as const
export type Rotation = keyof typeof labels
export const rotations = Object.keys(labels) as Rotation[]
export type Orientation = { direction: Rotation; mark: Mark }
type Matrix = [number, number, number, number, number, number]

export function rotation(direction: Rotation, w: number, h: number) {
  const terms: Record<Rotation, Matrix> = {
    mirror: [-1, 0, 0, 1, w, 0],
    vertical: [1, 0, 0, -1, 0, h],
    right: [0, 1, -1, 0, h, 0],
    reverse: [-1, 0, 0, -1, w, h],
    left: [0, -1, 1, 0, 0, w],
    transpose: [0, 1, 1, 0, 0, 0],
    transverse: [0, -1, -1, 0, h, w],
  }
  const matrix = terms[direction]
  const swap = matrix[0] === 0
  return { matrix, width: swap ? h : w, height: swap ? w : h }
}

export function similar(rotated: Orientation[], candidate: Mark) {
  if (candidate.quality < settings.minimumQuality) return
  let best: { direction: Rotation; bits: number } | undefined
  for (const { direction, mark } of rotated) {
    if (mark.quality < settings.minimumQuality) continue
    const bits = difference(mark.key, candidate.key)
    if (bits <= settings.maximumDifference && (!best || bits < best.bits)) best = { direction, bits }
  }
  return best
}
export function unmirror(hit: Evidence): Evidence {
  return { ...hit, mirrored: true, reference: hit.reference.map((p) => ({ x: 1 - p.x, y: p.y })) }
}
