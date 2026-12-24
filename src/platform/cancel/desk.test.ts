import assert from 'node:assert/strict'
import { test } from 'node:test'
import { issueGrant } from '../../desk/grants/issue-grant.ts'
import { approveDraft } from '../../desk/approval/approve-draft.ts'
import { externalImports, recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { solve as lookup } from '../status/index.ts'
import { noticeFromDesk } from '../notice/desk.ts'
import { cancellationFromDesk, confirmationFromDesk, issueCancellationAuthority } from './desk.ts'
import type { Scope, CancellationAuthority, Attempt } from './desk.ts'

const scope: Scope = { caseId: 'C6', account: 'U1', session: 'S1', site: 'VIDEO',
  registration: 'Z1', requestId: 'QP1', receiptId: 'RP1' }
const authority: CancellationAuthority = { scope, purpose: 'CANCEL', active: true, grant: 'G1' }
const record = { site: 'VIDEO', registration: 'Z1', requestId: 'QP1', receiptId: 'RP1',
  code: 'RESOLVED', enabled: true, revision: 1 }
const live = { site: 'VIDEO', owner: 'U1', registration: 'Z1', enabled: true }
const query = { site: 'VIDEO', requestId: 'QP1', available: true, account: 'U1', owner: 'U1', record,
  currentRegistration: live }
const active = lookup(query)
const attempt: Attempt = { caseId: 'C6', site: 'VIDEO', account: 'U1', purpose: 'CANCEL', target: 'Z1', requestId: 'QC1' }
const closed = { ...record, requestId: 'QC1', receiptId: 'RC1', enabled: false }
const stop = { state: 'STOP' }

test('P14 issues one tab original only for an active, consented registration with its own RP1', () => {
  assert.equal(issueCancellationAuthority(scope, active, false, false), undefined)
  assert.equal(issueCancellationAuthority(scope, active, true, true), undefined)
  assert.equal(issueCancellationAuthority(scope, lookup({ ...query, record: closed }), true, false), undefined)
  assert.equal(issueCancellationAuthority({ ...scope, receiptId: 'RP2' }, active, true, false), undefined)
  const selection = { ...scope }
  const first = issueCancellationAuthority(selection, active, true, false)
  const second = issueCancellationAuthority(selection, active, true, false)
  assert.ok(first && second)
  selection.account = 'U2'
  assert.deepEqual(first, { ...authority, grant: first.grant })
  assert.notEqual(first.grant, second.grant)
  let calls = 0
  const prepare = (value: CancellationAuthority, live = scope) =>
    cancellationFromDesk(live, active, value, true, false, () => { calls++; return 'QC1' })
  assert.deepEqual(prepare(structuredClone(first)), stop)
  assert.deepEqual(prepare(first), { kind: 'CANCEL', ref: 'Z1', requestId: 'QC1' })
  assert.deepEqual(prepare(first), stop)
  assert.deepEqual(prepare(second, selection), stop)
  assert.deepEqual(prepare(second), stop)
  assert.equal(calls, 1)
})

test('P14 with a verified P10 status still needs a dedicated authority and explicit consent', () => {
  let calls = 0
  const issue = () => { calls++; return 'QC1' }
  const prepare = (auth: CancellationAuthority | null) => cancellationFromDesk(scope, active, auth, true, false, issue)
  assert.deepEqual(prepare(null), stop)
  for (const patch of [{ account: 'U2' }, { site: 'SOCIAL' as const }, { registration: 'Z2' }, { session: 'S2' },
    { caseId: 'C7' }, { requestId: 'QP2' }, { receiptId: 'RP2' }])
    assert.deepEqual(prepare({ ...authority, scope: { ...scope, ...patch } }), stop)
  for (const result of [lookup({ ...query, account: 'U2' }), lookup({ ...query, available: false }),
    lookup({ ...query, currentRegistration: null }), lookup({ ...query, currentRegistration: { ...live, enabled: false } }),
    lookup({ ...query, record: { ...record, receiptId: 'RP2' } })])
    assert.deepEqual(cancellationFromDesk(scope, result, authority, true, false, issue), stop)
  assert.deepEqual(cancellationFromDesk(scope, active, authority, false, false, issue), stop)
  assert.equal(calls, 0)
  for (const id of ['QP1', 'RP1', 'G1'])
    assert.deepEqual(cancellationFromDesk(scope, active, authority, true, false, () => id), stop)
  assert.deepEqual(prepare(authority), { kind: 'CANCEL', ref: 'Z1', requestId: 'QC1' })
  assert.equal(calls, 1)
})

test('P14 has no D05 substitute for CANCEL; D12 takes the cancel authority', () => {
  const grantRecord = issueGrant({ caseId: 'C6', grant: 'G1', sites: ['VIDEO'], purposes: ['PROTECT', 'NOTICE'],
    consents: { protect: true, notice: true } })
  const body = cancellationFromDesk(scope, active, authority, true, false, () => 'QC1')
  const binding = { reason: 'SYNTHETIC', site: 'VIDEO', caseId: 'C6', account: 'U1', session: 'S1',
    grant: 'G1', origin: 'video.example', action: 'cancel', purpose: 'CANCEL', target: 'Z1', version: 1, answerVersion: 1 }
  const x = { binding, body, approved: true, postVersion: 1, restored: false, active: true, sent: false }
  const denied = { state: 'STOP', calls: 0 }
  assert.deepEqual(approveDraft({ ...x, grantRecord }), denied)
  assert.deepEqual(approveDraft({ ...x, cancelAuthority: authority, approved: false }), denied)
  assert.deepEqual(approveDraft({ ...x, cancelAuthority: authority }), { once: true, binding, body })
})

test('P14 response loss: hold P13, do not issue a new ID, use the prior attempt for P10', () => {
  const incoming = { noticeFor: 'Z1', notice: { site: 'VIDEO', service: 'VIDEO', postId: '51' } }
  const grant = issueGrant({ caseId: 'C6', sites: ['VIDEO'], purposes: ['NOTICE'], consents: { notice: true }, grant: 'GN' })
  const noticeScope = { ...scope, grant: 'GN' }
  assert.equal(noticeFromDesk(noticeScope, grant, active, false, incoming).state, 'CANDIDATE')
  let calls = 0
  assert.deepEqual(externalImports(new URL('desk.ts', import.meta.url)), [])
  const io = recordGlobalIo(() => {
    assert.deepEqual(cancellationFromDesk(scope, active, authority, true, true, () => { calls++; return 'QC2' }), stop)
    assert.deepEqual(noticeFromDesk(noticeScope, grant, active, true, incoming), stop)
    const retry = { ...query, requestId: attempt.requestId, record: closed, currentRegistration: { ...live, enabled: false } }
    for (const response of [null, lookup({ ...retry, record: null }), lookup({ ...retry, available: false }),
      lookup({ ...retry, account: 'U2' }), lookup({ ...query, currentRegistration: retry.currentRegistration })])
      assert.deepEqual(confirmationFromDesk(scope, attempt, response), stop)
    assert.deepEqual(confirmationFromDesk(scope, attempt, lookup(retry)), { state: 'CLOSED' })
    const inactive = lookup({ ...query, currentRegistration: retry.currentRegistration })
    assert.deepEqual(noticeFromDesk(noticeScope, grant, inactive, false, incoming), stop)
  })
  assert.equal(calls, 0)
  assert.deepEqual(io, [])
})

test('P14 retains the attempt identity even if the original registration is inactive', () => {
  const inactive = lookup({ ...query, currentRegistration: { ...live, enabled: false } })
  assert.deepEqual(confirmationFromDesk(scope, { ...attempt, requestId: 'QP1' }, inactive), stop)
  for (const patch of [{ site: 'SOCIAL' as const }, { purpose: 'PROTECT' }, { caseId: 'C7' },
    { account: 'U2' }, { requestId: 'QC2' }, { target: 'Z2' }])
    assert.deepEqual(confirmationFromDesk(scope, { ...attempt, ...patch }, closed), stop)
})

test('P14 rejects revoked, inherited, empty or wrong-purpose authorities before issuing a number', () => {
  let calls = 0
  for (const invalid of [{ ...authority, active: false }, { ...authority, purpose: 'PROTECT' },
    { ...authority, grant: '' }, { ...authority, grant: '  ' }, Object.create(authority),
    { ...authority, get active() { return true } }]) {
    assert.deepEqual(cancellationFromDesk(scope, active, invalid, true, false,
      () => { calls++; return 'QC1' }), stop)
  }
  assert.equal(calls, 0)
})

test('P14 successful drafting only returns the cancellation body and does not touch monitored globals', () => {
  const io = recordGlobalIo(() => {
    assert.deepEqual(cancellationFromDesk(scope, active, authority, true, false, () => 'QC1'),
      { kind: 'CANCEL', ref: 'Z1', requestId: 'QC1' })
  })
  assert.deepEqual(io, [])
})

test('P14 uses current tab identity when drafting and checking a late response', () => {
  assert.deepEqual(cancellationFromDesk({ ...scope, session: 'S2' }, active, authority, true, false, () => 'QC1'), stop)
  assert.deepEqual(confirmationFromDesk({ ...scope, account: 'U2' }, attempt, closed), stop)
  assert.deepEqual(confirmationFromDesk(scope, Object.create(attempt), closed), stop)
})
