import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Inbox } from '../inbox/store.ts'
import { Library } from '../fixtures/catalog.ts'
import { updateCard } from '../../desk/card/update-card.ts'
import type { Entry } from '../../desk/card/entry.ts'
import { decideFollowup } from '../../desk/followup/decide-followup.ts'
import { issueGrant } from '../../desk/grants/issue-grant.ts'
import { solve } from './index.ts'

test('P10 reads P09 current state, D13 replaces older details and D14 never submits', () => {
  const inbox = new Inbox(new Library('VIDEO'))
  const viewer = { identity: 'VIEWER', epoch: 1 } as const
  const mod = { identity: 'OPERATOR', epoch: 1 } as const
  const pair = { site: 'VIDEO', requestId: 'QV1' }
  const input = { requestId: pair.requestId, postId: '51', formId: 'Y1', category: 'NCII' }
  const first = inbox.submit(viewer, input)
  assert.ok('reply' in first)
  const { receiptId } = first.reply
  const base = { caseId: 'C6', sites: [pair.site], accountVerified: true, attempts: [pair], waiting: [] }
  let entries: Entry[] = []
  for (const [i, transition] of ['PENDING', 'NEED_INFO', 'PENDING', 'RESOLVED'].entries()) {
    if (i) assert.equal(inbox.change(mod, { receiptId, revision: i, transition,
      missing: i === 1 ? ['description'] : [] }).code, transition)
    const before = inbox.original('U1', pair.requestId)
    const grant = issueGrant({ caseId: base.caseId, sites: base.sites, grant: 'G' + i, purposes: ['STATUS'],
      requestIds: [pair.requestId], consents: { statusCheck: true } })
    assert.ok(grant.active)
    const response = inbox.status(viewer, grant.requestIds[0])
    assert.deepEqual(response, before?.current)
    assert.deepEqual(inbox.original('U1', pair.requestId), before)
    const card = updateCard({ ...base, entries, response })
    assert.ok('entries' in card)
    entries = card.entries
    const [entry] = entries
    assert.equal(entry.receiptId, receiptId)
    assert.equal(entry.revision, i + 1)
    assert.deepEqual(entry.missing, i === 1 ? ['description'] : undefined)
    const step = decideFollowup({ ...pair, entry, target: 'VIDEO/51' })
    assert.ok('next' in step)
    assert.equal(step.next, ['WAIT', 'PREPARE_SUPPLEMENT', 'WAIT', 'VERIFY'][i])
    assert.equal(step.write, false)
  }
  for (const available of [false, true]) {
    const lookupCode = solve({ ...pair, available, record: null, account: 'U1' }).code
    const card = updateCard({ ...base, entries: [], requests: [pair], lookupCode })
    assert.ok('state' in card && 'write' in card)
    assert.equal(card.state, available ? 'VERIFY_ACCOUNT' : 'RETRY_CHECK')
    assert.equal(card.write, false)
  }
  assert.equal(inbox.size, 1)
})
