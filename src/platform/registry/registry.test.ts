import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { decide, solve } from './index.ts'

const args = { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' }
const x = { args, account: 'U1', site: 'VIDEO', owner: 'U1', recordSite: 'VIDEO', recordRef: 'T1',
  type: 'SYNTHETIC', registered: false, previous: null, verified: true, registration: 'Z1', receipt: 'R1' }
const invalid = { code: 'INVALID', stored: 0 }

test('P15 matches all fourteen shared cases exactly', async () => {
  const rows = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(rows.length, 14)
  for (const row of rows) assert.deepEqual(solve(row.input), row.expected, row.scenario)
})

test('P15 rechecks the server record even for an identical cancellation', () => {
  const cancel = { kind: 'CANCEL', requestId: 'QC1', ref: 'Z1' }
  const reply = { site: 'VIDEO', registration: 'Z1', requestId: 'QC1', receiptId: 'R2',
    enabled: false, code: 'RESOLVED', revision: 1 }
  const previous = { site: 'VIDEO', args: cancel, owner: 'U1', reply }
  const repeated = { ...x, args: cancel, previous, recordRef: 'Z1' }
  let calls = 0
  const issue = () => ++calls
  const retry = (patch: object) => decide({ ...repeated, ...patch }, issue, issue)
  assert.deepEqual(retry({}), { stored: 0, reply })
  for (const patch of [{ owner: 'U2' }, { recordSite: 'SOCIAL' }, { recordRef: 'Z2' }])
    assert.deepEqual(retry(patch), { code: 'NOT_FOUND', stored: 0 })
  assert.deepEqual(retry({ registration: 'Z2' }), invalid)
  for (const patch of [{ registration: 'Z2' }, { requestId: 'QP1' }, { enabled: true },
    { receiptId: '' }, { code: 'PENDING' }, { revision: 2 }, { site: 'SOCIAL' }])
    assert.deepEqual(retry({ previous: { ...previous, reply: { ...reply, ...patch } } }),
      { code: 'CONFLICT', stored: 0 })
  assert.deepEqual(retry({ previous: { ...previous, reply: { ...reply, owner: 'U1' } } }), { stored: 0, reply })
  assert.equal(calls, 0)
})

test('P15 validates only own data before issuing numbers and stops on issuer failure', () => {
  let calls = 0
  const issue = () => ++calls
  const inherited = Object.assign(Object.create({ verified: true }), x)
  delete inherited.verified
  for (const v of [inherited, { ...x, verified: 1 }, { ...x, registered: undefined },
    { ...x, args: { ...args, approval: {} } }, { ...x, args: { ...args, [Symbol()]: true } },
    { ...x, args: Object.defineProperty({ ...args }, 'owner', { value: 'U1' }) },
    { ...x, args: { ...args, get ref() { calls++; return 'T1' } } }, { ...x, previous: undefined }])
    assert.deepEqual(decide(v, issue, issue), invalid)
  assert.equal(calls, 0)
  const fail = () => { throw Error() }
  assert.deepEqual(decide(x, fail, () => 'Z1'), invalid)
  assert.deepEqual(decide(x, issue, fail), invalid)
  assert.deepEqual(decide(x, issue, () => 'T1'), invalid)
  assert.equal(calls, 0)
  assert.deepEqual(solve({ ...x, receipt: 'bad id' }), invalid)
})

test('P15 enforces site and reason independently of the draft', () => {
  for (const site of ['SOCIAL', 'VIDEO']) for (const type of ['SYNTHETIC', 'IMPERSONATION', 'NCII', 'OTHER']) {
    const input = { ...x, site, recordSite: site, type }
    const enroll = type === 'SYNTHETIC' || (site === 'SOCIAL' && type === 'IMPERSONATION')
    const hash = site === 'SOCIAL' && (type === 'NCII' || type === 'SYNTHETIC')
    assert.equal(solve(input).stored, Number(enroll))
    assert.equal(solve({ ...input, recordRef: 'H1', args: { ...args, kind: 'HASH', ref: 'H1' } }).stored, Number(hash))
  }
})
