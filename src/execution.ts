export function threadBudget(isolated: boolean, shared: boolean, cores: number) {
  if (!isolated || !shared || !Number.isSafeInteger(cores)) return 1
  if (cores >= 8) return 4
  return cores >= 4 ? 2 : 1
}
export function localThreads() {
  return threadBudget(
    globalThis.crossOriginIsolated,
    typeof SharedArrayBuffer === 'function',
    navigator.hardwareConcurrency,
  )
}
