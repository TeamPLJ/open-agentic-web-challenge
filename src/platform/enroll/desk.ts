import { isExactText, isPlainRecord, type Eligible } from '../../desk/eligibility/check-eligibility.ts'
import type { Grant } from '../../desk/grants/issue-grant.ts'
import type { Site } from '../common.ts'
import { prepareEnrollment, type EnrollmentResult } from './index.ts'

// Trusted browser supplies current D02, D05 and a same-case K02 reference.
// No previous report, copy submission or notification consent is required.
export function enrollmentFromDesk(
  eligible: Eligible, grant: Grant, site: Site, material: unknown, issue: () => unknown,
): EnrollmentResult {
  try {
    if (!isPlainRecord(eligible) || !isPlainRecord(grant)) return { state: 'STOP' }
    const { caseId, subject, region, type, types } = eligible
    const { sites, purposes, requestIds } = grant
    if (!isExactText(caseId) || caseId !== grant.caseId || subject !== 'SELF_ADULT' || region !== 'US' ||
        grant.active !== true || !isExactText(grant.grant) ||
        !Array.isArray(sites) || !Array.from(sites).every(isExactText) || !sites.includes(site) ||
        !Array.isArray(purposes) || !Array.from(purposes).every(isExactText) ||
        !purposes.includes('PROTECT') || purposes.includes('STATUS') ||
        !Array.isArray(requestIds) || requestIds.length !== 0) return { state: 'STOP' }

    // A HOLD may also say released=true. The transfer can omit released on success.
    if (!isPlainRecord(material) || 'state' in material || !Object.hasOwn(material, 'purpose') ||
        !Object.hasOwn(material, 'ref') || ('released' in material && material.released !== true))
      return { state: 'STOP' }
    return prepareEnrollment({ site, purpose: material.purpose, ref: material.ref, consented: true, type, types }, issue)
  } catch {
    return { state: 'STOP' }
  }
}
