import { isExactText, isPlainRecord } from '../../desk/eligibility/check-eligibility.ts'
import type { Grant } from '../../desk/grants/issue-grant.ts'
import { positive, type Site } from '../common.ts'
import { requestNumber } from '../draft/index.ts'
import type { Lookup } from '../status/index.ts'
import { field, solve, type NoticeResult } from './index.ts'

export type NoticeScope = {
  caseId: string; site: Site; grant: string
  requestId: string; receiptId: string; registration: string
}

// The tab supplies the scope of consent, the current D05 grant and a fresh P10
// result for this account. Only the last argument comes from the notification.
// Pending or unknown cancellation must not be converted to false by the caller.
export function noticeFromDesk(
  scope: NoticeScope, grant: Grant, current: Lookup, cancelling: boolean, incoming: unknown,
): NoticeResult {
  const stop = { state: 'STOP' } as const
  try {
    if (cancelling !== false || !isPlainRecord(scope) || !isPlainRecord(grant) ||
        !isPlainRecord(current) || !isPlainRecord(incoming)) return stop
    const { caseId, site, requestId, receiptId, registration } = scope
    const { sites, purposes, requestIds } = grant
    if (!isExactText(caseId) || grant.caseId !== caseId || grant.active !== true ||
        !isExactText(scope.grant) || grant.grant !== scope.grant ||
        !Array.isArray(sites) || !Array.from(sites).every(isExactText) || !sites.includes(site) ||
        !Array.isArray(purposes) || !Array.from(purposes).every(isExactText) || !purposes.includes('NOTICE') ||
        purposes.includes('STATUS') || !Array.isArray(requestIds) || requestIds.length !== 0) return stop
    if (!requestNumber(requestId) || !requestNumber(receiptId) ||
        current.code !== 'RESOLVED' || !('registration' in current) ||
        current.site !== site || current.requestId !== requestId || current.registration !== registration ||
        current.receiptId !== receiptId || !positive(current.revision) || current.enabled !== true) return stop

    return solve({ site, registration, purpose: 'NOTICE', enabled: true, consented: true, cancelling,
      noticeFor: field(incoming, 'noticeFor'), notice: field(incoming, 'notice') })
  } catch {
    return stop
  }
}
