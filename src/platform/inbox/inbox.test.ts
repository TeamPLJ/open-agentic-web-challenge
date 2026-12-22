import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accept, solve } from './index.ts'
const body = { postId: '51', formId: 'Y1', category: 'NCII', requestId: 'QV1' }
const input = {
  site: 'VIDEO',
  account: 'U1',
  verified: true,
  body,
  previous: null,
  pendingTargets: [],
  rows: [{ service: 'VIDEO', postId: '51', version: 1 }],
}
test('a malformed issued receipt cannot create an unreplayable report', () => {
  for (const id of [null, 'invalid number', '/Q2', 'R.123', '한글', 'R'.repeat(101), 'p@example.invalid']) {
    assert.deepEqual(
      accept(input, () => id),
      { stored: 0, code: 'INVALID' },
    )
  }
})
test('one immutable receipt for one body; denied requests cannot increment the issuer', () => {
  let n = 0
  const issue = () => 'R' + ++n
  const created = accept(input, issue)
  if (!('reply' in created)) assert.fail()
  const previous = { site: 'VIDEO', owner: 'U1', body, reply: { ...created.reply, private: 'redacted' } }
  const replay = accept({ ...input, previous, rows: [] }, issue)
  assert.deepEqual(replay, { reply: created.reply, stored: 0 })
  assert.deepEqual(accept({ ...input, previous, body: { ...body, category: 'SYNTHETIC' } }, issue), {
    code: 'CONFLICT',
    stored: 0,
  })
  for (const patch of [
    { verified: 'true' },
    { body: { ...body, postId: 51 } },
    { body: { ...body, formId: 'F1' } },
    { body: { ...body, version: 1 } },
    { rows: [...input.rows, ...input.rows] },
    { pendingTargets: [{}] },
    { previous: { ...previous, owner: 'U2' } },
  ]) {
    assert.equal(accept({ ...input, ...patch }, issue).stored, 0)
  }
  assert.equal(n, 1)
})

test('all ten original P08 cases match exactly', () => {
  const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 10)
  for (const { scenario, input, expected } of cases) assert.deepEqual(solve(input), expected, scenario)
})

test('issuer failure cannot acknowledge a write and a corrupted receipt cannot be replayed', () => {
  assert.deepEqual(accept(input, () => { throw Error('no receipt') }), { code: 'INVALID', stored: 0 })
  const previous = { owner: 'U1', site: 'VIDEO', body }
  const first = { site: 'VIDEO', requestId: 'QV1', receiptId: 'R1', code: 'PENDING', revision: 1 }
  for (const patch of [{ revision: 2 }, { requestId: 'Q2' }, { site: 'SOCIAL' }, { code: 'RESOLVED' }]) {
    const result = accept({ ...input, previous: { ...previous, reply: { ...first, ...patch } } }, () => assert.fail())
    assert.deepEqual(result, { code: 'CONFLICT', stored: 0 })
  }
})
