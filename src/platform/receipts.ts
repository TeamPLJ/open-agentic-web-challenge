import { record, validSite, type Site } from './common.ts'
import { requestNumber } from './draft/index.ts'

export type Receipt = { site: Site; requestId: string; receiptId: string; code: 'PENDING'; revision: 1 }
// Every code a site refuses a write with, each time with `stored: 0`. See inbox/README.md.
export const REFUSED_CODES = ['IN_PROGRESS', 'CONFLICT', 'INVALID', 'NOT_FOUND'] as const
export type Refused = (typeof REFUSED_CODES)[number]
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
