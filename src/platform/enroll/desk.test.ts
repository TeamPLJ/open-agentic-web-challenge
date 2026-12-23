import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkEligibility, type HarmType } from '../../desk/eligibility/check-eligibility.ts'
import { issueGrant, type Consents } from '../../desk/grants/issue-grant.ts'
import { discardGrant } from '../../desk/grants/discard-grant.ts'
import { recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { approveDraft } from '../../desk/approval/approve-draft.ts'
import { hashFromDesk } from '../hash/desk.ts'
import type { Site } from '../common.ts'
import { enrollmentFromDesk } from './desk.ts'

function eligible(type: HarmType) {
  const result = checkEligibility({ caseId: 'C6', subject: 'SELF_ADULT', region: 'US', intimate: null,
    type, types: ['NCII', 'SYNTHETIC', 'IMPERSONATION'] })
  assert.ok('types' in result)
  return result
}

function access(site: Site, consents: Partial<Consents>) {
  return issueGrant({ caseId: 'C6', sites: [site], grant: 'G1', purposes: ['PROTECT', 'HASH'], consents })
}

const material = { purpose: 'PROTECT', ref: 'T1', released: true }
const stop = { state: 'STOP' }
const declined = { ...stop, calls: 0 }

test('D02, D05, P12 and D12 allow independent protection only at supported destinations', () => {
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const grantRecord = access(site, { protect: true })
    assert.deepEqual(grantRecord.purposes, ['PROTECT'])
    for (const reason of ['SYNTHETIC', 'IMPERSONATION', 'NCII'] as const) {
      let calls = 0
      const ref = reason === 'IMPERSONATION' ? 'T2' : 'T1'
      const body = enrollmentFromDesk(eligible(reason), grantRecord, site, { purpose: 'PROTECT', ref },
        () => { calls++; return 'QP1' })
      if (reason === 'NCII' || (site === 'VIDEO' && reason === 'IMPERSONATION')) {
        assert.deepEqual(body, stop)
        assert.equal(calls, 0)
        continue
      }
      assert.equal(calls, 1)
      assert.deepEqual(body, { kind: 'PROTECT', ref, requestId: 'QP1' })
      const binding = { reason, caseId: 'C6', site, account: 'U1', session: 'S1', grant: 'G1',
        origin: site === 'SOCIAL' ? 'social.example' : 'video.example', purpose: 'PROTECT',
        action: 'protect', target: ref, version: 1, answerVersion: 1 }
      const x = { binding, body, grantRecord, postVersion: 1, restored: false, active: true, sent: false, approved: true }
      assert.deepEqual(approveDraft(x), { once: true, binding, body })
      for (const change of [{ approved: false }, { restored: true }, { sent: true }, { postVersion: 2 },
        { binding: { ...binding, target: 'T9' } }, { binding: { ...binding, action: 'submit_hash' } }])
        assert.deepEqual(approveDraft({ ...x, ...change }), declined)
    }
  }
})

test('no report or prior submission required: either, both or neither, with separate approvals', () => {
  const person = eligible('SYNTHETIC')
  for (const protect of [false, true]) for (const fingerprint of [false, true]) {
    const grantRecord = access('SOCIAL', { protect, fingerprint })
    const ids: string[] = []
    const issue = (id: string) => () => { ids.push(id); return id }
    const p = enrollmentFromDesk(person, grantRecord, 'SOCIAL', material, issue('QP1'))
    const h = hashFromDesk(person, grantRecord, 'SOCIAL', { purpose: 'HASH', ref: 'H2' }, issue('QH1'))
    assert.deepEqual(p, protect ? { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' } : stop)
    assert.deepEqual(h, fingerprint ? { kind: 'HASH', ref: 'H2', requestId: 'QH1' } : stop)
    assert.equal(ids.length, Number(protect) + Number(fingerprint))
    if (!protect || !fingerprint) continue
    const common = { reason: 'SYNTHETIC', caseId: 'C6', site: 'SOCIAL', account: 'U1', origin: 'social.example',
      session: 'S1', grant: 'G1', version: 1, answerVersion: 1 }
    const x = { grantRecord, postVersion: 1, restored: false, active: true, sent: false }
    for (const [body, other, action, target, purpose] of
      [[p, h, 'protect', 'T1', 'PROTECT'], [h, p, 'submit_hash', 'H2', 'HASH']] as const) {
      const binding = { ...common, action, target, purpose }
      assert.deepEqual(approveDraft({ ...x, binding, body, approved: true }), { once: true, binding, body })
      assert.deepEqual(approveDraft({ ...x, binding, body: other, approved: true }), declined)
      assert.deepEqual(approveDraft({ ...x, binding, body, approved: false }), declined)
    }
  }
})

test('unrelated permissions, stale grants and unusable K02 results never issue a number', () => {
  const person = eligible('SYNTHETIC')
  const grant = access('SOCIAL', { protect: true })
  const other = issueGrant({ caseId: 'C6', sites: ['SOCIAL'], grant: 'G2',
    purposes: ['FACE_PAST', 'HASH', 'NOTICE', 'REPORT', 'PROTECT'],
    consents: { pastFace: true, fingerprint: true, notice: true, report: true } })
  let calls = 0
  const issue = () => { calls++; return 'QP1' }
  for (const bad of [other, { ...grant, active: false }, { ...grant, sites: ['VIDEO'] },
    { ...grant, grant: '' }, { ...grant, caseId: 'C7' }, { ...grant, requestIds: ['Q1'] },
    { ...grant, purposes: ['PROTECT', 'STATUS'] as const, requestIds: ['Q1'] } as typeof grant])
    assert.deepEqual(enrollmentFromDesk(person, bad, 'SOCIAL', material, issue), stop)
  for (const bad of [undefined, { ...material, state: 'HOLD' }, { ...material, released: false },
    { ...material, purpose: 'FACE_PAST' }, { ...material, ref: 'H1' },
    { ...material, get ref() { throw Error('unreadable') } }])
    assert.deepEqual(enrollmentFromDesk(person, grant, 'SOCIAL', bad, issue), stop)
  assert.equal(calls, 0)
})

test('one case can request a copy check and protection for different declared reasons', () => {
  const grant = access('SOCIAL', { protect: true, fingerprint: true })
  const copyReason = eligible('NCII')
  const protectionReason = eligible('SYNTHETIC')
  assert.deepEqual(hashFromDesk(copyReason, grant, 'SOCIAL', { purpose: 'HASH', ref: 'H1' }, () => 'QH1'),
    { kind: 'HASH', ref: 'H1', requestId: 'QH1' })
  let issued = 0
  const issue = () => { issued++; return 'QP1' }
  assert.deepEqual(enrollmentFromDesk(copyReason, grant, 'SOCIAL', material, issue), stop)
  assert.deepEqual(enrollmentFromDesk(protectionReason, grant, 'SOCIAL', material, issue),
    { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' })
  assert.equal(issued, 1)
})

test('read the current D05 grant after discard, with no network or storage access', () => {
  const person = eligible('SYNTHETIC')
  const issued = access('VIDEO', { protect: true })
  let count = 0
  const issue = () => { count++; return 'QP1' }
  const io = recordGlobalIo(() => {
    const draft = enrollmentFromDesk(person, issued, 'VIDEO', material, issue)
    assert.deepEqual(draft, { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' })
    const current = discardGrant({ issued, derived: [draft], approvals: [], answers: [], revoked: [] })
    assert.deepEqual(current.derived, [])
    assert.deepEqual(enrollmentFromDesk(person, current.issued, 'VIDEO', material, issue), stop)
  })
  assert.deepEqual(io, [])
  assert.equal(count, 1)
})
