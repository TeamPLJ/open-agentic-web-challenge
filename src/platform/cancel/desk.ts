import { isPlainRecord } from '../../desk/eligibility/check-eligibility.ts'
import { identifier, requestNumber } from '../draft/index.ts'
import type { Site } from '../common.ts'
import type { Lookup } from '../status/index.ts'
import { confirmCancellation, matchesReceipt, prepareCancellation, stop } from './index.ts'
import type { Cancellation, Confirmed, Stop } from './index.ts'

// Read case, account, site and session from the live tab immediately before each call.
// Use the saved registration, request and receipt IDs, never IDs copied from the incoming reply.
export type Scope = {
  caseId: string; account: string; session: string; site: Site
  registration: string; requestId: string; receiptId: string
}

// P14 alone issues the live authority. D05 and notifications never enter this path.
export type CancellationAuthority = {
  scope: Scope; purpose: 'CANCEL'; active: true; grant: string
}

function hasData(value: unknown, keys: string[]): boolean {
  return isPlainRecord(value) && keys.every(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    return descriptor !== undefined && Object.hasOwn(descriptor, 'value')
  })
}

const scopeKeys = ['caseId', 'account', 'session', 'site', 'registration', 'requestId', 'receiptId']

function sameScope(a: Scope, b: Scope): boolean {
  return hasData(a, scopeKeys) && hasData(b, scopeKeys) &&
    identifier(a.caseId) && identifier(a.account) && identifier(a.session) &&
    a.caseId === b.caseId && a.account === b.account && a.session === b.session &&
    a.site === b.site && a.registration === b.registration &&
    a.requestId === b.requestId && a.receiptId === b.receiptId
}

const livePrefix = 'CANCEL_'
const unused = new WeakSet<CancellationAuthority>()

function activeRegistration(scope: Scope, current: Lookup) {
  return matchesReceipt(current, scope.site, scope.registration, scope.requestId, true) &&
    'receiptId' in current && current.receiptId === scope.receiptId
}

// The tab keeps the original object for D12/R09. Only that object can issue a QC number, once.
export function issueCancellationAuthority(
  scope: Scope, current: Lookup, consented: boolean, pending: boolean,
): CancellationAuthority | undefined {
  try {
    if (consented !== true || pending !== false || !hasData(scope, scopeKeys) ||
        Reflect.ownKeys(scope).length !== scopeKeys.length) return
    const saved = Object.freeze({ ...scope })
    if (!sameScope(scope, saved) || !activeRegistration(saved, current)) return
    const grant = livePrefix + crypto.randomUUID()
    if (grant === saved.requestId || grant === saved.receiptId) return
    const authority: CancellationAuthority = Object.freeze({ scope: saved, purpose: 'CANCEL', active: true, grant })
    unused.add(authority)
    return authority
  } catch { return }
}

export function cancellationFromDesk(
  scope: Scope, current: Lookup, authority: CancellationAuthority | null,
  consented: boolean, pending: boolean, issue: () => unknown,
): Cancellation | Stop {
  try {
    // Standalone callers supply their own identifiers. A copy of a live grant cannot be used here.
    if (authority && hasData(authority, ['grant']) && typeof authority.grant === 'string' &&
        authority.grant.startsWith(livePrefix) && !unused.delete(authority)) return stop()
    if (!authority || !hasData(authority, ['active', 'purpose', 'grant', 'scope']) ||
        authority.active !== true || authority.purpose !== 'CANCEL' ||
        !identifier(authority.grant) || !sameScope(scope, authority.scope) ||
        !activeRegistration(scope, current)) return stop()
    const reserved = [scope.requestId, scope.receiptId, authority.grant]
    const result = prepareCancellation({ site: scope.site, purpose: 'CANCEL', registration: scope.registration,
      enabled: true, consented, pending }, issue)
    return 'requestId' in result && reserved.includes(result.requestId) ? stop() : result
  } catch {
    return stop()
  }
}

// The send record is retained by the tab before sending. It is not supplied by the response.
export type Attempt = {
  caseId: string; account: string; site: Site; purpose: string; target: string; requestId: string
}

export function confirmationFromDesk(scope: Scope, attempt: Attempt, response: unknown): Confirmed | Stop {
  try {
    if (!hasData(scope, scopeKeys) || !hasData(attempt, ['caseId', 'account', 'site', 'purpose', 'target', 'requestId']) ||
        !identifier(scope.account) || !identifier(scope.caseId) || !identifier(scope.session) ||
        !requestNumber(scope.requestId) || !requestNumber(scope.receiptId) ||
        attempt.caseId !== scope.caseId || attempt.account !== scope.account ||
        attempt.site !== scope.site || attempt.purpose !== 'CANCEL' || attempt.target !== scope.registration ||
        attempt.requestId === scope.requestId || attempt.requestId === scope.registration ||
        attempt.requestId === scope.receiptId) return stop()
    return confirmCancellation(scope.site, scope.registration, attempt.requestId, response)
  } catch {
    return stop()
  }
}
