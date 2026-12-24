import { exact, positive, record, serviceAt, validId, validRegistration, validSite, type Site } from '../common.ts'
import { REPORT_PREFIX } from '../inbox/index.ts'
import { identifier, requestNumber } from '../draft/index.ts'
import { required } from '../forms/index.ts'
import type { Status } from '../moderation/index.ts'

type Registration = {
  site: Site; requestId: string; receiptId: string; code: 'RESOLVED'
  revision: number; registration: string; enabled: boolean
}
export type DeliveryStatus = { site: Site; requestId: string } & (
  | { code: 'AWAITING_CLOSE'; expiresAt: number }
  | { code: 'RECEIVING' | 'NOT_ACCEPTED_FINAL' }
)
export type CancelFinal = {
  site: Site; requestId: string; registration: string; code: 'CANCEL_NOT_PROCESSED_FINAL'
}
export type Lookup = Status | Registration | DeliveryStatus | CancelFinal | { code: 'NOT_FOUND' | 'LOOKUP_FAILED' }

export function validMissing(site: Site, service: unknown, missing: unknown[]) {
  return serviceAt(site, service) && missing.length > 0 && new Set(missing).size === missing.length &&
    fields[service].some(form => missing.every(k => typeof k === 'string' && form.includes(k)))
}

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
      !requestNumber(x.requestId) || r.requestId !== x.requestId) return absent
  const { site, requestId } = x
  const { receiptId, revision, code } = r
  // An owner-bound reservation proves issuance only.
  if (x.kind === 'CANCEL' && code === 'AWAITING_CLOSE') {
    const live = x.currentRegistration
    if (requestId.startsWith(REPORT_PREFIX) || !exact(r, ['site', 'requestId', 'code', 'expiresAt']) ||
        !positive(r.expiresAt) || !validRegistration(x.registration) || !record(live) ||
        live.site !== site || live.owner !== x.account || live.registration !== x.registration ||
        live.cancelRequestId !== requestId || live.pending !== true || !positive(live.generation) ||
        live.generation !== x.generation) return absent
    return { site, requestId, code, expiresAt: r.expiresAt }
  }
  // A sealed number has no receipt. Check its registration in the current owner's ledger.
  if (code === 'CANCEL_NOT_PROCESSED_FINAL') {
    const live = x.currentRegistration
    if (x.kind !== 'CANCEL' || requestId.startsWith(REPORT_PREFIX) ||
        !exact(r, ['site', 'requestId', 'registration', 'code']) || !validRegistration(r.registration) ||
        !record(live) || live.site !== site || live.owner !== x.account || live.registration !== r.registration ||
        !positive(live.generation) || live.generation !== x.generation) return absent
    return { site, requestId, registration: r.registration, code }
  }
  if (x.kind === 'REPORT') {
    if ('currentRegistration' in x || 'registration' in r || 'enabled' in r) return absent
    if (code === 'AWAITING_CLOSE' && exact(r, ['site', 'requestId', 'code', 'expiresAt']) && positive(r.expiresAt))
      return { site, requestId, code, expiresAt: r.expiresAt }
    if ((code === 'RECEIVING' || code === 'NOT_ACCEPTED_FINAL') && exact(r, ['site', 'requestId', 'code']))
      return { site, requestId, code }
  }
  if (!requestNumber(receiptId) || !positive(revision)) return absent
  const base = { site, requestId, receiptId, revision }
  if ('registration' in r || 'enabled' in r || 'currentRegistration' in x) {
    const { registration, enabled } = r
    if (code !== 'RESOLVED' || !validRegistration(registration) || typeof enabled !== 'boolean') return absent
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
    if (!validMissing(site, service, missing)) return absent
    return { ...base, code, service, postId, missing }
  }
  if (code === 'PENDING' || code === 'RESOLVED' || code === 'DECLINED' || code === 'NO_ACTION')
    return { ...base, code }
  return absent
}
