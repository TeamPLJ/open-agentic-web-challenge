import assert from 'node:assert/strict'
import test from 'node:test'
import { Library, accounts, type Session } from '../fixtures/catalog.ts'
import type { Site } from '../common.ts'
import { incoming, Reply } from '../worker/transport.ts'
import { attachInbox } from './http.ts'
import type { InboxOptions } from './store.ts'

const mod = { identity: 'OPERATOR', epoch: 1 } as const
const author = { identity: 'AUTHOR', epoch: 1 } as const
const video = { service: 'VIDEO', postId: '51', version: 1 } as const
const report = { postId: '51', category: 'NCII', formId: 'Y1', requestId: 'Q1' }
const protect = { kind: 'PROTECT', ref: 'T1', requestId: 'QP' }
const hash = { kind: 'HASH', ref: 'H1', requestId: 'QH' }

function space(site: Site, faults: InboxOptions = {}) {
  const clock = { now: 1_800_000_000_000 }
  const options = { ...faults, now: () => clock.now, schedule() {} }
  let db = new Library(site)
  let session: Session = { identity: 'VIEWER', epoch: 1 }
  let route = attachInbox(db, options)
  const snapshot = () => JSON.stringify({ library: db.snapshot(), inbox: route.snapshot(session) })
  function restart(as = session) {
    const saved = JSON.parse(snapshot())
    const jobs = route.jobs()
    route.inbox.dispose()
    db = new Library(site)
    db.restore(saved.library)
    session = { ...as }
    route = attachInbox(db, options)
    route.restore(saved.inbox, session)
    assert.deepEqual(route.jobs(), jobs)
  }
  async function send(path: string, data?: object, tag?: string, expected = 200) {
    const req = incoming(new Request('https://example.invalid/work/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(tag && { 'If-Match': tag }) },
      body: JSON.stringify(data),
    }))
    const res = new Reply()
    res.setHeader('X-Local-Account', accounts[session.identity].account)
    res.setHeader('X-Local-Session', 'stream-label.' + session.epoch)
    await route(req, res, '/work/' + path, session)
    assert.equal(res.status, expected, path + ' ' + res.data)
    return { tag: res.headers.get('etag') ?? '', value: res.data && JSON.parse(res.data) }
  }
  return {
    clock, snapshot, restart, send, get db() { return db }, get session() { return session },
    get route() { return route }, get inbox() { return route.inbox },
  }
}

test('B10 catalog restores revisions, edited captions and tombstones without republishing', () => {
  const a = space('SOCIAL')
  const p = { service: 'PROFILE', postId: '17', version: 2 } as const
  const added = { service: 'PHOTO', postId: '20' } as const
  assert.ok(a.db.publish(author, added))
  assert.ok(a.db.moderate(mod, { ...added, version: 1 }, 'DELETE'))
  assert.ok(a.db.moderate(mod, p, 'REVISE'))
  assert.ok(a.db.moderate(mod, { ...p, version: 3 }, 'PRIVATE'))
  const expected = a.db.state(mod)
  const saved = JSON.parse(a.snapshot()).library
  a.restart()
  assert.deepEqual(a.db.state(mod), expected)
  assert.equal(a.db.publish(author, added), false)
  assert.deepEqual(a.db.status(added), { status: 'DELETED', version: 2 })
  assert.equal(a.db.find(p), undefined)
  assert.ok(a.db.moderate(mod, { ...p, version: 4 }, 'PUBLIC'))
  a.restart()
  const post = a.db.state(author).posts.find(x => x.service === p.service && x.postId === p.postId)!
  assert.equal(post.version, 5)
  assert.match(post.caption, / · Edited$/)
  assert.throws(() => a.db.restore({ ...saved, edition: 2 }))
  assert.throws(() => new Library('VIDEO').restore(saved))
  assert.equal(a.db.find(p)?.version, 5)
})

test('B10 issued number, same-login context, receipt, moderation and minimal archive survive JSON round trips', async () => {
  const a = space('VIDEO'), b = space('VIDEO')
  const { send } = a
  const context = await send('context')
  const tag = context.value.posts[0].reportTag
  const status = (await send('status-context')).tag
  a.restart()
  assert.deepEqual(await send('context'), context)
  const { requestId } = (await send('report-number', {}, tag)).value
  const body = { ...report, requestId }
  for (const raw of [tag, status, context.tag, 'stream-label']) assert.ok(!a.snapshot().includes(raw.replaceAll('"', '')))
  a.restart()
  await b.send('report', body, tag, 412)
  await send('report', body, status, 412)
  const first = (await send('report', body, tag)).value
  assert.equal(first.code, 'PENDING')
  a.restart()
  assert.deepEqual((await send('report', body, tag)).value, first)
  assert.deepEqual((await send('restore-status', { requestId }, status)).value, first)
  assert.equal(a.inbox.size, 1)
  assert.deepEqual(a.inbox.original('U1', requestId)?.body, body)
  assert.equal(b.inbox.status(b.session, requestId).code, 'NOT_FOUND')
  a.restart({ identity: 'OPERATOR', epoch: 2 })
  const queue = (await send('queue')).tag
  for (const [i, transition] of ['NEED_INFO', 'PENDING', 'RESOLVED'].entries()) {
    a.restart()
    const cmd = { receiptId: first.receiptId, transition, revision: i + 1, missing: i ? [] : ['description'] }
    const decision = (await send('transition', cmd, queue)).value
    assert.equal(decision.code, transition)
    a.restart()
    assert.deepEqual(a.inbox.status(b.session, requestId), decision)
    assert.equal((await send('transition', cmd, queue)).value.code, 'INVALID')
  }
  assert.deepEqual(a.inbox.queue(mod), [])
  assert.doesNotMatch(a.snapshot(), /"body"|"category"|"formId"|"description"/)
  a.restart({ identity: 'VIEWER', epoch: 3 })
  await send('report', body, tag, 412)
  await send('status', { requestId }, status, 412)
  assert.deepEqual((await send('status', { requestId }, (await send('status-context')).tag)).value,
    { ...first, revision: 4, code: 'RESOLVED' })
})

test('B10 jobs retain the original attempt and target across late alarms, duplicates and clock rollback', async () => {
  const attempts: number[] = []
  const a = space('VIDEO', { deferFirst: true, beforeStore({ attempt }) {
    attempts.push(attempt)
    if (attempt < 3) return 'TRANSIENT'
  } })
  const { send, clock } = a
  const tag = (await send('context')).value.posts[0].reportTag
  const { requestId, expiresAt } = (await send('report-number', {}, tag)).value
  const unused = (await send('report-number', {}, tag)).value
  a.restart()
  clock.now--
  await send('report', { ...report, requestId }, tag, 412)
  clock.now++
  await send('report', { ...report, requestId }, tag, 202)
  a.restart({ identity: 'GUEST', epoch: 2 })
  assert.equal(a.inbox.status(a.session, requestId).code, 'NOT_FOUND')
  const viewer = { identity: 'VIEWER', epoch: 3 } as const
  assert.deepEqual(a.inbox.submit(viewer, report), { code: 'IN_PROGRESS', stored: 0 })
  clock.now = expiresAt + 1000
  assert.equal(a.inbox.status(viewer, unused.requestId).code, 'AWAITING_CLOSE')
  for (const delay of [100, 500]) {
    a.route.runDue()
    a.route.runDue()
    a.restart()
    const attempt = attempts.length + 1
    assert.deepEqual(a.route.jobs(), [{ kind: 'report', key: requestId, generation: attempt, attempt, dueAt: clock.now + delay }])
    assert.equal(a.inbox.status(viewer, unused.requestId).code, 'NOT_ACCEPTED_FINAL')
    clock.now += delay - 1
    a.route.runDue()
    assert.equal(a.inbox.status(viewer, requestId).code, 'RECEIVING')
    clock.now++
  }
  a.route.runDue()
  a.restart(viewer)
  a.route.runDue()
  assert.deepEqual(a.route.jobs(), [])
  assert.deepEqual(attempts, [1, 2, 3])
  assert.equal(a.inbox.size, 1)
  assert.equal(a.inbox.restoreStatus(a.session, requestId).code, 'PENDING')
})

test('B10 an old view replays only the matching archived receipt and a revised target blocks new work', async () => {
  const a = space('VIDEO')
  const { tag, value } = await a.send('context')
  const target = value.posts[0].reportTag
  const issued = (await a.send('report-number', {}, target)).value
  const first = (await a.send('report', report, tag)).value
  assert.equal(a.inbox.change(mod, { receiptId: first.receiptId, revision: 1, transition: 'DECLINED', missing: [] }).code, 'DECLINED')
  assert.ok(a.db.moderate(mod, video, 'REVISE'))
  a.restart()
  await a.send('report-number', {}, target, 412)
  await a.send('report', { ...report, requestId: issued.requestId }, target, 412)
  assert.deepEqual((await a.send('report', report, tag)).value, first)
  await a.send('report', { ...report, category: 'SYNTHETIC' }, tag, 412)
  assert.equal(a.inbox.submit(a.session, report).stored, 0)
  assert.deepEqual(a.inbox.submit(a.session, { ...report, category: 'SYNTHETIC' }), { code: 'CONFLICT', stored: 0 })
  a.clock.now = issued.expiresAt
  a.restart()
  a.route.runDue()
  assert.deepEqual(a.route.jobs(), [])
})

test('B10 notice claims survive restart, expire once and lose their positions on ACK or withdrawal', async () => {
  const a = space('SOCIAL')
  const { send } = a
  const enrolled = (await send('protect', protect, (await send('protect-context')).tag)).value
  const ref = enrolled.registration
  const status = (await send('status-context')).tag
  const tag = (await send('cancel-context', { requestId: 'QP' }, status)).tag
  const photo = { service: 'PHOTO', postId: '20' } as const
  assert.ok(a.db.publish(author, photo))
  const claim = async () => (await send('notice-claim', { ref }, tag)).value.events
  const [first] = await claim()
  assert.ok(!a.snapshot().includes(first.token))
  const proof = { ref, id: first.id, token: first.token }
  a.restart()
  assert.deepEqual(await claim(), [])
  assert.deepEqual((await send('notice-show', proof, tag)).value, { noticeFor: ref, notice: { site: 'SOCIAL', ...photo } })
  a.clock.now = first.expiresAt
  await send('notice-show', proof, tag, 412)
  a.restart()
  a.clock.now--
  await send('notice-ack', proof, tag, 412)
  a.clock.now++
  const [next] = await claim()
  assert.equal(next.id, first.id)
  assert.notEqual(next.token, first.token)
  a.restart()
  await send('notice-ack', { ...proof, token: next.token }, tag)
  assert.ok(a.db.publish(author, { service: 'PROFILE', postId: '20' }))
  const [second] = await claim()
  a.restart()
  await send('notice-withdraw', { ref }, status)
  a.restart()
  await send('notice-show', { ref, id: second.id, token: second.token }, tag, 412)
  assert.deepEqual(await claim(), [])
  assert.doesNotMatch(a.snapshot(), /"position"|"lease"/)
  assert.deepEqual(a.inbox.status(a.session, 'QP'), enrolled)
})

test('B10 successful cancellation drops pending positions and match data, keeping both receipts and independent applications', async () => {
  const a = space('SOCIAL')
  const { send } = a
  const h = (await send('hash-context')).tag
  const p = (await send('protect-context')).tag
  a.restart()
  const original = (await send('protect', protect, p)).value
  const other = (await send('protect', { ...protect, ref: 'T2', requestId: 'Q2' }, p)).value
  const submitted = (await send('hash', hash, h)).value
  const status = (await send('status-context')).tag
  const tag = (await send('cancel-context', { requestId: 'QP' }, status)).tag
  a.restart()
  const pair = { ref: original.registration, requestId: 'QC' }
  const reservation = await send('cancel-reservation', pair, tag)
  assert.ok(a.db.publish(author, { service: 'PHOTO', postId: '20' }))
  assert.match(a.snapshot(), /"position"/)
  for (const raw of [h, p, status, tag, reservation.tag]) assert.ok(!a.snapshot().includes(raw.slice(1, -1)))
  a.restart()
  const cancel = { kind: 'CANCEL', ...pair }
  const receipt = (await send('cancel', cancel, reservation.tag)).value
  assert.equal(receipt.enabled, false)
  assert.deepEqual(a.route.jobs(), [])
  assert.doesNotMatch(a.snapshot(), /face-a|"position"|"RESERVED"/)
  a.restart()
  assert.deepEqual((await send('cancel', cancel, reservation.tag)).value, receipt)
  assert.deepEqual((await send('protect', protect, p)).value, original)
  assert.deepEqual(a.inbox.status(a.session, 'QP'), { ...original, enabled: false })
  assert.deepEqual(a.inbox.status(a.session, 'QC'), receipt)
  assert.deepEqual(a.inbox.status(a.session, 'QH'), submitted)
  assert.deepEqual(a.inbox.status(a.session, 'Q2'), other)
  a.clock.now += 600_000
  a.restart()
  assert.equal((await send('hash', { ...hash, requestId: 'Late' }, h)).value.code, 'INVALID')
  const renewed = (await send('hash-context')).tag
  assert.notEqual(renewed, h)
  assert.deepEqual((await send('hash', hash, renewed)).value, submitted)
})

test('B10 scheduled reservations have no local timeout, expire only on runDue and preserve the two-step hold', async t => {
  const a = space('VIDEO')
  const { send, clock } = a
  const first = (await send('protect', protect, (await send('protect-context')).tag)).value
  const status = (await send('status-context')).tag
  const tag = (await send('cancel-context', { requestId: 'QP' }, status)).tag
  const pair = { ref: first.registration, requestId: 'QC' }
  const timers = t.mock.method(globalThis, 'setTimeout', () => { throw Error('unexpected local timer') })
  const reserved = a.inbox.reserveCancel(a.session, pair, tag)!
  const dueAt = reserved.view.expiresAt
  a.restart()
  assert.equal(timers.mock.callCount(), 0)
  timers.mock.restore()
  assert.deepEqual(a.route.jobs(), [{ kind: 'cancel', key: JSON.stringify(['U1', 'QC']), generation: 2, dueAt, attempt: 0 }])
  clock.now = dueAt - 1
  a.route.runDue()
  assert.equal(a.route.jobs().length, 1)
  clock.now++
  const body = { ...pair, kind: 'CANCEL' }
  await send('cancel', body, reserved.tag, 412)
  assert.equal(a.inbox.status(a.session, 'QC').code, 'AWAITING_CLOSE')
  a.restart()
  clock.now--
  await send('cancel-release', pair, reserved.tag, 412)
  await send('cancel', body, reserved.tag, 412)
  clock.now++
  a.route.runDue()
  a.route.runDue()
  a.restart()
  assert.deepEqual(a.route.jobs(), [])
  assert.equal(a.inbox.cancelContext(a.session, 'QP')?.view.pending, true)
  assert.equal(a.inbox.status(a.session, 'QC').code, 'CANCEL_NOT_PROCESSED_FINAL')
  a.restart()
  const resumed = a.inbox.cancelContext(a.session, 'QP')!
  assert.ok(resumed.resumed)
  const next = { ...pair, requestId: 'QC2' }
  const release = a.inbox.reserveCancel(a.session, next, resumed.tag)!
  a.restart()
  assert.equal(a.inbox.releaseCancel(a.session, next, release.tag), true)
  a.restart()
  assert.deepEqual(a.route.jobs(), [])
  assert.equal(a.inbox.myRegistrations(a.session)?.rows[0].cancelRequestId, 'QC')
  await send('cancel', { ...body, ...next }, release.tag, 412)
})

test('B10 uncertain stores retain holds and occupied targets across restart without resending', async () => {
  let attempts = 0
  const a = space('VIDEO', {
    beforeStore() { attempts++; return 'UNKNOWN' },
    beforeCancelStore() { attempts++; return 'UNKNOWN' },
  })
  const { send } = a
  const tag = (await send('context')).value.posts[0].reportTag
  const { requestId } = (await send('report-number', {}, tag)).value
  const first = (await send('protect', protect, (await send('protect-context')).tag)).value
  const pair = { ref: first.registration, requestId: 'QC' }
  const reserved = a.inbox.reserveCancel(a.session, pair, a.inbox.cancelContext(a.session, 'QP')!.tag)!
  await send('cancel', { ...pair, kind: 'CANCEL' }, reserved.tag, 412)
  await send('report', { ...report, requestId }, tag, 202)
  a.clock.now += 300_000
  a.restart()
  a.route.runDue()
  assert.deepEqual(a.route.jobs(), [])
  await send('cancel', { ...pair, kind: 'CANCEL' }, reserved.tag, 412)
  await send('report', { ...report, requestId }, tag, 202)
  assert.deepEqual(a.inbox.submit(a.session, report), { code: 'IN_PROGRESS', stored: 0 })
  assert.equal(a.inbox.status(a.session, 'QC').code, 'NOT_FOUND')
  assert.equal(a.inbox.cancelContext(a.session, 'QP')?.view.pending, true)
  assert.equal(attempts, 2)
})

test('B10 incompatible or conflicting job snapshots do not replace live state', async () => {
  const a = space('VIDEO')
  const { send } = a
  const tag = (await send('context')).value.posts[0].reportTag
  const { requestId } = (await send('report-number', {}, tag)).value
  const first = (await send('protect', protect, (await send('protect-context')).tag)).value
  const pair = { ref: first.registration, requestId: 'QC' }
  assert.ok(a.inbox.reserveCancel(a.session, pair, a.inbox.cancelContext(a.session, 'QP')!.tag))
  const before = a.snapshot()
  const saved = () => JSON.parse(before).inbox
  const wrongGeneration = saved()
  wrongGeneration.numbers[0][1].state.alarm.generation++
  const wrongDeadline = saved()
  wrongDeadline.registry.history.find(([, entry]: [string, { phase: string }]) =>
    entry.phase === 'RESERVED')[1].expiresAt = null
  for (const invalid of [{ ...saved(), version: 2 }, { ...saved(), site: 'SOCIAL' }, wrongGeneration, wrongDeadline]) {
    assert.throws(() => a.route.restore(invalid, a.session))
    assert.equal(a.snapshot(), before)
  }
  assert.equal((await send('report', { ...report, requestId }, tag)).value.code, 'PENDING')
})
