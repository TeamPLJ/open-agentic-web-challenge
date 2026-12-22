import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Entry } from '../../desk/card/entry.ts'
import { updateCard } from '../../desk/card/update-card.ts'
import { decideFollowup } from '../../desk/followup/decide-followup.ts'
import { solve } from './index.ts'
const record = { site: 'VIDEO', requestId: 'QV1', receiptId: 'RV1', code: 'PENDING', revision: 1 }
const body = { postId: '51', requestId: 'QV1', formId: 'Y1', category: 'NCII' }
const input = {
  record,
  original: body,
  service: 'VIDEO',
  postId: '51',
  authorized: true,
  transition: 'NEED_INFO',
  missing: ['timeRange'],
}
test('only original fields and explicit operator transitions, no question survives completion', () => {
  for (const patch of [
    { missing: ['timeRange', 'timeRange'] },
    { missing: ['change'] },
    { missing: ['secret'] },
    { authorized: 1 },
    { original: { ...body, requestId: 'QX' } },
    { service: 'PHOTO' },
  ])
    assert.deepEqual(solve({ ...input, ...patch }), { code: 'INVALID' })
  const ask = solve(input)
  assert.equal(ask.code, 'NEED_INFO')
  assert.deepEqual(solve({ ...input, record: ask, transition: 'RESOLVED' }), { code: 'INVALID' })
  const reopened = solve({ ...input, record: ask, transition: 'PENDING' })
  assert.deepEqual(reopened, { ...record, revision: 3 })
  const closed = solve({ ...input, record: reopened, transition: 'RESOLVED' })
  assert.deepEqual(closed, { ...record, code: 'RESOLVED', revision: 4 })
  assert.deepEqual(solve({ ...input, record: closed }), { code: 'INVALID' })
})

test('all nine published examples, including the short NEED_INFO record', async () => {
  const { readFile } = await import('node:fs/promises')
  const cases = JSON.parse(await readFile(new URL('cases.json', import.meta.url), 'utf8'))
  assert.equal(cases.length, 9)
  for (const { input, expected, scenario } of cases) assert.deepEqual(solve(input), expected, scenario)
})

test('the original site, fields, position and safe revision are required even on resume or close', () => {
  const ask = solve(input)
  const resume = { ...input, record: ask, transition: 'PENDING' }
  for (const bad of [
    { ...input, transition: 'RESOLVED', postId: '52' },
    { ...input, missing: Array(1) },
    { ...input, record: { ...record, site: 'SOCIAL' } },
    { ...input, record: { ...record, revision: Number.MAX_SAFE_INTEGER } },
    { ...input, record: { ...record, registration: 'X1' } },
    { ...input, original: { ...body, answers: [] } },
    { ...resume, record: { ...ask, service: 'PROFILE' } },
    { ...resume, record: { ...ask, missing: ['change'] } },
    { ...resume, record: { ...ask, postId: '52' } },
    { ...resume, record: { ...ask, revision: 1 } },
  ]) assert.deepEqual(solve(bad), { code: 'INVALID' })
})

test('each form only requests its own fields and the desk prepares without transmitting', () => {
  for (const [site, service, formId, category, field] of [
    ['SOCIAL', 'PROFILE', 'F1', 'NCII', 'ageAtCreation'], ['SOCIAL', 'PROFILE', 'F2', 'IMPERSONATION', 'displayName'],
    ['SOCIAL', 'PHOTO', 'I1', 'SYNTHETIC', 'relationship'], ['SOCIAL', 'PHOTO', 'I2', 'IMPERSONATION', 'userName'],
    ['VIDEO', 'VIDEO', 'Y1', 'SYNTHETIC', 'change'], ['VIDEO', 'VIDEO', 'Y1', 'NCII', 'timeRange'],
  ]) {
    const missing = [field]
    const x = { ...input, record: { ...record, site }, original: { ...body, formId, category }, service, missing }
    const entry = solve(x)
    missing[0] = 'forbidden'
    assert.equal(entry.code, 'NEED_INFO')
    assert.deepEqual(entry.missing, [field])
    assert.deepEqual(solve(x), { code: 'INVALID' })
    const target = service + '/51'
    assert.deepEqual(decideFollowup({ entry, site, requestId: 'QV1', target }),
      { next: 'PREPARE_SUPPLEMENT', write: false, target, missing: [field] })
  }
})

test('D13 replaces the whole receipt and D14 ignores a late request for details after closure', () => {
  const ask = solve(input)
  const resumed = solve({ ...input, record: ask, transition: 'PENDING' })
  const closed = solve({ ...input, record: resumed, transition: 'RESOLVED' })
  const pair = { site: 'VIDEO', requestId: 'QV1' }
  const base = { caseId: 'C6', sites: ['VIDEO'], attempts: [pair], accountVerified: true, waiting: [] }
  let entries: Entry[] = []
  for (const [i, response] of [record, ask, resumed, closed, ask].entries()) {
    const card = updateCard({ ...base, entries, response })
    assert.ok('entries' in card)
    entries = card.entries
    assert.equal(entries.length, 1)
    const [entry] = entries
    assert.equal(entry.revision, Math.min(i + 1, 4))
    assert.deepEqual(entry.missing, i === 1 ? ['timeRange'] : undefined)
    assert.equal(card.deletionVerified, false)
    const step = decideFollowup({ ...pair, entry, target: 'VIDEO/51' })
    assert.ok('next' in step)
    assert.equal(step.next, ['WAIT', 'PREPARE_SUPPLEMENT', 'WAIT', 'VERIFY', 'VERIFY'][i])
    assert.equal(step.write, false)
  }
})
