const cos = (x) => Number.isFinite(x) && Math.abs(x) <= 1.000001
export function validRow(x) {
  if (
    !Array.isArray(x) ||
    x.length !== 13 ||
    !x.every(Number.isFinite) ||
    !x.slice(0, 7).every(cos)
  )
    return false
  if (
    !(
      x[7] > 0 &&
      x[8] > 0 &&
      x[11] > 0 &&
      x[9] >= 0 &&
      x[9] <= 1 &&
      x[10] >= 0 &&
      x[12] >= 0 &&
      x[12] <= 1
    )
  )
    return false
  const den = 3 + 2 * (x[4] + x[5] + x[6])
  return den > 1e-8 && Math.abs((x[1] + x[2] + x[3]) / Math.sqrt(den) - x[0]) <= 1e-6
}
export function pose(x) {
  return (x[1] + Math.max(x[2], x[3])) / 2
}
const bandValid = (b) =>
  b &&
  Number.isFinite(b.low) &&
  Number.isFinite(b.high) &&
  b.low > 0 &&
  b.low < b.high &&
  b.high <= 1
export function route(primary, band) {
  if (!validRow(primary) || !bandValid(band)) return 'hold'
  if (primary[0] < band.low) return 'out'
  if (primary[0] > band.high) return 'keep'
  return 'check'
}
