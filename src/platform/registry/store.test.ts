import assert from 'node:assert/strict'
import { test } from 'node:test'
import { approveDraft } from '../../desk/approval/approve-draft.ts'
import { checkEligibility } from '../../desk/eligibility/check-eligibility.ts'
import { issueGrant } from '../../desk/grants/issue-grant.ts'
import { Library, type Session } from '../fixtures/catalog.ts'
import { Inbox } from '../inbox/store.ts'
import { hashFromDesk } from '../hash/desk.ts'
import { prepareHash } from '../hash/index.ts'
import { enrollmentFromDesk } from '../enroll/desk.ts'
import { prepareEnrollment } from '../enroll/index.ts'
import { noticeFromDesk } from '../notice/desk.ts'
import { cancellationFromDesk, confirmationFromDesk } from '../cancel/desk.ts'
import { prepareCancellation, confirmCancellation } from '../cancel/index.ts'
import { Registry } from './store.ts'

const viewer: Session = { identity: 'VIEWER', epoch: 1 }
const guest: Session = { identity: 'GUEST', epoch: 1 }
const protect = { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' }
const hash = { kind: 'HASH', ref: 'H1', requestId: 'QH1' }
const absent = { code: 'NOT_FOUND' }
const invalid = { code: 'INVALID', stored: 0 }
const conflict = { code: 'CONFLICT', stored: 0 }

test('P15 reserves the entire RQ_ namespace for reports even on direct registry calls', () => {
  const registry = new Registry('SOCIAL')
  const active = registry.submit('U1', { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' })
  assert.ok('reply' in active && 'registration' in active.reply)
  const { registration } = active.reply
  for (const requestId of ['RQ_', 'RQ_unknown', 'RQ_01234567-89ab-4cde-8fab-0123456789ab']) {
    assert.deepEqual(registry.submit('U1', { kind: 'HASH', ref: 'H1', requestId }), invalid)
    assert.deepEqual(registry.submit('U1', { kind: 'PROTECT', ref: 'T2', requestId }), invalid)
    assert.deepEqual(registry.submit('U1', { kind: 'CANCEL', ref: registration, requestId }), invalid)
    assert.equal(registry.has('U1', requestId), false)
  }
  assert.deepEqual(registry.status('U1', 'QP1'), active.reply)
})

// These are matching demo references. The three-field request alone cannot prove the selected reason.
for (const [site, reason, purpose, ref] of [
  ['SOCIAL', 'NCII', 'HASH', 'H1'],
  ['SOCIAL', 'SYNTHETIC', 'HASH', 'H2'],
  ['SOCIAL', 'SYNTHETIC', 'PROTECT', 'T1'],
  ['SOCIAL', 'IMPERSONATION', 'PROTECT', 'T2'],
  ['VIDEO', 'SYNTHETIC', 'PROTECT', 'T1'],
] as const) {
  test(`P15 accepts independent ${site} ${reason} ${purpose} without a report`, () => {
    const db = new Inbox(new Library(site))
    const eligible = checkEligibility({ caseId: 'C6', subject: 'SELF_ADULT', region: 'US',
      intimate: true, type: reason, types: [reason] })
    assert.ok('types' in eligible)
    const consents = purpose === 'HASH' ? { fingerprint: true } : { protect: true }
    const grantRecord = issueGrant({ caseId: 'C6', sites: [site], grant: 'G1', purposes: [purpose], consents })
    assert.deepEqual(grantRecord.purposes, [purpose])
    const prepare = purpose === 'HASH' ? hashFromDesk : enrollmentFromDesk
    const body = prepare(eligible, grantRecord, site, { purpose, ref }, () => 'Q1')
    const binding = { caseId: 'C6', reason, site, account: 'U1', session: 'S1', grant: 'G1',
      origin: site === 'SOCIAL' ? 'social.example' : 'video.example', purpose,
      action: purpose === 'HASH' ? 'submit_hash' : 'protect', target: ref, version: 1, answerVersion: 1 }
    const approved = approveDraft({ binding, body, grantRecord, active: true, restored: false, sent: false,
      approved: true, postVersion: 1 })
    assert.ok('once' in approved && approved.once)
    const result = db.submitReference(viewer, purpose, approved.body)
    assert.ok('reply' in result && result.stored === 1)
    assert.equal('registration' in result.reply, purpose === 'PROTECT')
    assert.deepEqual(db.status(viewer, 'Q1'), result.reply)
    assert.equal(db.size, 0)
  })
}

for (const site of ['SOCIAL', 'VIDEO'] as const) {
  test('P15 ' + site + ' preserves original receipts and resolves late P14 responses through P10', () => {
    const db = new Inbox(new Library(site))
    const draft = prepareEnrollment({ site, ref: 'T1', purpose: 'PROTECT', consented: true,
      type: 'SYNTHETIC' }, () => 'QP1')
    const first = db.submitReference(viewer, 'PROTECT', draft)
    assert.ok('reply' in first && 'registration' in first.reply && first.stored === 1)
    const initial = { ...first.reply }
    const { registration } = initial
    assert.equal(initial.enabled, true)
    assert.deepEqual(Object.keys(initial).sort(),
      ['code', 'enabled', 'receiptId', 'registration', 'requestId', 'revision', 'site'])
    first.reply.enabled = false
    assert.deepEqual(db.status(viewer, 'QP1'), initial)
    assert.deepEqual(db.submitReference(viewer, 'PROTECT', { ...protect, requestId: 'QP2' }),
      { code: 'IN_PROGRESS', stored: 0 })
    const cancel = prepareCancellation({ site, registration, purpose: 'CANCEL', enabled: true,
      consented: true, pending: false }, () => 'QC1')
    assert.deepEqual(db.submitReference(guest, 'CANCEL', cancel), { ...absent, stored: 0 })
    assert.deepEqual(db.status(viewer, 'QP1'), initial)
    const closed = db.submitReference(viewer, 'CANCEL', cancel)
    assert.ok('reply' in closed && closed.stored === 1)
    assert.notEqual(closed.reply.receiptId, initial.receiptId)
    const status = db.status(viewer, 'QC1')
    assert.deepEqual(status, closed.reply)
    assert.deepEqual(confirmCancellation(site, registration, 'QC1', status), { state: 'CLOSED' })
    assert.deepEqual(db.submitReference(viewer, 'CANCEL', cancel), { stored: 0, reply: closed.reply })
    assert.deepEqual(db.submitReference(viewer, 'CANCEL', { ...cancel, requestId: 'QC2' }), invalid)
    assert.deepEqual(db.status(viewer, 'QC2'), absent)
    assert.deepEqual(db.submitReference(viewer, 'PROTECT', draft), { stored: 0, reply: initial })
    assert.deepEqual(db.status(viewer, 'QP1'), { ...initial, enabled: false })
    const again = db.submitReference(viewer, 'PROTECT', { ...protect, requestId: 'QP3' })
    assert.ok('reply' in again && 'registration' in again.reply && again.stored === 1)
    assert.notEqual(again.reply.registration, registration)
    assert.deepEqual(db.submitReference(viewer, 'CANCEL', cancel), { stored: 0, reply: closed.reply })
    assert.deepEqual(db.status(viewer, 'QP3'), again.reply)
    assert.deepEqual(db.status(viewer, 'QP1'), { ...initial, enabled: false })
    assert.deepEqual(db.status(guest, 'QC1'), absent)
  })
}

test('P15 cancelling one protection leaves both the hash and the other registration intact', () => {
  const db = new Inbox(new Library('SOCIAL'))
  const h = prepareHash({ site: 'SOCIAL', purpose: 'HASH', type: 'NCII', consented: true, ref: 'H1' }, () => 'QH1')
  const a = db.submitReference(viewer, 'HASH', h)
  assert.ok('reply' in a && !('registration' in a.reply) && a.stored === 1)
  assert.deepEqual(db.submitReference(viewer, 'HASH', h), { stored: 0, reply: a.reply })
  assert.deepEqual(db.submitReference(viewer, 'HASH', { ...hash, ref: 'H2' }), conflict)
  const b = db.submitReference(viewer, 'PROTECT', protect)
  const c = db.submitReference(viewer, 'PROTECT', { ...protect, ref: 'T2', requestId: 'QP2' })
  assert.ok('reply' in b && 'registration' in b.reply && 'reply' in c)
  const cancel = { kind: 'CANCEL', ref: b.reply.registration, requestId: 'QC1' }
  assert.equal(db.submitReference(viewer, 'CANCEL', cancel).stored, 1)
  assert.deepEqual(db.status(viewer, 'QP2'), c.reply)
  assert.deepEqual(db.status(viewer, 'QH1'), a.reply)
  assert.equal(db.size, 0)
})

test('P15 scopes reference access and prevents collisions with P08 in both directions', () => {
  const db = new Inbox(new Library('VIDEO'))
  const report = { postId: '51', formId: 'Y1', category: 'NCII', requestId: 'QP1' }
  assert.deepEqual(db.submitReference(viewer, 'HASH', hash), { ...absent, stored: 0 })
  assert.deepEqual(db.submitReference(viewer, 'PROTECT', { ...protect, ref: 'T2' }), { ...absent, stored: 0 })
  assert.deepEqual(db.submitReference(guest, 'PROTECT', protect), { ...absent, stored: 0 })
  assert.deepEqual(db.submitReference(viewer, 'HASH', protect), invalid)
  assert.deepEqual(db.submitReference({ ...viewer, identity: 'OPERATOR' }, 'PROTECT', protect), invalid)
  for (const extra of ['approval', 'account', 'type', 'verified', 'owner', 'registration'])
    assert.deepEqual(db.submitReference(viewer, 'PROTECT', { ...protect, [extra]: true }), invalid)
  assert.deepEqual(db.status(viewer, 'QP1'), absent)
  assert.equal(db.submitReference(viewer, 'PROTECT', protect).stored, 1)
  assert.deepEqual(db.submit(viewer, report), conflict)
  assert.equal(db.submit(guest, report).stored, 1)
  assert.equal(db.submit(viewer, { ...report, requestId: 'QR1' }).stored, 1)
  assert.deepEqual(db.submitReference(viewer, 'PROTECT', { ...protect, requestId: 'QR1' }), conflict)
  assert.equal(db.status(guest, 'QP1').code, 'PENDING')
  assert.equal(db.status(viewer, 'QP1').code, 'RESOLVED')
})

test('P15 treats a new hash request number separately from a replay of the same number', () => {
  const db = new Inbox(new Library('SOCIAL'))
  const first = db.submitReference(viewer, 'HASH', hash)
  const second = db.submitReference(viewer, 'HASH', { ...hash, requestId: 'QH2' })
  assert.ok('reply' in first && 'reply' in second && first.stored === 1 && second.stored === 1)
  assert.notEqual(second.reply.receiptId, first.reply.receiptId)
  assert.deepEqual(db.status(viewer, 'QH2'), second.reply)
  assert.deepEqual(db.submitReference(viewer, 'HASH', hash), { reply: first.reply, stored: 0 })
})

test('P15 rejects a cross-site cancellation and P13/P14 hold until the delayed Frame attempt resolves', () => {
  const weave = new Inbox(new Library('SOCIAL'))
  const frame = new Inbox(new Library('VIDEO'))
  const initial = frame.submitReference(viewer, 'PROTECT', protect)
  assert.ok('reply' in initial && 'registration' in initial.reply)
  const { receiptId, registration, requestId, site } = initial.reply
  const scope = { caseId: 'C6', account: 'U1', session: 'S1', site, registration, receiptId, requestId }
  const authority = { scope, active: true, purpose: 'CANCEL', grant: 'GC' } as const
  const noticeScope = { ...scope, grant: 'GN' }
  const noticeGrant = issueGrant({ caseId: 'C6', sites: [site], grant: 'GN',
    purposes: ['NOTICE'], consents: { notice: true } })
  const incoming = { noticeFor: registration, notice: { site, service: 'VIDEO', postId: '51' } }
  const notice = (pending: boolean) =>
    noticeFromDesk(noticeScope, noticeGrant, frame.status(viewer, requestId), pending, incoming)
  assert.equal(notice(false).state, 'CANDIDATE')
  const cancel = cancellationFromDesk(scope, frame.status(viewer, requestId), authority, true, false, () => 'QC1')
  assert.ok('requestId' in cancel)
  const attempt = { caseId: 'C6', account: 'U1', site, purpose: 'CANCEL', target: registration,
    requestId: cancel.requestId }
  assert.deepEqual(weave.submitReference(viewer, 'CANCEL', cancel), { ...absent, stored: 0 })
  assert.deepEqual(weave.status(viewer, 'QC1'), absent)
  // The caller keeps the attempt pending while delivery is uncertain, regardless of lookup count.
  let issued = 0
  for (let i = 0; i < 3; i++) {
    const missing = frame.status(viewer, attempt.requestId)
    assert.deepEqual(missing, absent)
    assert.deepEqual(confirmationFromDesk(scope, attempt, missing), { state: 'STOP' })
    const current = frame.status(viewer, requestId)
    assert.deepEqual(current, initial.reply)
    assert.equal(notice(true).state, 'STOP')
    assert.deepEqual(cancellationFromDesk(scope, current, authority, true, true,
      () => { issued++; return 'QC2' }), { state: 'STOP' })
  }
  assert.equal(issued, 0)
  // Deliberately drop the response. Only the recorded attempt and a fresh lookup may close it.
  frame.submitReference(viewer, 'CANCEL', cancel)
  assert.deepEqual(confirmationFromDesk(scope, attempt, null), { state: 'STOP' })
  assert.deepEqual(confirmationFromDesk(scope, attempt, frame.status(viewer, requestId)), { state: 'STOP' })
  assert.deepEqual(confirmationFromDesk(scope, attempt, frame.status(viewer, 'QC1')), { state: 'CLOSED' })
  assert.equal(notice(false).state, 'STOP')
})

test('B06 demo rows are snapshots and each purpose has its own first issue time and edition', () => {
  let now = 1_800_000_000_000
  const registry = new Registry('SOCIAL', () => now)
  assert.equal(registry.context('U2', 'HASH'), null)
  assert.equal(new Registry('VIDEO').context('U1', 'HASH'), null)
  now += 1000
  const first = registry.context('U1', 'HASH')!
  const end = now + 600_000
  assert.deepEqual(first.view.rows, [
    { ref: 'H1', reason: 'NCII', version: 1, expiresAt: new Date(end).toISOString() },
    { ref: 'H2', reason: 'SYNTHETIC', version: 1, expiresAt: new Date(end).toISOString() },
  ])
  const snapshot = structuredClone(first)
  Object.assign(first.view.rows[0], { reason: 'SYNTHETIC', version: 99, ref: 'H7', expiresAt: 'bad' })
  now = end - 1
  assert.deepEqual(registry.context('U1', 'HASH'), snapshot)
  const other = registry.context('U1', 'PROTECT')!
  const body = { ...hash, kind: 'HASH' } as const
  const firstReply = registry.submit('U1', body, first.edition)
  assert.ok('reply' in firstReply && firstReply.stored === 1)
  now = end
  const late = { ...body, requestId: 'Late' }
  assert.deepEqual(registry.submit('U1', late, first.edition), invalid)
  assert.deepEqual(registry.submit('U1', { ...late, requestId: 'Direct' }), invalid)
  assert.deepEqual(registry.submit('U1', body, first.edition), { reply: firstReply.reply, stored: 0 })
  const fresh = registry.context('U1', 'HASH')!
  assert.equal(fresh.edition, first.edition + 1)
  assert.equal(fresh.view.rows[0].version, 2)
  assert.equal(fresh.view.rows[0].expiresAt, new Date(now + 600_000).toISOString())
  assert.deepEqual(registry.context('U1', 'PROTECT'), other)
  assert.deepEqual(registry.submit('U1', late, fresh.edition), invalid)
  assert.deepEqual(registry.submit('U1', { ...late, ref: 'H2' }, fresh.edition), conflict)
  assert.deepEqual(registry.status('U1', late.requestId), absent)
  assert.equal(registry.submit('U1', { ...late, requestId: 'Fresh' }, fresh.edition).stored, 1)
})

test('B06 replacement retains the protection target, retires aliases and never rewrites the reason', () => {
  let now = 1_800_000_000_000
  const registry = new Registry('SOCIAL', () => now)
  const before = registry.context('U1', 'PROTECT')!
  const body = { kind: 'PROTECT', ref: 'T2', requestId: 'P2' } as const
  const accepted = registry.submit('U1', body, before.edition)
  assert.ok('reply' in accepted && 'registration' in accepted.reply)
  const reason = 'IMPERSONATION'
  assert.equal(registry.replace('U1', 'PROTECT', 'T2', 1, 'SYNTHETIC', 'T3'), false)
  assert.equal(registry.replace('U2', 'PROTECT', 'T2', 1, reason, 'T3'), false)
  assert.equal(registry.replace('U1', 'HASH', 'T2', 1, reason, 'H3'), false)
  for (const ref of ['T1', 'T2', 'P1', 'H3', 'T0'])
    assert.equal(registry.replace('U1', 'PROTECT', 'T2', 1, reason, ref), false)
  assert.deepEqual(registry.context('U1', 'PROTECT'), before)
  now += 100
  assert.equal(registry.replace('U1', 'PROTECT', 'T2', 1, reason, 'T3'), true)
  assert.equal(registry.replace('U1', 'PROTECT', 'T3', 1, reason, 'T4'), false)
  assert.equal(registry.replace('U1', 'PROTECT', 'T3', 2, reason, 'T2'), false)
  const after = registry.context('U1', 'PROTECT')!
  assert.deepEqual(after.view.rows[0], before.view.rows[0])
  assert.deepEqual(after.view.rows[1], { ref: 'T3', reason, version: 2, expiresAt: new Date(now + 600_000).toISOString() })
  const next = { ...body, ref: 'T3', requestId: 'New' }
  assert.deepEqual(registry.submit('U1', next, after.edition), { code: 'IN_PROGRESS', stored: 0 })
  assert.deepEqual(registry.submit('U1', { ...body, requestId: 'Retired' }, after.edition), { ...absent, stored: 0 })
  assert.deepEqual(registry.submit('U1', body, before.edition), { stored: 0, reply: accepted.reply })
  const cancel = { kind: 'CANCEL', requestId: 'C', ref: accepted.reply.registration } as const
  assert.equal(registry.submit('U1', cancel).stored, 1)
  assert.deepEqual(registry.submit('U1', body, after.edition), { stored: 0, reply: accepted.reply })
  assert.deepEqual(registry.status('U1', 'P2'), { ...accepted.reply, enabled: false })
  assert.equal(registry.submit('U1', { ...next, requestId: 'Again' }, after.edition).stored, 1)
})
