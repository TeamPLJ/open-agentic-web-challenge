import assert from 'node:assert/strict'
import test from 'node:test'
import { Library, type Session } from '../fixtures/catalog.ts'
import { Inbox } from '../inbox/store.ts'
import { NoticeEvents } from './events.ts'

const left: Session = { identity: 'VIEWER', epoch: 1 }
const right = { ...left }
const author: Session = { identity: 'AUTHOR', epoch: 1 }
const mod: Session = { identity: 'OPERATOR', epoch: 1 }
const photo = { service: 'PHOTO', postId: '20' } as const

function setup() {
  let now = 1000
  const db = new Library('SOCIAL')
  const inbox = new Inbox(db, { now: () => now })
  function protect(ref: string, requestId: string) {
    const enrollment = inbox.submitReference(left, 'PROTECT', { kind: 'PROTECT', ref, requestId })
    assert.ok('reply' in enrollment && 'registration' in enrollment.reply)
    return enrollment.reply.registration
  }
  const a = protect('T1', 'QP1'), b = protect('T2', 'QP2')
  const view = (session: Session, id = 'QP1') => inbox.cancelContext(session, id)!.tag
  function claim(session: Session, ref = a, id = 'QP1') {
    const tag = view(session, id)
    const batch = inbox.notice(session, tag, ref)
    assert.ok(batch && typeof batch === 'object' && 'events' in batch)
    return batch.events.map(({ id, token }) => ({
      id, token, show: () => inbox.notice(session, tag, ref, { id, token, ack: false }),
      ack: () => inbox.notice(session, tag, ref, { id, token, ack: true }),
    }))
  }
  return { a, b, inbox, db, view, claim, advance(ms: number) { now += ms } }
}

test('one claim per event across viewers, same ID with fresh token after loss, no replay after ACK', () => {
  const { a, b, db, inbox, view, claim, advance } = setup()
  assert.deepEqual(claim(left), [])
  assert.ok(db.publish(author, photo))
  const [first] = claim(left)
  assert.deepEqual(first.show(), { noticeFor: a, notice: { ...photo, site:'SOCIAL' } })
  assert.deepEqual(claim(right), [])
  assert.equal(inbox.notice(right, view(left), a), null)
  assert.equal(inbox.notice(right, view(right), b), null)
  assert.equal(inbox.notice(right, view(right), a, { ...first, ack:true }), false)
  advance(29999)
  assert.deepEqual(claim(right), [])
  advance(1)
  const [next] = claim(right)
  assert.equal(first.id, next.id)
  assert.notEqual(first.token, next.token)
  assert.equal(first.ack(), false)
  assert.equal(next.ack(), true)
  assert.equal(next.ack(), false)
  advance(30000)
  assert.deepEqual(claim(left), [])
  inbox.dispose()
})

test('Z1 blocks only its own events until final refusal and fresh QP, minus the deleted position', () => {
  const { db, inbox, a, b, view, claim, advance } = setup()
  const previous = view(right)
  const pair = { ref: a, requestId: 'QC' }
  assert.ok(inbox.reserveCancel(left, pair, view(left)))
  for (const p of [photo, { ...photo, postId: '23' }, { ...photo, service: 'PROFILE' as const }])
    assert.ok(db.publish(author, p))
  assert.ok(db.publish({ identity: 'STUDIO', epoch: 1 }, { ...photo, postId: '22' }))
  assert.equal(inbox.notice(right, previous, a), null)
  assert.equal(inbox.notice(right, view(right), a), null)
  const z2 = claim(right, b, 'QP2')
  assert.equal(z2.length, 1)
  assert.equal(z2[0].ack(), true)
  assert.ok(db.moderate(mod, { ...photo, version: 1 }, 'DELETE'))
  advance(120000)
  inbox.runDueCancellations()
  assert.equal(inbox.notice(right, view(right), a), null)
  assert.equal(inbox.status(right, 'QC').code, 'CANCEL_NOT_PROCESSED_FINAL')
  const released = claim(right)
  assert.equal(released.length, 2)
  assert.deepEqual(claim(left), [])
  for (const event of released) assert.equal(event.ack(), true)
  assert.deepEqual(claim(right), [])
  inbox.dispose()
})

for (const operation of ['cancel', 'withdraw', 'logout', 'delete', 'dispose']) {
  test(operation + ' between claim and presentation blocks stale delivery and ACK', () => {
    const { db, inbox, a, view, claim, advance } = setup()
    const tab = { ...left }
    assert.ok(db.publish(author, photo))
    const [event] = claim(tab)
    if (operation === 'cancel') {
      const pair = { ref: a, requestId: 'QC' }
      const hold = inbox.reserveCancel(right, pair, view(right))!
      assert.equal(inbox.submitReference(right, 'CANCEL', { kind: 'CANCEL', ...pair }, hold.tag)?.stored, 1)
      assert.equal(inbox.notice(right, view(right), a), null)
    } else if (operation === 'withdraw') {
      assert.equal(inbox.withdrawNotices({ identity: 'GUEST', epoch: 1 }, a), false)
      assert.equal(inbox.withdrawNotices(right, a), true)
      assert.ok(db.publish(author, { ...photo, postId: '23' }))
      assert.equal(claim(right).length, 1)
    } else if (operation === 'logout') tab.epoch++
    else if (operation === 'delete') assert.ok(db.moderate(mod, { ...photo, version: 1 }, 'DELETE'))
    else inbox.dispose()
    assert.ok(!event.show())
    assert.ok(!event.ack())
    advance(60000)
    if (operation === 'dispose') assert.equal(inbox.myRegistrations(tab), null)
    if (operation === 'delete') assert.deepEqual(claim(tab), [])
    inbox.dispose()
  })
}

test('duplicate positions and temporarily unavailable visibility never duplicate or lose held events', () => {
  const journal = new NoticeEvents()
  const state = { registration: 'Z1', generation: 1, enabled: true, pending: false }
  journal.add(photo)
  journal.add(photo)
  for (const visibility of [undefined, 'PRIVATE'] as const)
    assert.deepEqual(journal.claim(state, left, 1, 1000, () => visibility)?.events, [])
  assert.equal(journal.claim(state, left, 1, 1000, () => 'PUBLIC')?.events.length, 1)
  journal.discard()
  assert.deepEqual(journal.claim(state, left, 1, 1000, () => 'PUBLIC')?.events, [])
})

test('unbound samples and older publications produce no notifications for a later registration', () => {
  const db = new Library('VIDEO')
  const inbox = new Inbox(db)
  assert.ok(db.publish(author, { service: 'VIDEO', postId: '53' }))
  inbox.submitReference(left, 'PROTECT', { kind: 'PROTECT', ref: 'T1', requestId: 'Q' })
  assert.ok(db.publish({ identity:'STUDIO', epoch:1 }, { service:'VIDEO', postId:'54' }))
  const { view, tag } = inbox.cancelContext(left, 'Q')!
  const registration = view.receipt.registration
  assert.deepEqual(inbox.notice(left, tag, registration), { registration, version:1, events:[] })
  inbox.dispose()
})
