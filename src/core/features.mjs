function unit(v) {
  if (v?.length !== 512 || !v.every(Number.isFinite)) return null
  const n = Math.hypot(...v)
  if (!(n > 1e-8) || !Number.isFinite(n)) return null
  return Array.from(v, (x) => x / n)
}
const dot = (v, w) => v.reduce((s, x, j) => s + x * w[j], 0)
export function pairFeatures(refs, candidate) {
  if (!Array.isArray(refs) || refs.length !== 3) return null
  const photos = [...refs, candidate]
  if (
    photos.some(
      (x) =>
        !x ||
        x.reason !== null ||
        x.count !== 1 ||
        x.detail?.length !== 4 ||
        !x.detail.every(Number.isFinite),
    )
  )
    return null
  const vectors = photos.map((x) => unit(x.vector))
  if (vectors.includes(null)) return null
  const [a, b, c, q] = vectors
  const mean = unit(a.map((x, j) => x + b[j] + c[j]))
  if (!mean) return null
  const [w, h, confidence, error] = candidate.detail
  return [
    dot(mean, q),
    dot(a, q),
    dot(b, q),
    dot(c, q),
    dot(a, b),
    dot(a, c),
    dot(b, c),
    w,
    h,
    confidence,
    error,
    Math.min(...refs.map((x) => x.detail[0])),
    Math.min(...refs.map((x) => x.detail[2])),
  ]
}

// 기준이 1~2장이면 세 방향 판정식 대신 평균 방향과의 유사도만 반환한다.
export function similarity(refs, query) {
  if (
    ![1, 2].includes(refs.length) ||
    [...refs, query].some((p) => p.reason !== null || p.count !== 1)
  )
    return null
  if (new Set([...refs, query].map((p) => p.digest)).size !== refs.length + 1) return null
  const vectors = refs.map((p) => unit(p.vector)),
    q = unit(query.vector)
  if (!q || vectors.includes(null)) return null
  const mean = unit(vectors[0].map((x, i) => x + (vectors[1]?.[i] ?? 0)))
  return mean ? dot(mean, q) : null
}
