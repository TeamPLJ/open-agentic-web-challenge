import { createHash } from 'node:crypto'
import type { Versioned } from '../common.ts'
import type { Report } from '../draft/index.ts'
import type { Refused } from '../receipts.ts'

// One site/space owns the records. Only the current alarm may mutate one.
// Attempt 0 closes an unreceived number. Attempts 1..3 are server-side work.
export type DeliveryAlarm = Readonly<{
  requestId: string
  generation: number
  attempt: number
  dueAt: number
}>
export type DeliveryOptions = {
  now?: () => number
  // A shared scheduler can keep just a wakeup and re-read deliveryAlarms().
  schedule?: (alarm: DeliveryAlarm) => void
  deferFirst?: boolean
  // Local fault injection. Unknown storage outcomes never authorize a retry.
  beforeStore?: (alarm: DeliveryAlarm) => 'TRANSIENT' | 'PERMANENT' | 'UNKNOWN' | undefined
  canClose?: (alarm: DeliveryAlarm) => boolean
}
// Target metadata and the four fields exist only until first receipt or closure.
export type ReportTarget = Versioned & { formRevision: number; reportTag: string }
type Receiving = { target: ReportTarget; phase: 'RECEIVING'; body: Report; alarm: DeliveryAlarm | null }
export type Delivery =
  | { phase: 'ISSUED'; target: ReportTarget; alarm: DeliveryAlarm; expired?: boolean }
  | Receiving
  | { phase: 'ACCEPTED' }
  | { phase: 'FINAL'; rejection?: { fingerprint: string; code: Refused } }

export function fingerprint({ requestId, formId, postId, category }: Report) {
  return createHash('sha256').update(JSON.stringify([requestId, formId, postId, category])).digest('hex')
}

export function currentAlarm(state: Delivery) {
  return 'alarm' in state ? state.alarm : null
}

export function owns(state: Delivery, alarm: DeliveryAlarm) {
  const current = currentAlarm(state)
  return current !== null && current.requestId === alarm.requestId && current.generation === alarm.generation &&
    current.attempt === alarm.attempt && current.dueAt === alarm.dueAt
}

export function receive(body: Report, target: ReportTarget, now: number) {
  const alarm = { requestId: body.requestId, generation: 1, attempt: 1, dueAt: now }
  return { phase: 'RECEIVING', body, target, alarm } as const
}

// Backoff starts when failure is observed, even if the previous alarm was late.
export function retry(alarm: DeliveryAlarm, now: number): DeliveryAlarm | null {
  const delay = [100, 500][alarm.attempt - 1]
  if (delay === undefined) return null
  return { ...alarm, generation: alarm.generation + 1, attempt: alarm.attempt + 1, dueAt: now + delay }
}
