import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { externalImports, recordGlobalIo } from '../../desk/testing/io-guard.ts'
import { prepareHash, solve } from './index.ts'

const input = { site: 'SOCIAL', purpose: 'HASH', type: 'NCII', consented: true, ref: 'H1' }
const stopped = { state: 'STOP' }
const expected = { kind: 'HASH', ref: 'H1', requestId: 'QH1' }

test('all four shared P11 cases keep their exact inputs and results', async () => {
  const cases = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 4)
  for (const c of cases) assert.deepEqual(solve(c.input), c.expected, c.scenario)
})

test('ineligible inputs never draw an ID, even if another declared reason could qualify', () => {
  let calls = 0
  const issue = () => { calls++; return 'QH1' }
  for (const patch of [
    { type: 'IMPERSONATION', types: ['NCII', 'IMPERSONATION'] }, { type: 'OTHER' },
    { types: [] }, { types: ['SYNTHETIC'] }, { types: ['NCII', 'OTHER'] }, { types: ['NCII', ,] },
    { types: 'NCII' }, { consented: false }, { consented: 'true' }, { consented: 1 },
    { site: 'VIDEO' }, { site: 'social' },
    ...['PROTECT', 'REPORT', 'COPY', 'FACE_PAST', 'NOTICE', 'STATUS'].map(purpose => ({ purpose })),
    ...['', 1, 'H0', 'H01', 'H1234567', 'H1 ', 'T1', 'Z1', 'data:,local', 'a'.repeat(64)].map(ref => ({ ref })),
  ]) assert.deepEqual(prepareHash({ ...input, ...patch }, issue), stopped)
  for (const k of Object.keys(input))
    assert.deepEqual(prepareHash(Object.fromEntries(Object.entries(input).filter(([key]) => key !== k)), issue), stopped)
  assert.deepEqual(prepareHash(Object.create(input), issue), stopped)
  assert.equal(calls, 0)
})

test('only a fresh issuer supplies the number and no material is copied, stored or sent', () => {
  let calls = 0
  const issue = () => { calls++; return 'QH1' }
  const source = Object.freeze({ ...input, types: ['NCII', 'SYNTHETIC'], issued: 'forged', photo: 'private' })
  assert.deepEqual(externalImports(new URL('desk.ts', import.meta.url)), [])
  const io = recordGlobalIo(() => {
    assert.deepEqual(prepareHash(source, issue), expected)
    assert.deepEqual(prepareHash({ ...source, type: 'SYNTHETIC', ref: 'H2' }, issue), { ...expected, ref: 'H2' })
    assert.deepEqual(prepareHash({ ...source, consented: false }, issue), stopped)
  })
  assert.deepEqual(io, [])
  assert.equal(calls, 2)
  for (const bad of ['', 'a b', null, 'https://sample.invalid', 1, 'a'.repeat(101)])
    assert.deepEqual(prepareHash(input, () => bad), stopped)
  assert.deepEqual(prepareHash(input, () => { throw Error('unavailable') }), stopped)
  assert.deepEqual(solve(input), stopped)
})
