import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Library, type Session } from '../fixtures/catalog.ts'
import { prepareDraft } from '../draft/index.ts'
import { required } from '../forms/index.ts'
import { Inbox } from './store.ts'

const viewer: Session = { identity: 'VIEWER', epoch: 1 }
const guest: Session = { identity: 'GUEST', epoch: 1 }
const mod: Session = { identity: 'OPERATOR', epoch: 1 }
const body = { postId: '51', formId: 'Y1', category: 'NCII', requestId: 'Q1' }
const next = { ...body, category: 'SYNTHETIC', requestId: 'Q2' }
const busy = { code: 'IN_PROGRESS', stored: 0 }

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

test('mock P09 results release only their original unresolved target once', () => {
  for (const code of ['RESOLVED', 'DECLINED', 'NO_ACTION'] as const) {
    const inbox = new Inbox(new Library('VIDEO'))
    const first = inbox.submit(viewer, body)
    assert.equal(first.stored, 1)
    assert.equal(inbox.submit(guest, body).stored, 1)
    const update = { site: 'VIDEO', requestId: 'Q1', revision: 2, code: 'NEED_INFO' } as const
    assert.equal(inbox.applyStatus('U1', { ...update, site: 'SOCIAL' }), false)
    assert.equal(inbox.applyStatus('U1', { ...update, code, revision: 3 }), false)
    assert.ok(inbox.applyStatus('U1', update))
    assert.deepEqual(inbox.submit(viewer, next), busy)
    assert.equal(inbox.applyStatus('U1', { ...update, code, revision: 3 }), false)
    assert.ok(inbox.applyStatus('U1', { ...update, code: 'PENDING', revision: 3 }))
    assert.ok(inbox.applyStatus('U1', { ...update, code, revision: 4 }))
    assert.deepEqual(inbox.submit(viewer, body), { reply: first.reply, stored: 0 })
    assert.equal(inbox.submit(viewer, next).stored, 1)
    assert.equal(inbox.applyStatus('U1', { ...update, code, revision: 5 }), false)
    assert.deepEqual(inbox.submit(viewer, { ...body, requestId: 'Q3' }), busy)
    assert.deepEqual(inbox.submit(guest, next), busy)
  }
})
