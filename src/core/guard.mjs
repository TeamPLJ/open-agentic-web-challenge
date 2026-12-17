import { route, pose, validRow } from './rule.mjs'
import { policy, screen, corrected } from './rescue.mjs'
import { firstPass } from './selective.mjs'
export const views = Object.freeze({ first: 'aligned112', second: 'resampled40' })
export function widen(b) {
  if (
    !b ||
    !Number.isFinite(b.low) ||
    !Number.isFinite(b.high) ||
    !(b.low > 0 && b.low < b.high && b.high <= 1)
  )
    return null
  return { low: Math.min(0.15, b.low), high: Math.max(0.3, b.high) }
}
const wait = (second) => ({ status: 'hold', second })
export function safer(x, band, f) {
  const b = widen(band)
  if (!validRow(x) || !b) return wait(false)
  if (route(x, b) !== 'check') return screen(x, b, null)
  if (typeof f !== 'function') return wait(false)
  let y
  const reply = screen(x, b, () => {
    y = f()
    return y
  })
  if (reply.status === 'hold') return reply
  if (!y || x.slice(0, 7).every((v, i) => v === y[i])) return wait(true)
  const score = (1 - policy.share) * pose(x) + policy.share * pose(y)
  const limit = Math.min(corrected(x, y, policy.share), score + policy.cap)
  if (reply.status === 'keep' && limit < policy.high) return wait(true)
  return reply
}
function rows(refs, q) {
  if (
    !Array.isArray(refs) ||
    refs.length !== 3 ||
    refs[0]?.role !== 'front' ||
    !['left', 'right'].includes(refs[1]?.role) ||
    !['left', 'right'].includes(refs[2]?.role) ||
    refs[2].role === refs[1].role ||
    q?.role !== 'candidate'
  )
    return null
  if (![...refs, q].every((p) => p?.view === views.first)) return null
  return firstPass(refs, q, null).x
}
export function guarded(refs, q, b, fetch) {
  const x = rows(refs, q)
  if (!x || typeof fetch !== 'function') return safer(x, b, null)
  return safer(x, b, () => {
    const src = [...refs, q]
    const alt = src.map((p) => fetch(p))
    for (const [i, v] of alt.entries()) {
      const p = src[i]
      if (
        !v ||
        v.view !== views.second ||
        v.role !== p.role ||
        v.id !== p.id ||
        v.digest !== p.digest
      )
        return null
      if (
        !Array.isArray(v.detail) ||
        v.detail.length !== 4 ||
        p.detail.some((a, k) => v.detail[k] !== a)
      )
        return null
      if (!v.vector || p.vector.every((a, k) => v.vector[k] === a)) return null
    }
    return firstPass(alt.slice(0, 3), alt[3], null).x
  })
}
export function plan(groups, pool, b) {
  const want = new Set()
  const band = widen(b)
  for (const refs of groups)
    for (const p of pool) {
      if (route(rows(refs, p), band) === 'check') for (const q of [...refs, p]) want.add(q.id)
    }
  return want
}
