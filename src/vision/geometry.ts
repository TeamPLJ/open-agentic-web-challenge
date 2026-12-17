export type Face = {
  x: number
  y: number
  w: number
  h: number
  score: number
  points: number[]
}

export type Outputs = Record<string, Float32Array>

function tensor(out: Outputs, name: string, length: number): Float32Array {
  const values = out[name]
  if (!(values instanceof Float32Array) || values.length !== length) {
    throw new RangeError(`Expected ${length} floats in ${name}`)
  }
  for (let i = 0; i < length; i++) {
    if (!Number.isFinite(values[i])) {
      throw new RangeError(`Non-finite value at ${name}[${i}]`)
    }
  }
  return values
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function overlap(x: number, w: number, otherX: number, otherW: number): number {
  return x <= otherX ? Math.min(w - (otherX - x), otherW) : Math.min(otherW - (x - otherX), w)
}

function exceedsIoU(a: Face, b: Face, limit: number): boolean {
  const w = overlap(a.x, a.w, b.x, b.w)
  if (w <= 0) return false
  const h = overlap(a.y, a.h, b.y, b.h)
  if (h <= 0) return false
  if (limit === 0) return true

  const intersection = w * h
  const area = a.w * a.h
  const remainder = b.w * b.h - intersection
  const union = area + remainder
  return Number.isFinite(union)
    ? intersection / union > limit
    : intersection / 2 / (area / 2 + remainder / 2) > limit
}

export function decode(out: Outputs, threshold: number, iou: number): Face[] {
  for (const value of [threshold, iou]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError('threshold and iou must be in [0, 1]')
    }
  }

  const candidates: Face[] = []
  for (const stride of [8, 16, 32]) {
    const side = 640 / stride
    const count = side * side
    const cls = tensor(out, `cls_${stride}`, count)
    const obj = tensor(out, `obj_${stride}`, count)
    const bbox = tensor(out, `bbox_${stride}`, count * 4)
    const kps = tensor(out, `kps_${stride}`, count * 10)

    for (let i = 0; i < count; i++) {
      const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]))
      if (score === 0 || score < threshold) continue

      const col = i % side
      const row = Math.floor(i / side)
      const offset = i * 4
      const w = Math.exp(bbox[offset + 2]) * stride
      const h = Math.exp(bbox[offset + 3]) * stride
      const area = w * h
      if (!Number.isFinite(area) || area <= 0) {
        throw new RangeError(`Invalid box at stride ${stride}, index ${i}`)
      }
      const x = (col + bbox[offset]) * stride - w / 2
      const y = (row + bbox[offset + 1]) * stride - h / 2
      const points: number[] = []
      for (let j = i * 10; j < i * 10 + 10; j += 2) {
        points.push((col + kps[j]) * stride, (row + kps[j + 1]) * stride)
      }
      candidates.push({ x, y, w, h, score, points })
    }
  }

  candidates.sort((a, b) => b.score - a.score)
  if (iou === 1) return candidates
  const selected: Face[] = []
  for (const face of candidates) {
    if (!selected.some((other) => exceedsIoU(face, other, iou))) {
      selected.push(face)
    }
  }
  return selected
}

const target = [
  38.2946, 51.6963, 73.5318, 51.5014, 56.0252, 71.7366, 41.5493, 92.3655, 70.7299, 92.2041,
]

export function alignment(
  points: readonly number[],
): [number, number, number, number, number, number] {
  if (points.length !== target.length) throw new RangeError('Expected five points')

  let variance = 0
  let targetVariance = 0
  let dot = 0
  let cross = 0
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]
    const y = points[i + 1]
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError('Expected finite coordinates')
    }
    for (let j = 0; j < i; j += 2) {
      const dx = x - points[j]
      const dy = y - points[j + 1]
      const tx = target[i] - target[j]
      const ty = target[i + 1] - target[j + 1]
      variance += dx * dx + dy * dy
      targetVariance += tx * tx + ty * ty
      dot += dx * tx + dy * ty
      cross += dx * ty - dy * tx
    }
  }

  const count = points.length / 2
  const tolerance = count * Number.EPSILON * Math.sqrt(variance * targetVariance)
  if (variance === 0 || Math.hypot(dot, cross) <= tolerance) {
    throw new RangeError('Singular alignment')
  }
  const a = dot / variance
  const b = cross / variance
  let e = 0
  let f = 0
  for (let i = 0; i < points.length; i += 2) {
    e += target[i] - a * points[i] + b * points[i + 1]
    f += target[i + 1] - b * points[i] - a * points[i + 1]
  }
  const determinant = a * a + b * b
  if (
    !Number.isFinite(determinant) ||
    determinant === 0 ||
    !Number.isFinite(e) ||
    !Number.isFinite(f)
  ) {
    throw new RangeError('Invalid alignment')
  }
  return [a, b, -b, a, e / count, f / count]
}
