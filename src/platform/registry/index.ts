import { isPlainRecord } from '../../desk/eligibility/check-eligibility.ts'
import { validRegistration, validSite, type Site } from '../common.ts'
import { identifier, requestNumber } from '../draft/index.ts'
import { canProtect } from '../enroll/index.ts'
import { REPORT_PREFIX } from '../inbox/index.ts'
import { refused } from '../receipts.ts'

export type Action = 'HASH' | 'PROTECT' | 'CANCEL'
export type Args = { kind: Action; ref: string; requestId: string }
export type CancelPair = Pick<Args, 'ref' | 'requestId'>
type Receipt = { site: Site; requestId: string; receiptId: string; code: 'RESOLVED'; revision: 1 }
export type Reply = Receipt | (Receipt & { registration: string; enabled: boolean })
export type Current = { site: Site; registration: string; owner: string; enabled: boolean }
export type Decision = ReturnType<typeof refused> | { reply: Reply; stored: 0 | 1; currentRegistration?: Current }

// Read only own data fields. Neither an inherited flag nor a getter is a server fact.
function field(x: object, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(x, key)
  return d && Object.hasOwn(d, 'value') ? d.value : undefined
}
export function validReference(kind: unknown, ref: string): kind is 'HASH' | 'PROTECT' {
  return kind === 'HASH' && /^H[1-9][0-9]{0,5}$/.test(ref) ||
    kind === 'PROTECT' && /^T[1-9][0-9]{0,5}$/.test(ref)
}
export function readCancelPair(x: unknown): CancelPair | null {
  try {
    if (!isPlainRecord(x) || Reflect.ownKeys(x).length !== 2) return null
    const ref = field(x, 'ref'), requestId = field(x, 'requestId')
    if (validRegistration(ref) && requestNumber(requestId) && !requestId.startsWith(REPORT_PREFIX))
      return { ref, requestId }
  } catch { return null }
  return null
}
export function readArgs(x: unknown): Args | null {
  try {
    if (!isPlainRecord(x) || Reflect.ownKeys(x).length !== 3) return null
    const kind = field(x, 'kind'), ref = field(x, 'ref'), requestId = field(x, 'requestId')
    if (typeof ref !== 'string' || !requestNumber(requestId) || requestId.startsWith(REPORT_PREFIX)) return null
    if (validReference(kind, ref) ||
        kind === 'CANCEL' && validRegistration(ref)) return { kind, ref, requestId }
  } catch { return null }
  return null
}

function replay(previous: unknown, site: Site, owner: string, args: Args): Decision {
  if (!isPlainRecord(previous) || field(previous, 'owner') !== owner || field(previous, 'site') !== site)
    return refused('NOT_FOUND')
  const old = readArgs(field(previous, 'args')), raw = field(previous, 'reply')
  const { requestId, kind, ref } = args
  if (!old || old.requestId !== requestId || old.kind !== kind || old.ref !== ref ||
      !isPlainRecord(raw) || field(raw, 'site') !== site || field(raw, 'requestId') !== requestId ||
      field(raw, 'code') !== 'RESOLVED' || field(raw, 'revision') !== 1) return refused('CONFLICT')
  const receiptId = field(raw, 'receiptId')
  if (!requestNumber(receiptId)) return refused('CONFLICT')
  const reply: Receipt = { site, requestId, receiptId, code: 'RESOLVED', revision: 1 }
  if (kind === 'HASH') {
    if ('registration' in raw || 'enabled' in raw) return refused('CONFLICT')
    return { reply, stored: 0 }
  }
  const registration = field(raw, 'registration'), enabled = kind === 'PROTECT'
  if (!validRegistration(registration) || field(raw, 'enabled') !== enabled ||
      (kind === 'CANCEL' && registration !== ref)) return refused('CONFLICT')
  return { reply: { ...reply, registration, enabled }, stored: 0 }
}

// The site supplies the lookup results and issuers. Only args comes from the caller.
export function decide(x: unknown, receiptNumber: () => unknown, newRegistration: () => unknown): Decision {
  try {
    if (!isPlainRecord(x) || field(x, 'verified') !== true) return refused()
    const site = field(x, 'site'), owner = field(x, 'account'), args = readArgs(field(x, 'args'))
    const previous = field(x, 'previous'), type = field(x, 'type')
    if (!validSite(site) || !identifier(owner) || !args || previous === undefined) return refused()
    const { ref, kind, requestId } = args
    if (field(x, 'owner') !== owner || field(x, 'recordSite') !== site || field(x, 'recordRef') !== ref)
      return refused('NOT_FOUND')
    if (kind === 'HASH' && (site !== 'SOCIAL' || (type !== 'NCII' && type !== 'SYNTHETIC'))) return refused()
    if (kind === 'PROTECT' && !canProtect(site, type)) return refused()
    if (kind === 'CANCEL' && field(x, 'registration') !== ref) return refused()
    // A duplicate cancellation still has a receipt even though the registration is now inactive.
    if (previous !== null) return replay(previous, site, owner, args)
    const registered = field(x, 'registered')
    if (kind === 'PROTECT' && registered === true) return refused('IN_PROGRESS')
    if (kind === 'PROTECT' && registered !== false || kind === 'CANCEL' && registered !== true) return refused()
    const registration = kind === 'PROTECT' ? newRegistration() : ref
    if (kind !== 'HASH' && !validRegistration(registration)) return refused()
    const receiptId = receiptNumber()
    if (!requestNumber(receiptId)) return refused()
    const reply: Receipt = { site, requestId, receiptId, code: 'RESOLVED', revision: 1 }
    if (kind === 'HASH') return { reply, stored: 1 }
    if (typeof registration !== 'string') return refused()
    const enabled = kind === 'PROTECT'
    const result: Decision = { reply: { ...reply, registration, enabled }, stored: 1 }
    if (field(x, 'trackRegistration') === true) result.currentRegistration = { site, registration, owner, enabled }
    return result
  } catch { return refused() }
}

// Fixed examples supply the server-generated numbers.
export function solve(x: unknown): Decision {
  return decide(x, () => field(x as object, 'receipt'), () => field(x as object, 'registration'))
}
