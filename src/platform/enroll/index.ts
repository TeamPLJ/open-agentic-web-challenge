import { isHarmType, isPlainRecord } from '../../desk/eligibility/check-eligibility.ts'
import { validSite } from '../common.ts'
import { requestNumber } from '../draft/index.ts'

export type EnrollmentDraft = { kind: 'PROTECT'; ref: string; requestId: string }
export type EnrollmentResult = EnrollmentDraft | { state: 'STOP' }

export function canProtect(site: unknown, type: unknown): boolean {
  return validSite(site) && (type === 'SYNTHETIC' || (site === 'SOCIAL' && type === 'IMPERSONATION'))
}

function stop(): EnrollmentResult {
  return { state: 'STOP' }
}

// Shared examples supply only type. A D02 result also carries the current list.
function selected(types: unknown, type: unknown): boolean {
  if (!Array.isArray(types) || !isHarmType(type)) return false
  const list = Array.from(types)
  return list.every(isHarmType) && list.includes(type)
}

export function prepareEnrollment(input: unknown, issue: () => unknown): EnrollmentResult {
  try {
    if (!isPlainRecord(input) ||
        !['site', 'purpose', 'consented', 'type', 'ref'].every(k => Object.hasOwn(input, k))) return stop()
    const { site, type, consented, purpose, ref } = input
    if (purpose !== 'PROTECT' || consented !== true || !canProtect(site, type) ||
        ('types' in input && !selected(input.types, type)) ||
        typeof ref !== 'string' || !/^T[1-9][0-9]{0,5}$/.test(ref)) return stop()
    const requestId = issue()
    return requestNumber(requestId) ? { kind: 'PROTECT', ref, requestId } : stop()
  } catch {
    return stop()
  }
}

// Only the contract fixtures supply their own test request number.
export function solve(input: unknown): EnrollmentResult {
  return prepareEnrollment(input, () => isPlainRecord(input) && Object.hasOwn(input, 'issued') ? input.issued : null)
}
