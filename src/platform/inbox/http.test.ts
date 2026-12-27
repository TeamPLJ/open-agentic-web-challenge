import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { test, type TestContext } from 'node:test'
import { createSite } from '../server/site.ts'
import { socialMcp } from '../social-mcp/server.ts'
import { videoMcp } from '../video-mcp/server.ts'
import { attachInbox } from './http.ts'
import type { DeliveryOptions } from './delivery.ts'
import type { Inbox } from './store.ts'

const data = { postId: '51', formId: 'Y1', category: 'NCII', requestId: 'Q1' }

async function start(t: TestContext, site: 'VIDEO' | 'SOCIAL' = 'VIDEO', options?: DeliveryOptions) {
  let inbox!: Inbox
  const { server, disconnect, ctx } = createSite(site, 80, '', site === 'VIDEO' ? videoMcp : socialMcp, db => {
    const route = attachInbox(db, options)
    inbox = route.inbox
    return route
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); disconnect() })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const { port } = addr
  async function send(path: string, payload?: object, headers = {}, duringUpload?: () => Promise<void>) {
    const req = request({
      hostname: '127.0.0.1', port, path: path === '/mcp' ? path : '/local/80/' + path, method: payload ? 'POST' : 'GET',
      headers: { host: '127.0.0.1', origin: ctx.origin, 'content-type': 'application/json', ...headers },
    })
    const response = once(req, 'response')
    const raw = JSON.stringify(payload)
    if (duringUpload) {
      const arrived = once(server, 'request')
      req.write(raw.slice(0, 1))
      await arrived
      await duringUpload()
      req.end(raw.slice(1))
    } else req.end(raw)
    const [res] = await response
    let text = ''
    for await (const chunk of res) text += chunk
    return { status: res.statusCode, headers: res.headers, result: text ? JSON.parse(text) : null }
  }
  const login = await send('session', {})
  const cookie: string = login.headers['set-cookie'][0].split(';')[0]
  const context = async (path = 'work/context') => {
    const view = await send(path, undefined, { cookie })
    assert.equal(view.status, 200)
    assert.ok(view.headers.etag)
    return { cookie, 'if-match': view.headers.etag }
  }
  async function reportHeaders(postId = '51', service = 'VIDEO', login = cookie) {
    const view = await send('work/context', undefined, { cookie: login })
    assert.equal(view.status, 200)
    const post = view.result.posts.find((p: { service: string; postId: string }) =>
      p.service === service && p.postId === postId)
    assert.match(post.reportTag, /^"[a-f0-9-]{36}"$/)
    return { cookie: login, 'if-match': post.reportTag as string }
  }
  async function relogin(epoch = 1) {
    const ended = await send('logout', { epoch }, { cookie })
    assert.equal(ended.status, 204)
    const space = ended.headers['set-cookie'][0].split(';')[0]
    const login = await send('continue', {}, { cookie: space })
    assert.equal(login.status, 204)
    const next = login.headers['set-cookie'][0].split(';')[0]
    assert.notEqual(next, cookie)
    return next
  }
  return { send, context, reportHeaders, db: ctx.db, inbox, relogin }
}

test('B05 issues only an opaque number and deadline for an empty viewer POST with a target tag', async t => {
  const { send, context, reportHeaders } = await start(t)
  const global = await context()
  const h = await reportHeaders()
  const { cookie } = h
  const view = await send('work/context', undefined, { cookie })
  assert.equal(view.result.alias, 'visitor')
  assert.equal(view.headers['x-local-account'], 'U1')
  assert.ok((await send('state', undefined, { cookie })).result.posts.every((p: object) => !('reportTag' in p)))
  const issue = (headers: object, value = {}) => send('work/report-number', value, headers)
  assert.equal((await issue({})).status, 403)
  assert.equal((await issue({ ...h, origin: 'https://other.invalid' })).status, 403)
  for (const bad of [global, { cookie }, await context('work/status-context'), { cookie, 'if-match': '*' }])
    assert.equal((await issue(bad)).status, 412)
  for (const invalid of [[], { postId: '51' }, { requestId: 'Q1' }, { approved: true }])
    assert.equal((await issue(h, invalid)).status, 400)

  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const issued = await issue(h)
  assert.equal(issued.status, 200)
  const { requestId } = issued.result
  assert.match(requestId, /^RQ_[a-f0-9-]{36}$/)
  assert.deepEqual(issued.result, { requestId, expiresAt: now + 120_000 })
  const other = await send('session', {})
  const second = await reportHeaders('51', 'VIDEO', other.headers['set-cookie'][0].split(';')[0])
  assert.notEqual(second['if-match'], h['if-match'])
  assert.equal((await issue({ ...h, cookie: second.cookie })).status, 412)
  for (const headers of [global, second, { ...h, cookie: second.cookie }, await reportHeaders('52')])
    assert.equal((await send('work/report', { ...data, requestId }, headers)).status, 412)
  for (const headers of [global, h]) {
    assert.equal((await send('work/report', { ...data, requestId: 'RQ_missing' }, headers)).status, 412)
    assert.equal((await send('work/report', { ...data, requestId, approval: true }, headers)).status, 412)
  }
  assert.equal((await send('work/report', data, h)).status, 412)
  const switched = await send('work/report-number', {}, h, async () => {
    await send('role', { identity: 'OPERATOR', epoch: 1 }, { cookie })
  })
  assert.equal(switched.status, 412)
  const operator = await send('work/context', undefined, { cookie })
  assert.ok(operator.result.posts.every((p: object) => !('reportTag' in p)))
  assert.equal((await issue(h)).status, 403)
  assert.deepEqual((await send('work/queue', undefined, { cookie })).result.queue, [])
})

test('B05 checks login and account again after upload and rejects inconsistent context', async t => {
  const { send, reportHeaders, db } = await start(t)
  const h = await reportHeaders()
  const { cookie } = h
  const { requestId } = (await send('work/report-number', {}, h)).result
  const body = { ...data, requestId }
  const reply = await send('work/report', body, h, async () => {
    await send('role', { identity: 'GUEST', epoch: 1 }, { cookie })
  })
  assert.equal(reply.status, 412)
  const guest = await send('work/context', undefined, { cookie })
  assert.equal(guest.headers['x-local-account'], 'U2')
  assert.equal(guest.result.alias, 'guest')
  assert.equal((await send('work/report', body, await reportHeaders())).status, 412)
  await send('role', { identity: 'VIEWER', epoch: 2 }, { cookie })
  for (const headers of [h, await reportHeaders()])
    assert.equal((await send('work/report', body, headers)).status, 412)
  const state = db.state.bind(db)
  t.mock.method(db, 'state', (session: Parameters<typeof state>[0]) => ({ ...state(session), alias: 'guest' }))
  assert.equal((await send('work/context', undefined, { cookie })).status, 403)
})

test('B05 target tags survive unrelated edits, reject stale first writes and replay the original receipt', async t => {
  const { send, reportHeaders, db, context } = await start(t)
  const mod = { identity: 'OPERATOR', epoch: 1 } as const
  const edit = (postId: string, version: number) =>
    assert.ok(db.moderate(mod, { service: 'VIDEO', postId, version }, 'REVISE'))
  const first = await reportHeaders()
  const second = await reportHeaders('52')
  const issue = async (h: typeof first) => (await send('work/report-number', {}, h)).result.requestId
  const report = { ...data, requestId: await issue(first) }
  const other = { ...data, postId: '52', requestId: await issue(second) }
  const result = await send('work/report', report, first, async () => edit('52', 1))
  assert.equal(result.result.code, 'PENDING')
  assert.deepEqual(await reportHeaders(), first)
  assert.notDeepEqual(await reportHeaders('52'), second)
  assert.equal((await send('work/report-number', {}, second)).status, 412)
  assert.equal((await send('work/report', other, second)).status, 412)
  const current = await reportHeaders('52')
  const pending = { ...other, requestId: await issue(current) }
  const stale = await send('work/report', pending, current, async () => edit('52', 2))
  assert.equal(stale.status, 412)
  edit('51', 1)
  assert.deepEqual((await send('work/report', report, first)).result, result.result)
  assert.deepEqual((await send('work/report', { ...report, postId: '52' }, first)).result,
    { code: 'CONFLICT', stored: 0 })
  assert.deepEqual((await send('work/status', { requestId: report.requestId }, await context('work/status-context'))).result,
    result.result)
  assert.equal((await send('work/report', { ...data, postId: '52' }, await context())).result.code, 'PENDING')
})

test('B05 uses the server clock after the final byte, including the exact 120-second boundary', async t => {
  const { send, reportHeaders } = await start(t)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const h = await reportHeaders()
  const issue = async () => (await send('work/report-number', {}, h)).result
  const a = await issue(), b = await issue()
  assert.notEqual(a.requestId, b.requestId)
  now = a.expiresAt - 1
  const late = await send('work/report', { ...data, requestId: a.requestId }, h, async () => { now++ })
  assert.equal(late.status, 412)
  now--
  assert.equal((await send('work/report', { ...data, requestId: a.requestId }, h)).status, 412)
  const c = await issue()
  now = c.expiresAt - 1
  const report = { ...data, requestId: c.requestId }
  const [one, two] = await Promise.all([send('work/report', report, h), send('work/report', report, h)])
  assert.equal(one.result.code, 'PENDING')
  assert.deepEqual(two.result, one.result)
  now++
  assert.deepEqual((await send('work/report', report, h)).result, one.result)
  assert.equal((await send('work/report', { ...data, requestId: b.requestId }, h)).status, 412)
})

test('concurrent deliveries reuse one receipt and block other numbers for the same open target', async t => {
  const { send, context } = await start(t)
  const headers = await context()
  const submit = (requestId: string) => send('work/report', { ...data, requestId }, headers)
  const deliveries = await Promise.all(Array.from({ length: 12 }, (_, i) => submit('Q' + (i % 3))))
  const accepted = deliveries.filter(x => x.result.code === 'PENDING')
  assert.equal(accepted.length, 4)
  const { requestId, receiptId } = accepted[0].result
  assert.ok(receiptId)
  for (const [i, { result, status }] of deliveries.entries()) {
    assert.equal(status, 200)
    assert.deepEqual(result, 'Q' + (i % 3) === requestId
      ? { requestId, site: 'VIDEO', receiptId, revision: 1, code: 'PENDING' }
      : { code: 'IN_PROGRESS', stored: 0 })
  }
})

test('two viewer tabs reporting different reasons for one video leave just one pending receipt', async t => {
  const { send, context } = await start(t)
  const first = await context()
  const { cookie } = first
  assert.equal((await send('session', {}, { cookie })).status, 204)
  const view = await send('work/context', undefined, { cookie })
  assert.equal(view.status, 200)
  assert.ok(view.headers.etag)
  const second = { cookie, 'if-match': view.headers.etag }
  const reports = [data, { ...data, category: 'SYNTHETIC', requestId: 'Q2' }]
  const deliveries = await Promise.all([first, second].map((headers, i) => send('work/report', reports[i], headers)))
  assert.ok(deliveries.every(r => r.status === 200))
  const winner = deliveries.findIndex(r => r.result.code === 'PENDING')
  assert.ok(winner >= 0)
  const receipt = deliveries[winner].result
  assert.equal(receipt.requestId, reports[winner].requestId)
  assert.ok(receipt.receiptId)
  assert.deepEqual(deliveries[1 - winner].result, { code: 'IN_PROGRESS', stored: 0 })

  assert.equal((await send('role', { identity: 'OPERATOR', epoch: 1 }, { cookie })).status, 200)
  const { queue } = (await send('work/queue', undefined, { cookie })).result
  assert.equal(queue.length, 1)
  assert.equal(queue[0].receiptId, receipt.receiptId)
  assert.equal(queue[0].code, 'PENDING')
  assert.equal(queue[0].category, reports[winner].category)
})

test('the server binds four fields to its own login, site and current catalog', async t => {
  const { send, context, db } = await start(t)
  const h = await context()
  assert.equal((await send('work/report', data)).status, 403)
  assert.equal((await send('work/report', data, { ...h, origin: 'https://other.invalid' })).status, 403)
  assert.equal((await send('work/report', data, { cookie: h.cookie })).status, 412)
  for (const patch of [{ account: 'U2' }, { verified: true }, { approval: true }, { formId: 'F1' }, { receipt: 'R2' }])
    assert.deepEqual((await send('work/report', { ...data, ...patch }, h)).result, { code: 'INVALID', stored: 0 })
  const changed = await send('work/report', data, h, async () => {
    const switched = await send('role', { identity: 'GUEST', epoch: 1 }, { cookie: h.cookie })
    assert.equal(switched.status, 200)
  })
  assert.equal(changed.status, 412)
  const guest = await context()
  assert.equal((await send('work/report', data, h)).status, 412)
  assert.ok(db.moderate({ identity: 'OPERATOR', epoch: 1 }, { service: 'VIDEO', postId: '51', version: 1 }, 'PRIVATE'))
  assert.equal((await send('work/report', data, guest)).status, 412)
  assert.deepEqual((await send('work/report', data, await context())).result, { code: 'NOT_FOUND', stored: 0 })
  await send('role', { identity: 'AUTHOR', epoch: 2 }, { cookie: h.cookie })
  assert.equal((await send('work/report', data, await context())).status, 403)
})

test('a completed delivery survives an unrelated edit, but its old view cannot authorize new work', async t => {
  const { send, context, db } = await start(t)
  const h = await context()
  const first = await send('work/report', data, h)
  assert.equal(first.result.code, 'PENDING')
  const edit = () => db.moderate({ identity: 'OPERATOR', epoch: 1 },
    { service: 'VIDEO', postId: '52', version: 1 }, 'REVISE')
  assert.ok(edit())
  const current = await context()
  assert.notEqual(current['if-match'], h['if-match'])
  const duplicate = await send('work/report', data, h)
  assert.equal(duplicate.status, 200)
  assert.deepEqual(duplicate.result, first.result)
  for (const patch of [{ requestId: 'Q2' }, { postId: '52' }, { category: 'SYNTHETIC' }, { account: 'U1' }]) {
    const stale = await send('work/report', { ...data, ...patch }, h)
    assert.equal(stale.status, 412)
    assert.deepEqual(stale.result, { error: 'CHANGED' })
  }
  assert.equal((await send('work/report', data, { ...h, 'if-match': '"unknown"' })).status, 412)
  await send('role', { identity: 'GUEST', epoch: 1 }, { cookie: h.cookie })
  assert.equal((await send('work/report', data, h)).status, 412)
  await send('role', { identity: 'VIEWER', epoch: 2 }, { cookie: h.cookie })
  assert.equal((await send('work/report', data, h)).status, 412)
  assert.deepEqual((await send('work/report', data, await context())).result, first.result)
})

test('an edit during the first upload prevents storage', async t => {
  const { send, context, db } = await start(t)
  const h = await context()
  const response = await send('work/report', data, h, async () => {
    assert.ok(db.moderate({ identity: 'OPERATOR', epoch: 1 },
      { service: 'VIDEO', postId: '51', version: 1 }, 'REVISE'))
  })
  assert.equal(response.status, 412)
  assert.equal((await send('work/report', { ...data, requestId: 'Q2' }, await context())).result.code, 'PENDING')
})

test('Weave receives both 17s through its session while MCP only lists reads', async t => {
  const { send, context } = await start(t, 'SOCIAL')
  const headers = await context()
  const ids = new Set()
  for (const formId of ['F1', 'I1']) {
    const input = { ...data, formId, postId: '17', requestId: 'Q' + formId }
    const { result } = await send('work/report', input, headers)
    assert.equal(result.code, 'PENDING')
    ids.add(result.receiptId)
    assert.deepEqual((await send('work/report', input, headers)).result, result)
  }
  assert.equal(ids.size, 2)
  const rpc = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    { accept: 'application/json, text/event-stream' })
  assert.equal(rpc.status, 200)
  assert.deepEqual(rpc.result.result.tools.map((v: { name: string }) => v.name), ['lookup_profile', 'get_post_public', 'list_public_posts'])
})

test('P09 queue and changes require the current moderator and the exact receipt revision', async t => {
  const { send, context } = await start(t)
  const viewer = await context()
  const first = (await send('work/report', data, viewer)).result
  const ask = { receiptId: first.receiptId, transition: 'NEED_INFO', missing: ['description'], revision: 1 }
  assert.equal((await send('work/queue', undefined, viewer)).status, 403)
  assert.equal((await send('work/transition', ask, viewer)).status, 403)
  await send('role', { identity: 'OPERATOR', epoch: 1 }, viewer)
  const list = await send('work/queue', undefined, viewer)
  const mod = { cookie: viewer.cookie, 'if-match': list.headers.etag }
  assert.deepEqual(list.result.queue, [{
    receiptId: first.receiptId, revision: 1, code: 'PENDING', service: 'VIDEO', postId: '51',
    formId: 'Y1', category: 'NCII', fields: ['capacity', 'description', 'position', 'medium', 'timeRange'], missing: [],
  }])
  assert.equal((await send('work/transition', ask, viewer)).status, 412)
  const change = (patch: object) => send('work/transition', { ...ask, ...patch }, mod)
  for (const patch of [
    { postId: '52' }, { authorized: true }, { missing: ['change'] }, { receiptId: 'other' }, { owner: 'U1' },
    { missing: [] }, { transition: 'RESOLVED' }, { missing: ['description', 'description'] },
  ]) assert.deepEqual((await change(patch)).result, { code: 'INVALID' })
  const concurrent = await Promise.all([change({}), change({})])
  assert.deepEqual(concurrent.map(x => x.result.code).sort(), ['INVALID', 'NEED_INFO'])
  assert.deepEqual(concurrent.find(x => x.result.code === 'NEED_INFO')?.result,
    { ...first, revision: 2, code: 'NEED_INFO', postId: '51', service: 'VIDEO', missing: ['description'] })
  assert.equal((await change({ transition: 'RESOLVED', missing: [], revision: 2 })).result.code, 'INVALID')
  const resume = { ...ask, transition: 'PENDING', revision: 2, missing: [] }
  const abandoned = await send('work/transition', resume, mod, async () => {
    await send('role', { identity: 'GUEST', epoch: 2 }, mod)
  })
  assert.equal(abandoned.status, 412)
  await send('role', { identity: 'OPERATOR', epoch: 3 }, mod)
  const current = await context()
  assert.deepEqual((await send('work/transition', resume, current)).result, { ...first, revision: 3 })
  assert.deepEqual((await send('work/transition', { ...resume, transition: 'RESOLVED', revision: 3 }, current)).result,
    { ...first, revision: 4, code: 'RESOLVED' })
  assert.deepEqual((await send('work/queue', undefined, current)).result.queue[0],
    { ...list.result.queue[0], revision: 4, code: 'RESOLVED' })
})

test('two moderator tabs racing on the same revision can apply only one decision', async t => {
  const { send, context } = await start(t)
  const viewer = await context()
  const { receiptId } = (await send('work/report', data, viewer)).result
  const { cookie } = viewer
  assert.equal((await send('role', { identity: 'OPERATOR', epoch: 1 }, { cookie })).status, 200)
  async function moderator() {
    const list = await send('work/queue', undefined, { cookie })
    assert.equal(list.result.queue[0].revision, 1)
    return { cookie, 'if-match': list.headers.etag }
  }
  const [a, b] = await Promise.all([moderator(), moderator()])
  const report = { receiptId, revision: 1 }
  const results = await Promise.all([
    send('work/transition', { ...report, transition: 'NEED_INFO', missing: ['description'] }, a),
    send('work/transition', { ...report, transition: 'DECLINED', missing: [] }, b),
  ])
  assert.ok(results.every(r => r.status === 200))
  const codes = results.map(r => r.result.code)
  const winner = codes[0] === 'INVALID' ? 'DECLINED' : 'NEED_INFO'
  assert.deepEqual(codes, winner === 'DECLINED' ? ['INVALID', winner] : [winner, 'INVALID'])
  for (const session of [a, b]) {
    const latest = (await send('work/queue', undefined, session)).result.queue[0]
    assert.equal(latest.code, winner)
    assert.equal(latest.revision, 2)
  }
})

test('P10 reads only the current viewer’s latest revision without replaying or changing the report', async t => {
  const { send, context } = await start(t)
  const h = await context()
  const login = () => context('work/status-context')
  const original = await login()
  const key = { requestId: data.requestId }
  const lookup = (headers: object, input = key) => send('work/status', input, headers)
  const first = (await send('work/report', data, h)).result
  const absent = (await lookup(original, { requestId: 'Q0' })).result
  assert.deepEqual(absent, { code: 'NOT_FOUND' })
  assert.equal((await lookup({})).status, 403)
  assert.equal((await lookup({ cookie: h.cookie })).status, 412)
  assert.equal((await lookup({ ...original, origin: 'https://other.invalid' })).status, 403)
  for (const extra of [{ account: 'U1' }, { owner: 'U1' }, { record: first }, { available: true },
    { site: 'VIDEO' }, { currentRegistration: {} }, { requestId: ' Q1' }, { requestId: [] }]) {
    assert.equal((await send('work/status', { ...key, ...extra }, original)).status, 400)
  }
  assert.equal((await lookup(h)).status, 412)
  assert.equal((await send('work/report', data, original)).status, 412)
  const read = await lookup(original)
  assert.equal(read.headers['cache-control'], 'no-store')
  assert.deepEqual(read.result, first)
  const change = async (identity: string, epoch: number) => {
    assert.equal((await send('role', { identity, epoch }, h)).status, 200)
    return identity === 'OPERATOR' ? context() : login()
  }
  const stale = await send('work/status', key, original, async () => { await change('GUEST', 1) })
  assert.equal(stale.status, 412)
  const guest = await login()
  assert.deepEqual((await lookup(guest)).result, absent)
  const second = (await send('work/report', data, await context())).result
  assert.notEqual(second.receiptId, first.receiptId)
  assert.deepEqual((await lookup(guest)).result, second)
  const mod = await change('OPERATOR', 2)
  assert.equal((await lookup(mod)).status, 403)
  const move = async (revision: number, transition: string, missing: string[] = []) => {
    const headers = await context()
    return (await send('work/transition', { receiptId: first.receiptId, revision, transition, missing }, headers)).result
  }
  const ask = await move(1, 'NEED_INFO', ['timeRange'])
  assert.equal(ask.code, 'NEED_INFO')
  const back = await change('VIEWER', 3)
  assert.equal((await lookup(original)).status, 412)
  for (let i = 0; i < 3; i++) assert.deepEqual((await lookup(back)).result, ask)
  assert.deepEqual((await send('work/report', data, await context())).result, first)
  await change('OPERATOR', 4)
  assert.equal((await move(2, 'PENDING')).revision, 3)
  const done = await move(3, 'RESOLVED')
  assert.deepEqual((await lookup(await change('GUEST', 5))).result, second)
  assert.deepEqual((await lookup(await change('VIEWER', 6))).result, { ...first, code: 'RESOLVED', revision: 4 })
  assert.equal(done.revision, 4)
})

test('P10 is bound to a login, not to unrelated catalog revisions or another session of the same account', async t => {
  const { send, context, db } = await start(t)
  const first = (await send('work/report', data, await context())).result
  const h = await context('work/status-context')
  const key = { requestId: data.requestId }
  const response = await send('work/status', key, h, async () => {
    assert.ok(db.moderate({ identity: 'OPERATOR', epoch: 1 },
      { service: 'VIDEO', postId: '52', version: 1 }, 'REVISE'))
  })
  assert.equal(response.status, 200)
  assert.deepEqual(response.result, first)
  assert.deepEqual(await context('work/status-context'), h)
  const other = await send('session', {})
  const cookie = other.headers['set-cookie'][0].split(';')[0]
  assert.equal((await send('work/status', key, { ...h, cookie })).status, 412)
  const switched = await send('role', { identity: 'OPERATOR', epoch: 1 }, h)
  assert.equal(switched.status, 200)
  assert.equal((await send('work/status-context', undefined, h)).status, 403)
})

test('Frame publishes 53 and binds its 36-second preview to a fresh viewer session and tag', async t => {
  const { send, context } = await start(t)
  const old = await context()
  const { cookie } = old
  const view = () => send('work/context', undefined, { cookie })
  const before = await view()
  assert.equal(before.result.posts.some((post: { postId: string }) => post.postId === '53'), false)
  assert.equal((await send('role', { identity: 'AUTHOR', epoch: 1 }, { cookie })).status, 200)
  assert.equal((await send('publish', { service: 'VIDEO', postId: '53', epoch: 2 }, { cookie })).status, 200)
  assert.equal((await send('role', { identity: 'VIEWER', epoch: 2 }, { cookie })).status, 200)
  const now = await view()
  assert.equal(now.result.role, 'VIEWER')
  assert.ok(now.headers['x-local-session'])
  assert.notEqual(now.headers['x-local-session'], before.headers['x-local-session'])
  assert.notEqual(now.headers.etag, old['if-match'])
  const post = now.result.posts.find((p: { postId: string }) => p.postId === '53')
  assert.equal(post.duration, 36)
  assert.equal(post.previewRef, '/preview/VIDEO/53/' + post.version)
  const rpc = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'get_post_public', arguments: { service: 'VIDEO', postId: '53' } } },
    { accept: 'application/json, text/event-stream' })
  assert.equal(rpc.status, 200)
  assert.deepEqual(rpc.result.result.structuredContent, { code: 'EMPTY' })
  assert.deepEqual((await send('visibility/VIDEO/53', undefined, { cookie })).result, { status: 'PUBLIC' })
})

test('B05 HTTP 202 is receipt-free and repeated reads never run the job, even past expiry', async t => {
  let now = 1_800_000_000_000
  const { send, context, reportHeaders, inbox, relogin } = await start(t, 'VIDEO', {
    now: () => now, schedule() {}, beforeStore: a => a.attempt === 1 ? 'TRANSIENT' : undefined,
  })
  const h = await reportHeaders()
  const status = await context('work/status-context')
  const { requestId, expiresAt } = (await send('work/report-number', {}, h)).result
  const body = { ...data, requestId }
  const pair = { site: 'VIDEO', requestId }
  const awaiting = { ...pair, code: 'AWAITING_CLOSE', expiresAt }
  const receiving = { ...pair, code: 'RECEIVING' }
  const lookup = async (expected: object) => {
    for (const path of ['work/status', 'work/restore-status']) {
      const response = await send(path, { requestId }, status)
      assert.equal(response.status, 200)
      assert.equal(response.headers['cache-control'], 'no-store')
      assert.deepEqual(response.result, expected)
    }
  }
  await lookup(awaiting)
  now = expiresAt - 1
  const reports = await Promise.all([send('work/report', body, h), send('work/report', body, h)])
  for (const reply of reports) {
    assert.equal(reply.status, 202)
    assert.deepEqual(reply.result, receiving)
  }
  assert.deepEqual((await send('work/report', { ...body, category: 'SYNTHETIC' }, h)).result,
    { code: 'CONFLICT', stored: 0 })
  assert.deepEqual((await send('work/report', data, await context())).result, { code: 'IN_PROGRESS', stored: 0 })
  const [job] = inbox.deliveryAlarms()
  assert.equal(job.attempt, 2)
  now += 5000
  await lookup(receiving)
  assert.equal(inbox.size, 0)
  assert.deepEqual(inbox.deliveryAlarms(), [job])
  const other = await send('session', {})
  const cookie = other.headers['set-cookie'][0].split(';')[0]
  const tag = (await send('work/status-context', undefined, { cookie })).headers.etag
  const fresh = { cookie, 'if-match': tag }
  assert.equal((await send('work/report', body, { ...h, cookie })).status, 412)
  assert.deepEqual((await send('work/restore-status', { requestId }, fresh)).result, { code: 'NOT_FOUND' })
  await send('role', { identity: 'GUEST', epoch: 1 }, h)
  assert.equal((await send('work/restore-status', { requestId }, status)).status, 412)
  const guest = await context('work/status-context')
  assert.deepEqual((await send('work/restore-status', { requestId }, guest)).result, { code: 'NOT_FOUND' })
  const next = await relogin(2)
  const owner = tagged(next, await send('work/status-context', undefined, { cookie: next }))
  assert.deepEqual((await send('work/restore-status', { requestId }, owner)).result, receiving)
  const saved = inbox.runDelivery(job)
  assert.ok(saved?.stored === 1)
  assert.equal(inbox.runDelivery(job), null)
  assert.deepEqual((await send('work/restore-status', { requestId }, owner)).result, saved.reply)
  assert.deepEqual((await send('work/restore-status', { requestId }, fresh)).result, { code: 'NOT_FOUND' })
  assert.equal((await send('work/restore-status', { requestId }, guest)).status, 403)
  assert.equal(inbox.size, 1)
})

test('B05 a late alarm, not POST status or restore-status, closes an unreceived number', async t => {
  let now = 1_800_000_000_000
  const { send, context, reportHeaders, inbox } = await start(t, 'VIDEO', { now: () => now, schedule() {} })
  const h = await reportHeaders()
  const status = await context('work/status-context')
  const { requestId, expiresAt } = (await send('work/report-number', {}, h)).result
  const pair = { site: 'VIDEO', requestId }
  const [alarm] = inbox.deliveryAlarms()
  for (const offset of [-5000, 1000, 5000]) {
    now = expiresAt + offset
    if (offset === 5000) inbox.runDelivery(alarm)
    for (const path of ['work/status', 'work/restore-status']) {
      const reply = await send(path, { requestId }, status)
      assert.deepEqual(reply.result, offset === 5000 ? { ...pair, code: 'NOT_ACCEPTED_FINAL' } :
        { ...pair, code: 'AWAITING_CLOSE', expiresAt })
    }
  }
  assert.equal((await send('work/report', { ...data, requestId }, h)).status, 412)
  assert.equal(inbox.size, 0)
})

test('B05 restore-status authenticates like STATUS and never returns P15 records, including the owner’s hash', async t => {
  const { send, context, inbox } = await start(t, 'SOCIAL')
  const viewer = { identity: 'VIEWER', epoch: 1 } as const
  const hash = inbox.submitReference(viewer, 'HASH', { kind: 'HASH', ref: 'H1', requestId: 'QH' })
  const protect = inbox.submitReference(viewer, 'PROTECT', { kind: 'PROTECT', ref: 'T1', requestId: 'QP' })
  assert.ok('reply' in hash && 'reply' in protect && 'registration' in protect.reply)
  const cancel = inbox.submitReference(viewer, 'CANCEL', {
    kind: 'CANCEL', ref: protect.reply.registration, requestId: 'QC',
  })
  assert.ok('reply' in cancel)
  const h = await context('work/status-context')
  const path = 'work/restore-status'
  const key = { requestId: 'QP' }
  assert.equal((await send(path, key)).status, 403)
  assert.equal((await send(path, key, await context())).status, 412)
  assert.equal((await send(path, key, { ...h, origin: 'https://other.invalid' })).status, 403)
  assert.equal((await send(path, { ...key, kind: 'REPORT' }, h)).status, 400)
  for (const requestId of ['QH', 'QP', 'QC']) {
    assert.equal((await send('work/status', { requestId }, h)).result.code, 'RESOLVED')
    assert.deepEqual((await send(path, { requestId }, h)).result, { code: 'NOT_FOUND' })
  }
  const legacy = await send('work/report', { ...data, postId: '17', formId: 'F1' }, await context())
  assert.equal(legacy.result.code, 'PENDING')
  assert.deepEqual((await send(path, { requestId: 'Q1' }, h)).result, legacy.result)
  const stale = await send(path, { requestId: 'Q1' }, h, async () => {
    await send('role', { identity: 'OPERATOR', epoch: 1 }, h)
  })
  assert.equal(stale.status, 412)
  assert.equal((await send(path, key, h)).status, 403)
  assert.equal(inbox.size, 1)
})

test('B05 concurrent reception is independent per target, with one winner for each video', async t => {
  const { send, reportHeaders, inbox } = await start(t, 'VIDEO', { deferFirst: true, schedule() {} })
  const headers = await Promise.all(['51', '52'].map(id => reportHeaders(id)))
  const requests = await Promise.all([0, 1, 0, 1].map(async i => {
    const h = headers[i]
    const { requestId } = (await send('work/report-number', {}, h)).result
    return { h, body: { ...data, postId: i === 0 ? '51' : '52', requestId } }
  }))
  const responses = await Promise.all(requests.map(({ body, h }) => send('work/report', body, h)))
  for (const i of [0, 1]) {
    const pair = [responses[i], responses[i + 2]]
    assert.deepEqual(pair.map(r => r.status).sort(), [200, 202])
    assert.deepEqual(pair.find(r => r.status === 200)?.result, { code: 'IN_PROGRESS', stored: 0 })
  }
  assert.equal(inbox.size, 0)
  const jobs = inbox.deliveryAlarms()
  assert.equal(jobs.length, 2)
  for (const job of jobs.reverse()) {
    assert.equal(inbox.runDelivery(job)?.stored, 1)
    assert.equal(inbox.runDelivery(job), null)
  }
  assert.equal(inbox.size, 2)
  assert.deepEqual(inbox.queue({ identity: 'OPERATOR', epoch: 1 })?.map(row => row.postId).sort(), ['51', '52'])
})

const hashBody = { kind: 'HASH', ref: 'H1', requestId: 'QH' }
const protectBody = { kind: 'PROTECT', ref: 'T1', requestId: 'QP' }
const refused = { code: 'INVALID', stored: 0 }
const collision = { code: 'CONFLICT', stored: 0 }
const duplicate = { code: 'IN_PROGRESS', stored: 0 }

test('B06 contexts expose exactly the five demo rows and preserve the status login', async t => {
  const now = 1_800_000_000_000
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const { send, context, inbox } = await start(t, site, { now: () => now })
    const { cookie } = await context('work/status-context')
    const status = await send('work/status-context', undefined, { cookie })
    const expiresAt = new Date(now + 600_000).toISOString()
    for (const purpose of ['HASH', 'PROTECT'] as const) {
      const path = 'work/' + purpose.toLowerCase()
      const view = await send(path + '-context', undefined, { cookie })
      if (site === 'VIDEO' && purpose === 'HASH') {
        assert.equal(view.status, 403)
        continue
      }
      const pairs = purpose === 'HASH' ? [['H1', 'NCII'], ['H2', 'SYNTHETIC']] :
        site === 'SOCIAL' ? [['T1', 'SYNTHETIC'], ['T2', 'IMPERSONATION']] : [['T1', 'SYNTHETIC']]
      const rows = pairs.map(([ref, reason]) => ({ ref, reason, version: 1, expiresAt }))
      assert.equal(view.status, 200)
      assert.deepEqual(view.result, { site, account: 'U1', purpose, rows })
      assert.equal(view.headers['x-local-account'], 'U1')
      assert.ok(view.headers['x-local-session'])
      assert.equal(view.headers['x-local-session'], status.headers['x-local-session'])
      assert.equal(view.headers['cache-control'], 'no-store')
      const headers = await context(path + '-context')
      assert.equal(view.headers.etag, headers['if-match'])
      for (const { ref } of rows) {
        const requestId = 'Q' + ref
        const reply = await send(path, { kind: purpose, ref, requestId }, headers)
        assert.equal(reply.status, 200)
        const { receiptId, registration } = reply.result
        assert.match(receiptId, /^R[a-f0-9-]{36}$/)
        if (purpose === 'PROTECT') assert.match(registration, /^Z[A-F0-9]{32}$/)
        assert.deepEqual(reply.result, { site, requestId, receiptId, revision: 1, code: 'RESOLVED',
          ...(purpose === 'PROTECT' && { registration, enabled: true }) })
        const lookup = await send('work/status', { requestId }, await context('work/status-context'))
        assert.deepEqual(lookup.result, reply.result)
      }
    }
    assert.equal(inbox.size, 0)
    assert.deepEqual(inbox.deliveryAlarms(), [])
  }
})

test('B06 rejects foreign tags before parsing, validates exact fields and rechecks the login after upload', async t => {
  const { send, context, db } = await start(t, 'SOCIAL')
  const path = 'work/hash'
  const h = await context(path + '-context')
  const { cookie } = h
  const p = await context('work/protect-context')
  assert.equal((await send(path + '-context')).status, 403)
  assert.equal((await send(path, hashBody, { ...h, origin: 'https://other.invalid' })).status, 403)
  const second = (await send('session', {})).headers['set-cookie'][0].split(';')[0]
  for (const headers of [{ cookie }, { cookie, 'if-match': '*' }, p, await context(), await context('work/status-context'),
    { ...h, cookie: second }]) {
    const response = await send(path, hashBody, { ...headers, 'content-type': 'text/plain' })
    assert.equal(response.status, 412)
    assert.deepEqual(response.result, { error: 'CHANGED' })
  }
  for (const value of [protectBody, { ...hashBody, ref: 'P1' }, { ...hashBody, reason: 'SYNTHETIC' },
    { ...hashBody, requestId: 'RQ_blocked' }, { ...hashBody, account: 'U1' }, { ...hashBody, version: 1 }])
    assert.deepEqual((await send(path, value, h)).result, refused)
  assert.deepEqual((await send(path, { ...hashBody, ref: 'H9', requestId: 'Unknown' }, h)).result,
    { code: 'NOT_FOUND', stored: 0 })
  assert.ok(db.moderate({ identity: 'OPERATOR', epoch: 1 },
    { service: 'PROFILE', postId: '17', version: 2 }, 'REVISE'))
  assert.deepEqual(await context(path + '-context'), h)
  const switched = await send(path, hashBody, h, async () => {
    await send('role', { identity: 'GUEST', epoch: 1 }, { cookie })
  })
  assert.equal(switched.status, 412)
  assert.equal((await send(path + '-context', undefined, { cookie })).status, 403)
  assert.equal((await send(path, hashBody, h)).status, 412)
  await send('role', { identity: 'VIEWER', epoch: 2 }, { cookie })
  const fresh = await context(path + '-context')
  assert.notEqual(fresh['if-match'], h['if-match'])
  assert.equal((await send(path, hashBody, h)).status, 412)
  const lookup = { requestId: hashBody.requestId }
  assert.deepEqual((await send('work/status', lookup, await context('work/status-context'))).result, { code: 'NOT_FOUND' })
  assert.equal((await send(path, hashBody, fresh)).result.code, 'RESOLVED')
  await send('role', { identity: 'OPERATOR', epoch: 3 }, { cookie })
  assert.equal((await send(path, hashBody, fresh)).status, 403)
  assert.equal((await send('work/protect-context', undefined, { cookie })).status, 403)
})

test('B06 at expiry seals unreceived numbers, replays accepted bodies and keeps conflicts distinct', async t => {
  let now = 1_800_000_000_000
  const { send, context, inbox } = await start(t, 'SOCIAL', { now: () => now })
  const path = 'work/hash'
  const h = await context(path + '-context')
  const accepted = await send(path, hashBody, h)
  assert.equal(accepted.result.code, 'RESOLVED')
  const late = { ...hashBody, requestId: 'Late' }
  const expired = await send(path, late, h, async () => { now += 600_000 })
  assert.equal(expired.status, 200)
  assert.deepEqual(expired.result, refused)
  assert.deepEqual((await send(path, hashBody, h)).result, accepted.result)
  assert.deepEqual((await send(path, { ...hashBody, ref: 'H2' }, h)).result, collision)
  assert.deepEqual((await send(path, { ...hashBody, reason: 'SYNTHETIC' }, h)).result, collision)
  assert.deepEqual((await send(path, { ...hashBody, ref: 'P1' }, h)).result, collision)
  const p = await context('work/protect-context')
  assert.deepEqual((await send('work/protect', { ...protectBody, requestId: 'QH' }, p)).result, collision)
  const fresh = await context(path + '-context')
  assert.notEqual(fresh['if-match'], h['if-match'])
  assert.deepEqual(await context('work/protect-context'), p)
  assert.deepEqual((await send(path, hashBody, h)).result, accepted.result)
  assert.deepEqual((await send(path, hashBody, fresh)).result, accepted.result)
  assert.deepEqual((await send(path, late, fresh)).result, refused)
  assert.deepEqual((await send(path, { ...late, ref: 'H2' }, fresh)).result, collision)
  assert.deepEqual((await send('work/report', { ...data, postId: '17', formId: 'F1', requestId: 'Late' },
    await context())).result, collision)
  assert.equal(inbox.size, 0)
  const pending = { ...hashBody, requestId: 'Race' }
  let first
  const stale = await send(path, pending, fresh, async () => {
    first = (await send(path, pending, fresh)).result
    assert.ok(inbox.replaceReference('U1', 'HASH', 'H1', 2, 'NCII', 'H3'))
  })
  assert.equal(stale.status, 200)
  assert.deepEqual(stale.result, first)
  const other = { ...hashBody, requestId: 'Replaced', ref: 'H2' }
  assert.deepEqual((await send(path, other, fresh)).result, refused)
  const replaced = await context(path + '-context')
  assert.deepEqual((await send(path, other, replaced)).result, refused)
  const during = await send(path, { ...other, requestId: 'InFlight' }, replaced, async () => {
    assert.ok(inbox.replaceReference('U1', 'HASH', 'H2', 2, 'SYNTHETIC', 'H4'))
  })
  assert.equal(during.status, 200)
  assert.deepEqual(during.result, refused)
})

test('B06 two tabs share a single active target across renewal, but sites and new spaces are independent', async t => {
  let now = 1_800_000_000_000
  const { send, context, inbox } = await start(t, 'SOCIAL', { now: () => now })
  const path = 'work/protect'
  const a = await context(path + '-context')
  const { cookie } = a
  const b = await context(path + '-context')
  assert.deepEqual(b, a)
  const replies = await Promise.all([a, b].map((headers, i) =>
    send(path, { ...protectBody, requestId: 'Tab' + i }, headers)))
  assert.deepEqual(replies.map(v => v.status), [200, 200])
  const first = replies.find(v => v.result.code === 'RESOLVED')!.result
  assert.deepEqual(replies.find(v => v.result.code !== 'RESOLVED')!.result, duplicate)
  const key = { requestId: first.requestId }
  const ownerStatus = await context('work/status-context')
  assert.deepEqual((await send('work/status', key, ownerStatus)).result, first)
  assert.deepEqual((await send('work/restore-status', key, ownerStatus)).result, { code: 'NOT_FOUND' })
  now += 600_000
  const renewed = await context(path + '-context')
  assert.notEqual(renewed['if-match'], a['if-match'])
  assert.deepEqual((await send(path, { ...protectBody, ...key }, renewed)).result, first)
  assert.deepEqual((await send(path, protectBody, renewed)).result, duplicate)
  assert.deepEqual((await send('work/status', key, ownerStatus)).result, first)
  await send('role', { identity: 'GUEST', epoch: 1 }, a)
  assert.deepEqual((await send('work/status', key, await context('work/status-context'))).result, { code: 'NOT_FOUND' })
  assert.equal(inbox.size, 0)

  const frame = await start(t, 'VIDEO', { now: () => now })
  const frameTag = await frame.context(path + '-context')
  assert.equal((await frame.send(path, protectBody, { ...a, cookie: frameTag.cookie })).status, 412)
  const independent = await frame.send(path, { ...protectBody, ...key }, frameTag)
  assert.equal(independent.result.site, 'VIDEO')
  assert.notEqual(independent.result.registration, first.registration)
  await send('role', { identity: 'VIEWER', epoch: 2 }, a)
  const disposed = await send(path, { ...protectBody, ref: 'T2', requestId: 'End' }, {
    cookie, 'if-match': (await send(path + '-context', undefined, { cookie })).headers.etag,
  }, async () => { inbox.dispose() })
  assert.equal(disposed.status, 412)
  const restarted = await start(t, 'SOCIAL', { now: () => now })
  const fresh = await restarted.context(path + '-context')
  assert.notEqual(fresh['if-match'], renewed['if-match'])
  assert.equal((await restarted.send(path, { ...protectBody, ...key }, { ...renewed, cookie: fresh.cookie })).status, 412)
  assert.deepEqual((await restarted.send('work/status', key, await restarted.context('work/status-context'))).result,
    { code: 'NOT_FOUND' })
})

const cancelPaths = {
  list: 'work/my-registrations', context: 'work/cancel-context', reserve: 'work/cancel-reservation',
  release: 'work/cancel-release', cancel: 'work/cancel',
}
const tagged = (cookie: string, view: { headers: { etag?: string } }) => {
  assert.ok(view.headers.etag)
  return { cookie, 'if-match': view.headers.etag }
}

test('B07 a new login selects one protection, races a second tab and recovers a lost reply by QC only', async t => {
  const { send, context, db, inbox, relogin } = await start(t, 'SOCIAL')
  const p = cancelPaths
  const original = await context('work/protect-context')
  const a = (await send('work/protect', protectBody, original)).result
  const b = (await send('work/protect', { ...protectBody, ref: 'T2', requestId: 'QP2' }, original)).result
  const hash = (await send('work/hash', hashBody, await context('work/hash-context'))).result
  const cookie = await relogin()
  const login = async () => tagged(cookie, await send('work/status-context', undefined, { cookie }))
  const [left, right] = await Promise.all([login(), login()])
  assert.equal((await send(p.list, undefined, original)).status, 403)
  const list = await send(p.list, undefined, left)
  const rowA = { requestId: a.requestId, receiptId: a.receiptId, registration: a.registration,
    reason: 'SYNTHETIC', enabled: true, pending: false }
  const rowB = { requestId: b.requestId, receiptId: b.receiptId, registration: b.registration,
    reason: 'IMPERSONATION', enabled: true, pending: false }
  assert.deepEqual(list.result, { site: 'SOCIAL', account: 'U1', rows: [rowA, rowB] })
  assert.equal(list.headers['cache-control'], 'no-store')
  assert.equal(list.headers['x-local-account'], 'U1')
  assert.ok(list.headers['x-local-session'])
  const qp = { requestId: a.requestId }
  const views = await Promise.all([left, right].map(h => send(p.context, qp, h)))
  assert.deepEqual(views[0].result, { receipt: a, version: 1, pending: false })
  assert.equal(views[0].headers['x-registration-version'], '1')
  assert.equal(views[0].headers['x-local-session'], list.headers['x-local-session'])
  assert.equal(views[0].headers.etag, views[1].headers.etag)
  assert.ok(db.moderate({ identity: 'OPERATOR', epoch: 1 },
    { service: 'PROFILE', postId: '17', version: 2 }, 'REVISE'))
  assert.equal((await send(p.context, qp, left)).headers.etag, views[0].headers.etag)
  const headers = [left, right].map(({ cookie }, i) => tagged(cookie, views[i]))
  const pairs = ['QC1', 'QC2'].map(requestId => ({ ref: a.registration, requestId }))
  const attempts = await Promise.all(headers.map((h, i) => send(p.reserve, pairs[i], h)))
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 412])
  const winner = attempts.findIndex(r => r.status === 200)
  const pair = pairs[winner]
  const other = [left, right][1 - winner]
  const reserved = tagged(headers[winner].cookie, attempts[winner])
  const body = { kind: 'CANCEL', ...pair }
  assert.notEqual(reserved['if-match'], headers[winner]['if-match'])
  assert.deepEqual((await send(p.list, undefined, other)).result.rows,
    [{ ...rowA, pending: true, cancelRequestId: pair.requestId }, rowB])
  const held = await send(p.context, qp, other)
  assert.equal(held.result.pending, true)
  assert.equal((await send(p.reserve, pairs[1 - winner], tagged(other.cookie, held))).status, 412)
  const outside = (await send('session', {})).headers['set-cookie'][0].split(';')[0]
  assert.equal((await send(p.cancel, body, { ...reserved, cookie: outside })).status, 412)
  assert.deepEqual((await send(p.list, undefined, { cookie: outside })).result.rows, [])
  assert.equal((await send(p.cancel, { ...body, ref: b.registration }, reserved)).status, 412)
  assert.equal((await send(p.cancel, { ...body, requestId: 'wrong' }, reserved)).status, 412)
  assert.equal((await send(p.cancel, { ...body, approved: true }, reserved)).status, 400)
  assert.equal((await send(p.cancel, body, reserved)).status, 200)
  assert.equal((await send(p.release, pair, reserved)).status, 412)
  const fresh = await login()
  const qc = { requestId: pair.requestId }
  const closed = (await send('work/status', qc, fresh)).result
  assert.deepEqual(closed, { site: 'SOCIAL', ...qc, code: 'RESOLVED', revision: 1, enabled: false,
    registration: a.registration, receiptId: closed.receiptId })
  assert.ok(closed.receiptId)
  assert.deepEqual((await send(p.cancel, body, reserved)).result, closed)
  assert.equal((await send(p.context, qc, fresh)).status, 404)
  const current = tagged(cookie, await send('work/protect-context', undefined, { cookie }))
  assert.deepEqual((await send('work/protect', protectBody, current)).result, a)
  const inactive = await send(p.context, qp, fresh)
  assert.deepEqual(inactive.result.receipt, { ...a, enabled: false })
  assert.ok(inactive.result.version > held.result.version)
  assert.equal((await send(p.reserve, pairs[1 - winner], tagged(fresh.cookie, inactive))).status, 412)
  assert.deepEqual((await send(p.list, undefined, fresh)).result.rows, [
    { ...qp, receiptId: a.receiptId, registration: a.registration, enabled: false, pending: false,
      cancelRequestId: pair.requestId }, rowB,
  ])
  for (const receipt of [b, hash])
    assert.deepEqual((await send('work/status', { requestId: receipt.requestId }, fresh)).result, receipt)
  assert.deepEqual(inbox.deliveryAlarms(), [])
  assert.equal(inbox.size, 0)
  inbox.dispose()
  assert.deepEqual((await send('work/status', qc, fresh)).result, { code: 'NOT_FOUND' })
  assert.equal((await send(p.list, undefined, fresh)).status, 403)
  const restarted = await start(t, 'SOCIAL')
  assert.deepEqual((await restarted.send(p.list, undefined, await restarted.context())).result.rows, [])
})

test('B07 STOP releases only its unused reservation and seals that number against late submission', async t => {
  const { send, context } = await start(t)
  const p = cancelPaths
  const a = (await send('work/protect', protectBody, await context('work/protect-context'))).result
  const h = await context('work/status-context')
  const { cookie } = h
  const qp = { requestId: a.requestId }
  const pair = { requestId: 'QC1', ref: a.registration }
  const action = { kind: 'CANCEL', ...pair }
  assert.equal((await send(p.list)).status, 403)
  assert.equal((await send(p.context, qp, { cookie })).status, 412)
  assert.equal((await send(p.context, { ...qp, account: 'U1' }, h)).status, 400)
  assert.equal((await send(p.context, qp, await context())).status, 412)
  const view = tagged(cookie, await send(p.context, qp, h))
  for (const invalid of [action, { ...pair, ref: 'REG-A' }, { ...pair, ref: 'Z3f2a-01' },
    { ...pair, requestId: 'RQ_1' }, { ...pair, approval: true }])
    assert.equal((await send(p.reserve, invalid, view)).status, 400)
  for (const requestId of [a.requestId, a.receiptId, a.registration])
    assert.equal((await send(p.reserve, { ...pair, requestId }, view)).status, 412)
  assert.equal((await send(p.cancel, action, view)).status, 412)
  const reserve = tagged(cookie, await send(p.reserve, pair, view))
  assert.equal((await send(p.release, action, reserve)).status, 400)
  assert.equal((await send(p.release, { ...pair, requestId: 'QC2' }, reserve)).status, 412)
  const delayed = await send(p.cancel, action, reserve, async () => {
    assert.equal((await send(p.release, pair, reserve)).status, 204)
  })
  assert.equal(delayed.status, 412)
  assert.equal((await send(p.release, pair, reserve)).status, 412)
  const after = await send(p.context, qp, h)
  assert.deepEqual(after.result, { receipt: a, version: 3, pending: false })
  assert.notEqual(after.headers.etag, view['if-match'])
  assert.equal((await send(p.reserve, pair, tagged(cookie, after))).status, 412)
  assert.equal((await send(p.reserve, { ...pair, requestId: 'QC2' }, view)).status, 412)
  assert.equal((await send(p.reserve, { ...pair, requestId: 'QC2' }, tagged(cookie, after))).status, 200)
})

test('B07 only the owner can read a sealed QC, then a fresh same-login QP check can resume', async t => {
  let now = 1_800_000_000_000
  const { send, context, inbox } = await start(t, 'VIDEO', { now: () => now })
  const p = cancelPaths
  const a = (await send('work/protect', protectBody, await context('work/protect-context'))).result
  const h = await context('work/status-context')
  const { cookie } = h
  const qp = { requestId: a.requestId }
  const qc = { requestId: 'QC1' }
  const pair = { ...qc, ref: a.registration }
  const action = { kind: 'CANCEL', ...pair }
  const initial = tagged(cookie, await send(p.context, qp, h))
  const issue = await send(p.reserve, pair, initial)
  const reserved = tagged(cookie, issue)
  assert.deepEqual(issue.result, { ...qc, registration: a.registration, expiresAt: now + 120_000 })
  const report = { ...data, ...qc }
  assert.deepEqual((await send('work/report', report, await context())).result, collision)
  assert.deepEqual((await send('work/protect', { ...protectBody, ...qc }, await context('work/protect-context'))).result,
    collision)
  const waiting = { ...qc, site: 'VIDEO', code: 'AWAITING_CLOSE', expiresAt: now + 120_000 }
  now += 115_000
  assert.deepEqual((await send('work/status', qc, h)).result, waiting)
  now += 4_999
  assert.equal((await send(p.cancel, action, reserved, async () => { now++ })).status, 412)
  assert.equal((await send(p.release, pair, reserved)).status, 412)
  assert.equal((await send(p.context, qp, h)).result.pending, true)
  assert.deepEqual((await send('work/restore-status', qc, h)).result, { code: 'NOT_FOUND' })
  now += 1000
  assert.deepEqual((await send(p.list, undefined, h)).result.rows[0].pending, true)
  assert.deepEqual((await send('work/status', qc, h)).result, waiting)
  now += 4000
  assert.deepEqual((await send('work/status', qc, h)).result, waiting)
  inbox.runDueCancellations()
  inbox.runDueCancellations()
  const final = { ...qc, site: 'VIDEO', registration: a.registration, code: 'CANCEL_NOT_PROCESSED_FINAL' }
  assert.deepEqual((await send('work/status', qc, h)).result, final)
  assert.deepEqual((await send('work/status', qp, h)).result, a)
  assert.equal((await send(p.list, undefined, h)).result.rows[0].pending, true)
  await send('role', { identity: 'GUEST', epoch: 1 }, h)
  const guest = await context('work/status-context')
  assert.deepEqual((await send(p.list, undefined, guest)).result, { site: 'VIDEO', account: 'U2', rows: [] })
  assert.deepEqual((await send('work/status', qc, guest)).result, { code: 'NOT_FOUND' })
  assert.equal((await send(p.context, qp, guest)).status, 404)
  await send('role', { identity: 'VIEWER', epoch: 2 }, guest)
  const fresh = await context('work/status-context')
  assert.equal((await send(p.context, qp, h)).status, 412)
  const held = await send(p.context, qp, fresh)
  assert.equal(held.result.pending, true)
  assert.equal((await send(p.list, undefined, fresh)).result.rows[0].cancelRequestId, qc.requestId)
  const next = { ...pair, requestId: 'QC2' }
  assert.equal((await send(p.reserve, next, tagged(cookie, held))).status, 412)
  assert.deepEqual((await send('work/status', qc, fresh)).result, final)
  const active = await send(p.context, qp, fresh)
  assert.deepEqual(active.result, { receipt: a, pending: false, version: held.result.version + 1 })
  assert.equal((await send(p.reserve, next, tagged(cookie, held))).status, 412)
  assert.equal((await send(p.reserve, pair, tagged(cookie, active))).status, 412)
  const second = tagged(cookie, await send(p.reserve, next, tagged(cookie, active)))
  assert.deepEqual((await send('work/status', qc, fresh)).result, final)
  assert.equal((await send(p.context, qp, fresh)).result.pending, true)
  const changed = await send(p.cancel, { ...action, ...next }, second, async () => {
    await send('role', { identity: 'OPERATOR', epoch: 3 }, fresh)
  })
  assert.equal(changed.status, 412)
  assert.equal((await send(p.list, undefined, fresh)).status, 403)
  assert.equal((await send(p.cancel, { ...action, ...next }, second)).status, 403)
  assert.deepEqual(inbox.deliveryAlarms(), [])
  inbox.dispose()
})
