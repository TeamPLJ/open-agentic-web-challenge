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
  if (!eligible || !grant || !isExactText(eligible.caseId) || eligible.caseId !== grant.caseId ||
      eligible.subject !== 'SELF_ADULT' || eligible.region !== 'US' ||
      grant.active !== true || !isExactText(grant.grant) ||
      !Array.isArray(grant.sites) || !grant.sites.includes(site) ||
      !Array.isArray(grant.purposes) || !grant.purposes.includes('HASH') ||
      !isPlainRecord(copy) || !Object.hasOwn(copy, 'purpose') || !Object.hasOwn(copy, 'ref') ||
      'state' in copy || ('released' in copy && copy.released !== true)) return { state: 'STOP' }
  return prepareHash({
    site, purpose: copy.purpose, ref: copy.ref, consented: true, type: eligible.type, types: eligible.types,
  }, issue)
}
