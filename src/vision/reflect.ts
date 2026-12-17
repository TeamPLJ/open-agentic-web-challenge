const partner = [1, 0, 2, 4, 3]

export function refine(a: readonly number[], b: readonly number[], width: number, scale: number) {
  if ([a, b].some((points) => points.length !== 10 || !points.every(Number.isFinite)))
    throw new Error('positions')
  if (!Number.isFinite(width) || !Number.isFinite(scale) || width <= 0 || scale <= 0)
    throw new Error('size')
  const last = width - 1 / scale
  if (!Number.isFinite(last) || last <= 0) throw new Error('positions')
  return a.map((point, index) => {
    const other = 2 * partner[Math.floor(index / 2)]
    return (point + (index % 2 ? b[other + 1] : last - b[other])) / 2
  })
}
