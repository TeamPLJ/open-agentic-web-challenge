import type { Rotation } from './directions.ts'
import type { Evidence } from './partial.ts'

import settings from './policy.json' with { type: 'json' }
export { settings }
export type Mark = { key: string; quality: number }
export type Item = {
  id: string
  digest: string
  mark: Mark | null
  reason: 'format' | 'size' | 'pdq' | null
  turn?: { direction: Rotation; bits: number }
  part?: Evidence | 'failed'
}

export function standard(bytes: Uint8Array) {
  if (bytes.length * 8 !== settings.bits) throw Error('PDQ length')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  let text = ''
  for (let k = bytes.length - 2; k >= 0; k -= 2)
    text += view.getUint16(k, false).toString(16).padStart(4, '0')
  return text
}
export function difference(a: string, b: string) {
  if (a.length * 4 !== settings.bits || b.length !== a.length) throw Error('PDQ length')
  let d = 0
  for (let start = 0; start < a.length; start += 16)
    d += distanceHash(a.slice(start, start + 16), b.slice(start, start + 16))
  return d
}

export function compare(a: Item, b: Item) {
  if (a.reason || b.reason || !a.mark || !b.mark || !a.digest || !b.digest)
    return { kind: 'error', bits: null } as const
  const bits = difference(a.mark.key, b.mark.key)
  if (a.digest === b.digest) return { kind: 'identical', bits } as const
  const quality = Math.min(a.mark.quality, b.mark.quality)
  if (quality < settings.minimumQuality) return { kind: 'uncertain', bits } as const
  if (bits <= settings.maximumDifference) return { kind: 'possible', bits } as const
  if (b.turn) {
    const adjusted = b.turn.bits
    if (!Number.isInteger(adjusted) || adjusted < 0 || adjusted > settings.maximumDifference)
      throw Error('Rotation evidence')
    return { kind: 'possible', bits: adjusted } as const
  }
  if (b.part === 'failed') return { kind: 'incomplete', bits } as const
  return { kind: b.part ? 'partial' : 'apart', bits } as const
}

function distanceHash(a: string, b: string) {
  if (![a, b].every((h) => /^[0-9a-f]{16}$/.test(h))) throw new Error('dhash')
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    let n = Number.parseInt(a[i], 16) ^ Number.parseInt(b[i], 16)
    while (n) {
      diff++
      n &= n - 1
    }
  }
  return diff
}
