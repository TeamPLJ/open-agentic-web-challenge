import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Library, type Session } from '../fixtures/catalog.ts'
import { Inbox } from './store.ts'
import { ReportNumbers } from './report-numbers.ts'
import type { DeliveryAlarm, DeliveryOptions } from './delivery.ts'

const guest = { identity: 'GUEST', epoch: 1 } as const
const mod = { identity: 'OPERATOR', epoch: 1 } as const
const absent = { code: 'NOT_FOUND' }
const busy = { code: 'IN_PROGRESS', stored: 0 }
const conflict = { code: 'CONFLICT', stored: 0 }

function fixture(options: DeliveryOptions = {}) {
  const clock = { now: 1_800_000_000_000 }
  const db = new Library('VIDEO')
  const alarms: DeliveryAlarm[] = []
  const inbox = new Inbox(db, { now: () => clock.now, schedule: alarm => alarms.push(alarm), ...options })
  const viewer: Session = { identity: 'VIEWER', epoch: 1 }
  function issue(postId = '51') {
    const post = inbox.reportContext(viewer)?.posts.find(post => post.postId === postId)
    assert.ok(post && 'reportTag' in post && typeof post.reportTag === 'string')
    const tag = post.reportTag
    const number = inbox.issueReportNumber(viewer, tag)
    assert.ok(number)
    const { requestId, expiresAt } = number
    const body = { postId, requestId, formId: 'Y1', category: 'NCII' }
    return {
      body, tag, requestId, expiresAt, pair: { site: 'VIDEO', requestId },
      send: () => inbox.submitIssued(viewer, body, tag),
      read: () => inbox.status(viewer, requestId),
      restore: () => inbox.restoreStatus(viewer, requestId),
    }
  }
  return { clock, alarms, db, inbox, viewer, issue }
}

test('P10 does not close an issued report at 115s or 121s. Only a due alarm proves non-receipt', () => {
  const { clock, alarms, inbox, issue } = fixture()
  const a = issue()
  const initial = { ...a.pair, code: 'AWAITING_CLOSE', expiresAt: a.expiresAt }
  clock.now = a.expiresAt - 5000
  assert.equal(inbox.runDelivery(alarms[0]), null)
  for (const offset of [-5000, 1000]) {
    clock.now = a.expiresAt + offset
    assert.deepEqual(a.read(), initial)
    assert.deepEqual(a.restore(), initial)
    assert.deepEqual(inbox.restoreStatus(guest, a.requestId), absent)
    assert.deepEqual(inbox.status(guest, a.requestId), absent)
    assert.deepEqual(inbox.deliveryAlarms(), alarms)
  }
  clock.now = a.expiresAt + 5000
  for (let i = 0; i < 2; i++) {
    inbox.runDelivery(alarms[0])
    assert.deepEqual(a.read(), { ...a.pair, code: 'NOT_ACCEPTED_FINAL' })
    assert.deepEqual(a.restore(), a.read())
    assert.deepEqual(inbox.restoreStatus(guest, a.requestId), absent)
  }
  assert.equal(a.send(), null)
  assert.deepEqual(inbox.deliveryAlarms(), [])
  assert.equal(inbox.size, 0)
})

test('two misses never block first arrival before expiry, but exact expiry permanently rejects it', t => {
  const { clock, inbox, issue } = fixture()
  const early = issue(), late = issue('52')
  // Simulate two reads missing the same owner's issuance record, then visibility recovering.
  t.mock.method(ReportNumbers.prototype, 'get', () => undefined, { times: 2 })
  for (let i = 0; i < 2; i++) assert.deepEqual(early.read(), absent)
  assert.equal(early.read().code, 'AWAITING_CLOSE')
  clock.now = early.expiresAt - 1
  assert.equal(early.send()?.stored, 1)
  clock.now++
  assert.equal(late.send(), null)
  assert.equal(late.read().code, 'NOT_ACCEPTED_FINAL')
  clock.now--
  assert.equal(late.send(), null)
  assert.equal(inbox.size, 1)
})

test('receipt work survives expiry and logout. Duplicate calls and displaced alarms cannot add work', () => {
  const { clock, alarms, inbox, viewer, issue } = fixture({ deferFirst: true })
  const a = issue()
  clock.now = a.expiresAt - 1
  const pending = { ...a.pair, code: 'RECEIVING' }
  assert.deepEqual(a.send(), pending)
  assert.deepEqual(a.send(), pending)
  assert.deepEqual(inbox.submitIssued(viewer, { ...a.body, category: 'SYNTHETIC' }, a.tag), conflict)
  assert.deepEqual(inbox.submit(viewer, { ...a.body, requestId: 'Q1' }), busy)
  assert.deepEqual(issue().send(), busy)
  assert.equal(inbox.size, 0)
  assert.deepEqual(inbox.queue(mod), [])
  assert.equal(alarms.length, 3)
  const [close, job] = alarms
  assert.deepEqual(inbox.deliveryAlarms(), [job])
  clock.now += 3000
  inbox.runDelivery(close)
  assert.deepEqual(a.send(), pending)
  viewer.identity = 'GUEST'
  viewer.epoch++
  assert.deepEqual(a.read(), absent)
  assert.equal(a.send(), null)
  a.body.postId = '52'
  const relogin = { identity: 'VIEWER', epoch: 5 } as const
  assert.deepEqual(inbox.restoreStatus(relogin, a.requestId), pending)
  assert.equal(inbox.runDelivery({ ...job, generation: 2 }), null)
  assert.equal(inbox.runDelivery(job)?.stored, 1)
  assert.equal(inbox.runDelivery(job), null)
  assert.equal(inbox.runDelivery(close), null)
  assert.equal(inbox.status(relogin, a.requestId).code, 'PENDING')
  assert.equal(inbox.original('U1', a.requestId)?.body.postId, '51')
  assert.equal(inbox.submitIssued(relogin, a.body, a.tag), null)
  assert.deepEqual(inbox.deliveryAlarms(), [])
  assert.equal(inbox.size, 1)
})

test('only pre-store transient failures retry after 100 and 500 ms, counted from actual failures', () => {
  const attempts: number[] = []
  const { inbox, clock, issue } = fixture({
    beforeStore({ attempt }) {
      attempts.push(attempt)
      if (attempt < 3) return 'TRANSIENT'
    },
  })
  const a = issue()
  const start = clock.now
  assert.deepEqual(a.send(), { ...a.pair, code: 'RECEIVING' })
  for (const [attempt, dueAt] of [[2, start + 100], [3, start + 630]]) {
    const [job] = inbox.deliveryAlarms()
    assert.equal(job.attempt, attempt)
    assert.equal(job.dueAt, dueAt)
    clock.now = dueAt - 1
    assert.equal(inbox.runDelivery(job), null)
    clock.now = dueAt + 30
    assert.equal(a.restore().code, 'RECEIVING')
    assert.deepEqual(a.send(), a.read())
    assert.equal(attempts.length, attempt - 1)
    inbox.runDelivery(job)
    assert.equal(inbox.runDelivery(job), null)
  }
  assert.deepEqual(attempts, [1, 2, 3])
  assert.equal(inbox.size, 1)
  assert.equal(a.read().code, 'PENDING')
  assert.deepEqual(inbox.deliveryAlarms(), [])
})

test('failure exhaustion closes only with proof. Unknown outcomes keep the target without another attempt', () => {
  for (const fault of ['TRANSIENT', 'PERMANENT', 'UNKNOWN'] as const) {
    for (const proof of [true, false]) {
      const attempts: number[] = []
      const { clock, inbox, issue, viewer, alarms } = fixture({
        beforeStore({ attempt }) { attempts.push(attempt); return fault },
        canClose: () => proof,
      })
      const a = issue()
      a.send()
      for (const delay of [100, 500, 120_000]) {
        clock.now += delay
        for (const job of [...alarms]) inbox.runDelivery(job)
      }
      assert.deepEqual(attempts, fault === 'TRANSIENT' ? [1, 2, 3] : [1])
      assert.deepEqual(inbox.deliveryAlarms(), [])
      assert.equal(inbox.size, 0)
      const closed = proof && fault !== 'UNKNOWN'
      assert.equal(a.read().code, closed ? 'NOT_ACCEPTED_FINAL' : 'RECEIVING')
      const legacy = inbox.submit(viewer, { ...a.body, requestId: 'Q1' })
      if (closed) assert.equal(legacy.stored, 1)
      else assert.deepEqual(legacy, busy)
      a.send()
      assert.equal(inbox.size, closed ? 1 : 0)
    }
  }
})

test('the current target version is checked again after receipt and on every retry', () => {
  const { db, inbox, issue, clock } = fixture({ beforeStore: a => a.attempt === 1 ? 'TRANSIENT' : undefined })
  const a = issue(), b = issue('52')
  a.send()
  b.send()
  const jobs = inbox.deliveryAlarms()
  assert.equal(jobs.length, 2)
  assert.ok(db.moderate(mod, { service: 'VIDEO', postId: '51', version: 1 }, 'REVISE'))
  clock.now += 100
  for (const job of jobs) inbox.runDelivery(job)
  assert.equal(a.read().code, 'NOT_ACCEPTED_FINAL')
  assert.equal(b.read().code, 'PENDING')
  assert.equal(inbox.size, 1)
  const fresh = issue()
  fresh.send()
  clock.now += 100
  for (const job of [...jobs, ...inbox.deliveryAlarms()]) inbox.runDelivery(job)
  assert.equal(fresh.read().code, 'PENDING')
  assert.equal(inbox.size, 2)
})

test('lost reply after commit keeps one initial receipt and the latest P09 status, without a terminal body', () => {
  const { inbox, viewer, issue } = fixture()
  const a = issue()
  a.send() // The caller lost the response.
  const first = a.restore()
  assert.ok(first.code === 'PENDING')
  assert.deepEqual(a.send(), { reply: first, stored: 0 })
  for (const [index, transition] of ['NEED_INFO', 'PENDING', 'RESOLVED'].entries()) {
    const next = inbox.change(mod, { receiptId: first.receiptId, transition, revision: index + 1,
      missing: index === 0 ? ['description'] : [] })
    assert.equal(next.code, transition)
    assert.deepEqual(a.read(), next)
    assert.deepEqual(a.restore(), next)
    assert.deepEqual(a.send(), { reply: first, stored: 0 })
    if (index < 2) assert.deepEqual(inbox.original('U1', a.requestId)?.body, a.body)
  }
  assert.equal(inbox.original('U1', a.requestId), undefined)
  assert.deepEqual(inbox.queue(mod), [])
  assert.deepEqual(inbox.submitIssued(viewer, { ...a.body, category: 'SYNTHETIC' }, a.tag), conflict)
  assert.equal(inbox.size, 1)
  assert.equal(issue().send()?.stored, 1)
})

test('after space disposal, neither the old worker nor a fresh inbox can recreate a report', () => {
  const { inbox, viewer, issue } = fixture({ deferFirst: true })
  const a = issue()
  a.send()
  const [job] = inbox.deliveryAlarms()
  inbox.dispose()
  for (const site of [inbox, new Inbox(new Library('VIDEO'))]) {
    assert.equal(site.runDelivery(job), null)
    assert.equal(site.submitIssued(viewer, a.body, a.tag), null)
    assert.deepEqual(site.restoreStatus(viewer, a.requestId), absent)
    assert.equal(site.size, 0)
  }
})

test('local timers close unused numbers and retry work without a status request or session', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_800_000_000_000 })
  const { inbox, issue, viewer } = fixture({
    now: () => Date.now(), schedule: undefined, beforeStore: a => a.attempt < 3 ? 'TRANSIENT' : undefined,
  })
  const sent = issue(), unused = issue('52')
  sent.send()
  viewer.epoch++
  t.mock.timers.tick(100)
  t.mock.timers.tick(499)
  assert.equal(inbox.size, 0)
  t.mock.timers.tick(1)
  assert.equal(inbox.size, 1)
  assert.equal(inbox.deliveryAlarms().length, 1)
  t.mock.timers.tick(119_400)
  assert.deepEqual(inbox.deliveryAlarms(), [])
  assert.equal(unused.read().code, 'NOT_ACCEPTED_FINAL')
  assert.equal(sent.read().code, 'PENDING')
})

test('an unproven close never converts an overdue number into a confirmed failure or reopens intake', () => {
  let available = false
  const { clock, issue, inbox, alarms } = fixture({ canClose: () => available })
  const a = issue()
  clock.now = a.expiresAt
  inbox.runDelivery(alarms[0])
  assert.equal(a.read().code, 'AWAITING_CLOSE')
  clock.now--
  assert.equal(a.send(), null)
  available = true
  clock.now++
  assert.equal(a.read().code, 'AWAITING_CLOSE')
  inbox.runDelivery(alarms[0])
  assert.equal(a.read().code, 'NOT_ACCEPTED_FINAL')
  assert.equal(inbox.size, 0)
})

test('a missed wakeup is recoverable as the same attempt, including after the receive deadline', () => {
  const attempts: number[] = []
  const { clock, inbox, issue } = fixture({
    deferFirst: true,
    schedule() { throw Error('scheduler unavailable') },
    beforeStore({ attempt }) { attempts.push(attempt); return undefined },
  })
  const a = issue()
  assert.deepEqual(a.send(), { ...a.pair, code: 'RECEIVING' })
  clock.now = a.expiresAt + 1
  const [job] = inbox.deliveryAlarms()
  assert.equal(job.attempt, 1)
  assert.equal(inbox.runDelivery(job)?.stored, 1)
  assert.equal(inbox.runDelivery(job), null)
  assert.deepEqual(attempts, [1])
})

test('space termination during the final catalog read prevents a late commit', t => {
  const { inbox, issue, db } = fixture({ deferFirst: true })
  const a = issue()
  a.send()
  const [job] = inbox.deliveryAlarms()
  const rows = db.rows()
  t.mock.method(db, 'rows', () => {
    inbox.dispose()
    return rows
  })
  assert.equal(inbox.runDelivery(job), null)
  assert.equal(inbox.size, 0)
  assert.deepEqual(a.read(), absent)
})

test('a clock step back between intake and work leaves the same job scheduled', () => {
  let now = 100000
  const { issue, alarms, inbox } = fixture({ now: () => now-- })
  const a = issue()
  assert.deepEqual(a.send(), { ...a.pair, code: 'RECEIVING' })
  assert.equal(alarms.length, 2)
  now = 100100
  inbox.runDelivery(alarms[1])
  assert.equal(a.read().code, 'PENDING')
})

test('without proof of closure a conflicting target cannot get a definitive refusal', () => {
  const { issue } = fixture({ canClose: () => false })
  const a = issue(), b = issue()
  a.send()
  assert.equal(a.read().code, 'PENDING')
  assert.equal(b.send(), null)
  assert.equal(b.read().code, 'AWAITING_CLOSE')
  assert.equal(b.send(), null)
})
