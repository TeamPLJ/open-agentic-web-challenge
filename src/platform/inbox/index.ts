import { record, validId, validSite, serviceAt, same, type Site, type Versioned } from '../common.ts'
import { report, identifier, requestNumber, type Report } from '../draft/index.ts'
import { services } from '../forms/index.ts'
import { baseReceipt, refused, type WriteResult } from '../receipts.ts'

// Reserve the whole prefix, including malformed or never-issued numbers.
export const REPORT_PREFIX = 'RQ_'

export function sameReport(a: Report, b: Report) {
  return (
    a.postId === b.postId && a.formId === b.formId && a.category === b.category && a.requestId === b.requestId
  )
}
// Validate before reserving a target and again before issuing its receipt.
export function checkReport(x: unknown, issuedTarget?: Versioned): WriteResult | { site: Site; requestId: string } {
  if (
    !record(x) ||
    x.verified !== true ||
    !validSite(x.site) ||
    !identifier(x.account) ||
    !report(x.body) ||
    !Array.isArray(x.pendingTargets) ||
    !Object.hasOwn(x, 'previous')
  )
    return refused()
  const { site, body, previous, account } = x
  const service = services[body.formId]
  if (!serviceAt(site, service)) return refused()
  if (previous !== null) {
    if (!record(previous) || previous.owner !== account || previous.site !== site) return refused('NOT_FOUND')
    if (!report(previous.body) || !sameReport(previous.body, body)) return refused('CONFLICT')
    if (previous.code === 'IN_PROGRESS') return refused('IN_PROGRESS')
    const receipt = baseReceipt(previous.reply)
    if (
      !receipt ||
      receipt.site !== site ||
      receipt.requestId !== body.requestId
    )
      return refused('CONFLICT')
    return { reply: receipt, stored: 0 } as const
  }
  const { postId, requestId } = body
  if (requestId.startsWith(REPORT_PREFIX) && (!issuedTarget || !same(issuedTarget, { service, postId }))) return refused()
  if (!Array.isArray(x.rows)) return refused('NOT_FOUND')
  const hits = x.rows.filter((row) => record(row) && row.service === service && row.postId === postId)
  if (hits.length !== 1 || (issuedTarget && hits[0].version !== issuedTarget.version)) return refused('NOT_FOUND')
  if (
    Array.from(x.pendingTargets).some(
      (p) =>
        !record(p) ||
        !validSite(p.site) ||
        !identifier(p.account) ||
        !serviceAt(p.site, p.service) ||
        !validId(p.postId),
    )
  )
    return refused()
  if (x.pendingTargets.some((p) => p.site === site && p.account === account && same(p, { service, postId })))
    return refused('IN_PROGRESS')
  return { site, requestId }
}

export function accept(x: unknown, issueReceipt: () => unknown, issuedTarget?: Versioned): WriteResult {
  const checked = checkReport(x, issuedTarget)
  if ('stored' in checked) return checked
  const { site, requestId } = checked
  let receiptId
  try {
    receiptId = issueReceipt()
  } catch {
    return refused()
  }
  if (!requestNumber(receiptId)) return refused()
  return { reply: { site, requestId, receiptId, code: 'PENDING', revision: 1 }, stored: 1 }
}
export function solve(x: unknown) {
  return accept(x, () => (record(x) ? x.receipt : null))
}
