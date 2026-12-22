import assert from 'node:assert/strict'
import { test } from 'node:test'
import { issueGrant } from '../../desk/grants/issue-grant.ts'
import { discardGrant } from '../../desk/grants/discard-grant.ts'
import { planNextAction } from '../../desk/planner/plan-next-action.ts'
import { externalImports, recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { solve as lookup } from '../status/index.ts'
import { noticeFromDesk } from './desk.ts'

const scope = { caseId: 'C6', site: 'VIDEO', requestId: 'QP1', registration: 'Z1', receiptId: 'RP1', grant: 'G1' } as const
const record = { site: 'VIDEO', requestId: 'QP1', receiptId: 'RP1', code: 'RESOLVED',
  registration: 'Z1', enabled: true, revision: 1 }
const query = { site: 'VIDEO', requestId: 'QP1', available: true, owner: 'U1', account: 'U1', record }
const live = { site: 'VIDEO', registration: 'Z1', owner: 'U1', enabled: true }
const current = lookup({ ...query, currentRegistration: live })
const grant = issueGrant({ caseId: 'C6', sites: ['VIDEO'], grant: 'G1',
  purposes: ['NOTICE'], consents: { notice: true } })
const incoming = { noticeFor: 'Z1', notice: { site: 'VIDEO', service: 'VIDEO', postId: '51' } }
const stop = { state: 'STOP' }

test('P13 passes a URL clue to D06 without granting an investigation or writing anything', () => {
  assert.deepEqual(externalImports(new URL('desk.ts', import.meta.url)), [])
  const io = recordGlobalIo(() => {
    assert.deepEqual(noticeFromDesk(scope, grant, current, true, incoming), stop)
    const value = noticeFromDesk(scope, grant, current, false, incoming)
    assert.deepEqual(value, { state: 'CANDIDATE', write: false, clue: 'URL', ...incoming.notice })
    assert.ok('clue' in value)
    const plan = { ...value, ...grant, available: ['VIDEO'], remaining: 2 }
    assert.deepEqual(planNextAction(plan), { state: 'REPLAN' })
    const permission = issueGrant({ caseId: 'C6', sites: ['VIDEO'], grant: 'G2',
      purposes: ['PUBLIC'], consents: { lookup: true } })
    assert.deepEqual(planNextAction({ ...plan, ...permission }),
      { site: 'VIDEO', service: 'VIDEO', postId: '51', purpose: 'PUBLIC', remaining: 2 })
    assert.deepEqual(planNextAction({ ...plan, ...permission, remaining: 0 }), { state: 'OVER_BUDGET' })
  })
  assert.deepEqual(io, [])
})

test('P13 requires fresh NOTICE permission even with an active registration and other consents', () => {
  const revoked = discardGrant({ issued: grant, revoked: [], approvals: [], answers: [], derived: [] })
  const other = issueGrant({ caseId: 'C6', sites: ['VIDEO'], grant: 'G1',
    purposes: ['PROTECT', 'NOTICE', 'PUBLIC'], consents: { lookup: true, protect: true } })
  const scoped = issueGrant({ caseId: 'C6', sites: ['VIDEO'], grant: 'G1',
    purposes: ['NOTICE', 'STATUS'], consents: { notice: true, statusCheck: true }, requestIds: ['QP1'] })
  for (const bad of [other, scoped, revoked.issued, { ...grant, sites: ['SOCIAL'] },
    { ...grant, caseId: 'C7' }, { ...grant, grant: '' }, { ...grant, requestIds: ['QP1'] }])
    assert.deepEqual(noticeFromDesk(scope, bad, current, false, { ...incoming, consented: true }), stop)
})

test('P13 uses a fresh P10 lookup after cancellation, account change or lookup failure', () => {
  for (const status of [lookup(query), lookup({ ...query, available: false }),
    lookup({ ...query, account: 'U2', currentRegistration: live }),
    lookup({ ...query, currentRegistration: { ...live, enabled: false } }),
    lookup({ ...query, currentRegistration: { ...live, registration: 'Z2' } }),
    lookup({ ...query, record: { ...record, registration: undefined } })])
    assert.deepEqual(noticeFromDesk(scope, grant, status, false, incoming), stop)
  for (const patch of [{ registration: 'Z2' }, { requestId: 'QP2' }])
    assert.deepEqual(noticeFromDesk({ ...scope, ...patch }, grant, current, false, incoming), stop)
  assert.deepEqual(noticeFromDesk(scope, grant, current, false, { ...incoming, noticeFor: 'Z2' }), stop)
})

test('P13 keeps an unresolved cancellation on hold despite a positive lookup', () => {
  assert.deepEqual(noticeFromDesk(scope, grant, current, true, { ...incoming, cancelling: false }), stop)
})

test('P13 after a rejected cancellation depends on the new P10 status, not the previous active result', () => {
  // Simulate a separate, single-request authorization for the original registration lookup.
  const statusGrant = issueGrant({ caseId: 'C6', sites: ['VIDEO'], grant: 'G2', purposes: ['STATUS'],
    consents: { statusCheck: true }, requestIds: [scope.requestId] })
  assert.ok(statusGrant.active)
  assert.deepEqual(statusGrant.requestIds, ['QP1'])
  assert.deepEqual(noticeFromDesk(scope, statusGrant, current, false, incoming), stop)
  for (const enabled of [true, false]) {
    // Another tab may already have cancelled Z1 when this tab's cancellation was rejected.
    const rechecked = lookup({ ...query, currentRegistration: { ...live, enabled } })
    const result = noticeFromDesk(scope, grant, rechecked, false, incoming)
    assert.equal(result.state, enabled ? 'CANDIDATE' : 'STOP')
  }
})

test('P13 matches the original receipt and the grant selected for this registration', () => {
  assert.ok('registration' in current)
  for (const bad of [{ ...current, receiptId: 'RP2' }, { ...current, receiptId: '' },
    { ...current, revision: 0 }, { ...current, revision: NaN }])
    assert.deepEqual(noticeFromDesk(scope, grant, bad, false, incoming), stop)
  assert.deepEqual(noticeFromDesk(scope, { ...grant, grant: 'G2' }, current, false, incoming), stop)
  assert.deepEqual(noticeFromDesk({ ...scope, grant: 'G2' }, grant, current, false, incoming), stop)
})
