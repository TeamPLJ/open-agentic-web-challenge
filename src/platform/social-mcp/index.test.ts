import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { dedupCandidate } from '../../desk/candidates/dedup-candidate.ts'
import { replanAfterFailure } from '../../desk/replan/replan-after-failure.ts'
import { Library } from '../fixtures/catalog.ts'
import { lookup, readTool, solve } from './index.ts'

const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'))
for (const [i, fixture] of cases.entries()) {
  test('P04 #26 original case ' + (i + 1), () => {
    assert.deepEqual(solve(fixture.input), fixture.expected)
  })
}

const profile = { service: 'PROFILE', postId: '17' }
const photo = { service: 'PHOTO', postId: '17' }
const account = { alias: 'demo' }
test('public arguments cannot select both targets, inject rows or request private data', () => {
  for (const args of [{ ...account, ...profile }, { ...account, rows: [] }, { alias: '@demo' }, { alias: ' ' }])
    assert.equal(readTool('lookup_profile', args), undefined)
  for (const args of [{ ...account, ...photo }, { ...photo, postId: 17 }, { ...photo, postId: '017' },
    { ...photo, service: 'VIDEO' }, { ...photo, version: 1 }, { ...photo, caseId: 'C1' }])
    assert.equal(readTool('get_post_public', args), undefined)
  assert.equal(readTool('report', profile), undefined)
})

test('P01 to D08: the same number in another service is another candidate', () => {
  const rows = new Library('SOCIAL').rows()
  const candidates = [profile, photo].map((target, i) => {
    const post = solve({ ...target, rows })
    assert.ok(post.code === 'MATCH' && 'service' in post)
    assert.equal(post.alias, ['demo', 'tide'][i])
    return dedupCandidate({ caseId: 'C6', active: true, post, rows: [], issued: 'A' + (i + 1) })
  })
  assert.deepEqual(candidates.map(r => 'key' in r && r.key), [
    ['C6', 'SOCIAL', 'PROFILE', '17'], ['C6', 'SOCIAL', 'PHOTO', '17'],
  ])
  const list = solve({ ...account, rows })
  assert.ok(list.code === 'MATCH' && 'posts' in list)
  assert.equal(list.posts.length, 2)
  assert.ok(list.posts.every(p => p.alias === 'demo' && !('author' in p) && !('fixture' in p)))
  const batch = dedupCandidate({ caseId: 'C6', active: true, ...list, rows: [], issuedList: ['A1', 'A2'] })
  assert.ok('rows' in batch && batch.rows.length === 2)
})

test('keep public fields only and never pass through video rows', () => {
  const visible = { ...profile, version: 1, ...account, bio: 'Example', displayName: 'Demo' }
  const rows = [{ ...visible, fixture: 'private', author: 'internal', notes: 'secret', duration: 4 },
    { ...visible, service: 'VIDEO' }]
  assert.deepEqual(solve({ ...account, rows }), { code: 'MATCH', site: 'SOCIAL', posts: [visible] })
  assert.deepEqual(solve({ ...account, rows: rows.slice(1) }), { code: 'EMPTY' })
})

test('D07 stops on the original URL for missing and ambiguous posts', () => {
  const tool = readTool('get_post_public', profile)!
  const row = { ...profile, version: 2 }
  for (const rows of [undefined, [row, row], [null], [{ ...profile, version: 0 }], []]) {
    const { code } = lookup(tool, rows)
    assert.equal(code, rows?.length === 0 ? 'EMPTY' : 'LOOKUP_FAILED')
    assert.deepEqual(replanAfterFailure({ code, remaining: 1, allowed: ['SOCIAL'], tried: ['SOCIAL'] }),
      { state: 'STOP', calls: 0 })
  }
})

test('D07 may try Frame for an account authorized on both sites', () => {
  const { code } = solve({ ...account, rows: [] })
  assert.equal(code, 'EMPTY')
  assert.deepEqual(replanAfterFailure({ code, remaining: 1, allowed: ['SOCIAL', 'VIDEO'], tried: ['SOCIAL'] }),
    { state: 'REPLAN', site: 'VIDEO' })
})
