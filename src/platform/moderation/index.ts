import { exact, record, serviceAt, positive, type Site, type Service } from '../common.ts'
import { report, requestNumber } from '../draft/index.ts'
import { required, services } from '../forms/index.ts'

export type Closed = 'RESOLVED' | 'DECLINED' | 'NO_ACTION'
export type Status = { site: Site; requestId: string; receiptId: string; revision: number } & (
  | { code: 'PENDING' | Closed }
  | { code: 'NEED_INFO'; service: Service; postId: string; missing: string[] }
)
const invalid = { code: 'INVALID' } as const
const matches = (value: unknown, keys: string[]): boolean => exact(value, keys)
const baseKeys = ['site', 'requestId', 'receiptId', 'code', 'revision']
const detailKeys = [...baseKeys, 'service', 'postId', 'missing']

function fields(value: unknown, allowed: string[]): string[] | null {
  if (!Array.isArray(value) || !value.length || value.length > allowed.length) return null
  const names = Array.from(value)
  return names.every(name => allowed.includes(name)) && new Set(names).size === names.length ? names : null
}

// The standalone cases supply the server's authorization and original body.
// In the live path Inbox.change derives both inside the site.
export function solve(x: unknown): Status | typeof invalid {
  if (!record(x) || x.authorized !== true || !report(x.original) || !record(x.record)) return invalid
  const { original, record: previous, transition } = x
  const { site, receiptId, requestId, revision, code } = previous
  const service = services[original.formId]
  const { postId } = original
  if (
    (site !== 'SOCIAL' && site !== 'VIDEO') || !serviceAt(site, service) ||
    !requestNumber(receiptId) || requestId !== original.requestId ||
    !positive(revision) || !positive(revision + 1) ||
    ('service' in x && x.service !== service) || ('postId' in x && x.postId !== postId)
  ) return invalid

  const next: Pick<Status, 'site' | 'requestId' | 'receiptId' | 'revision'> = { site, requestId, receiptId, revision: revision + 1 }
  const allowed = required(original.formId, original.category)
  if (code === 'NEED_INFO') {
    // Case 4 uses only the five receipt fields. Check the full stored detail when present.
    if (transition !== 'PENDING' || revision < 2) return invalid
    if (!matches(previous, baseKeys) &&
        (!matches(previous, detailKeys) || previous.service !== service || previous.postId !== postId ||
          !fields(previous.missing, allowed))) return invalid
    return { ...next, code: 'PENDING' }
  }
  if (code !== 'PENDING' || !matches(previous, baseKeys)) return invalid
  if (transition === 'RESOLVED' || transition === 'DECLINED' || transition === 'NO_ACTION')
    return { ...next, code: transition }
  if (transition !== 'NEED_INFO' || x.service !== service || x.postId !== postId) return invalid
  const missing = fields(x.missing, allowed)
  return missing ? { ...next, code: transition, service, postId, missing } : invalid
}
