import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import test from 'node:test'
import { createSite } from './site.ts'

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
