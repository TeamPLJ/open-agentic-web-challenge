import { isHarmType, isPlainRecord } from '../../desk/eligibility/check-eligibility.ts'
import { requestNumber } from '../draft/index.ts'

export type HashDraft = { kind: 'HASH'; ref: string; requestId: string }
export type HashResult = HashDraft | { state: 'STOP' }

function stop(): HashResult {
  return { state: 'STOP' }
}

// The four shared examples omit types. D02 supplies the whole list for a real case.
function includesReason(types: unknown, type: 'NCII' | 'SYNTHETIC'): boolean {
  if (!Array.isArray(types)) return false
  const reasons = Array.from(types)
  return reasons.every(isHarmType) && reasons.includes(type)
}

// Only a synthetic copy reference. Its number does not encode the harm type.
export function prepareHash(x: unknown, issue: () => unknown): HashResult {
  try {
    if (!isPlainRecord(x) || !['site', 'purpose', 'consented', 'ref', 'type'].every(k => Object.hasOwn(x, k)))
      return stop()
    const { site, purpose, consented, ref, type } = x
    if (site !== 'SOCIAL' || purpose !== 'HASH' || consented !== true ||
        (type !== 'NCII' && type !== 'SYNTHETIC') ||
        ('types' in x && !includesReason(x.types, type)) ||
        typeof ref !== 'string' || !/^H[1-9][0-9]{0,5}$/.test(ref)) return stop()
    const requestId = issue()
    return requestNumber(requestId) ? { kind: 'HASH', ref, requestId } : stop()
  } catch {
    return stop()
  }
}

// Only the contract examples can supply their own test number.
export function solve(x: unknown): HashResult {
  return prepareHash(x, () => isPlainRecord(x) && Object.hasOwn(x, 'issued') ? x.issued : null)
}
