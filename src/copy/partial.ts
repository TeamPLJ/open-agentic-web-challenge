import { openCV, memory, type Matrix } from './opencv.ts'
import type { Hash } from './pdq.ts'
import { settings, difference } from './compare.ts'
import limits from './geometry.json' with { type: 'json' }

export { limits }
export type Area = { x: number; y: number }
export type Evidence = {
  mirrored?: true
  support: number
  pairs: number
  bits: number
  reference: Area[]
  candidate: Area[]
}
type Outcome =
  | { reason: 'few' | 'scatter' | 'shape' | 'pixels' | 'quality' | 'hash' }
  | { reason: 'candidate'; match: Evidence }

export async function openPartial(hash: Hash) {
  const { cv } = await openCV()
  const permanent = memory()
  const orb = permanent.keep(new cv.ORB(limits.points))
  const matcher = permanent.keep(new cv.BFMatcher(cv.NORM_HAMMING, false))
  const blank = permanent.keep(new cv.Mat())
  const version = cv.getBuildInformation().match(/OpenCV ([\d.]+)/u)?.[1]
  function features(rgb: Uint8Array, width: number, height: number) {
    if (
      rgb.length !== width * height * 3 ||
      width < 1 ||
      height < 1 ||
      Math.max(width, height) > settings.maxEdge
    )
      throw Error('size')
    const scratch = memory()
    const frame = memory()
    try {
      const image = scratch.keep(cv.matFromArray(height, width, cv.CV_8UC3, rgb))
      const gray = frame.keep(new cv.Mat())
      const scale = limits.edge / Math.max(width, height)
      if (scale < 1) {
        const full = scratch.keep(new cv.Mat())
        cv.cvtColor(image, full, cv.COLOR_RGB2GRAY)
        cv.resize(full, gray, new cv.Size(0, 0), scale, scale, cv.INTER_AREA)
      } else cv.cvtColor(image, gray, cv.COLOR_RGB2GRAY)
      const points = scratch.keep(new cv.KeyPointVector())
      const descriptor = frame.keep(new cv.Mat())
      if (Math.min(gray.cols, gray.rows) >= limits.minPairs)
        orb.detectAndCompute(gray, blank, points, descriptor)
      const positions = Array.from({ length: points.size() }, (_, i) => points.get(i).pt)
      return { gray, descriptor, positions, close: frame.close }
    } catch (e) {
      frame.close()
      throw e
    } finally {
      scratch.close()
    }
  }
  type Frame = ReturnType<typeof features>
  function nearest(a: Frame, b: Frame) {
    const from: number[] = [],
      to: number[] = []
    const neighbors = new cv.DMatchVectorVector()
    try {
      matcher.knnMatch(a.descriptor, b.descriptor, neighbors, 2)
      for (let i = 0; i < neighbors.size(); i++) {
        const pair = neighbors.get(i)
        try {
          if (pair.size() !== 2) continue
          const m = pair.get(0)
          if (m.distance >= limits.ratio * pair.get(1).distance) continue
          const p = a.positions[m.queryIdx],
            q = b.positions[m.trainIdx]
          from.push(p.x, p.y)
          to.push(q.x, q.y)
        } finally {
          pair.delete()
        }
      }
    } finally {
      neighbors.delete()
    }
    return { from, to, pairs: from.length / 2 }
  }
  function check(a: Frame, b: Frame): Outcome {
    if (Math.min(a.positions.length, b.positions.length) < limits.minPairs) return { reason: 'few' }
    const { from, to, pairs } = nearest(a, b)
    if (pairs < limits.minPairs) return { reason: 'few' }
    const { keep, close } = memory()
    try {
      const source = keep(cv.matFromArray(pairs, 1, cv.CV_32FC2, from))
      const destination = keep(cv.matFromArray(pairs, 1, cv.CV_32FC2, to))
      const mask = keep(new cv.Mat())
      let transform = keep(
        cv.estimateAffine2D(source, destination, mask, cv.RANSAC, limits.pixels, 2000, 0.99, 10),
      )
      const support = mask.data.reduce((n, k) => n + k, 0)
      if (transform.empty() || support < Math.max(limits.minPairs, limits.support * pairs))
        return { reason: 'scatter' }
      const m = Array.from(transform.data64F)
      const [sx, xy, , yx, sy] = m
      const det = sx * sy - xy * yx
      const scale = Math.sqrt(det)
      if (
        !m.every(Number.isFinite) ||
        sx <= 0 ||
        sy <= 0 ||
        det <= 0 ||
        scale < 1 / limits.maxScale ||
        scale > limits.maxScale ||
        Math.max(Math.abs(xy), Math.abs(yx), Math.abs(sx - sy)) > limits.shear * scale
      )
        return { reason: 'shape' }
      const reverse = a.gray.rows * a.gray.cols * det < b.gray.rows * b.gray.cols
      const [large, small] = reverse ? [b.gray, a.gray] : [a.gray, b.gray]
      const inverse = keep(new cv.Mat())
      cv.invertAffineTransform(transform, inverse)
      const mapBack = reverse ? transform : inverse
      if (reverse) transform = inverse
      const w = small.cols,
        h = small.rows
      if (Math.min(w, h) < limits.minPairs) return { reason: 'few' }
      const x = Math.round((w * (1 - limits.region)) / 2),
        y = Math.round((h * (1 - limits.region)) / 2)
      const aligned = keep(new cv.Mat())
      cv.warpAffine(large, aligned, transform, new cv.Size(w, h), cv.INTER_LINEAR)
      const region = new cv.Rect(x, y, w - 2 * x, h - 2 * y)
      const left = keep(aligned.roi(region)),
        right = keep(small.roi(region))
      const error = cv.norm1(left, right, cv.NORM_L1) / (left.rows * left.cols)
      if (!(error <= limits.maxError)) return { reason: 'pixels' }
      const mean = keep(new cv.Mat()),
        std = keep(new cv.Mat()),
        score = keep(new cv.Mat())
      for (const side of [left, right]) {
        cv.meanStdDev(side, mean, std)
        if (!(std.data64F[0] > 1e-5)) return { reason: 'pixels' }
      }
      cv.matchTemplate(left, right, score, cv.TM_CCOEFF_NORMED)
      if (!(score.data32F[0] >= limits.minCorrelation)) return { reason: 'pixels' }
      const rgb = keep(new cv.Mat())
      const identify = (side: Matrix) => {
        cv.cvtColor(side, rgb, cv.COLOR_GRAY2RGB)
        return hash(rgb.data, rgb.cols, rgb.rows)
      }
      const first = identify(left),
        second = identify(right)
      if (Math.min(first.quality, second.quality) < settings.minimumQuality) return { reason: 'quality' }
      const bits = difference(first.key, second.key)
      if (bits > settings.maximumDifference) return { reason: 'hash' }
      const [u, v, r, s, t, q] = mapBack.data64F
      const corners = [
        [x, y],
        [w - x, y],
        [w - x, h - y],
        [x, h - y],
      ]
      const inside = corners.map(([i, j]) => ({ x: i / w, y: j / h }))
      const outside = corners.map(([i, j]) => ({
        x: (u * i + v * j + r) / large.cols,
        y: (s * i + t * j + q) / large.rows,
      }))
      const [reference, candidate] = reverse ? [inside, outside] : [outside, inside]
      return { reason: 'candidate', match: { support, pairs, bits, reference, candidate } }
    } finally {
      close()
    }
  }
  function match(a: Frame, b: Frame): Evidence | null {
    const direct = check(a, b)
    if (direct.reason === 'candidate') return direct.match
    const reverse = check(b, a)
    if (reverse.reason !== 'candidate') return null
    const { reference, candidate, ...evidence } = reverse.match
    return { ...evidence, reference: candidate, candidate: reference }
  }
  return { features, check, match, version, close: permanent.close }
}

export type PartialEngine = Awaited<ReturnType<typeof openPartial>>
export type PhotoFrame = ReturnType<PartialEngine['features']>
