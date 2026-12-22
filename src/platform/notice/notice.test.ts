import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { solve } from './index.ts'

const notice = { site: 'VIDEO', service: 'VIDEO', postId: '51' }
const valid = { purpose: 'NOTICE', site: 'VIDEO', registration: 'Z1', enabled: true,
  consented: true, cancelling: false, noticeFor: 'Z1', notice }
const stop = { state: 'STOP' }

test('P13 preserves all six shared cases', async () => {
  const cases = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 6)
  for (const c of cases) assert.deepEqual(solve(c.input), c.expected, c.scenario)
})

test('P13 accepts only a single location at the registered site', () => {
  for (const service of ['PROFILE', 'PHOTO']) {
    const location = { site: 'SOCIAL', service, postId: '17' }
    assert.deepEqual(solve({ ...valid, site: 'SOCIAL', notice: location }),
      { state: 'CANDIDATE', write: false, clue: 'URL', ...location })
  }
  for (const patch of [{ site: 'SOCIAL' }, { service: 'PROFILE' }, { service: 'PHOTO' },
    { action: 'report' }, { url: 'https://other.example' }, { [Symbol()]: true },
    ...[51, '051', '51?token', '51/52', '', '1'.repeat(19)].map(postId => ({ postId }))])
    assert.deepEqual(solve({ ...valid, notice: { ...notice, ...patch } }), stop)
  for (const bad of [null, [notice], 'VIDEO/51', {}, { ...notice, postId: undefined }])
    assert.deepEqual(solve({ ...valid, notice: bad }), stop)
})

test('P13 rejects missing consent, stale protection, unknown cancellation and invalid registration', () => {
  for (const key of Object.keys(valid)) {
    const absent = { ...valid }
    Reflect.deleteProperty(absent, key)
    assert.deepEqual(solve(absent), stop)
  }
  for (const patch of [{ purpose: 'PUBLIC' }, { consented: 1 }, { consented: false }, { enabled: 'true' },
    { cancelling: 0 }, { cancelling: null }, { site: 'OTHER' },
    ...['', 'T1', 'Z', 'Z1 ', 'Z1?x', 1].map(registration => ({ registration, noticeFor: registration }))])
    assert.deepEqual(solve({ ...valid, ...patch }), stop)
})

test('P13 never reads executable fields or inherits consent', () => {
  const inherited = Object.assign(Object.create({ consented: true }), valid)
  delete inherited.consented
  assert.deepEqual(solve(inherited), stop)
  let reads = 0
  for (const postId of [() => ++reads === 1 ? '51' : '51?unexpected', () => { reads++; throw Error() }]) {
    const changing = Object.defineProperty({ ...notice }, 'postId', { get: postId })
    assert.deepEqual(solve({ ...valid, notice: changing }), stop)
  }
  assert.equal(reads, 0)
})
