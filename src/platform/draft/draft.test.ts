import { test } from 'node:test'
import assert from 'node:assert/strict'
import { solve as forms } from '../forms/index.ts'
import { prepareDraft, solve } from './index.ts'
const row = { service: 'VIDEO', postId: '51', version: 1, duration: 60 } as const
const answers = {
  position: 'VIDEO',
  capacity: 'SELF',
  description: '가상 답',
  medium: 'IMAGE',
  timeRange: '00:12',
}
const draft = {
  service: 'VIDEO',
  postId: '51',
  formId: 'Y1',
  directOnly: false,
  verified: true,
  type: 'NCII',
  fields: ['capacity', 'description', 'position', 'medium', 'timeRange'],
  answers,
}
test('Y1 input without matching length or version cannot draw an ID', () => {
  let calls = 0
  const issue = () => {
    calls++
    return 'QV1'
  }
  for (const posts of [
    [],
    [row, row],
    [{ ...row, duration: undefined }],
    [{ ...row, version: 2 }],
    [{ ...row, postId: '52' }],
  ]) {
    assert.deepEqual(prepareDraft({ ...draft, duration: 60 }, row, posts, issue), {
      state: 'INVALID',
      write: false,
    })
  }
  for (const timeRange of [
    '01:00',
    '00:65',
    '0:01',
    '00:5',
    '００:１２',
    '12',
    12,
    0,
    true,
    '-00:01',
    '00:60',
    '00:59 ',
  ]) {
    assert.deepEqual(prepareDraft({ ...draft, answers: { ...answers, timeRange } }, row, [row], issue), {
      state: 'INVALID',
      write: false,
      missing: ['timeRange'],
      target: 'VIDEO/51',
    })
  }
  for (const timeRange of [null, '', ' ', undefined])
    assert.deepEqual(prepareDraft({ ...draft, answers: { ...answers, timeRange } }, row, [row], issue), {
      state: 'NEED_INPUT',
      write: false,
      missing: ['timeRange'],
      target: 'VIDEO/51',
    })
  assert.equal(calls, 0)
  for (const timeRange of ['00:00', '00:59'])
    assert.deepEqual(prepareDraft({ ...draft, answers: { ...answers, timeRange } }, row, [row], issue), {
      postId: '51',
      formId: 'Y1',
      category: 'NCII',
      requestId: 'QV1',
    })
  assert.equal(calls, 2)
})
test('P06 Y1 order, no unfounded change, private extras, or ID injection', () => {
  const form = forms({
    service: 'VIDEO',
    site: 'VIDEO',
    type: 'SYNTHETIC',
    subject: 'SELF_ADULT',
    qualified: true,
    region: 'US',
  })
  if ('state' in form) assert.fail()
  const sample = { ...draft, type: 'SYNTHETIC', fields: form.common.concat(form.local), issued: 'caller' }
  for (const change of ['모름', ' 미확인 ', '', undefined]) {
    const result = solve({ ...sample, answers: { ...answers, change } })
    assert.ok('state' in result && result.missing?.includes('change'))
  }
  assert.deepEqual(solve({ ...sample, answers: { ...answers, change: '변경', extra: 'no' } }), {
    state: 'INVALID',
    write: false,
  })
  const out = prepareDraft(
    { ...sample, answers: { ...answers, change: '가상 장면의 배경 변경' } },
    row,
    [row],
    () => 'NEW',
    '가상 장면의 배경 변경',
  )
  assert.deepEqual(out, { postId: '51', formId: 'Y1', category: 'SYNTHETIC', requestId: 'NEW' })
})

test('all 24 unmodified #40 cases return exactly the specified fields', async () => {
  const { readFile } = await import('node:fs/promises')
  const cases = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 24)
  for (const { input, expected, scenario } of cases) assert.deepEqual(solve(input), expected, scenario)
})

test('direct submission, malformed metadata and unconfirmed changes draw no number', () => {
  let draws = 0
  const issue = () => { draws++; return 'Q1' }
  const invalid = { state: 'INVALID', write: false }
  assert.deepEqual(prepareDraft({ ...draft, directOnly: true }, row, [row], issue), { state: 'GUIDANCE', write: false })
  assert.deepEqual(prepareDraft({ ...draft, directOnly: true }, row, [], issue), invalid)
  assert.deepEqual(prepareDraft({ ...draft, version: 2 }, row, [row], issue), invalid)
  // @ts-expect-error malformed metadata at the JS boundary
  assert.deepEqual(prepareDraft(draft, row, [null], issue), invalid)
  for (const change of [' UNKNOWN ', 'not sure', 'I don’t know', '모름', '미확인']) {
    const input = { ...draft, type: 'SYNTHETIC', fields: [...draft.fields.slice(0, -1), 'change', 'timeRange'],
      answers: { ...answers, change } }
    assert.deepEqual(prepareDraft(input, row, [row], issue), { ...invalid, missing: ['change'], target: 'VIDEO/51' })
  }
  assert.equal(draws, 0)
  for (const requestId of ['', 'private message', 'https://example.org'])
    assert.deepEqual(prepareDraft(draft, row, [row], () => requestId), invalid)
  assert.deepEqual(prepareDraft(draft, row, [row], () => { throw Error('unavailable') }), invalid)
})

test('invalid Y1 answers name the affected fields, not the original answers', () => {
  const fields = [...draft.fields.slice(0, -1), 'change', 'timeRange']
  let draws = 0
  for (const change of ['모름.', '잘 모르겠어요', false, 'Unknown…', '모르겠습니다', '잘   모르겠어요…', 'NOT  SURE?!', '...', 'Unknown！', '“Unknown”', '잘 모르겠음']) {
    const input = { ...draft, type: 'SYNTHETIC', fields,
      answers: { ...answers, position: 'PHOTO', medium: 'GIF', change } }
    assert.deepEqual(prepareDraft(input, row, [row], () => 'Q' + ++draws), {
      state: 'INVALID', write: false, missing: ['position', 'medium', 'change'], target: 'VIDEO/51',
    })
  }
  assert.equal(draws, 0)
})

const profile = { service: 'PROFILE', postId: '17', version: 2 } as const
const f1 = { ...draft, ...profile, formId: 'F1', fields: ['capacity', 'kind', 'consent', 'ageAtCreation'] }

test('F1 checks age before consent in both standalone and live calls for each supported reason', () => {
  let draws = 0
  const issue = () => 'Q' + ++draws
  const guidance = { state: 'GUIDANCE', write: false }
  const age = { target: 'PROFILE/17', missing: ['ageAtCreation'], write: false }
  const permission = { target: 'PROFILE/17', missing: ['consent'], write: false }
  for (const type of ['NCII', 'SYNTHETIC']) {
    const check = (answers: object, expected: object) => {
      const input = { ...f1, type, answers }
      assert.deepEqual(solve({ ...input, issued: 'Q1' }), expected)
      assert.deepEqual(prepareDraft(input, profile, [profile], issue), expected)
    }
    const base = { capacity: 'SELF', kind: type }
    check({}, { ...age, state: 'NEED_INPUT' })
    check({ ...base, consent: 'false' }, { ...age, state: 'NEED_INPUT' })
    for (const ageAtCreation of ['17', 17, false, 'UNKNOWN'])
      check({ ...base, ageAtCreation }, { ...age, state: 'INVALID' })
    check({ ageAtCreation: 'MINOR' }, guidance)
    for (const patch of [{}, { consent: true }, { consent: false }, { consent: 'false' }])
      check({ ...base, ageAtCreation: 'MINOR', ...patch }, guidance)

    const adult = { ...base, ageAtCreation: 'ADULT' }
    check(adult, { ...permission, state: 'NEED_INPUT' })
    for (const consent of ['true', 'false', 0, 1, [], {}])
      check({ ...adult, consent }, { ...permission, state: 'INVALID' })
    check({ ...adult, consent: true }, guidance)
    check({ ageAtCreation: 'ADULT', consent: false },
      { ...permission, state: 'NEED_INPUT', missing: ['capacity', 'kind'] })
    assert.equal(draws, 0)
    assert.deepEqual(solve({ ...f1, type, answers: { ...adult, consent: false }, issued: 'Q1' }),
      { postId: '17', formId: 'F1', category: type, requestId: 'Q1' })
  }
})

test('F1 rejects stale or inconsistent inputs before guidance or follow-up questions', () => {
  let draws = 0
  const issue = () => 'Q' + ++draws
  const invalid = { state: 'INVALID', write: false }
  for (const answers of [{}, { ageAtCreation: 'MINOR' }, { ageAtCreation: 'ADULT', consent: true }]) {
    const input = { ...f1, answers }
    for (const posts of [[], [profile, profile], [{ ...profile, version: 3 }]])
      assert.deepEqual(prepareDraft(input, profile, posts, issue), invalid)
    for (const patch of [
      { type: 'IMPERSONATION' }, { verified: false }, { formId: 'I1' }, { fields: ['ageAtCreation'] },
      { answers: { ...answers, capacity: 'OTHER' } }, { answers: { ...answers, kind: 'SYNTHETIC' } },
      { answers: { ...answers, extra: true } },
    ]) assert.deepEqual(prepareDraft({ ...input, ...patch }, profile, [profile], issue), invalid)
  }
  assert.equal(draws, 0)
})
