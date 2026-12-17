import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import { header, inputLimits, sha256 } from './input.ts'
import { localThreads } from './execution.ts'
import { refine } from './vision/reflect.ts'
import { alignment, decode, type Face, type Outputs } from './vision/geometry.ts'
import type { Photo, VisionSettings } from './types.ts'
import models from '../models.json' with { type: 'json' }

export const detectionSize = 640
const cropSize = 112
const vectorSize = models.encoder.dimensions

async function openSession(row: { file: string; size: number; sha256: string }) {
  const res = await fetch('/models/' + row.file, {
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
  })
  if (!res.ok) throw new Error('model')
  const data = await res.arrayBuffer()
  if (data.byteLength !== row.size || (await sha256(data)) !== row.sha256)
    throw new Error('integrity')
  return InferenceSession.create(new Uint8Array(data), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  })
}

function surface(width: number, height = width) {
  const ctx = new OffscreenCanvas(width, height).getContext('2d', {
    alpha: false,
    willReadFrequently: true,
  })
  if (!ctx) throw new Error('canvas')
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

function reset(ctx: OffscreenCanvasRenderingContext2D) {
  ctx.resetTransform()
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
}

function tensor(ctx: OffscreenCanvasRenderingContext2D, order: 'bgr' | 'rgb') {
  const n = ctx.canvas.width
  const p = ctx.getImageData(0, 0, n, n).data
  const len = n * n
  const channels = new Float32Array(len * 3)
  const start = order === 'bgr' ? 2 : 0
  for (let i = 0; i < len; i++) {
    channels[i] = p[4 * i + start]
    channels[i + len] = p[4 * i + 1]
    channels[i + len * 2] = p[4 * i + 2 - start]
  }
  if (order === 'rgb')
    for (let j = 0; j < channels.length; j++)
      channels[j] = (channels[j] - models.encoder.offset) / models.encoder.scale
  return new Tensor('float32', channels, [1, 3, n, n])
}

async function run<T>(session: InferenceSession, input: Tensor, read: (outputs: Outputs) => T) {
  const results = await session
    .run({ [session.inputNames[0]]: input })
    .finally(() => input.dispose())
  try {
    const values: Outputs = {}
    for (const [key, res] of Object.entries(results)) {
      if (res.type !== 'float32') throw new Error('type')
      values[key] = res.data as Float32Array
    }
    return read(values)
  } finally {
    for (const res of Object.values(results)) res.dispose()
  }
}

function normalize(values: Float32Array) {
  if (!values || values.length !== vectorSize) throw new Error('vector')
  const norm = Math.hypot(...values)
  if (!Number.isFinite(norm) || norm < 1e-8) throw new Error('vector')
  return Array.from(values, (v) => v / norm)
}

export async function prepareVision(settings: VisionSettings) {
  env.logLevel = 'error'
  env.wasm.numThreads = localThreads()
  env.wasm.proxy = false
  env.wasm.wasmPaths = new URL('/ort/', location.href).href
  const detector = await openSession(models.detector)
  const encoder = await openSession(models.encoder)
  if (
    encoder.inputNames[0] !== models.encoder.input ||
    JSON.stringify(encoder.outputNames) !== JSON.stringify(models.encoder.names)
  )
    throw Error('model names')
  const frame = surface(detectionSize)
  const crop = surface(cropSize)

  function scaleFor(image: ImageBitmap) {
    return detectionSize / Math.max(image.width, image.height)
  }

  async function detect(image: ImageBitmap, mirror = false) {
    const scale = scaleFor(image)
    const dx = (detectionSize - image.width * scale) / 2
    const dy = (detectionSize - image.height * scale) / 2
    reset(frame)
    frame.setTransform(mirror ? -scale : scale, 0, 0, scale, mirror ? detectionSize - dx : dx, dy)
    frame.drawImage(image, 0, 0)
    const faces = await run(detector, tensor(frame, 'bgr'), (out) =>
      decode(out, settings.threshold, settings.overlap),
    )
    return faces.map(
      (face): Face => ({
        ...face,
        x: (face.x - dx) / scale,
        y: (face.y - dy) / scale,
        w: face.w / scale,
        h: face.h / scale,
        points: face.points.map((v, i) => (v - (i % 2 ? dy : dx)) / scale),
      }),
    )
  }

  function project(image: ImageBitmap, points: readonly number[]) {
    const transform = alignment(points)
    reset(crop)
    crop.setTransform(...transform)
    crop.drawImage(image, 0, 0)
  }

  async function embed() {
    // 3쪽. DFA가 정렬한 얼굴을 KP-RPE가 512개 수로 표현한다.
    return run(encoder, tensor(crop, 'rgb'), (out) => normalize(out[models.encoder.output]))
  }

  function clear() {
    reset(frame)
    reset(crop)
  }

  async function analyze(id: string, file: File): Promise<Photo> {
    const start = performance.now()
    const photo: Photo = {
      id,
      digest: '',
      count: null,
      confidence: null,
      vector: null,
      reason: 'format',
      elapsed: 0,
    }
    let image: ImageBitmap | undefined
    try {
      if (file.size > inputLimits.bytes) {
        photo.reason = 'size'
        return photo
      }
      const bytes = await file.arrayBuffer()
      photo.digest = await sha256(bytes)
      header(bytes)
      image = await createImageBitmap(file, { imageOrientation: 'from-image' })
      if (image.width * image.height > inputLimits.pixels) {
        photo.reason = 'size'
        return photo
      }

      photo.reason = 'inference'
      const faces = await detect(image)
      photo.count = faces.length
      if (faces.length !== 1) {
        photo.reason = faces.length === 0 ? 'none' : 'multiple'
        return photo
      }
      let points = faces[0].points
      if (settings.reflect) {
        const other = await detect(image, true)
        if (other.length !== 1) {
          photo.reason = 'conflict'
          photo.count = other.length
          return photo
        }
        photo.reason = 'align'
        points = refine(points, other[0].points, image.width, scaleFor(image))
      }
      photo.confidence = faces[0].score
      const err =
        Math.hypot(...points.map((v, j) => v - faces[0].points[j])) / Math.max(1, faces[0].w)
      photo.detail = [faces[0].w, faces[0].h, faces[0].score, err]
      photo.reason = 'align'
      project(image, points)
      photo.reason = 'vector'
      // 6쪽. 재검사할 때만 정렬된 얼굴을 112 → 40 → 112로 다시 그린다.
      if (settings.smooth) {
        const copy = surface(40)
        copy.drawImage(crop.canvas, 0, 0, 40, 40)
        reset(crop)
        crop.drawImage(copy.canvas, 0, 0, cropSize, cropSize)
        reset(copy)
      }
      photo.view = settings.smooth ? 'resampled40' : 'aligned112'
      photo.vector = await embed()
      photo.reason = null
    } catch (error) {
      if (error instanceof Error && error.message === 'size') photo.reason = 'size'
    } finally {
      image?.close()
      clear()
      photo.elapsed = performance.now() - start
    }
    return photo
  }
  return { analyze, threads: env.wasm.numThreads }
}
