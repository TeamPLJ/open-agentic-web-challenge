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

test('demo views are site, purpose, login and epoch scoped, including the expiry instant', t => {
  let time = 1_000
  const start = (site: 'VIDEO' | 'SOCIAL') => spaces(site, 'https://desk.example', undefined,
    { now: () => time, endAt: 500_000 })
  const video = start('VIDEO'), social = start('SOCIAL')
  t.after(() => { video.close(); social.close() })
  const a = video.create()!.space, b = video.create()!.space
  const grant = video.issueView(a)!
  assert.equal(video.lookup(grant.view), a)
  assert.equal(social.lookup(grant.view), undefined)
  assert.equal(video.comparison(grant.view), undefined)
  assert.equal(video.lookup(video.authorize(a)!.scope), undefined)
  time += 300_001
  assert.equal(grant.expiresAt, a.loginUntil)
  assert.equal(video.lookup(grant.view), a)
  const v = video.issueView(a)!.view
  a.session.epoch++
  assert.equal(video.lookup(v), undefined)
  const next = video.issueView(a)!.view
  video.logout(a)
  assert.equal(video.lookup(next), undefined)
  assert.equal(video.issueView(a), undefined)
  video.signIn(a)
  const last = video.issueView(a)!.view, peer = video.issueView(b)!
  video.reset(a)
  assert.equal(video.lookup(last), undefined)
  assert.equal(video.lookup(peer.view), b)
  assert.equal(peer.expiresAt, 500_000)
  time = 500_000
  assert.equal(video.lookup(peer.view), undefined)
  assert.equal(video.lookup(grant.view), undefined)
  assert.equal(video.issueView(b), undefined)
})

test('112 view ends at login expiry when the demo runs longer', t => {
  let time = 1_000
  const site = spaces('SOCIAL', 'https://desk.example', undefined, { now: () => time, endAt: 9_000_000 })
  t.after(site.close)
  const account = site.create()!.space
  time += 360_000
  const grant = site.issueView(account)!
  assert.equal(grant.expiresAt, account.loginUntil)
  time = account.loginUntil - 1
  assert.equal(site.lookup(grant.view), account)
  time++
  assert.equal(site.lookup(grant.view), undefined)
  assert.equal(site.issueView(account), undefined)
})

test('U1 registrations, notice delivery, holds, timer events and cleanup never cross spaces', async t => {
  let clock = 5_000
  const store = spaces('SOCIAL', '', attachInbox, { now: () => clock, endAt: 1_000_000 })
  t.after(store.close)
  const a = store.create()!.space, b = store.create()!.space
  const events = [0,0]
  const enroll = async (s: Space, i: number) => {
    s.watchers.add({ write() { events[i]++ }, end() {} } as unknown as import('./http.ts').Res)
    const input = { kind: 'PROTECT', ref: 'T1', requestId: 'QP' }
    const ref = (await request(s, 'protect', input, (await request(s, 'protect-context')).tag)).result.registration
    assert.ok(ref)
    const status = (await request(s,'status-context')).tag
    const tag = (await request(s,'cancel-context',{requestId:'QP'},status)).tag
    return { ref, tag, claim: async () => (await request(s,'notice-claim',{ref},tag)).result.events }
  }
  const first = await enroll(a,0)
  assert.deepEqual(b.route!.inbox.myRegistrations(b.session)?.rows, [])
  const other = await enroll(b,1)
  assert.ok(a.db.publish({identity:'AUTHOR',epoch:1},{service:'PHOTO',postId:'20'}))
  assert.equal((await first.claim()).length,1)
  assert.deepEqual(await other.claim(),[])
  const pair = {ref:first.ref,requestId:'QC'}
  const hold = await request(a,'cancel-reservation',pair,first.tag)
  assert.equal(hold.status,200)
  assert.equal(a.route!.inbox.cancelContext(a.session,'QP')?.view.pending,true)
  assert.equal(b.route!.inbox.cancelContext(b.session,'QP')?.view.pending,false)
  store.save(a)
  store.save(b)
  clock += 125_000
  store.runDue()
  assert.deepEqual(events,[1,0])
  store.reset(a)
  assert.equal(store.valid(b),true)
  assert.equal(b.route!.inbox.myRegistrations(b.session)?.rows.length,1)
  assert.deepEqual(events,[1,0])
})

test('local photo reapproval stays with the paired viewer and cannot revive a changed account', t => {
  let time = Date.now()
  t.mock.method(Date, 'now', () => time)
  const site = spaces('SOCIAL','https://desk.example',undefined,{endAt:time+5000000})
  t.after(site.close)
  const a = site.create()!.space, b = site.create()!.space
  const view = site.issueView(a)!, photo = site.authorize(a)!
  assert.equal(site.pairPhoto(b,view.view,site.authorize(b)!),undefined)
  assert.equal(site.pairPhoto(a,view.view,site.authorize(b)!),undefined)
  const key = site.pairPhoto(a,view.view,photo)!
  const data = {consented:true,previousExpiry:photo.expiresAt}
  assert.equal(site.renewPhoto(key,{...data,previousExpiry:photo.expiresAt-1}),undefined)
  assert.equal(site.renewPhoto(key,data),false)
  time = photo.expiresAt
  const next = site.renewPhoto(key,data)
  assert.ok(next && next !== true)
  assert.ok(site.comparison(next.scope))
  assert.equal(site.lookup(view.view),a)
  assert.equal(site.renewPhoto(key,data),undefined)
  time = next.expiresAt
  a.session.epoch++
  assert.equal(site.renewPhoto(key,{...data,previousExpiry:time}),undefined)
})

test('a late photo renewal ends with its parent view', t => {
  let time = Date.now()
  t.mock.method(Date,'now',()=>time)
  const site=spaces('SOCIAL','https://desk.example',undefined,{endAt:time+5000000})
  t.after(site.close)
  const a=site.create()!.space
  const view=site.issueView(a)!, first=site.authorize(a)!
  const key=site.pairPhoto(a,view.view,first)!
  time=view.expiresAt-5000
  const renewed=site.renewPhoto(key,{consented:true,previousExpiry:first.expiresAt})
  assert.ok(renewed && renewed!==true)
  assert.equal(renewed.expiresAt,view.expiresAt)
  assert.ok(site.comparison(renewed.scope))
  time=view.expiresAt
  assert.equal(site.comparison(renewed.scope),undefined)
})
