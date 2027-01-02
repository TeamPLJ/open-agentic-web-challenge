import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import test from 'node:test'
import { createSite } from './site.ts'
import { videoMcp } from '../video-mcp/server.ts'
import { Reply } from '../worker/transport.ts'

test('HTTPS Desk read preflights permit no-store only on the investigation routes', async t => {
  const desk = 'https://desk.test'
  const { server } = createSite('VIDEO', 443, desk, videoMcp, undefined, { origin: 'https://frame.test', tls: {} })
  t.after(() => { server.close() })
  // Exercise the HTTPS request listener without binding a port or creating a session.
  function preflight(url: string, names: string, origin = desk) {
    return new Promise<Reply>(resolve => {
      const res = new Reply()
      res.end = () => resolve(res)
      server.emit('request', { method: 'OPTIONS', url, headers: { host: 'frame.test', origin,
        'access-control-request-method': 'POST', 'access-control-request-headers': names } }, res)
    })
  }
  for (const path of ['/mcp', '/compare/fetch', '/compare/ticket', '/compare/image']) {
    const header = path === '/mcp' ? 'x-demo-view, mcp-protocol-version' : 'x-compare-scope'
    const fields = 'Content-Type, cache-control, ' + header
    const allowed = await preflight(path, fields)
    assert.equal(allowed.status, 204)
    assert.equal(allowed.headers.get('access-control-allow-origin'), desk)
    assert.equal(allowed.headers.get('access-control-max-age'), '60')
    assert.equal(allowed.headers.get('cache-control'), 'no-store')
    assert.match(allowed.headers.get('access-control-allow-headers')!, /Cache-Control/)
    for (const denied of [await preflight(path, fields, 'https://other.test'), await preflight(path, fields + ', x-extra')]) {
      assert.equal(denied.status, 403)
      assert(!denied.headers.has('access-control-max-age'))
    }
  }
  for (const [path, header] of [['/compare/renew', 'x-photo-renewal'], ['/case-report/send', 'x-case-link']]) {
    const fields = 'content-type, ' + header
    assert.equal((await preflight(path, fields)).status, 204)
    assert.equal((await preflight(path, fields + ', cache-control')).status, 403)
  }
})

test('default HTTP port keeps its session path and distinguishes account, post and permission errors', async t => {
  // Use browser-style default-port headers without requiring permission to bind port 80.
  const { server, disconnect } = createSite('VIDEO', 80)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); disconnect() })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const { port } = address
  let cookie = ''
  async function post(path: string, data: object, status: number, error?: string) {
    const req = request({
      hostname: '127.0.0.1', port, path: '/local/80/' + path, method: 'POST',
      headers: { host: '127.0.0.1', origin: 'http://127.0.0.1', cookie, 'content-type': 'application/json' },
    })
    const response = once(req, 'response')
    req.end(JSON.stringify(data))
    const [res] = await response
    let body = ''
    for await (const chunk of res) body += chunk
    assert.equal(res.statusCode, status, path)
    if (error) assert.deepEqual(JSON.parse(body), { error })
    if (path === 'session' || (path === 'continue' && status === 204)) {
      assert.equal(res.headers['set-cookie']?.length, 1, path + ' must update the visitor cookie even when retiring a stale login')
      const value = res.headers['set-cookie'][0]
      assert.match(value, /; Path=\/local\/80\/;/)
      cookie = value.split(';')[0]
    }
  }
  await post('session', {}, 204)
  async function play(version: number, range: string) {
    const req = request({ hostname: '127.0.0.1', port, path: '/local/80/play/VIDEO/51/' + version, method: 'HEAD',
      headers: { host: '127.0.0.1', cookie, range } })
    const response = once(req, 'response')
    req.end()
    const [res] = await response
    for await (const chunk of res) assert.equal(chunk.length, 0)
    return res.statusCode
  }
  assert.equal(await play(1, 'bytes=0-89'), 206)
  assert.equal(await play(1, 'bytes=999999999-'), 416)
  await post('role', { identity: 'OPERATOR', epoch: 1 }, 200)
  const target = { service: 'VIDEO', postId: '51', epoch: 2, version: 1, operation: 'PRIVATE' }
  await post('moderate', { ...target, epoch: 1 }, 409, 'CHANGED')
  await post('moderate', { ...target, operation: 'REVISE' }, 200)
  assert.equal(await play(1, 'bytes=0-89'), 404)
  assert.equal(await play(1, 'bytes=999999999-'), 404)
  assert.equal(await play(2, 'bytes=0-89'), 206)
  await post('moderate', target, 409, 'POST_CHANGED')
  await post('role', { identity: 'AUTHOR', epoch: 2 }, 200)
  await post('moderate', { ...target, epoch: 3 }, 403, 'DENIED')
  await post('role', { identity: 'OPERATOR', epoch: 3 }, 200)
  await post('moderate', { ...target, epoch: 4, version: 2, operation: 'DELETE' }, 200)
  await post('moderate', { ...target, epoch: 4 }, 409, 'POST_DELETED')
  // The HTTP harness keeps the space and login in a single cookie.
  const space = cookie.split('.')[0] + '.'
  cookie = space
  await post('continue', {}, 204)
  const first = cookie
  cookie = space
  await post('continue', {}, 204)
  assert.notEqual(first, cookie)
  cookie = first
  await post('continue', {}, 403)
  await post('session', {}, 401)
  assert.equal(cookie, space)
  await post('continue', {}, 204)
  assert.equal(await play(1, 'bytes=0-89'), 404)
})
