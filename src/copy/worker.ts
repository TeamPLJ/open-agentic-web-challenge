import { openPDQ, markFile, type Hash } from './pdq.ts'
import type { CopyTask, CopyReply } from './task.ts'
import { openPartial, type PartialEngine, type PhotoFrame } from './partial.ts'
import { compare, settings, type Item } from './compare.ts'
import { similar, unmirror, type Orientation } from './directions.ts'
import { turns } from './turns.ts'

let hash: Hash | undefined
let busy = false
let partial: PartialEngine | undefined
let first: Item | undefined
let reference: PhotoFrame | undefined
let reflected: PhotoFrame | undefined
let oriented: Orientation[] | undefined
let hasCandidates = false

async function identify(task: Extract<CopyTask, { kind: 'mark' }>, hash: Hash) {
  let frame: PhotoFrame | undefined
  let turn: Item['turn']
  try {
    const item = await markFile(
      task.id,
      task.file,
      hash,
      async (rgb, width, height, canvas, mark, digest) => {
        if (!hasCandidates || mark.quality < settings.minimumQuality) return
        if (first) {
          const candidate = { id: task.id, digest, mark, reason: null }
          if (compare(first, candidate).kind !== 'apart') return
          if (oriented) turn = similar(oriented, mark)
          if (turn) return
        } else {
          try {
            oriented = turns(canvas, hash, (p, w, h) => {
              try {
                reflected = partial?.features(p, w, h)
              } catch {
                reflected = undefined
              }
            })
          } catch {
            oriented = undefined
          }
        }
        try {
          frame = partial?.features(rgb, width, height)
        } catch {
          frame = undefined
        }
      },
    )
    if (!first) {
      first = item
      reference = frame
      frame = undefined
    } else if (turn && !item.reason) {
      item.turn = turn
    } else if (compare(first, item).kind === 'apart') {
      if (partial && reference && frame) {
        try {
          const direct = partial.match(reference, frame)
          if (direct) item.part = direct
          else {
            const fallback = reflected && partial.match(reflected, frame)
            if (fallback) item.part = unmirror(fallback)
            else if (!oriented || !reflected) item.part = 'failed'
          }
        } catch {
          item.part = 'failed'
        }
      } else item.part = 'failed'
    }
    return item
  } finally {
    frame?.close()
  }
}
const reply = (data: CopyReply) => self.postMessage(data)
self.onmessage = async ({ data }: MessageEvent<CopyTask>) => {
  if (busy) return reply({ kind: 'error' })
  busy = true
  try {
    if (data.kind === 'open' && !hash) {
      hash = await openPDQ()
      hasCandidates = data.compare
      if (hasCandidates) {
        try {
          partial = await openPartial(hash)
        } catch {
          partial = undefined
        }
      }
      reply({ kind: 'ready' })
    } else if (hash && data.kind === 'mark') {
      const value = await identify(data, hash)
      reply({ kind: 'mark', value })
    } else reply({ kind: 'error' })
  } catch {
    reply({ kind: 'error' })
  } finally {
    busy = false
  }
}
