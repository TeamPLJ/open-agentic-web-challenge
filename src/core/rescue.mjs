import { route, validRow, pose } from './rule.mjs'
export const policy = Object.freeze({
  gain: 0.8,
  cap: 0.06,
  ratio: 0.02,
  low: 0.25,
  high: 0.27,
  share: 0.25,
})
export function corrected(x, y, share) {
  const gap = Math.min(1, Math.max(0, Math.log2(x[11] / x[7]) / 3))
  const adjust = Math.min(policy.cap, policy.gain * Math.max(0, 0.9 - x[9]))
  return (1 - share) * pose(x) + share * pose(y) + adjust + policy.ratio * gap
}
export function screen(x, band, fetch) {
  const first = route(x, band)
  if (first === 'hold') return { status: 'hold', second: false }
  if (first !== 'check') return { status: first, second: false }
  const second = true
  let y
  try {
    y = fetch()
  } catch {
    return { status: 'hold', second }
  }
  if (!validRow(y) || y.slice(7).some((v, i) => v !== x[i + 7])) return { status: 'hold', second }
  const value = corrected(x, y, policy.share)
  const { high, low } = policy
  if (!Number.isFinite(value)) return { status: 'hold', second }
  return { status: value >= high ? 'keep' : value < low ? 'out' : 'hold', second }
}
