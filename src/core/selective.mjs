import { route } from './rule.mjs'
import { pairFeatures } from './features.mjs'

function usable(p) {
  if (
    !p ||
    typeof p.id !== 'string' ||
    !p.id.trim() ||
    typeof p.digest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(p.digest)
  )
    return false
  if (
    !Array.isArray(p.detail) ||
    p.detail.length !== 4 ||
    !Array.from(p.detail).every(Number.isFinite)
  )
    return false
  const [width, height, confidence, error] = p.detail
  return width > 0 && height > 0 && confidence >= 0 && confidence <= 1 && error >= 0
}
function extract(refs, query) {
  if (!Array.isArray(refs) || refs.length !== 3 || ![...refs, query].every(usable)) return null
  const photos = [...refs, query]
  if (
    new Set(photos.map((x) => x.id)).size !== 4 ||
    new Set(photos.map((x) => x.digest)).size !== 4
  )
    return null
  try {
    return pairFeatures(refs, query)
  } catch {
    return null
  }
}
export function firstPass(refs, query, band) {
  const x = extract(refs, query)
  return { x, needs: route(x, band) === 'check' }
}
