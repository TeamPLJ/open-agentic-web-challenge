import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { dedupCandidate } from '../../desk/candidates/dedup-candidate.ts'
import { replanAfterFailure } from '../../desk/replan/replan-after-failure.ts'
import { Library } from '../fixtures/catalog.ts'
import { solve } from './index.ts'

const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'))
for (const [i, fixture] of cases.entries()) {
  test('P05 #27 original case ' + (i + 1), () => {
    assert.deepEqual(solve(fixture.input), fixture.expected)
  })
}

const channel = { action: 'lookup_profile', alias: 'demo' }
const video = { service: 'VIDEO', postId: '51' }
const single = { action: 'get_post_public', ...video }
const row = { ...video, alias: 'demo', version: 1, duration: 60 }

test('one video is still a list and D08 accepts the site and code on the parent', () => {
  const result = solve({ ...single, rows: new Library('VIDEO').rows() })
  assert.ok('posts' in result)
  assert.equal(result.posts.length, 1)
  const batch = dedupCandidate({ ...result, caseId: 'C6', active: true, rows: [], issuedList: ['A1'] })
  assert.ok('rows' in batch)
  assert.deepEqual(batch.rows, [{ candidate: 'A1', key: ['C6', 'VIDEO', 'VIDEO', '51'], version: 1 }])
})

test('never copy timestamps, internal fields or another video’s length', () => {
  const edited = { ...video, postId: '52', alias: 'demo', version: 2 }
  const rows = [
    { ...row, timeRange: '00:50', fixture: 'only internal', author: 'U1' },
    { ...edited, timestamp: 50, internalTest: true },
    { ...row, service: 'PHOTO' }, { ...row, service: 'PROFILE' }, { ...row, alias: 'orbit', postId: '54' },
  ]
  assert.deepEqual(solve({ ...channel, rows }), { site: 'VIDEO', code: 'MATCH', posts: [row, edited] })
  assert.deepEqual(solve({ ...single, rows }), { site: 'VIDEO', code: 'MATCH', posts: [row] })
})

test('missing, ambiguous and invalid records are lookup failures', () => {
  for (const rows of [null, [row, row], [{ ...row, duration: 0 }], [{ ...row, version: -1 }],
    [{ ...row, duration: '60' }], [{ ...row, duration: 3.5 }]]) {
    assert.deepEqual(solve({ ...single, rows }), { code: 'LOOKUP_FAILED' })
  }
})

test('D07 stops on the original video URL when the video is absent', () => {
  const result = solve({ ...single, rows: [{ ...row, service: 'PHOTO' }] })
  assert.deepEqual(result, { code: 'EMPTY' })
  assert.deepEqual(replanAfterFailure({ code: result.code, remaining: 1, allowed: ['VIDEO'], tried: ['VIDEO'] }),
    { state: 'STOP', calls: 0 })
})

test('D07 may try Weave for an account authorized on both sites', () => {
  const { code } = solve({ ...channel, rows: [] })
  assert.equal(code, 'EMPTY')
  assert.deepEqual(replanAfterFailure({ code, remaining: 1, allowed: ['VIDEO', 'SOCIAL'], tried: ['VIDEO'] }),
    { state: 'REPLAN', site: 'SOCIAL' })
})

test('a channel and a single video cannot be mixed or used for a write', () => {
  for (const bad of [
    { ...single, alias: 'demo' }, { ...channel, postId: '51' }, { ...single, timeRange: '00:12' },
    { ...single, postId: '051' }, { ...single, postId: 51 }, { ...single, service: 'PHOTO' },
    { ...channel, alias: '@demo' }, { ...channel, action: 'protect' }, { ...channel, action: 'submit_hash' },
  ]) assert.deepEqual(solve({ ...bad, rows: [row] }), { code: 'UNSUPPORTED' })
})
