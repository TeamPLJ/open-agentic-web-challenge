import { isExactText, isPlainRecord, type Eligible } from '../../desk/eligibility/check-eligibility.ts'
import type { Grant } from '../../desk/grants/issue-grant.ts'
import type { Site } from '../common.ts'
import { prepareHash, type HashResult } from './index.ts'

/**
 * Call only for a separate copy-submission request in the current tab.
 * The caller supplies current D02/D05 outputs and the same case's K01 result,
 * never a model suggestion or a restored reference. D12 checks approval separately.
 */
export function hashFromDesk(
  eligible: Eligible, grant: Grant, site: Site, copy: unknown, issue: () => unknown,
): HashResult {
  try {
    if (!isPlainRecord(eligible) || !isPlainRecord(grant)) return { state: 'STOP' }
    const { caseId, subject, region, type, types } = eligible
    const { sites, purposes, requestIds } = grant
    // As in D12, a grant scoped to checking existing requests cannot authorize a new submission.
    if (!isExactText(caseId) || caseId !== grant.caseId || subject !== 'SELF_ADULT' || region !== 'US' ||
        grant.active !== true || !isExactText(grant.grant) ||
        !Array.isArray(sites) || !Array.from(sites).every(isExactText) || !sites.includes(site) ||
        !Array.isArray(purposes) || !Array.from(purposes).every(isExactText) || !purposes.includes('HASH') ||
        purposes.includes('STATUS') || !Array.isArray(requestIds) || requestIds.length !== 0 ||
        !isPlainRecord(copy) || !Object.hasOwn(copy, 'purpose') || !Object.hasOwn(copy, 'ref') ||
        'state' in copy || ('released' in copy && copy.released !== true)) return { state: 'STOP' }
    return prepareHash({ site, purpose: copy.purpose, ref: copy.ref, consented: true, type, types }, issue)
  } catch {
    return { state: 'STOP' }
  }
}
