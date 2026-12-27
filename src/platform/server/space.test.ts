import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { attachInbox } from '../inbox/http.ts'
import { spaces, type Space } from './space.ts'
import { Reply } from '../worker/transport.ts'
import { accounts } from '../fixtures/catalog.ts'

async function request(s: Space, path: string, data?: object, tag?: string) {
  const res = new Reply()
  const { session, stream } = s
  res.setHeader('X-Local-Session', stream + '.' + session.epoch)
  res.setHeader('X-Local-Account', accounts[session.identity].account)
  await s.route!({
    method: data ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'if-match': tag },
    async *[Symbol.asyncIterator]() { if (data) yield Buffer.from(JSON.stringify(data)) },
  }, res, '/work/' + path, session)
  return { status: res.status, tag: res.getHeader('etag'), result: JSON.parse(res.data!) }
}
async function status(s: Space, requestId: string) {
  return (await request(s, 'restore-status', { requestId }, (await request(s, 'status-context')).tag)).result
}
for (const site of ['SOCIAL', 'VIDEO'] as const) {
  const input = { postId: site === 'VIDEO' ? '51' : '17', formId: site === 'VIDEO' ? 'Y1' : 'F1', category: 'NCII' }
  test(site + ' SQLite isolates U1/Q1, preserves login proofs across restart and destroys only the reset space', async t => {
    const dir = mkdtempSync(join(tmpdir(), 'site-'))
    const file = join(dir, 'demo.sqlite')
    const start = () => spaces(site, '', attachInbox, { file, now: () => 1000, endAt: 900000 })
    let store = start()
    t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
    const a = store.create()!, b = store.create()!
    const data = { ...input, requestId: 'Q1' }
    const old = await request(a.space, 'context')
    const first = await request(a.space, 'report', data, old.tag)
    assert.equal(first.result.code, 'PENDING')
    assert.equal((await status(b.space, 'Q1')).code, 'NOT_FOUND')
    const second = await request(b.space, 'report', data, (await request(b.space, 'context')).tag)
    assert.equal(second.result.code, 'PENDING')
    assert.notEqual(second.result.receiptId, first.result.receiptId)
    assert.equal(store.find(a.key, b.login), undefined)
    store.save(a.space)
    store.save(b.space)
    store.close()
    const sql = new DatabaseSync(file)
    const records = JSON.stringify(sql.prepare('SELECT data FROM spaces').all())
    sql.close()
    for (const secret of [a.key, a.login, b.key, b.login, old.tag!.slice(1, -1)]) assert.ok(!records.includes(secret))
    store = start()
    const restored = store.find(a.key, a.login)!
    assert.deepEqual(await status(restored, 'Q1'), first.result)
    assert.equal((await request(restored, 'context')).tag, old.tag)
    store.logout(restored)
    assert.ok(!store.find(a.key, a.login))
    assert.ok(!store.valid(restored))
    const fresh = store.signIn(restored)
    assert.equal((await request(restored, 'report', data, old.tag)).status, 412)
    assert.deepEqual(await status(restored, 'Q1'), first.result)
    store.reset(restored)
    assert.throws(() => store.save(restored))
    store.close()
    store = start()
    assert.equal(store.find(a.key, fresh), undefined)
    assert.deepEqual(await status(store.find(b.key, b.login)!, 'Q1'), second.result)
  })
}

test('SQLite restart keeps the original tag and expiry job. At the end only cleanup may run', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'deadline-'))
  const file = join(dir, 'test.sqlite')
  let now = 100
  const endAt = 130000
  const start = () => spaces('VIDEO', '', attachInbox, { file, now: () => now, endAt })
  let store = start()
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const { space, key, login } = store.create()!
  const view = await request(space, 'context')
  const [a, b] = view.result.posts
  const issue = async (tag: string) => (await request(space, 'report-number', {}, tag)).result.requestId
  const first = await issue(a.reportTag), unused = await issue(b.reportTag)
  store.save(space)
  store.close()
  store = start()
  const restored = store.find(key, login)!
  const report = { postId: a.postId, formId: 'Y1', category: 'NCII', requestId: first }
  const reply = await request(restored, 'report', report, a.reportTag)
  assert.equal(reply.result.code, 'PENDING')
  assert.deepEqual((await request(restored, 'report', report, a.reportTag)).result, reply.result)
  store.save(restored)
  now += 120000
  store.runDue()
  store.runDue()
  assert.equal((await status(restored, unused)).code, 'NOT_ACCEPTED_FINAL')
  now = endAt - 1
  assert.ok(store.valid(restored))
  now = endAt
  assert.ok(!store.valid(restored))
  assert.ok(!store.create())
  store.runDue()
  now++
  assert.ok(!store.find(key, login))
  const db = new DatabaseSync(file)
  for (const table of ['spaces', 'jobs']) assert.equal(db.prepare('SELECT * FROM ' + table).all().length, 0)
  db.close()
})
