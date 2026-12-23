import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { checkEligibility } from '../../desk/eligibility/check-eligibility.ts'
import { externalImports, recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { formId, required, solve, supports } from './index.ts'

const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'))
for (const [i, fixture] of cases.entries()) {
  test('P06 #39 original case ' + (i + 1), () => {
    assert.deepEqual(solve(fixture.input), fixture.expected)
  })
}

const video = { site: 'VIDEO', service: 'VIDEO', type: 'NCII', subject: 'SELF_ADULT', region: 'US', qualified: true }
const profile = { ...video, site: 'SOCIAL', service: 'PROFILE', intimate: true }
const photo = { ...profile, service: 'PHOTO' }
const stop = { state: 'GUIDANCE' }

test('eligibility does not supply evidence, and unsupported reasons have no fallback', () => {
  const { qualified, ...withoutBasis } = video
  for (const input of [null, [], withoutBasis, Object.create(video), { ...video, type: 'IMPERSONATION' },
    { ...video, subject: 'OTHER' }, { ...video, region: 'us' }, { ...photo, site: 'VIDEO' },
    { ...photo, type: 'OTHER' }, { ...profile, service: 'VIDEO' }]) assert.deepEqual(solve(input), stop)
  for (const qualified of [null, undefined, 'true', 1, false]) assert.deepEqual(solve({ ...video, qualified }), stop)
  assert.equal(formId('constructor'), false)
  assert.equal(supports('Y1', 'IMPERSONATION'), false)
  assert.throws(() => required('Y1', 'IMPERSONATION'), RangeError)
})

test('D02 stops KR before lookup, standalone #39 retains the platform rules', () => {
  const input = { caseId: 'C6', types: ['NCII'], type: 'NCII', subject: 'SELF_ADULT', region: 'KR', intimate: true }
  assert.deepEqual(checkEligibility(input), { state: 'GUIDANCE', calls: 0 })
  assert.deepEqual(solve({ ...profile, region: 'KR' }), stop)
  assert.deepEqual(solve({ ...photo, region: 'KR' }), solve(photo))
  assert.deepEqual(solve({ ...video, region: 'KR' }), solve(video))
})

test('only F1 needs an explicit yes to the private image question', () => {
  for (const intimate of [undefined, null, 1, 'yes', false]) {
    assert.deepEqual(solve({ ...profile, intimate }), stop)
    assert.deepEqual(solve({ ...profile, intimate, type: 'IMPERSONATION' }), cases[5].expected)
    assert.deepEqual(solve({ ...photo, intimate, type: 'IMPERSONATION' }), cases[9].expected)
  }
})

test('each supported pair yields the same ordered fields for P07, without sharing arrays', () => {
  for (const [input, number] of [[profile, 4], [photo, 8], [video, 3]] as const)
    assert.deepEqual(solve({ ...input, type: 'SYNTHETIC' }), cases[number - 1].expected)
  for (const { input } of cases) {
    const plan = solve(input)
    if (!('formId' in plan)) continue
    assert.ok(supports(plan.formId, input.type))
    const fields = [...plan.common, ...plan.local]
    assert.deepEqual(required(plan.formId, input.type), fields)
    plan.local.push('unrelated')
    assert.deepEqual(required(plan.formId, input.type), fields)
  }
})

test('no network, browser storage, external dependencies or changes to input', () => {
  assert.deepEqual(externalImports(new URL('index.ts', import.meta.url)), [])
  assert.deepEqual(recordGlobalIo(() => {
    for (const { input } of cases) solve(Object.freeze(input))
  }), [])
})
