import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkEligibility } from '../../desk/eligibility/check-eligibility.ts'
import { issueGrant } from '../../desk/grants/issue-grant.ts'
import { planNextAction } from '../../desk/planner/plan-next-action.ts'
import { approveDraft } from '../../desk/approval/approve-draft.ts'
import { hashFromDesk } from './desk.ts'

const grant = issueGrant({ caseId: 'C6', sites: ['SOCIAL'], grant: 'G1', purposes: ['HASH'],
  consents: { fingerprint: true } })
const copy = { ref: 'H1', purpose: 'HASH', released: true } // K01 shared fixture, no real copy module
const person = { caseId: 'C6', subject: 'SELF_ADULT', region: 'US', intimate: true, types: ['NCII', 'SYNTHETIC'] }

test('D02 and D05 permit a draft only, D12 independently checks the chosen destination and reference', () => {
  for (const type of person.types) {
    const eligible = checkEligibility({ ...person, type })
    assert.ok('types' in eligible)
    const ref = type === 'NCII' ? 'H1' : 'H2'
    const body = hashFromDesk(eligible, grant, 'SOCIAL', { ...copy, ref }, () => 'QH1')
    assert.deepEqual(body, { kind: 'HASH', ref, requestId: 'QH1' })
    const binding = { reason: type, caseId: 'C6', site: 'SOCIAL', account: 'U1', origin: 'social.example',
      session: 'S1', grant: 'G1', purpose: 'HASH', action: 'submit_hash', target: ref, version: 1, answerVersion: 1 }
    const x = { binding, body, grantRecord: grant, postVersion: 1, restored: false, active: true, sent: false }
    const stop = { state: 'STOP', calls: 0 }
    assert.deepEqual(approveDraft({ ...x, approved: false }), stop)
    assert.deepEqual(approveDraft({ ...x, approved: true, binding: { ...binding, target: 'H9' } }), stop)
    assert.deepEqual(approveDraft({ ...x, approved: true }), { once: true, binding, body })
  }
})

test('unrelated consents, inactive grants and missing synthetic references do not issue numbers', () => {
  const eligible = checkEligibility({ ...person, type: 'NCII' })
  assert.ok('types' in eligible)
  const other = issueGrant({ caseId: 'C6', sites: ['SOCIAL'], grant: 'G2', purposes: ['REPORT', 'HASH', 'PROTECT'],
    consents: { report: true, protect: true, pastFace: true } })
  let calls = 0
  const issue = () => { calls++; return 'QH1' }
  const stop = { state: 'STOP' }
  for (const bad of [other, { ...grant, active: false }, { ...grant, sites: ['VIDEO'] },
    { ...grant, caseId: 'C7' }, { ...grant, grant: '' }])
    assert.deepEqual(hashFromDesk(eligible, bad, 'SOCIAL', copy, issue), stop)
  for (const bad of [undefined, { state: 'HOLD', released: true }, { ...copy, state: 'HOLD' },
    { ...copy, released: false }, { ...copy, purpose: 'FACE_PAST' }, { ...copy, ref: 'T1' }])
    assert.deepEqual(hashFromDesk(eligible, grant, 'SOCIAL', bad, issue), stop)
  assert.deepEqual(hashFromDesk(eligible, { ...grant, sites: ['VIDEO'] }, 'VIDEO', copy, issue), stop)
  assert.equal(calls, 0)
  assert.deepEqual(hashFromDesk(eligible, grant, 'SOCIAL', { purpose: 'HASH', ref: 'H1' }, issue),
    { kind: 'HASH', ref: 'H1', requestId: 'QH1' })
  assert.equal(calls, 1)
})

test('D06 public investigation does not submit a copy', () => {
  for (const clue of ['COPY', 'submit_hash']) {
    const plan = planNextAction({ ...grant, purposes: ['ACCOUNT', 'PUBLIC', 'HASH'], site: 'SOCIAL', available: ['SOCIAL'], remaining: 1, clue })
    assert.deepEqual(plan, { state: 'REPLAN' })
  }
})

test('a grant carrying STATUS or existing request numbers cannot reserve a draft number', () => {
  const eligible = checkEligibility({ ...person, type: 'NCII' })
  assert.ok('types' in eligible)
  const mixed: typeof grant = { ...grant, grant: 'G3', purposes: ['HASH', 'STATUS'], requestIds: ['Q1'] }
  assert.equal(issueGrant({ ...mixed, consents: { fingerprint: true, statusCheck: true } }).active, false)
  // Still challenge P11 independently with an active mixed grant from an older caller.
  assert.ok(mixed.active)
  let calls = 0
  for (const scoped of [mixed, { ...mixed, requestIds: [] }, { ...grant, requestIds: ['Q1'] }]) {
    const result = hashFromDesk(eligible, scoped, 'SOCIAL', copy, () => { calls++; return 'QH1' })
    assert.deepEqual(result, { state: 'STOP' })
  }
  assert.equal(calls, 0)
})

test('a copy result whose reference cannot be read stops before issuance', () => {
  const eligible = checkEligibility({ ...person, type: 'NCII' })
  assert.ok('types' in eligible)
  let calls = 0
  const unreadable = { ...copy, get ref() { throw Error('unreadable') } }
  const result = hashFromDesk(eligible, grant, 'SOCIAL', unreadable, () => { calls++; return 'QH1' })
  assert.deepEqual(result, { state: 'STOP' })
  assert.equal(calls, 0)
})
