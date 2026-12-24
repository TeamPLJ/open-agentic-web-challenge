import { test } from 'node:test'
import assert from 'node:assert/strict'
import { solve } from './index.ts'
const record = {
  site: 'SOCIAL',
  requestId: 'A1',
  receiptId: 'R1',
  code: 'RESOLVED',
  revision: 2,
  registration: 'Z1',
  enabled: true,
}
const input = { site: 'SOCIAL', available: true, owner: 'U1', requestId: 'A1', record, account: 'U1' }
const live = { owner: 'U1', site: 'SOCIAL', registration: 'Z1', enabled: false }
test('live state wins, ownership is private and reads never increment revision', () => {
  for (const patch of [{ registration: 'Z2' }, { owner: 'U2' }, { site: 'VIDEO' }, { enabled: 1 }]) {
    assert.deepEqual(solve({ ...input, currentRegistration: { ...live, ...patch } }), { code: 'NOT_FOUND' })
  }
  for (let i = 0; i < 2; i++)
    assert.deepEqual(solve({ ...input, currentRegistration: live }), { ...record, enabled: false })
  assert.deepEqual(solve(input), { code: 'LOOKUP_FAILED' })
  assert.deepEqual(solve({ ...input, currentRegistration: undefined }), { code: 'LOOKUP_FAILED' })
  const disabled = { ...record, enabled: false }
  assert.deepEqual(
    solve({ ...input, record: disabled, currentRegistration: { ...live, enabled: true } }),
    disabled,
  )
  assert.equal(record.enabled, true)
  assert.equal(record.revision, 2)
  assert.deepEqual(solve({ ...input, account: 'U2' }), solve({ ...input, record: null }))
  assert.deepEqual(solve({ ...input, available: false }), { code: 'LOOKUP_FAILED' })
})

test('all ten shared examples, including registration, projection and missing records', async () => {
  const { readFile } = await import('node:fs/promises')
  const cases = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 10)
  for (const { input, expected, scenario } of cases) assert.deepEqual(solve(input), expected, scenario)
})

test('only the fields of a single form can be returned and the internal record stays isolated', () => {
  const base = { site: 'SOCIAL', requestId: 'A1', receiptId: 'R1', code: 'NEED_INFO', revision: 2 }
  const ask = { ...base, service: 'PHOTO', postId: '17', missing: ['userName'] }
  const row = { ...ask, owner: 'U1', answers: ['private'], history: [], internal: 'private' }
  const result = solve({ ...input, record: row })
  assert.deepEqual(result, ask)
  assert.ok('missing' in result)
  result.missing.push('profile')
  assert.deepEqual(row.missing, ['userName'])
  for (const patch of [
    { service: 'VIDEO' }, { postId: null }, { missing: ['description'] }, { missing: Array(1) },
    { missing: ['userName', 'subject'] }, { missing: ['userName', 'userName'] }, { revision: 1 },
    { revision: 1.5 }, { owner: 'U2' }, { requestId: 'A2' }, { site: 'VIDEO' }, { receiptId: '' },
  ]) assert.deepEqual(solve({ ...input, record: { ...row, ...patch } }), { code: 'NOT_FOUND' })
  assert.deepEqual(solve({ ...input, record: { ...row, revision: 3, code: 'PENDING' } }),
    { ...base, revision: 3, code: 'PENDING' })
})

test('B05 receipt-free replies require an owned REPORT record and an exact valid shape', () => {
  const pair = { site: 'SOCIAL', requestId: 'RQ_1' }
  const base = { ...input, ...pair, kind: 'REPORT' }
  for (const report of [
    { ...pair, code: 'AWAITING_CLOSE', expiresAt: 1_800_000_000_000 },
    { ...pair, code: 'RECEIVING' },
    { ...pair, code: 'NOT_ACCEPTED_FINAL' },
  ]) {
    const args = { ...base, record: report }
    assert.deepEqual(solve(args), report)
    for (const patch of [
      { account: 'U2' }, { owner: 'U2' }, { kind: 'HASH' }, { kind: undefined },
      { requestId: 'RQ_2' }, { site: 'VIDEO' }, { currentRegistration: live },
      { record: { ...report, receiptId: 'R1', revision: 1 } }, { record: { ...report, expiresAt: 0 } },
    ]) assert.deepEqual(solve({ ...args, ...patch }), { code: 'NOT_FOUND' })
    assert.deepEqual(solve({ ...args, available: false }), { code: 'LOOKUP_FAILED' })
  }
})
