import test from 'node:test'
import assert from 'node:assert/strict'
import { solve } from './index.ts'

test('empty and non-object inputs hold without exposing any rows', () => {
  for (const v of [null, undefined, '', 0, false, [], true])
    assert.deepEqual(solve(v), { state: 'HOLD', rows: [] })
})
const attachment = { service: 'VIDEO', postId: '53', version: 1, fixture: 'clip53' }
const authorSession = { account: 'A', site: 'VIDEO', alias: 'demo' }
const input = {
  allowed: true,
  synthetic: true,
  rows: [{ service: 'VIDEO', postId: '51', version: 2 }],
  attachment,
  site: 'VIDEO',
  authorSession,
  role: 'AUTHOR',
  allowedFixtures: ['clip53'],
}
test('cannot publish without an authenticated channel or with a duplicate or foreign attachment', () => {
  for (const alias of [null, '', '  ', 'x'.repeat(31), '@demo', 'a/b'])
    assert.equal(solve({ ...input, authorSession: { ...authorSession, alias } }).state, 'HOLD')
  for (const patch of [{ account: ' ' }, { site: 'SOCIAL' }])
    assert.equal(solve({ ...input, authorSession: { ...authorSession, ...patch } }).state, 'HOLD')
  for (const patch of [
    { service: 'PHOTO' },
    { postId: 51 },
    { postId: '51' },
    { version: 2 },
    { account: 'fake' },
    { fixture: 'unknown' },
    { postId: '01' },
  ])
    assert.equal(solve({ ...input, attachment: { ...attachment, ...patch } }).state, 'HOLD')
  for (const patch of [
    { allowed: 1 },
    { synthetic: 'true' },
    { role: 'OPERATOR' },
    { allowedFixtures: 'clip53' },
  ])
    assert.equal(solve({ ...input, ...patch }).state, 'HOLD')
  assert.equal(solve(input).rows.length, 2)
  assert.equal(input.rows.length, 1)
})
test('only one unambiguous live version may be previewed', () => {
  const p = input.rows[0],
    other = { ...p, version: 3 }
  for (const rows of [[], [p, p], [other], [other, p]])
    assert.equal(solve({ allowed: true, synthetic: true, rows, preview: p }).previewRef, null)
  assert.equal(
    solve({ allowed: true, synthetic: true, rows: [p], preview: p }).previewRef,
    '/preview/VIDEO/51/2',
  )
})

// Shared P01 examples at service-design bc3298a, including the internal rows result.
test('all ten shared P01 examples match their full expected results', async () => {
  const { readFile } = await import('node:fs/promises')
  const cases = JSON.parse(await readFile(new URL('./cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 10)
  for (const { input, expected, scenario } of cases) assert.deepEqual(solve(input), expected, scenario)
})
