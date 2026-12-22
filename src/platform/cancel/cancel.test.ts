import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { prepareCancellation, solve } from './index.ts'

const input = { site: 'VIDEO', owner: 'U1', account: 'U1', purpose: 'CANCEL', consented: true,
  registration: 'Z1', enabled: true, pending: false, issued: 'QC1' }
const receipt = { site: 'VIDEO', registration: 'Z1', requestId: 'QC1', receiptId: 'RC1',
  revision: 1, enabled: false, code: 'RESOLVED' }
const stop = { state: 'STOP' }

test('P14 matches all seven shared cases exactly', async () => {
  const cases = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 7)
  for (const c of cases) assert.deepEqual(solve(c.input), c.expected, c.scenario)
})

test('P14 requires explicit cancellation consent and no unresolved attempt before issuance', () => {
  let issued = 0
  for (const patch of [{ purpose: 'NOTICE' }, { purpose: 'PROTECT' }, { site: 'OTHER' },
    { enabled: false }, { enabled: 1 }, { consented: false }, { consented: 1 }, { pending: true },
    { pending: null }, { pending: 0 }, { pending: undefined }, { confirmation: undefined },
    ...['T1', 'Z', 'Z1 ', 'H1', '', 1].map(registration => ({ registration }))])
    assert.deepEqual(prepareCancellation({ ...input, ...patch }, () => { issued++; return 'QC1' }), stop)
  assert.equal(issued, 0)
  for (const id of ['Z1', '', null, 'QC1 ', 'https://example.org', 'a'.repeat(101)])
    assert.deepEqual(prepareCancellation(input, () => id), stop)
  assert.deepEqual(prepareCancellation(input, () => { throw Error('unavailable') }), stop)
})

test('P14 does not inherit consent or run accessors on a shared input', () => {
  const inherited = Object.assign(Object.create({ consented: true }), input)
  delete inherited.consented
  assert.deepEqual(solve(inherited), stop)
  let reads = 0
  assert.deepEqual(solve({ ...input, get registration() { reads++; throw Error() } }), stop)
  assert.deepEqual(solve({ ...input, get confirmation() { reads++; return receipt } }), stop)
  assert.equal(reads, 0)
})

test('P14 completes an outstanding attempt only for its exact inactive receipt', () => {
  const pending = { ...input, pending: true }
  assert.deepEqual(solve({ ...pending, confirmation: receipt }), { state: 'CLOSED' })
  // A result arriving after consent was withdrawn does not initiate a new cancellation.
  assert.deepEqual(solve({ ...pending, consented: false, confirmation: receipt }), { state: 'CLOSED' })
  assert.deepEqual(solve({ ...pending, account: 'U2', confirmation: receipt }), stop)
  for (const patch of [{ site: 'SOCIAL' }, { requestId: 'QP1' }, { registration: 'Z2' }, { enabled: true },
    { enabled: 0 }, { revision: 0 }, { code: 'PENDING' }, { receiptId: '' }, { owner: 'U1' }])
    assert.deepEqual(solve({ ...pending, confirmation: { ...receipt, ...patch } }), stop)
  for (const confirmation of [null, undefined, {}, 'LOST'])
    assert.deepEqual(solve({ ...input, confirmation }), stop)
})
