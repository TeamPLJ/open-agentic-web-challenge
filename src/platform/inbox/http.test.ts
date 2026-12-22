import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { test, type TestContext } from 'node:test'
import { createSite } from '../server/site.ts'
import { attachInbox } from './http.ts'

const data = { postId: '51', formId: 'Y1', category: 'NCII', requestId: 'Q1' }

async function start(t: TestContext) {
  const { server, disconnect, ctx } = createSite('VIDEO', 80, '', undefined, attachInbox)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); disconnect() })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const { port } = addr
  async function send(path: string, payload?: object, headers = {}, duringUpload?: () => Promise<void>) {
    const req = request({
      hostname: '127.0.0.1', port, path: '/local/80/' + path, method: payload ? 'POST' : 'GET',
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
  const context = async () => {
    const view = await send('work/context', undefined, { cookie })
    assert.equal(view.status, 200)
    assert.ok(view.headers.etag)
    return { cookie, 'if-match': view.headers.etag }
  }
  return { send, context, db: ctx.db }
}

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
