export type Bound = { delete(): void }
type Size = { width: number; height: number }
type Area = Size & { x: number; y: number }
type Point = { pt: { x: number; y: number } }
type Match = { distance: number; queryIdx: number; trainIdx: number }
type Vector<T> = Bound & { size(): number; get(i: number): T }
type Keypoints = Vector<Point>
type NeighborList = Vector<Vector<Match>>
export type Matrix = Bound & {
  rows: number
  cols: number
  data: Uint8Array
  data32F: Float32Array
  data64F: Float64Array
  empty(): boolean
  roi(a: Area): Matrix
}
type KeyDetector = Bound & {
  detectAndCompute(input: Matrix, mask: Matrix, points: Keypoints, descriptors: Matrix): void
}
type Matcher = Bound & { knnMatch(a: Matrix, b: Matrix, matches: NeighborList, k: number): void }
type Runtime = {
  then: (ready: () => void) => void
  Mat: new () => Matrix
  KeyPointVector: new () => Keypoints
  DMatchVectorVector: new () => NeighborList
  Size: new (w: number, h: number) => Size
  Rect: new (x: number, y: number, w: number, h: number) => Area
  ORB: new (features: number) => KeyDetector
  BFMatcher: new (norm: number, crossCheck: boolean) => Matcher
  NORM_HAMMING: number
  NORM_L1: number
  CV_32FC2: number
  CV_8UC3: number
  RANSAC: number
  INTER_LINEAR: number
  INTER_AREA: number
  COLOR_RGB2GRAY: number
  COLOR_GRAY2RGB: number
  TM_CCOEFF_NORMED: number
  matFromArray(rows: number, cols: number, format: number, values: Uint8Array | number[]): Matrix
  cvtColor(input: Matrix, output: Matrix, flag: number): void
  resize(input: Matrix, output: Matrix, size: Size, scaleX: number, scaleY: number, flag: number): void
  estimateAffine2D(
    a: Matrix,
    b: Matrix,
    mask: Matrix,
    method: number,
    error: number,
    count: number,
    confidence: number,
    refine: number,
  ): Matrix
  invertAffineTransform(input: Matrix, output: Matrix): void
  warpAffine(input: Matrix, output: Matrix, transform: Matrix, size: Size, flags: number): void
  norm1(input: Matrix, other: Matrix, kind: number): number
  meanStdDev(input: Matrix, mean: Matrix, sd: Matrix): void
  matchTemplate(a: Matrix, b: Matrix, score: Matrix, kind: number): void
  getBuildInformation(): string
}

export async function openCV() {
  const cv = (globalThis as unknown as { cv: Runtime }).cv
  await new Promise<void>((ready) => cv.then(() => ready()))
  return { cv }
}

export function memory() {
  const allocated: Bound[] = []
  return {
    keep<T extends Bound>(value: T) {
      allocated.push(value)
      return value
    },
    close() {
      while (allocated.length) allocated.pop()?.delete()
    },
  }
}
