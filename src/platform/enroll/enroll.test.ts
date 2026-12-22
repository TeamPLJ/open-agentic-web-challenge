import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { externalImports, recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { prepareEnrollment, solve } from './index.ts'

const input = { site: 'SOCIAL', purpose: 'PROTECT', type: 'SYNTHETIC', consented: true, ref: 'T1' }
const stopped = { state: 'STOP' }
const expected = { kind: 'PROTECT', ref: 'T1', requestId: 'QP1' }

test('all four shared P12 cases keep their exact inputs and results', async () => {
  const cases = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 4)
  for (const c of cases) assert.deepEqual(solve(c.input), c.expected, c.scenario)
})

test('P12 ineligible inputs never draw an ID, even if another declared reason could qualify', () => {
  let calls = 0
  const issue = () => { calls++; return 'QP1' }
  for (const patch of [
    { type: 'IMPERSONATION', site: 'VIDEO', types: ['SYNTHETIC', 'IMPERSONATION'] }, { type: 'OTHER' },
    { types: [] }, { types: ['IMPERSONATION'] }, { types: ['SYNTHETIC', 'OTHER'] }, { types: ['SYNTHETIC', ,] },
    { types: 'SYNTHETIC' }, { consented: false }, { consented: 'true' }, { consented: 1 },
    { site: 'UNKNOWN' }, { site: 'social' },
    ...['HASH', 'REPORT', 'COPY', 'FACE_PAST', 'NOTICE', 'STATUS'].map(purpose => ({ purpose })),
    ...['', 1, 'T0', 'T01', 'T1234567', 'T1 ', 'H1', 'Z1', 'data:,local', 'a'.repeat(64)].map(ref => ({ ref })),
  ]) assert.deepEqual(prepareEnrollment({ ...input, ...patch }, issue), stopped)
  for (const k of Object.keys(input))
    assert.deepEqual(prepareEnrollment(Object.fromEntries(Object.entries(input).filter(([key]) => key !== k)), issue), stopped)
  assert.deepEqual(prepareEnrollment(Object.create(input), issue), stopped)
  assert.equal(calls, 0)
})

test('P12: only a fresh issuer supplies the number and no material is copied, stored or sent', () => {
  let calls = 0
  const issue = () => { calls++; return 'QP1' }
  const source = Object.freeze({ ...input, types: ['SYNTHETIC', 'IMPERSONATION'], issued: 'forged', photo: 'private' })
  assert.deepEqual(externalImports(new URL('desk.ts', import.meta.url)), [])
  const io = recordGlobalIo(() => {
    assert.deepEqual(prepareEnrollment(source, issue), expected)
    assert.deepEqual(prepareEnrollment({ ...source, type: 'IMPERSONATION', ref: 'T2' }, issue), { ...expected, ref: 'T2' })
    assert.deepEqual(prepareEnrollment({ ...source, consented: false }, issue), stopped)
  })
  assert.deepEqual(io, [])
  assert.equal(calls, 2)
  for (const bad of ['', 'a b', null, 'https://sample.invalid', 1, 'a'.repeat(101)])
    assert.deepEqual(prepareEnrollment(input, () => bad), stopped)
  assert.deepEqual(prepareEnrollment(input, () => { throw Error('unavailable') }), stopped)
  assert.deepEqual(solve(input), stopped)
})
