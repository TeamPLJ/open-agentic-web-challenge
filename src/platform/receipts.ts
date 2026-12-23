import { record, validSite, type Site } from './common.ts'
import { requestNumber } from './draft/index.ts'

export type Receipt = { site: Site; requestId: string; receiptId: string; code: 'PENDING'; revision: 1 }
export type Refused = 'INVALID' | 'NOT_FOUND' | 'CONFLICT' | 'IN_PROGRESS'
export type WriteResult = { reply: Receipt; stored: 0 | 1 } | { code: Refused; stored: 0 }
export function refused(code: Refused = 'INVALID'): { code: Refused; stored: 0 } {
  return { code, stored: 0 }
}
// Only the initial acknowledgement can be replayed. Do not echo internal record fields.
export function baseReceipt(x: unknown): Receipt | null {
  if (!record(x) || !validSite(x.site) || !requestNumber(x.requestId) ||
      !requestNumber(x.receiptId) || x.code !== 'PENDING' || x.revision !== 1) return null
  return { site: x.site, requestId: x.requestId, receiptId: x.receiptId, code: x.code, revision: x.revision }
}
