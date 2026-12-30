import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dedupCandidate } from '../../desk/candidates/dedup-candidate.ts'
import { updateCard } from '../../desk/card/update-card.ts'
import { checkEligibility } from '../../desk/eligibility/check-eligibility.ts'
import { checkEvidence } from '../../desk/evidence/check-evidence.ts'
import { selectDraftTarget } from '../../desk/selection/select-draft-target.ts'
import { shareAnswers } from '../../desk/questions/share-answers.ts'
import { recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { Library } from '../fixtures/catalog.ts'
import { solve as readVideo } from '../video-mcp/index.ts'
import { selectForm } from './index.ts'

const intake = {
  caseId: 'C6', subject: 'SELF_ADULT', region: 'US', intimate: true,
  type: 'NCII', types: ['NCII', 'SYNTHETIC'],
}

test('P05 → D08–D10 → P06 → D11: two videos share a description, never their scene times', () => {
  const eligible = checkEligibility(intake)
  assert.ok('subject' in eligible)
  const statement = { id: 'E1', revision: 1, targets: ['VIDEO/51', 'VIDEO/52'], change: 'voice replaced' }
  const bound = checkEligibility({ ...intake, statement, person: 'U1' })
  assert.ok('claim' in bound)
  const library = new Library('VIDEO')
  const channel = readVideo({ action: 'lookup_profile', alias: 'demo', rows: library.rows() })
  assert.ok('posts' in channel)
  const batch = dedupCandidate({ ...channel, caseId: bound.caseId, active: true, rows: [], issuedList: ['A1', 'A2'] })
  assert.ok('rows' in batch)
  const targets = channel.posts.map((publication, i) => {
    const row = batch.rows[i]
    const inputFacts = { ...bound, ...row, site: channel.site, types: eligible.types, publication }
    assert.deepEqual(checkEvidence(inputFacts), { state: 'HOLD' })
    const evidence = checkEvidence(inputFacts, undefined, { change: statement.change })
    assert.ok('qualified' in evidence)
    const previewRef = library.preview(publication).previewRef
    const input = { ...row, ...evidence, previewRef, type: 'SYNTHETIC' }
    assert.deepEqual(selectDraftTarget({ ...input, version: row.version + 1 }), { state: 'HOLD' })
    const target = selectDraftTarget(input)
    assert.ok('qualified' in target)
    assert.deepEqual(selectForm(eligible, { ...target, caseId: 'C7' }), { state: 'GUIDANCE' })
    assert.deepEqual(selectForm({ ...eligible, types: ['NCII'] }, target), { state: 'GUIDANCE' })
    const plan = selectForm(eligible, target)
    assert.ok('formId' in plan && plan.formId === 'Y1')
    assert.ok(plan.local.includes('change')) // D10 chose SYNTHETIC even though D02 started with NCII.
    const answers = i === 0 ? { description: 'same incident', timeRange: '00:50' } : {}
    return { ...target, ...plan, target: target.service + '/' + target.postId, answers }
  })
  const result = shareAnswers({ targets })
  assert.ok('targets' in result)
  assert.deepEqual(result.targets[1].answers, { description: 'same incident' })
  assert.deepEqual(result.questions.filter(q => q.field === 'timeRange'), [{ field: 'timeRange', targets: ['VIDEO/52'] }])
  assert.deepEqual(result.questions.filter(q => q.field === 'capacity'), [{ field: 'capacity', targets: ['VIDEO/51', 'VIDEO/52'] }])
})

test('D11 keeps a confirmed false and asks for local capacity on each impersonation form', () => {
  const eligible = checkEligibility({ ...intake, types: ['NCII', 'IMPERSONATION'] })
  assert.ok('subject' in eligible)
  const targets = [
    ['PROFILE', '18', 'NCII'], ['PROFILE', '17', 'IMPERSONATION'], ['PHOTO', '17', 'IMPERSONATION'],
    ['PHOTO', '19', 'NCII'],
  ].map(([service, postId, type], i) => {
    const target = selectDraftTarget({
      key: ['C6', 'SOCIAL', service, postId], candidate: 'A' + (i + 1), version: 1, type, reasons: [type],
      previewRef: '/preview/' + service + '/' + postId + '/1', basisFor: 'A' + (i + 1), basisVersion: 1,
      qualified: true, person: 'U1', facts: 'E1', evidenceVersion: 1,
    })
    assert.ok('qualified' in target)
    const plan = selectForm(eligible, target)
    assert.ok('formId' in plan)
    // The caller already knows the selected reason and post number.
    const answers = plan.formId === 'F1' ? { consent: false, kind: target.type }
      : plan.formId === 'I1' ? { subject: 'SELF' } : { profile: target.postId }
    return { ...target, ...plan, target: service + '/' + postId, answers }
  })
  assert.deepEqual(targets.map(t => t.formId), ['F1', 'F2', 'I2', 'I1'])
  const result = shareAnswers({ targets })
  assert.ok('targets' in result)
  assert.equal(result.targets[0].answers.consent, false)
  assert.equal(result.questions.some(q => ['consent', 'kind', 'profile', 'subject'].includes(q.field)), false)
  assert.deepEqual(result.questions.filter(q => q.field === 'capacity').map(q => q.targets),
    [['PROFILE/18'], ['PROFILE/17'], ['PHOTO/17']])
})

test('D10 video impersonation has no automatic form and can be reported to D13 without a receipt', () => {
  const eligible = checkEligibility({ ...intake, types: ['NCII', 'IMPERSONATION'] })
  assert.ok('subject' in eligible)
  const target = selectDraftTarget({
    key: ['C6', 'VIDEO', 'VIDEO', '53'], candidate: 'A1', version: 1,
    type: 'IMPERSONATION', reasons: ['IMPERSONATION'], previewRef: '/preview/VIDEO/53/1',
    basisFor: 'A1', basisVersion: 1, qualified: true, person: 'U1', facts: 'E1', evidenceVersion: 1,
  })
  assert.ok('qualified' in target)
  assert.deepEqual(recordGlobalIo(() => {
    assert.deepEqual(selectForm(eligible, target), { state: 'GUIDANCE' })
  }), [])
  // Illustrative caller mapping for this specific unsupported pair, not every GUIDANCE.
  const item = { target: target.service + '/' + target.postId, outcome: 'UNAVAILABLE', reasonCode: 'NO_SUPPORTED_FORM' }
  assert.deepEqual(updateCard({ entries: [], investigation: [item] }), {
    report: { counts: { UNAVAILABLE: 1 }, items: [item], receipts: [] }, deletionVerified: false,
  })
})

test('recheck the current eligibility even for an unchanged D10 target', () => {
  const eligible = checkEligibility(intake)
  assert.ok('subject' in eligible)
  const input = {
    candidate: 'A1', version: 1, type: 'NCII', reasons: ['NCII'], basisFor: 'A1',
    basisVersion: 1, qualified: true, person: 'U1', facts: 'E1', evidenceVersion: 1,
  }
  for (const service of ['PROFILE', 'PHOTO']) {
    const target = selectDraftTarget({ ...input, key: ['C6', 'SOCIAL', service, '17'], previewRef: '/preview/' + service + '/17/1' })
    assert.ok('qualified' in target)
    assert.ok('formId' in selectForm(eligible, target))
    if (service === 'PROFILE') {
      for (const intimate of [false, null]) assert.deepEqual(selectForm({ ...eligible, intimate }, target), { state: 'GUIDANCE' })
    }
    // @ts-expect-error D02 only permits US. Simulate stale data at the JS boundary.
    assert.deepEqual(selectForm({ ...eligible, region: 'KR' }, target), { state: 'GUIDANCE' })
  }
})
