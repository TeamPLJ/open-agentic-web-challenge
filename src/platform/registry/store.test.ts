import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Library, type Session } from '../fixtures/catalog.ts'
import { Inbox } from '../inbox/store.ts'
import { prepareHash } from '../hash/index.ts'
import { prepareEnrollment } from '../enroll/index.ts'
import { prepareCancellation, confirmCancellation } from '../cancel/index.ts'

const viewer: Session = { identity: 'VIEWER', epoch: 1 }
const guest: Session = { identity: 'GUEST', epoch: 1 }
const protect = { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' }
const hash = { kind: 'HASH', ref: 'H1', requestId: 'QH1' }
const absent = { code: 'NOT_FOUND' }
const invalid = { code: 'INVALID', stored: 0 }
const conflict = { code: 'CONFLICT', stored: 0 }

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
