import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Library, type Session } from '../fixtures/catalog.ts'
import { prepareDraft } from '../draft/index.ts'
import { required } from '../forms/index.ts'
import { solve } from './index.ts'
import { Inbox } from './store.ts'

const viewer: Session = { identity: 'VIEWER', epoch: 1 }
const guest: Session = { identity: 'GUEST', epoch: 1 }
const mod: Session = { identity: 'OPERATOR', epoch: 1 }
const body = { postId: '51', formId: 'Y1', category: 'NCII', requestId: 'Q1' }
const next = { ...body, category: 'SYNTHETIC', requestId: 'Q2' }
const busy = { code: 'IN_PROGRESS', stored: 0 }

function reserve(inbox: Inbox, session: Session, service = 'VIDEO', postId = '51') {
  const post = inbox.reportContext(session)?.posts.find(row => row.service === service && row.postId === postId)
  assert.ok(post && 'reportTag' in post && typeof post.reportTag === 'string')
  const issued = inbox.issueReportNumber(session, post.reportTag)
  assert.ok(issued)
  return { ...issued, tag: post.reportTag }
}

test('B05 protects issued and unissued RQ_ numbers from ordinary P08 and P15 writes', () => {
  const inbox = new Inbox(new Library('VIDEO'))
  const { requestId, tag } = reserve(inbox, viewer)
  const invalid = { code: 'INVALID', stored: 0 }
  for (const id of [requestId, 'RQ_', 'RQ_unknown']) {
    const input = { ...body, requestId: id }
    assert.deepEqual(inbox.submit(viewer, input), invalid)
    assert.deepEqual(inbox.submitReference(viewer, 'PROTECT', { kind: 'PROTECT', ref: 'T1', requestId: id }), invalid)
    assert.deepEqual(solve({ body: input, verified: true, account: 'U1', site: 'VIDEO', previous: null,
      pendingTargets: [], rows: [{ service: 'VIDEO', postId: '51', version: 1 }], receipt: 'R1' }), invalid)
  }
  assert.equal(inbox.submitIssued(viewer, { ...body, requestId: 'RQ_unknown' }, tag), null)
  assert.equal(inbox.submitIssued(viewer, body, tag), null)
  assert.equal(inbox.submitIssued(viewer, { ...body, requestId, answers: {} }, tag), null)
  assert.equal(inbox.size, 0)
  const input = { ...body, requestId }
  const accepted = inbox.submitIssued(viewer, input, tag)
  assert.ok(accepted?.stored === 1)
  const reply = { ...accepted.reply }
  accepted.reply.receiptId = 'mutated'
  input.postId = '52'
  assert.deepEqual(inbox.original('U1', requestId)?.body, { ...body, requestId })
  assert.deepEqual(inbox.status(viewer, requestId), reply)
  assert.deepEqual(inbox.status(guest, requestId), { code: 'NOT_FOUND' })
  assert.deepEqual(inbox.submitIssued(viewer, { ...body, requestId }, tag), { stored: 0, reply })
  assert.deepEqual(inbox.submitIssued(viewer, input, tag), { code: 'CONFLICT', stored: 0 })
  assert.equal(inbox.size, 1)
})

test('B05 binds the first write to one login, site instance, service and public target version', () => {
  const db = new Library('SOCIAL')
  const inbox = new Inbox(db)
  const actor = { ...viewer }
  const profile = reserve(inbox, actor, 'PROFILE', '17')
  const photo = reserve(inbox, actor, 'PHOTO', '17')
  const report = { ...body, requestId: profile.requestId, formId: 'F1', postId: '17' }
  assert.notEqual(profile.tag, photo.tag)
  assert.equal(inbox.submitIssued(actor, report, photo.tag), null)
  assert.equal(inbox.submitIssued(actor, { ...report, formId: 'I1' }, profile.tag), null)
  assert.equal(inbox.submitIssued({ ...actor }, report, profile.tag), null)
  assert.equal(inbox.submitIssued(guest, report, profile.tag), null)
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const other = new Inbox(new Library(site))
    assert.equal(other.issueReportNumber(actor, profile.tag), null)
    assert.equal(other.submitIssued(actor, report, profile.tag), null)
  }
  assert.equal(inbox.size, 0)
  const target = { service: 'PHOTO', postId: '17', version: 2 } as const
  assert.ok(db.moderate(mod, target, 'PRIVATE'))
  assert.ok(db.moderate(mod, { ...target, version: 3 }, 'PUBLIC'))
  assert.equal(inbox.issueReportNumber(actor, photo.tag), null)
  const image = { ...report, formId: 'I1', requestId: photo.requestId }
  assert.equal(inbox.submitIssued(actor, image, photo.tag), null)
  assert.equal(inbox.submitIssued(actor, report, profile.tag)?.stored, 1)
  const fresh = reserve(inbox, actor, 'PHOTO', '17')
  assert.equal(inbox.submitIssued(actor, { ...image, requestId: fresh.requestId }, fresh.tag)?.stored, 1)
  actor.epoch++
  assert.equal(inbox.submitIssued(actor, report, profile.tag), null)
  assert.equal(inbox.status(actor, report.requestId).code, 'PENDING')
  assert.equal(inbox.size, 2)
})

test('B05 shares P08 pending targets and cannot resurrect a rejected number after moderation', () => {
  const inbox = new Inbox(new Library('VIDEO'))
  const reserved = reserve(inbox, viewer)
  const pending = inbox.submit(viewer, body)
  assert.equal(pending.stored, 1)
  const input = { ...next, requestId: reserved.requestId }
  assert.deepEqual(inbox.submitIssued(viewer, input, reserved.tag), busy)
  assert.equal(inbox.change(mod, { receiptId: pending.reply.receiptId, revision: 1,
    transition: 'RESOLVED', missing: [] }).code, 'RESOLVED')
  assert.deepEqual(inbox.submitIssued(viewer, input, reserved.tag), busy)
  assert.deepEqual(inbox.submitIssued(viewer, { ...body, requestId: input.requestId }, reserved.tag),
    { code: 'CONFLICT', stored: 0 })
  const fresh = reserve(inbox, viewer)
  assert.equal(inbox.submitIssued(viewer, { ...input, requestId: fresh.requestId }, fresh.tag)?.stored, 1)
  assert.deepEqual(inbox.submit(viewer, next), busy)
  assert.equal(inbox.submit(guest, next).stored, 1)
  assert.equal(inbox.size, 3)
})

test('P07 to P08 with a mock dispatch: only four fields reach the store', () => {
  const db = new Library('VIDEO')
  const inbox = new Inbox(db)
  const basis = { service: 'VIDEO', postId: '51', version: 1 } as const
  const draft = prepareDraft({
    ...basis, type: 'NCII', formId: 'Y1', verified: true, directOnly: false,
    fields: required('Y1', 'NCII'),
    answers: { capacity: 'SELF', position: 'VIDEO', description: 'demo', medium: 'IMAGE', timeRange: '00:12' },
  }, basis, db.rows(), () => 'Q1')
  assert.deepEqual(draft, body)
  const result = inbox.submit(viewer, draft)
  assert.equal(result.stored, 1)
  assert.deepEqual(inbox.original('U1', 'Q1')?.body, body)
  assert.equal(inbox.original('U2', 'Q1'), undefined)
})

test('one site uses independent request and pending keys for account, service and post', () => {
  const inbox = new Inbox(new Library('SOCIAL'))
  for (const [formId, other] of [['F1', 'I1'], ['F2', 'I2']]) {
    const session = formId === 'F1' ? viewer : guest
    const profile = { postId: '17', category: formId === 'F1' ? 'NCII' : 'IMPERSONATION', formId, requestId: 'Q1' }
    assert.equal(inbox.submit(session, profile).stored, 1)
    assert.deepEqual(inbox.submit(session, { ...profile, formId: other }), { stored: 0, code: 'CONFLICT' })
    assert.equal(inbox.submit(session, { ...profile, formId: other, requestId: 'Q2' }).stored, 1)
    assert.deepEqual(inbox.submit(session, { ...profile, requestId: 'Q3' }), busy)
  }
  assert.equal(inbox.size, 4)
})

test('same account replays the first receipt even after deletion, without aliasing input or output', () => {
  const db = new Library('VIDEO')
  const inbox = new Inbox(db)
  const sent = { ...body }
  const first = inbox.submit(viewer, sent)
  assert.equal(first.stored, 1)
  const reply = { ...first.reply }
  first.reply.receiptId = 'tampered'
  sent.postId = '52'
  const stored = inbox.original('U1', 'Q1')!
  stored.body.postId = '52'
  stored.current.code = 'RESOLVED'
  assert.deepEqual(inbox.submit(viewer, next), busy)
  assert.ok(db.moderate(mod, { service: 'VIDEO', postId: '51', version: 1 }, 'DELETE'))
  assert.deepEqual(inbox.submit(viewer, body), { reply, stored: 0 })
  assert.deepEqual(inbox.submit(guest, body), { code: 'NOT_FOUND', stored: 0 })
  assert.deepEqual(inbox.submit(viewer, next), { code: 'NOT_FOUND', stored: 0 })
  assert.equal(inbox.size, 1)
})

test('P09 transitions release only their original unresolved target once', () => {
  for (const code of ['RESOLVED', 'DECLINED', 'NO_ACTION'] as const) {
    const inbox = new Inbox(new Library('VIDEO'))
    const first = inbox.submit(viewer, body)
    assert.equal(first.stored, 1)
    assert.equal(inbox.submit(guest, body).stored, 1)
    const receiptId = first.reply.receiptId
    const update = (revision: number, transition: string) =>
      inbox.change(mod, { receiptId, revision, transition, missing: transition === 'NEED_INFO' ? ['timeRange'] : [] })
    const request = { receiptId, revision: 1, transition: code, missing: [] }
    assert.equal(inbox.change(mod, { ...request, site: 'SOCIAL' }).code, 'INVALID')
    assert.equal(update(2, code).code, 'INVALID')
    assert.equal(update(1, 'NEED_INFO').code, 'NEED_INFO')
    assert.deepEqual(inbox.submit(viewer, next), busy)
    assert.equal(update(2, code).code, 'INVALID')
    assert.equal(update(2, 'PENDING').code, 'PENDING')
    assert.equal(update(3, code).code, code)
    assert.deepEqual(inbox.original('U1', 'Q1')?.history.map(x => x.code), ['PENDING', 'NEED_INFO', 'PENDING'])
    assert.deepEqual(inbox.submit(viewer, body), { reply: first.reply, stored: 0 })
    assert.equal(inbox.submit(viewer, next).stored, 1)
    assert.equal(update(4, code).code, 'INVALID')
    assert.deepEqual(inbox.submit(viewer, { ...body, requestId: 'Q3' }), busy)
    assert.deepEqual(inbox.submit(guest, next), busy)
  }
})
