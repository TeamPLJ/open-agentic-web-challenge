import { positive, record, serviceAt, validId, validSite, type Site } from '../common.ts'
import { identifier, requestNumber } from '../draft/index.ts'
import { required } from '../forms/index.ts'
import type { Status } from '../moderation/index.ts'

type Registration = {
  site: Site; requestId: string; receiptId: string; code: 'RESOLVED'
  revision: number; registration: string; enabled: boolean
}
export type Lookup = Status | Registration | { code: 'NOT_FOUND' | 'LOOKUP_FAILED' }

const fields = {
  VIDEO: [required('Y1', 'SYNTHETIC')],
  PROFILE: [required('F1', 'NCII'), required('F2', 'IMPERSONATION')],
  PHOTO: [required('I1', 'NCII'), required('I2', 'IMPERSONATION')],
}

// The entire input is assembled on the site. Only the original request number comes from the caller.
export function solve(x: unknown): Lookup {
  const absent = { code: 'NOT_FOUND' } as const
  const failed = { code: 'LOOKUP_FAILED' } as const
  if (!record(x) || x.available !== true) return failed
  const r = x.record
  if (!record(r) || !identifier(x.account) || x.owner !== x.account ||
      ('owner' in r && r.owner !== x.account) || !validSite(x.site) || x.site !== r.site ||
      !requestNumber(x.requestId) || r.requestId !== x.requestId ||
      !requestNumber(r.receiptId) || !positive(r.revision)) return absent
  const { site, requestId } = x
  const { receiptId, revision, code } = r
  const base = { site, requestId, receiptId, revision }
  if ('registration' in r || 'enabled' in r || 'currentRegistration' in x) {
    const { registration, enabled } = r
    if (code !== 'RESOLVED' || !requestNumber(registration) || typeof enabled !== 'boolean') return absent
    const live = x.currentRegistration
    // A cancellation receipt cannot be reactivated. An active receipt alone cannot prove current coverage.
    if (live == null) return enabled ? failed : { ...base, code, registration, enabled }
    if (!record(live) || live.owner !== x.account || live.site !== site ||
        live.registration !== registration || typeof live.enabled !== 'boolean') return absent
    return { ...base, code, registration, enabled: enabled && live.enabled }
  }
  if (code === 'NEED_INFO') {
    const { service, postId } = r
    if (!serviceAt(site, service) || !validId(postId) || revision < 2 ||
        !Array.isArray(r.missing) || !r.missing.length) return absent
    const missing = Array.from(r.missing)
    if (new Set(missing).size !== missing.length ||
        !fields[service].some(form => missing.every(k => form.includes(k)))) return absent
    return { ...base, code, service, postId, missing }
  }
  if (code === 'PENDING' || code === 'RESOLVED' || code === 'DECLINED' || code === 'NO_ACTION')
    return { ...base, code }
  return absent
}
