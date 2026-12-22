import { isPlainRecord } from '../../desk/eligibility/check-eligibility.ts'
import { positive, validSite, type Site } from '../common.ts'
import { identifier, requestNumber } from '../draft/index.ts'

export type Cancellation = { kind: 'CANCEL'; ref: string; requestId: string }
export type Stop = { state: 'STOP' }
export type Confirmed = { state: 'CLOSED' }

export function stop(): Stop {
  return { state: 'STOP' }
}

// Read only data carried by this object. In particular, never inherit consent.
function field(record: object, name: string): unknown {
  const d = Object.getOwnPropertyDescriptor(record, name)
  return d && Object.hasOwn(d, 'value') ? d.value : undefined
}

// Same registration format as P13's local fixtures.
function validRegistration(value: unknown): value is string {
  return typeof value === 'string' && /^Z[A-Z0-9]{1,32}$/.test(value)
}

// P10 and P15 receipts have exactly these seven public fields. Owner data stays on the site.
export function matchesReceipt(
  receipt: unknown, site: Site, registration: string, requestId: string, enabled: boolean,
): boolean {
  return validSite(site) && validRegistration(registration) && requestNumber(requestId) &&
    isPlainRecord(receipt) && Reflect.ownKeys(receipt).length === 7 &&
    field(receipt, 'site') === site && field(receipt, 'registration') === registration &&
    field(receipt, 'requestId') === requestId && requestNumber(field(receipt, 'receiptId')) &&
    field(receipt, 'code') === 'RESOLVED' && field(receipt, 'enabled') === enabled &&
    positive(field(receipt, 'revision'))
}

export function confirmCancellation(
  site: Site, registration: string, requestId: string, confirmation: unknown,
): Confirmed | Stop {
  try {
    return matchesReceipt(confirmation, site, registration, requestId, false) ? { state: 'CLOSED' } : stop()
  } catch {
    return stop()
  }
}

// The caller has checked the authenticated account and the dedicated authorization.
export function prepareCancellation(input: unknown, issue: () => unknown): Cancellation | Stop {
  try {
    if (!isPlainRecord(input) || 'confirmation' in input || field(input, 'purpose') !== 'CANCEL' ||
        !validSite(field(input, 'site')) || field(input, 'enabled') !== true ||
        field(input, 'consented') !== true || field(input, 'pending') !== false) return stop()
    const ref = field(input, 'registration')
    if (!validRegistration(ref)) return stop()
    const requestId = issue()
    return requestNumber(requestId) && requestId !== ref ? { kind: 'CANCEL', ref, requestId } : stop()
  } catch {
    return stop()
  }
}

// Only shared examples model server ownership with owner/account and supply issued.
// A received result can close a pending attempt. It must never issue another number.
export function solve(input: unknown): Cancellation | Confirmed | Stop {
  try {
    if (!isPlainRecord(input) || field(input, 'purpose') !== 'CANCEL') return stop()
    const owner = field(input, 'owner')
    const site = field(input, 'site')
    const registration = field(input, 'registration')
    const issued = field(input, 'issued')
    if (!identifier(owner) || field(input, 'account') !== owner || !validSite(site) ||
        !validRegistration(registration) || !requestNumber(issued) || issued === registration) return stop()
    if ('confirmation' in input)
      return confirmCancellation(site, registration, issued, field(input, 'confirmation'))
    return prepareCancellation(input, () => issued)
  } catch {
    return stop()
  }
}
