import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import worker, { PlatformSpace } from './index.ts'
import type { Env } from './transport.ts'

const desk = 'https://desk.test'
const video = { service: 'VIDEO', postId: '51', version: 1 }
const play = '/private/play/VIDEO/51/1'
const frames = new Uint8Array([1, 2, 3, 4, 5, 6])

// Dispatch the actual Fetch handler and DO class against local bindings only.
function platform(site: Env['SITE'] = 'VIDEO') {
  const origin = site === 'VIDEO' ? 'https://frame.test' : 'https://weave.test'
  const assets: string[] = [], calls: unknown[] = []
  let object: PlatformSpace | undefined
  const env: Env = {
    SITE: site, SITE_ORIGIN: origin, DESK_ORIGIN: desk,
    SPACES: {
      idFromName: name => name,
      get(id) {
        calls.push(id)
        if (!object) {
          const sql = new DatabaseSync(':memory:')
          object = new PlatformSpace({ storage: { sql } }, env)
          sql.close()
        }
        return object
      },
    },
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname
        assets.push(path)
        assert.equal(request.url, origin + path)
        assert.equal(request.method, 'GET')
        for (const name of ['range', 'cookie', 'authorization', 'origin', 'x-compare-scope'])
          assert(!request.headers.has(name))
        if (path === '/') return new Response('shared', { headers: { 'Content-Type': 'text/html' } })
        if (path === '/_internal/media/harbour.mp4') return new Response(frames)
        if (path === '/_internal/media/polar.jpg') return new Response('image')
        const base = site.toLowerCase()
        if (path === '/' + base + '.network.json')
          return new Response(await readFile(new URL('../' + base + '-agent' + path, import.meta.url), 'utf8'))
        if (/^\/_internal\/compare\/(manifest\.json|[a-f0-9]{64}\.jpg)$/.test(path))
          return new Response(new Uint8Array(await readFile(new URL('../../../dist/' + path.slice(11), import.meta.url))))
        throw Error('unexpected asset')
      },
    },
  }
  const send = (path: string, headers: Record<string, string> = {}, method = 'GET', body?: string) =>
    worker.fetch(new Request(origin + path, { method, headers, body }), env)
  const post = (path: string, value: unknown, headers: Record<string, string> = {}) =>
    send(path, { origin, 'content-type': 'application/json', ...headers }, 'POST', JSON.stringify(value))
  async function login() {
    const response = await post('/private/session', undefined)
    assert.equal(response.status, 204)
    assert(response.headers.get('x-local-stream'))
    const set = response.headers.get('set-cookie')!
    assert.match(set, /; Path=\/private\/; HttpOnly; Secure; SameSite=Strict$/)
    return { cookie: set.split(';')[0] }
  }
  return { send, post, login, env, assets, calls }
}

test('only canonical links use the shared HTML, never internal names or API lookalikes', async () => {
  const { send, assets, calls } = platform()
  for (const path of ['/_internal/media/harbour.mp4', '/_internal/compare/manifest.json', '/%5Finternal/media/a',
    '//_internal/media/file.jpg', '/media/harbour.mp4', '/private%2Fstate', '/PHOTO/17', '/VIDEO/051',
    '/VIDEO/51/', '/VIDEO//51', '/VIDEO/51?key=secret', '/unknown', '/work/context', '/compare//ticket']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await send(path, {}, method)
      assert(response.status >= 400)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert(!response.headers.has('location'))
      assert(!response.headers.has('access-control-allow-origin'))
      const body = await response.text()
      assert(!body.includes('secret'))
      if (method === 'HEAD') assert.equal(body, '')
    }
  }
  assert.equal((await send('/VIDEO/51', { host: 'other.test' })).status, 403)
  assert.deepEqual([assets, calls], [[], []])
  assert.equal(await (await send('/VIDEO/51')).text(), 'shared')
  assert.deepEqual(assets, ['/'])
  const weave = platform('SOCIAL')
  assert.equal((await weave.send('/PROFILE/17')).status, 200)
  assert.equal((await weave.send('/PHOTO/17')).status, 200)
  assert.equal((await weave.send('/VIDEO/51')).status, 404)
})

test('credential-free DESK preflight never creates a space or reads an asset', async () => {
  const { send, assets, calls } = platform()
  for (const path of ['/mcp', '/compare/ticket', '/compare/image']) {
    const mcp = path === '/mcp'
    const permit = { origin: desk, 'access-control-request-method': 'POST',
      'access-control-request-headers': mcp ? 'content-type, X-Demo-View' : 'Content-Type, x-compare-scope' }
    assert.equal((await send(path, { origin: desk, 'access-control-request-method': 'POST' }, 'OPTIONS')).status, 204)
    const response = await send(path, permit, 'OPTIONS')
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('access-control-allow-origin'), desk)
    assert.equal(response.headers.get('vary'), 'Origin')
    assert(!response.headers.has('access-control-allow-credentials'))
    assert(!response.headers.has('set-cookie'))
    for (const headers of [{ origin: 'https://other.test' }, { cookie: 'key=test' }, { authorization: 'test' },
      { 'access-control-request-headers': mcp ? 'X-Compare-Scope' : 'X-Demo-View' }] as Record<string, string>[])
      assert.equal((await send(path, { ...permit, ...headers }, 'OPTIONS')).status, 403)
  }
  assert.deepEqual([assets, calls], [[], []])
})

test('anonymous read-only MCP shares the definition and does not open private sessions', async () => {
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const { post, calls } = platform(site)
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
    const response = await post('/mcp', list, { origin: desk })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), desk)
    const tools = (await response.json()).result.tools
    assert.deepEqual(tools.map((v: { name: string }) => v.name), ['lookup_profile', 'get_post_public', 'list_public_posts'])
    const args = site === 'SOCIAL' ? { service: 'PHOTO', postId: '17' } : { service: 'VIDEO', postId: '51' }
    const call = await post('/mcp', { ...list, method: 'tools/call', params: {
      name: 'get_post_public', arguments: args,
    } }, { origin: desk })
    assert.equal((await call.json()).result.structuredContent.code, 'MATCH')
    for (const h of [{ 'x-demo-view': 'invalid' }, { cookie: 'foo=bar' }, { origin: 'null' }] as Record<string, string>[])
      assert.equal((await post('/mcp', list, { origin: desk, ...h })).status, 403)
    assert.equal(calls.length, 0)
  }
})

test('private session, role, work tag, payload limit and visitor boundaries', async () => {
  const { post, send, login, calls } = platform()
  assert.equal((await post('/private/session', undefined, { origin: desk })).status, 403)
  assert.equal((await send('/private/session', {}, 'POST')).status, 403)
  assert.equal(calls.length, 0)
  assert.equal((await send('/private/state')).status, 403)
  const a = await login(), b = await login()
  const ctx = await send('/private/work/context', a)
  assert.equal(ctx.status, 200)
  assert(!ctx.headers.has('access-control-allow-origin'))
  const tag = ctx.headers.get('etag')!
  assert(tag)
  assert.equal((await post('/private/work/report-number', {}, { ...b, 'if-match': tag })).status, 412)
  const role = { identity: 'AUTHOR', epoch: 1 }
  assert.equal((await post('/private/role', { ...role, extra: true }, a)).status, 400)
  assert.equal((await send('/private/role', { ...a, origin: 'https://frame.test', 'content-type': 'application/json' },
    'POST', JSON.stringify(role).padEnd(16385))).status, 400)
  assert.equal((await post('/private/role', role, a)).status, 200)
  assert.equal((await post('/private/role', role, a)).status, 409)
  assert.equal((await send('/private/choice/VIDEO/53/2', a)).status, 200)
  assert.equal((await send('/private/choice/VIDEO/53/2', b)).status, 404)
  assert.equal((await post('/private/role', { identity: 'VIEWER', epoch: 2 }, a)).status, 200)
  assert.equal((await post('/private/work/report-number', {}, { ...a, 'if-match': tag })).status, 412)
})

test('Worker handles a complete asset, single ranges, HEAD and visibility changes during a read', async () => {
  const { send, post, login, env, assets } = platform()
  const a = await login(), b = await login()
  const full = await send(play, a)
  assert.equal(full.status, 200)
  assert.deepEqual(new Uint8Array(await full.arrayBuffer()), frames)
  for (const range of ['bytes=3-5', 'bytes=3-', 'bytes=-3', 'bytes=3-8']) {
    const response = await send(play, { ...a, range })
    assert.equal(response.status, 206)
    assert.equal(response.headers.get('content-range'), 'bytes 3-5/6')
    assert.equal(response.headers.get('content-length'), '3')
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), frames.slice(3))
  }
  for (const range of ['bytes=6-', 'bytes=-0', 'bytes=3-1', 'bytes=0-1,3-4', 'bytes=-', '']) {
    const response = await send(play, { ...a, range })
    assert.equal(response.status, 416)
    assert.equal(response.headers.get('content-range'), 'bytes */6')
  }
  const head = await send(play, a, 'HEAD')
  assert.equal(head.headers.get('content-length'), '6')
  assert.equal(await head.text(), '')
  const hide = { ...video, epoch: 2, operation: 'PRIVATE' }
  assert.equal((await post('/private/moderate', { ...hide, epoch: 1 }, a)).status, 403)
  await post('/private/role', { identity: 'OPERATOR', epoch: 1 }, a)
  const fetch = env.ASSETS.fetch
  env.ASSETS.fetch = async request => {
    env.ASSETS.fetch = fetch
    assert.equal((await post('/private/moderate', hide, a)).status, 200)
    return fetch(request)
  }
  assert.equal((await send(play, a)).status, 404)
  const before = assets.length
  assert.equal((await send(play, a)).status, 404)
  assert.equal(assets.length, before)
  assert.equal((await send(play, b)).status, 200)
})

test('comparison requires distinct consent, a current scope and a single-use ticket', async () => {
  const { login, post, assets } = platform()
  const user = await login()
  const grant = await post('/private/compare-scope', { epoch: 1, consented: true }, user)
  const h = { origin: desk, 'x-compare-scope': (await grant.json()).scope }
  const input = { ...video, purpose: 'COMPARE', quality: 'SMALL' }
  assert.equal((await post('/compare/ticket', input, { ...user, ...h })).status, 403)
  assert.equal((await post('/compare/ticket', input, { origin: desk })).status, 403)
  assert.equal(assets.length, 0)
  const issued = await post('/compare/ticket', input, h)
  assert.equal(issued.status, 200)
  const ticket = { ticket: (await issued.json()).ticket }
  const image = await post('/compare/image', ticket, h)
  assert.equal(image.headers.get('content-type'), 'image/jpeg')
  assert.equal(image.headers.get('access-control-allow-origin'), desk)
  assert((await image.arrayBuffer()).byteLength > 100)
  assert.equal((await post('/compare/image', ticket, h)).status, 403)
  assert.equal((await post('/private/role', { identity: 'GUEST', epoch: 1 }, user)).status, 200)
  assert.equal((await post('/compare/ticket', input, h)).status, 403)
})
