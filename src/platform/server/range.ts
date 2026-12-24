/** One satisfiable inclusive byte interval, or undefined for HTTP 416. */
export function byteRange(range: string, size: number) {
  const pair = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!pair || (!pair[1] && !pair[2])) return
  const left = Number(pair[1]), right = Number(pair[2])
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) return
  const start = pair[1] ? left : Math.max(0, size - right)
  const end = pair[1] && pair[2] ? Math.min(size - 1, right) : size - 1
  if (start <= end) return { start, end }
}
