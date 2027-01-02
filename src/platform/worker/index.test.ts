import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { encode } from 'jpeg-js'
import { digest } from '../compare/manifest.ts'
import { Library } from '../fixtures/catalog.ts'
import { pageRejected, pageTool, type Page } from '../public-page.ts'
import { DatabaseSync } from 'node:sqlite'
import worker, { PlatformSpace } from './index.ts'
import type { Storage } from './storage.ts'
import type { Env } from './transport.ts'

const desk = 'https://desk.test'
const video = { service: 'VIDEO', postId: '51', version: 1 }
const play = '/private/play/VIDEO/51/1'
const frames = new Uint8Array([1, 2, 3, 4, 5, 6])

// The Fetch adapter supplies one real JPEG in memory. check-worker exercises
// the packaged manifest and files through workerd's ASSETS binding.
const jpeg = encode({ width: 8, height: 8, data: Buffer.alloc(8 * 8 * 4, 100) }).data
const jpegId = digest(jpeg)

function database() {
  const sql = new DatabaseSync(':memory:')
  let alarm: number | null = null
  const storage: Storage = {
    sql: { exec: (query, ...args) => sql.prepare(query).all(...args) },
    transactionSync(work) {
      sql.exec('BEGIN')
      try {
        const result = work()
        sql.exec('COMMIT')
        return result
      } catch (error) { sql.exec('ROLLBACK'); throw error }
    },
    async getAlarm() { return alarm },
    async setAlarm(at) { alarm = at },
    async deleteAlarm() { alarm = null },
    async deleteAll() { sql.exec('DROP TABLE space; DROP TABLE jobs') },
  }
  return { sql, storage }
}

// Dispatch the actual Fetch handler and DO class against local bindings only.
function platform(site: Env['SITE'] = 'VIDEO') {
  const origin = site === 'VIDEO' ? 'https://frame.test' : 'https://weave.test'
  const assets: string[] = [], calls: unknown[] = []
  const databases = new Map<unknown, ReturnType<typeof database>>()
  const objects = new Map<unknown, PlatformSpace>()
  const env: Env = {
    SPACE_SECRET: 'unit-test-only-secret-value-for-routing',
    DEMO_END_AT: new Date(Date.now() + 86_400_000).toISOString(),
    SITE: site, SITE_ORIGIN: origin, DESK_ORIGIN: desk,
    SPACES: {
      idFromName: name => name,
      get(id) {
        calls.push(id)
        if (!databases.has(id)) databases.set(id, database())
        if (!objects.has(id)) objects.set(id, new PlatformSpace(databases.get(id)!, env))
        return objects.get(id)!
      },
    },
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname
        assets.push(path)
        assert.equal(request.url, origin + path)
        assert.equal(request.method, 'GET')
        for (const name of ['range', 'cookie', 'authorization', 'origin', 'x-compare-scope', 'x-demo-view'])
          assert(!request.headers.has(name))
        if (path === '/') return new Response('shared', { headers: { 'Content-Type': 'text/html' } })
        if (path === '/_internal/media/harbour.mp4') return new Response(frames)
        if (path === '/_internal/media/polar.jpg') return new Response('image')
        const base = site.toLowerCase()
        if (path === '/' + base + '.network.json')
          return new Response(await readFile(new URL('../' + base + '-agent' + path, import.meta.url), 'utf8'))
        if (path === '/_internal/compare/manifest.json')
          return Response.json({ 'harbour.SMALL': { id: jpegId, length: jpeg.length } })
        if (path === '/_internal/compare/' + jpegId + '.jpg') return new Response(new Uint8Array(jpeg))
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
    assert.equal(response.headers.get('x-demo-events'), 'websocket')
    const cookies = response.headers.getSetCookie()
    assert.equal(cookies.length, 2)
    for (const cookie of cookies) {
      assert.match(cookie, /; Path=\/private\/; HttpOnly; Secure; SameSite=Strict/)
      assert.doesNotMatch(cookie, /domain=/i)
    }
    assert.equal(cookies.filter(c => c.includes('Expires=')).length, 1)
    return { cookie: cookies.map(c => c.split(';')[0]).join('; ') }
  }
  return { send, post, login, env, assets, calls, objects, databases }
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
  const shared = await send('/VIDEO/51')
  assert.match(shared.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
  assert.equal(shared.headers.get('cross-origin-opener-policy'), 'unsafe-none')
  assert.equal(await shared.text(), 'shared')
  assert.deepEqual(assets, ['/'])
  const weave = platform('SOCIAL')
  assert.equal((await weave.send('/PROFILE/17')).status, 200)
  assert.equal((await weave.send('/PHOTO/17')).status, 200)
  assert.equal((await weave.send('/VIDEO/51')).status, 404)
})

test('credential-free DESK preflight never creates a space or reads an asset', async () => {
  const { send, assets, calls } = platform()
  for (const path of ['/mcp', '/compare/fetch', '/compare/ticket', '/compare/image']) {
    const mcp = path === '/mcp'
    const permit = { origin: desk, 'access-control-request-method': 'POST',
      'access-control-request-headers': mcp ? 'content-type, X-Demo-View' : 'Content-Type, x-compare-scope' }
    assert.equal((await send(path, { origin: desk, 'access-control-request-method': 'POST' }, 'OPTIONS')).status, 204)
    assert.equal((await send(path, permit, 'OPTIONS')).status, 204) // already open Desk tabs
    const response = await send(path, { ...permit,
      'access-control-request-headers': 'cache-control, ' + permit['access-control-request-headers'] }, 'OPTIONS')
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('access-control-max-age'), '60')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(response.headers.get('access-control-allow-headers')?.split(', '), mcp
      ? ['Content-Type', 'MCP-Protocol-Version', 'Accept', 'X-Demo-View', 'Cache-Control']
      : ['Content-Type', 'X-Compare-Scope', 'Cache-Control'])
    assert.equal(response.headers.get('access-control-allow-origin'), desk)
    assert.equal(response.headers.get('vary'), 'Origin')
    assert(!response.headers.has('access-control-allow-credentials'))
    assert(!response.headers.has('set-cookie'))
    for (const headers of [{ origin: 'https://other.test' }, { cookie: 'key=test' }, { authorization: 'test' },
      { 'access-control-request-method': 'GET' }, { 'access-control-request-headers': 'cache-control, x-extra' },
      { 'access-control-request-headers': mcp ? 'X-Compare-Scope' : 'X-Demo-View' }] as Record<string, string>[]) {
      const denied = await send(path, { ...permit, ...headers }, 'OPTIONS')
      assert.equal(denied.status, 403)
      assert(!denied.headers.has('access-control-max-age'))
    }
  }
  for (const [path, header] of [['/compare/renew', 'x-photo-renewal'], ['/case-report/send', 'x-case-link']]) {
    const permit = { origin: desk, 'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type, ' + header }
    const response = await send(path, permit, 'OPTIONS')
    assert.equal(response.status, 204)
    assert(!response.headers.has('access-control-max-age'))
    assert(!response.headers.get('access-control-allow-headers')?.toLowerCase().includes('cache-control'))
    assert.equal((await send(path, { ...permit,
      'access-control-request-headers': 'cache-control, content-type, ' + header }, 'OPTIONS')).status, 403)
  }
  assert.deepEqual([assets, calls], [[], []])
})

test('anonymous read-only MCP shares the definition and does not open private sessions', async () => {
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const { post, calls } = platform(site)
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
    const response = await post('/mcp', list, { origin: desk, 'cache-control': 'no-store' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert(!response.headers.has('access-control-max-age'))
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
  const { login, post, assets, objects } = platform()
  const user = await login()
  const grant = await post('/private/compare-scope', { epoch: 1, consented: true }, user)
  const h = { origin: desk, 'cache-control': 'no-store', 'x-compare-scope': (await grant.json()).scope }
  const input = { ...video, purpose: 'COMPARE', quality: 'SMALL' }
  for (const path of ['/compare/ticket', '/compare/fetch']) {
    assert.equal((await post(path, input, { ...user, ...h })).status, 403)
    assert.equal((await post(path, input, { origin: desk })).status, 403)
  }
  assert.equal(assets.length, 0)
  objects.clear()
  const issued = await post('/compare/ticket', input, h)
  assert.equal(issued.status, 200)
  const ticket = { ticket: (await issued.json()).ticket }
  const direct = await post('/compare/fetch', input, h)
  const image = await post('/compare/image', ticket, h)
  for (const response of [issued, image, direct]) {
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert(!response.headers.has('access-control-max-age'))
  }
  for (const response of [image, direct]) {
    assert.equal(response.headers.get('content-type'), 'image/jpeg')
    assert.equal(response.headers.get('access-control-allow-origin'), desk)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), jpeg)
  }
  assert.equal((await post('/compare/fetch', { ...input, version: 2 }, h)).status, 409)
  assert.equal((await post('/compare/fetch', ticket, h)).status, 400)
  assert.equal((await post('/compare/image', ticket, h)).status, 403)
  const unused = await post('/compare/ticket', input, h)
  assert.equal(unused.status, 200)
  const pending = { ticket: (await unused.json()).ticket }
  assert.equal((await post('/private/role', { identity: 'GUEST', epoch: 1 }, user)).status, 200)
  const denied = await post('/compare/image', pending, h)
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.get('cache-control'), 'no-store')
  assert.equal((await post('/compare/ticket', input, h)).status, 403)
  assert.equal((await post('/compare/fetch', input, h)).status, 403)
})

test('routing rejects forged, mixed, duplicate, cross-site and expired credentials before DO lookup', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { post, send, login, env, calls } = platform()
  const other = platform('SOCIAL')
  const a = await login(), b = await login()
  assert.notEqual(calls[0], calls[1])
  const [space, session] = a.cookie.split('; ')
  const [otherSpace] = b.cookie.split('; ')
  const issued = await post('/private/compare-scope', { epoch: 1, consented: true }, a)
  const grant = await issued.json()
  assert.match(grant.scope, /^cmp_[\w-]{43}$/)
  const count = calls.length
  const corrupt = (value: string) => value.slice(0, -1) + (value.endsWith('A') ? 'B' : 'A')
  for (const cookie of [space, session, otherSpace + '; ' + session, corrupt(a.cookie),
    corrupt(space) + '; ' + session, a.cookie + '; ' + space, a.cookie + '; ' + session])
    assert.ok((await send('/private/state', { cookie })).status >= 400)
  assert.equal((await post('/private/session', { create: true })).status, 400)
  assert.equal((await post('/private/session', undefined, { 'x-plj-create': 'forged' })).status, 403)
  assert.equal((await other.send('/private/state', a)).status, 403)
  const scope = { origin: desk, 'x-compare-scope': grant.scope }
  assert.equal((await other.post('/compare/ticket', {}, scope)).status, 403)
  assert.equal(other.calls.length, 0)
  assert.equal((await post('/compare/ticket', {}, { ...scope, 'x-compare-scope': corrupt(grant.scope) })).status, 403)
  now = grant.expiresAt
  assert.equal((await post('/compare/ticket', {}, scope)).status, 403)
  now += 3_600_000
  assert.equal((await post('/private/session', undefined, a)).status, 401)
  env.SPACE_SECRET = ''
  assert.equal((await post('/private/session', undefined)).status, 503)
  assert.equal(calls.length, count)
})

test('private status contexts keep a strong If-Match across edge compression and reject weak tags', async () => {
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const { login, send, post } = platform(site)
    const owner = await login()
    const ctx = await send('/private/work/status-context', owner)
    assert.equal(ctx.status, 200)
    const tag = ctx.headers.get('etag')!
    assert.match(tag, /^"[a-f0-9]{36}"$/)
    const policy = ctx.headers.get('cache-control')!.split(/,\s*/)
    assert.ok(policy.includes('no-store'))
    const lookup = (value: string) => post('/private/work/restore-status', { requestId: 'unused' },
      { ...owner, 'if-match': value })
    assert.equal((await lookup('W/' + tag)).status, 412)
    assert.ok(policy.includes('no-transform'))
    assert.equal((await (await lookup(tag)).json()).code, 'NOT_FOUND')
    assert.equal((await send('/private/state', owner)).headers.get('cache-control'), 'no-store')
  }
})

test('recreation preserves a live write tag, one receipt, moderation and owner lookup across explicit login', async () => {
  const { login, send, post, objects, calls, databases } = platform()
  const a = await login(), b = await login()
  const context = await send('/private/work/context', a)
  const generation = context.headers.get('x-local-space')
  assert.ok(Number.isSafeInteger(Number(generation)) && Number(generation) > 0)
  const { reportTag } = (await context.json()).posts[0]
  const tagged = { ...a, 'if-match': reportTag }
  const { requestId } = await (await post('/private/work/report-number', {}, tagged)).json()
  const data = { requestId, formId: 'Y1', postId: '51', category: 'NCII' }
  const { sql } = databases.get(calls[0])!
  const saved = String(sql.prepare('SELECT data FROM space').get()!.data)
  for (const raw of [...a.cookie.split('; ').map(v => v.split('=')[1]), reportTag.slice(1, -1)])
    assert.ok(!saved.includes(raw))
  objects.clear()
  const fresh = await send('/private/work/context', a)
  assert.equal(fresh.headers.get('x-local-session'), context.headers.get('x-local-session'))
  assert.equal((await fresh.json()).posts[0].reportTag, reportTag)
  const submit = async () => (await post('/private/work/report', data, tagged)).json()
  const [one, two] = await Promise.all([submit(), submit()])
  assert.equal(one.code, 'PENDING')
  assert.deepEqual(two, one)
  objects.clear()
  assert.deepEqual(await submit(), one)
  const status = async (headers: typeof a) => {
    const ctx = await send('/private/work/status-context', headers)
    return (await post('/private/work/restore-status', { requestId }, { ...headers, 'if-match': ctx.headers.get('etag')! })).json()
  }
  assert.equal((await status(b)).code, 'NOT_FOUND')
  assert.equal((await post('/private/role', { identity: 'OPERATOR', epoch: 1 }, a)).status, 200)
  assert.equal((await post('/private/moderate', { ...video, operation: 'PRIVATE', epoch: 2 }, a)).status, 200)
  objects.clear()
  assert.equal((await (await send('/private/state', a)).json()).role, 'OPERATOR')
  assert.equal((await send(play, a)).status, 404)
  assert.equal((await post('/private/logout', { epoch: 1 }, a)).status, 409)
  const logout = await post('/private/logout', { epoch: 2 }, a)
  assert.equal(logout.status, 204)
  assert.equal(logout.headers.getSetCookie().length, 1)
  const space = { cookie: a.cookie.split('; ')[0] }
  objects.clear()
  assert.equal((await post('/private/session', undefined, space)).status, 401)
  assert.equal((await send('/private/state', a)).status, 401)
  const resume = await post('/private/continue', undefined, space)
  assert.equal(resume.status, 204)
  const next = { cookie: space.cookie + '; ' + resume.headers.getSetCookie()[0].split(';')[0] }
  const after = await send('/private/work/context', next)
  assert.equal(after.headers.get('x-local-space'), generation)
  assert.notEqual(after.headers.get('x-local-session'), context.headers.get('x-local-session'))
  assert.equal(after.headers.get('x-local-account'), 'U1')
  assert.equal((await post('/private/work/report', data, { ...next, 'if-match': reportTag })).status, 412)
  assert.deepEqual(await status(next), one)
  assert.equal((await send(play, b)).status, 200)
})

test('alarm reservation precedes writes, survives eviction and expires unused numbers even after logout', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { login, send, post, databases, calls, objects, env } = platform()
  const user = await login()
  const { sql, storage } = databases.get(calls[0])!
  const view = await (await send('/private/work/context', user)).json()
  const tagged = { ...user, 'if-match': view.posts[0].reportTag }
  const issue = () => post('/private/work/report-number', {}, tagged)
  const reserve = storage.setAlarm
  storage.setAlarm = async () => { throw Error('alarm unavailable') }
  assert.equal((await issue()).status, 503)
  const jobs = () => sql.prepare("SELECT * FROM jobs WHERE kind='report'").all()
  assert.equal(jobs().length, 0)
  storage.setAlarm = reserve
  const issued = await (await issue()).json()
  assert.equal(jobs()[0].key, issued.requestId)
  assert.equal(await storage.getAlarm(), issued.expiresAt)
  now++
  assert.equal((await issue()).status, 200)
  assert.equal(await storage.getAlarm(), issued.expiresAt)
  assert.equal((await post('/private/logout', { epoch: 1 }, user)).status, 204)
  objects.clear()
  const object = new PlatformSpace({ storage }, env)
  const wake = async () => { await storage.deleteAlarm(); await object.alarm() }
  now = issued.expiresAt
  await wake()
  assert.equal(jobs().length, 1)
  assert.equal(await storage.getAlarm(), now + 1)
  await object.alarm()
  assert.equal(jobs().length, 1)
  now++
  await wake()
  assert.equal(jobs().length, 0)
  assert.equal(await storage.getAlarm(), Date.parse(env.DEMO_END_AT!))
  now = Date.parse(env.DEMO_END_AT!)
  const count = calls.length
  assert.equal((await post('/private/session', undefined)).status, 410)
  assert.equal((await send('/private/state', user)).status, 410)
  assert.equal(calls.length, count)
  await wake()
  await object.alarm()
  assert.equal(await storage.getAlarm(), null)
  assert.equal(sql.prepare("SELECT name FROM sqlite_master WHERE name IN ('space','jobs')").all().length, 0)
})

test('interrupted reset leaves no usable login, jobs or comparison grant and retries deletion only', async () => {
  const { login, send, post, databases, calls, objects, env } = platform()
  const user = await login()
  const grant = await (await post('/private/compare-scope', { epoch: 1, consented: true }, user)).json()
  const { sql, storage } = databases.get(calls[0])!
  const clear = storage.deleteAll
  storage.deleteAll = async () => { throw Error('cleanup interrupted') }
  assert.equal((await post('/private/reset', { epoch: 1 }, user)).status, 503)
  assert.equal(sql.prepare('SELECT data FROM space').get()!.data, null)
  assert.equal(sql.prepare('SELECT * FROM jobs').all().length, 0)
  assert.ok(await storage.getAlarm())
  storage.deleteAll = clear
  objects.clear()
  await new PlatformSpace({ storage }, env).alarm()
  assert.equal(await storage.getAlarm(), null)
  assert.equal((await post('/private/session', undefined, user)).status, 410)
  assert.equal((await send('/private/state', user)).status, 410)
  assert.equal((await post('/compare/ticket', {}, { origin: desk, 'x-compare-scope': grant.scope })).status, 410)
  assert.equal(sql.prepare("SELECT name FROM sqlite_master WHERE name='space'").all().length, 0)
})

test('a damaged or superseded login can be cleared without losing the visitor space', async () => {
  const { login, post } = platform()
  const user = await login()
  const space = user.cookie.split('; ')[0]
  const damaged = { cookie: space + '; __Secure-plj=invalid' }
  const cross = await post('/private/session', undefined, { ...damaged, origin: desk })
  assert.equal(cross.status, 403)
  assert.deepEqual(cross.headers.getSetCookie(), [])
  for (const stale of [damaged, user]) {
    const reply = await post('/private/session', undefined, stale)
    assert.equal(reply.status, 401)
    const cleared = reply.headers.getSetCookie()
    assert.equal(cleared.length, 1)
    assert.match(cleared[0], /^__Secure-plj=; .*Max-Age=0/)
    const resume = await post('/private/continue', undefined, { cookie: space })
    assert.equal(resume.status, 204)
    const cookie = space + '; ' + resume.headers.getSetCookie()[0].split(';')[0]
    assert.equal((await post('/private/session', undefined, { cookie })).status, 204)
  }
})

test('a lost session cookie requires explicit U1 re-login, invalidating the former session and tags', async () => {
  const { send, post, login } = platform()
  const user = await login()
  const space = { cookie: user.cookie.split('; ')[0] }
  const context = await send('/private/work/context', user)
  const tag = (await context.json()).posts[0].reportTag
  assert.equal((await post('/private/session', undefined, space)).status, 401)
  const resumed = await post('/private/continue', undefined, space)
  assert.equal(resumed.status, 204)
  assert.equal((await send('/private/state', user)).status, 401)
  const current = { cookie: space.cookie + '; ' + resumed.headers.getSetCookie()[0].split(';')[0] }
  const next = await send('/private/work/context', current)
  assert.equal(next.headers.get('x-local-account'), 'U1')
  assert.notEqual(next.headers.get('x-local-session'), context.headers.get('x-local-session'))
  assert.equal((await post('/private/work/report-number', {}, { ...current, 'if-match': tag })).status, 412)
})

test('failed SQL transaction rolls back memory, and reset during a read suppresses the late response', async () => {
  const { send, post, login, env, calls, databases } = platform()
  const user = await login()
  const { storage } = databases.get(calls[0])!
  const exec = storage.sql.exec
  storage.sql.exec = (query, ...args) => {
    if (query.startsWith('INSERT INTO jobs')) throw Error('Simulated failure after snapshot write')
    return exec(query, ...args)
  }
  assert.equal((await post('/private/role', { identity: 'OPERATOR', epoch: 1 }, user)).status, 503)
  storage.sql.exec = exec
  assert.equal((await (await send('/private/state', user)).json()).role, 'VIEWER')
  const fetch = env.ASSETS.fetch
  env.ASSETS.fetch = async request => {
    const reset = await post('/private/reset', { epoch: 1 }, user)
    assert.equal(reset.status, 204)
    assert.equal(reset.headers.getSetCookie().length, 2)
    return fetch(request)
  }
  assert.equal((await send(play, user)).status, 404)
  assert.equal((await post('/private/session', undefined, user)).status, 410)
})

const consent = { epoch: 1, consented: true }
const rpc = (service: string, postId: string) => ({
  jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_post_public', arguments: { service, postId } },
})

test('viewer consent yields separate, durable, credential-free grants bound to the current login', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { post, send, login, calls, databases, assets, objects } = platform()
  const user = await login()
  for (const data of [{}, { ...consent, epoch: 2 }, { ...consent, consented: 1 }, { ...consent, account: 'U1' }])
    assert.equal((await post('/private/demo-view', data, user)).status, 403)
  const context = await send('/private/work/context', user)
  const grant = await post('/private/demo-view', consent, user)
  const compare = await post('/private/compare-scope', consent, user)
  for (const response of [grant, compare]) {
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    for (const name of ['x-local-space', 'x-local-account', 'x-local-session'])
      assert.equal(response.headers.get(name), context.headers.get(name))
  }
  const permit = await grant.json()
  assert.deepEqual(Object.keys(permit).sort(), ['expiresAt', 'view'])
  const { view, expiresAt } = permit
  assert.ok(/^view_[\w-]{43}$/.test(view))
  assert.equal(expiresAt, Math.floor((now + 3_600_000) / 1000) * 1000)
  const { scope, expiresAt: photoUntil } = await compare.json()
  assert.equal(photoUntil, Math.floor((now + 900_000) / 1000) * 1000)
  const { sql } = databases.get(calls[0])!
  const saved = String(sql.prepare('SELECT data FROM space').get()!.data)
  assert.ok(!saved.includes(view) && !saved.includes(scope))
  const headers = { origin: desk, 'x-demo-view': view }
  const input = rpc('VIDEO', '51')
  const count = calls.length
  const invalid: Record<string, string>[] = [{ origin: 'null' }, { origin: 'https://frame.test' }, user, { authorization: 'secret' },
    { 'x-compare-scope': scope }, ...['', scope, scope.replace('cmp_', 'view_'), view + ',' + view,
      view.slice(0, -1) + (view.endsWith('A') ? 'B' : 'A')].map(value => ({ 'x-demo-view': value }))]
  for (const extra of invalid) {
    assert.equal((await post('/mcp', input, { ...headers, ...extra })).status, 403)
  }
  assert.equal((await send('/mcp', { 'x-demo-view': view }, 'POST', JSON.stringify(input))).status, 403)
  assert.equal((await send('/private/state', { ...user, 'x-demo-view': view })).status, 403)
  assert.equal((await post('/compare/ticket', {}, { origin: desk, 'x-compare-scope': view.replace('view_', 'cmp_') })).status, 403)
  const other = platform('SOCIAL')
  assert.equal((await other.post('/mcp', input, headers)).status, 403)
  assert.equal(other.calls.length, 0)
  assert.equal(calls.length, count)
  assert.equal(assets.length, 0)
  objects.clear()
  now += 900_001
  assert.equal((await post('/compare/ticket', {}, { origin: desk, 'x-compare-scope': scope })).status, 403)
  const result = await post('/mcp', input, headers)
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('cache-control'), 'no-store')
  assert.equal(result.headers.get('access-control-allow-origin'), desk)
  for (const name of ['set-cookie', 'x-local-space', 'x-local-account', 'x-local-session', 'access-control-allow-credentials'])
    assert.ok(!result.headers.has(name))
  assert.equal((await result.json()).result.structuredContent.code, 'MATCH')
  now = expiresAt
  const before = calls.length
  assert.equal((await post('/mcp', input, headers)).status, 403)
  assert.equal(calls.length, before)
})

const listPage = (cursor: string | null, limit = 10) => ({
  jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: pageTool, arguments: { cursor, limit } },
})

for (const site of ['SOCIAL', 'VIDEO'] as const) test(site + ' resumes a connected public list across eviction without missing or duplicating posts', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { post, login, objects, databases, env } = platform(site)
  env.FEED_EDITION = 'festival'
  const user = await login()
  const { view } = await (await post('/private/demo-view', consent, user)).json()
  const headers = { origin: desk, 'x-demo-view': view }
  const read = async (cursor: string | null, outcome: string) => {
    const response = await post('/mcp', listPage(cursor), headers)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('X-PLJ-Page'), outcome)
    return response.json()
  }
  const expected = new Library(site, true).rows().map(({ service, postId, version }) => ({ service, postId, version }))
  const posts: Page['posts'] = []
  let cursor: string | null = null
  // The first activation uses an existing snapshot without pagination data.
  for (let i = 0; i < expected.length; i += 10) {
    objects.clear()
    const result = await read(cursor, cursor ? 'restored' : 'first')
    assert.equal(result.error, undefined)
    const page: Page = result.result.structuredContent
    assert.equal(page.site, site)
    posts.push(...page.posts)
    if (cursor) {
      objects.clear()
      assert.deepEqual((await read(cursor, 'unavailable')).error, pageRejected)
    }
    cursor = page.nextCursor
    if (i + 10 < expected.length) {
      assert.ok(cursor)
      const { sql } = [...databases.values()][0]
      const data = String(sql.prepare('SELECT data FROM space').get()!.data)
      assert.ok(!data.includes(cursor) && !data.includes(view))
    }
    now += 38_500
  }
  assert.equal(cursor, null)
  assert.deepEqual(posts, expected)
})

test('a stored page remains tied to one active view, limit, revision and original deadline', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { post, login, objects, env } = platform()
  const owner = await login()
  const connect = async (user: typeof owner) => ({
    origin: desk, 'x-demo-view': (await (await post('/private/demo-view', consent, user)).json()).view,
  })
  const first = await connect(owner), second = await connect(owner), other = await connect(await login())
  const read = async (cursor: string | null, headers = first, limit = 2) => {
    const response = await post('/mcp', listPage(cursor, limit), headers)
    assert.equal(response.status, 200)
    const body = await response.json()
    if (body.error) assert.deepEqual(body, { jsonrpc: '2.0', id: 1, error: pageRejected })
    return { ...body, outcome: response.headers.get('X-PLJ-Page') }
  }
  const cursor = (await read(null)).result.structuredContent.nextCursor
  assert.ok(cursor)
  objects.clear()
  for (const headers of [second, other]) assert.equal((await read(cursor, headers)).outcome, 'unavailable')
  assert.equal((await read(crypto.randomUUID())).outcome, 'unavailable')
  assert.equal((await read('malformed')).outcome, 'invalid')
  assert.equal((await read(cursor, first, 1)).outcome, 'limit')
  now += 59_999
  const parallel = await Promise.all([read(cursor), read(cursor)])
  assert.equal(parallel.filter(r => r.result?.structuredContent.code === 'MATCH').length, 1)
  assert.equal(parallel.find(r => r.error)?.outcome, 'unavailable')
  const successful = parallel.find(r => r.result)
  assert.equal(successful.outcome, 'restored')
  assert.equal((await read(successful.result.structuredContent.nextCursor)).outcome, 'continued')
  const deadline = (await read(null)).result.structuredContent.nextCursor
  now += 60_000
  objects.clear()
  assert.equal((await read(deadline)).outcome, 'expired')
  const stale = (await read(null)).result.structuredContent.nextCursor
  env.FEED_EDITION = 'festival'
  objects.clear()
  assert.equal((await read(stale)).outcome, 'revised')
  const revoked = (await read(null)).result.structuredContent.nextCursor
  assert.equal((await post('/private/logout', { epoch: 1 }, owner)).status, 204)
  objects.clear()
  const denied = await post('/mcp', listPage(revoked, 2), first)
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.has('X-PLJ-Page'), false)
})

test('page diagnostics stay on connected list calls and report a full book without exposing its contents', async () => {
  const { post, login, objects, databases } = platform()
  const { view } = await (await post('/private/demo-view', consent, await login())).json()
  const headers = { origin: desk, 'x-demo-view': view }
  const first = listPage(null, 2)
  for (const response of [
    await post('/mcp', first, { origin: desk }),
    await post('/mcp', listPage('invalid'), { origin: desk }),
    await post('/mcp', rpc('VIDEO', '51'), headers),
  ]) assert.equal(response.headers.has('X-PLJ-Page'), false)
  const issued = await post('/mcp', first, headers)
  assert.equal(issued.headers.get('X-PLJ-Page'), 'first')
  assert.equal(issued.headers.has('access-control-expose-headers'), false)
  const { sql } = [...databases.values()][0]
  const saved = JSON.parse(String(sql.prepare('SELECT data FROM space').get()!.data))
  const [, page] = saved.login.pages[0]
  saved.login.pages = Array.from({ length: 512 }, (_, i) => [digest(String(i)), page])
  sql.prepare('UPDATE space SET data=?').run(JSON.stringify(saved))
  objects.clear()
  const full = await post('/mcp', first, headers)
  assert.equal(full.headers.get('X-PLJ-Page'), 'capacity')
  assert.deepEqual(await full.json(), { jsonrpc: '2.0', id: 1, error: pageRejected })
})

test('failed pagination commits expose no page and roll back consumption, ordinary reads stay read-only', async () => {
  const { post, login, databases } = platform()
  const { view } = await (await post('/private/demo-view', consent, await login())).json()
  const headers = { origin: desk, 'x-demo-view': view }
  const read = (cursor: string | null) => post('/mcp', listPage(cursor, 2), headers)
  const cursor = (await (await read(null)).json()).result.structuredContent.nextCursor
  assert.ok(cursor)
  const { storage } = [...databases.values()][0]
  const exec = storage.sql.exec
  storage.sql.exec = (query, ...args) => {
    if (query.startsWith('INSERT INTO jobs')) throw Error('Simulated failure after snapshot write')
    return exec(query, ...args)
  }
  assert.equal((await post('/mcp', rpc('VIDEO', '51'), headers)).status, 200)
  const failure = await read(cursor)
  assert.equal(failure.status, 503)
  assert.equal(failure.headers.has('X-PLJ-Page'), false)
  assert.equal((await failure.json()).result, undefined)
  storage.sql.exec = exec
  assert.equal((await (await read(cursor)).json()).result.structuredContent.code, 'MATCH')
  assert.deepEqual((await (await read(cursor)).json()).error, pageRejected)
})

test('private moderation is visible only to the same visitor with a new viewer grant after restart', async () => {
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const { post, login, objects, send } = platform(site)
    const target = site === 'VIDEO' ? video : { service: 'PROFILE', postId: '17', version: 2 }
    const a = await login(), b = await login()
    const issue = async (user: typeof a, epoch: number) =>
      (await (await post('/private/demo-view', { ...consent, epoch }, user)).json()).view
    const lookup = (view?: string) => post('/mcp', rpc(target.service, target.postId),
      { origin: desk, ...(view ? { 'x-demo-view': view } : {}) })
    const stale = await issue(a, 1), neighbor = await issue(b, 1)
    assert.equal((await post('/private/role', { identity: 'OPERATOR', epoch: 1 }, a)).status, 200)
    assert.equal((await post('/private/demo-view', { ...consent, epoch: 2 }, a)).status, 403)
    assert.equal((await post('/private/moderate', { ...target, operation: 'PRIVATE', epoch: 2 }, a)).status, 200)
    assert.equal((await post('/private/role', { identity: 'VIEWER', epoch: 2 }, a)).status, 200)
    const current = await issue(a, 3)
    objects.clear()
    assert.equal((await lookup(stale)).status, 403)
    assert.equal((await (await lookup(current)).json()).result.structuredContent.code, 'EMPTY')
    for (const view of [neighbor, undefined])
      assert.equal((await (await lookup(view)).json()).result.structuredContent.code, 'MATCH')
    const path = '/private/visibility/' + target.service + '/' + target.postId
    assert.equal((await (await send(path, a)).json()).status, 'PRIVATE')
    assert.equal((await (await send(path, b)).json()).status, 'PUBLIC')
    assert.equal((await post('/private/logout', { epoch: 3 }, a)).status, 204)
    objects.clear()
    assert.equal((await lookup(current)).status, 403)
  }
})

test('MCP discards in-flight reads on expiry, role change and reset, without returning an example', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const action of ['expiry', 'role', 'reset']) {
    const { post, login, env } = platform()
    const user = await login()
    const { view, expiresAt } = await (await post('/private/demo-view', consent, user)).json()
    const fetch = env.ASSETS.fetch
    env.ASSETS.fetch = async request => {
      if (action === 'expiry') now = expiresAt
      else {
        const data = action === 'role' ? { epoch: 1, identity: 'GUEST' } : { epoch: 1 }
        assert.ok((await post('/private/' + action, data, user)).ok)
      }
      return fetch(request)
    }
    const response = await post('/mcp', rpc('VIDEO', '51'), { origin: desk, 'x-demo-view': view })
    assert.equal(response.status, 403)
    assert.deepEqual(await response.json(), { error: 'DENIED' })
  }
})

test('events require a same-origin upgrade and a login before opening the object', async () => {
  const { login, send, calls, env } = platform()
  const a = await login()
  const count = calls.length
  const headers = { ...a, upgrade: 'websocket', origin: env.SITE_ORIGIN }
  for (const h of [a, { ...a, upgrade: 'websocket' }, { ...headers, origin: desk },
    { ...headers, 'sec-fetch-site': 'cross-site' }, { ...headers, cookie: '' }, { ...headers, 'x-demo-view': 'bad' }])
    assert.equal((await send('/private/events', h)).status, 403)
  assert.equal((await send('/private/events', headers, 'POST')).status, 403)
  assert.equal((await send('/private/state', headers)).status, 403)
  assert.equal(calls.length, count)
})

test('hibernation revalidates attachments and closes stale tabs before sending any signals', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { env, calls, databases, login, objects, post, send } = platform()
  const user = await login()
  const id = calls[0], { storage, sql } = databases.get(id)!
  const saved = JSON.parse(String(sql.prepare('SELECT data FROM space').get()!.data))
  const current = { generation: saved.generation, login: saved.login.hash, epoch: 1, revision: 1 }
  function socket(binding: typeof current | null) {
    const messages: unknown[] = []
    return {
      messages, closed: false, code: 0,
      close(code: number) { this.closed = true; this.code = code },
      send(data: string) { messages.push(JSON.parse(data)) },
      serializeAttachment(data: typeof current) { binding = data },
      deserializeAttachment() { return binding },
    }
  }
  const live = socket(current)
  const stale = [null, { ...current, epoch: 2 }, { ...current, generation: 0 }, { ...current, login: 'old' }].map(socket)
  const state = { storage, getWebSockets: () => [live, ...stale], acceptWebSocket() { assert.fail() } }
  objects.set(id, new PlatformSpace(state, env))
  assert.equal((await send('/private/state', user)).status, 200)
  assert.ok(stale.every(tab => tab.closed && !tab.messages.length))
  assert.deepEqual(stale.map(tab => tab.code), [4002, 4001, 4002, 4002])
  assert.ok(!live.closed)
  const context = await send('/private/work/protect-context', user)
  const headers = { ...user, 'if-match': context.headers.get('etag')! }
  await post('/private/work/protect', { kind: 'PROTECT', ref: 'T1', requestId: 'QP' }, headers)
  assert.deepEqual(live.messages, [{ type: 'registrations-changed' }])
  assert.ok(stale.every(tab => !tab.messages.length))
  now = saved.login.expires
  const wake = new PlatformSpace(state, env)
  await wake.alarm()
  assert.ok(live.closed)
  assert.equal(live.code, 4002)
  assert.equal(live.messages.length, 1)
})

test('reset can interrupt either the comparison manifest or the image transfer', async () => {
  for (const step of ['ticket', 'image', 'fetch']) {
    const { env, post, login } = platform()
    const user = await login()
    const { scope } = await (await post('/private/compare-scope', consent, user)).json()
    const headers = { origin: desk, 'x-compare-scope': scope }
    const input = { ...video, purpose: 'COMPARE', quality: 'SMALL' }
    const data = step !== 'image' ? input :
      { ticket: (await (await post('/compare/ticket', input, headers)).json()).ticket }
    const fetch = env.ASSETS.fetch
    env.ASSETS.fetch = async request => {
      if (step === 'fetch' && !request.url.endsWith('.jpg')) return fetch(request)
      assert.equal((await post('/private/reset', { epoch: 1 }, user)).status, 204)
      return fetch(request)
    }
    const response = await post('/compare/' + step, data, headers)
    assert.equal(response.status, 403)
    assert.deepEqual(await response.json(), { error: 'DENIED' })
  }
})

test('parallel tabs retain separate grants capped by login expiry, even across eviction', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { post, login, objects, calls } = platform()
  const user = await login()
  const end = now + 3_600_000
  now = end - 60_000
  const grants = await Promise.all([1, 2].map(async () => {
    const response = await post('/private/demo-view', consent, user)
    assert.equal(response.status, 200)
    return response.json()
  }))
  assert.ok(grants[0].view !== grants[1].view)
  objects.clear()
  const read = (view: string) => post('/mcp', rpc('VIDEO', '51'), { origin: desk, 'x-demo-view': view })
  for (const { view, expiresAt } of grants) {
    assert.ok(expiresAt > now && expiresAt <= end)
    assert.equal((await read(view)).status, 200)
  }
  now = end
  const before = calls.length
  for (const { view } of grants) assert.equal((await read(view)).status, 403)
  assert.equal(calls.length, before)
})

test('reversed Continue responses retire only the stale login and still require explicit viewer login', async () => {
  const { post, send, login, objects } = platform()
  const initial = await login()
  const space = { cookie: initial.cookie.split('; ')[0] }
  const resume = async () => {
    const response = await post('/private/continue', undefined, space)
    assert.equal(response.status, 204)
    return { cookie: space.cookie + '; ' + response.headers.getSetCookie()[0].split(';')[0] }
  }
  const older = await resume(), newer = await resume()
  objects.clear()
  assert.equal((await send('/private/state', older)).status, 401)
  assert.equal((await post('/private/continue', undefined, older)).status, 403)
  const stale = await post('/private/session', undefined, older)
  assert.equal(stale.status, 401)
  const cleared = stale.headers.getSetCookie()
  assert.equal(cleared.length, 1)
  assert.match(cleared[0], /^__Secure-plj=; Path=\/private\/; HttpOnly; Secure; SameSite=Strict; Max-Age=0$/)
  assert.equal((await send('/private/state', newer)).status, 200)
  assert.equal((await post('/private/session', undefined, space)).status, 401)
  const current = await resume()
  assert.equal((await send('/private/work/context', current)).headers.get('X-Local-Account'), 'U1')
  for (const prior of [initial, older, newer]) assert.equal((await send('/private/state', prior)).status, 401)
})

for (const site of ['SOCIAL', 'VIDEO'] as const) test(site + ' one viewer connection covers a reviewed report across DO evictions', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { login, send, post, objects, databases, calls, env } = platform(site)
  const owner = await login(), other = await login()
  const args = { epoch: 1, consented: true }
  const plain = await post('/private/demo-view', args, owner)
  assert.equal(plain.headers.has('x-case-link'), false)
  const pair = async (who = owner) => {
    const res = await post('/private/demo-view', args, { ...who, 'x-case-connect': '1' })
    const token = res.headers.get('x-case-link')
    assert.equal(res.status, 200)
    assert.ok(token && /^case_[\w-]{43}$/.test(token))
    const value = await res.json()
    assert.deepEqual(Object.keys(value).sort(), ['expiresAt', 'view'])
    return { token, view: value.view as string }
  }
  const { token, view } = await pair()
  const second = await pair(), neighbor = await pair(other)
  const target = site === 'VIDEO' ? video : { service: 'PROFILE', postId: '17', version: 2 }
  const path = '/case-report/'
  const headers = { origin: desk, 'x-case-link': token }
  const call = (op: string, data: unknown, link = token) => post(path + op, data, { ...headers, 'x-case-link': link })
  const opts = { origin: desk, 'access-control-request-headers': 'x-case-link, content-type', 'access-control-request-method': 'POST' }
  const pre = await send(path + 'preview', opts, 'OPTIONS')
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get('access-control-allow-origin'), desk)
  const before = calls.length
  const invalid: Record<string, string>[] = [{ origin: 'https://other.test' }, owner,
    { authorization: 'unrelated' }, { 'x-demo-view': view }, { 'x-compare-scope': view },
    { 'x-case-link': view }, { 'x-case-link': '' }]
  for (const bad of invalid) {
    assert.equal((await post(path + 'preview', target, { ...headers, ...bad })).status, 403)
  }
  assert.equal((await send(path + 'preview', { ...opts, 'access-control-request-headers': 'cookie' }, 'OPTIONS')).status, 403)
  assert.equal((await post('/mcp', {}, headers)).status, 403)
  assert.equal((await post('/compare/image', {}, headers)).status, 403)
  assert.equal((await post('/private/session', undefined, { 'x-case-link': token })).status, 403)
  assert.equal(calls.length, before)
  assert.equal((await call('preview', { ...target, version: 999 })).status, 412)
  const preview = await call('preview', target)
  assert.equal(preview.headers.get('access-control-allow-origin'), desk)
  assert.equal(preview.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await preview.json(), { previewRef: '/preview/' + target.service + '/' + target.postId + '/' + target.version })
  objects.clear()
  for (const link of [second.token, neighbor.token]) assert.equal((await call('number', target, link)).status, 412)
  const { requestId } = await (await call('number', target)).json()
  assert.ok(requestId)
  const payload = { requestId, postId: target.postId, formId: site === 'VIDEO' ? 'Y1' : 'F1', category: 'NCII' }
  objects.clear()
  assert.equal((await call('send', payload)).status, 412)
  assert.equal((await call('ready', { requestId }, second.token)).status, 412)
  assert.equal(await (await call('ready', { requestId })).json(), true)
  objects.clear()
  assert.equal((await call('ready', { requestId })).status, 412)
  assert.equal((await call('send', { ...payload, postId: '999' })).status, 412)
  const receipt = await (await call('send', payload)).json()
  assert.equal(receipt.code, 'PENDING')
  assert.ok(receipt.receiptId)
  objects.clear()
  assert.equal((await call('send', payload)).status, 412)
  assert.deepEqual(await (await call('status', { requestId })).json(), receipt)
  assert.equal((await (await call('status', { requestId }, neighbor.token)).json()).code, 'NOT_FOUND')
  for (const db of databases.values()) {
    const row = db.sql.prepare('SELECT data FROM space').get()
    assert.ok(row && !String(row.data).includes(token))
  }
  assert.equal(await (await call('close', {})).json(), true)
  objects.clear()
  assert.equal((await call('status', { requestId })).status, 403)
  assert.equal((await call('preview', target, second.token)).status, 200)
  assert.equal((await post('/private/role', { epoch: 1, identity: 'OPERATOR' }, owner)).status, 200)
  assert.equal((await post('/private/role', { epoch: 2, identity: 'VIEWER' }, owner)).status, 200)
  objects.clear()
  assert.equal((await call('preview', target, second.token)).status, 403)
  const stop = await pair(other)
  assert.equal((await post('/private/logout', { epoch: 1 }, other)).status, 204)
  assert.equal((await call('preview', target, stop.token)).status, 403)
  const cleared = await login(), retired = await pair(cleared)
  assert.equal((await post('/private/reset', { epoch: 1 }, cleared)).status, 204)
  objects.clear()
  assert.equal((await call('preview', target, retired.token)).status, 410)
  const fresh = await login(), life = await pair(fresh)
  await call('preview', target, life.token)
  const expired = await (await call('number', target, life.token)).json()
  assert.ok(expired.requestId)
  now += 120_001
  assert.equal((await call('ready', { requestId: expired.requestId }, life.token)).status, 412)
  now += 3_600_000
  assert.equal((await call('preview', target, life.token)).status, 403)
  const last = await pair(await login())
  env.DEMO_END_AT = new Date(now).toISOString()
  assert.equal((await call('preview', target, last.token)).status, 410)
})

test('both SQLite spaces retain deletions, original receipts and visitor boundaries after a compatible restart', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const { env, login, send, post, calls, databases, objects } = platform(site)
    const target = site === 'VIDEO' ? video : { service: 'PROFILE', postId: '17', version: 2 }
    const path = '/private/visibility/' + target.service + '/' + target.postId
    const visibility = async (who: { cookie: string }) => (await (await send(path, who)).json()).status
    const owner = await login(), other = await login()
    const context = await send('/private/work/context', owner)
    const generation = context.headers.get('x-local-space')
    const { reportTag, service, postId } = (await context.json()).posts.find(
      (item: typeof target) => item.postId === target.postId && item.service === target.service)
    const headers = { ...owner, 'if-match': reportTag }
    const { requestId } = await (await post('/private/work/report-number', {}, headers)).json()
    const formId = service === 'VIDEO' ? 'Y1' : 'F1'
    const receipt = await (await post('/private/work/report', { postId, formId, requestId, category: 'NCII' }, headers)).json()
    assert.equal(receipt.code, 'PENDING')
    assert.equal((await post('/private/role', { epoch: 1, identity: 'OPERATOR' }, owner)).status, 200)
    assert.equal((await post('/private/moderate', { ...target, operation: 'DELETE', epoch: 2 }, owner)).status, 200)
    assert.equal((await post('/private/role', { epoch: 2, identity: 'VIEWER' }, owner)).status, 200)
    const status = async (who: typeof owner) => {
      const ctx = await send('/private/work/status-context', who)
      return (await post('/private/work/restore-status', { requestId }, { ...who, 'if-match': ctx.headers.get('etag')! })).json()
    }
    objects.clear()
    assert.equal(await visibility(owner), 'DELETED')
    assert.equal(await visibility(other), 'PUBLIC')
    assert.equal((await send('/private/state', owner)).headers.get('x-local-space'), generation)
    assert.deepEqual(await status(owner), receipt)
    assert.equal((await status(other)).code, 'NOT_FOUND')
    const { storage, sql } = databases.get(calls[0])!
    const saved = String(sql.prepare('SELECT data FROM space').get()!.data)
    const incompatible = JSON.stringify({ ...JSON.parse(saved), version: 2 })
    const update = sql.prepare('UPDATE space SET data=? WHERE id=1')
    update.run(incompatible)
    objects.clear()
    assert.equal((await send('/private/state', owner)).status, 503)
    assert.equal(sql.prepare('SELECT data FROM space').get()!.data, incompatible)
    // Simulate returning the reader to a compatible copy. No production
    // rollback is permitted to overwrite a newer database with a backup.
    update.run(saved)
    objects.clear()
    assert.equal(await visibility(owner), 'DELETED')
    assert.deepEqual(await status(owner), receipt)
    now = Date.parse(env.DEMO_END_AT!)
    assert.equal((await send('/private/state', owner)).status, 410)
    await new PlatformSpace({ storage }, env).alarm()
    assert.equal(await storage.getAlarm(), null)
    assert.equal(sql.prepare("SELECT name FROM sqlite_master WHERE name IN ('space','jobs')").all().length, 0)
  }
})

test('a missing secret closes the session route, and shared links keep the correct WebSocket and opener policy', async () => {
  for (const site of ['SOCIAL', 'VIDEO'] as const) {
    const { env, post, send, calls } = platform(site)
    env.SPACE_SECRET = ''
    assert.equal((await post('/private/session', undefined)).status, 503)
    assert.equal(calls.length, 0)
    const result = await send(site === 'VIDEO' ? '/VIDEO/51' : '/PROFILE/17')
    assert.equal(result.headers.get('cross-origin-opener-policy'), 'unsafe-none')
    assert.ok(result.headers.get('content-security-policy')!.includes('wss://' + new URL(env.SITE_ORIGIN).host))
    env.DEMO_END_AT = '2027-02-29T12:00:00Z'
    env.SPACE_SECRET = 'unit-test-only-secret-value-for-routing'
    assert.equal((await post('/private/session', undefined)).status, 503)
    assert.equal(calls.length, 0)
  }
})

test('SQLite switches between the expanded feed and a compatible rollback reader without resurrecting posts', async () => {
  const { env, login, send, post, objects } = platform('VIDEO')
  const owner = await login(), neighbor = await login()
  const state = async (user: typeof owner) => (await send('/private/state',user)).json()
  const has = (data: {posts:{postId:string}[]}, id: string) => data.posts.some(p=>p.postId===id)
  const change = async (identity:string, epoch:number) =>
    assert.equal((await post('/private/role',{identity,epoch},owner)).status,200)
  const moderate = async (postId:string,epoch:number,operation:string) =>
    assert.equal((await post('/private/moderate',{service:'VIDEO',postId,version:1,epoch,operation},owner)).status,200)
  const prior = await state(owner)
  assert(!has(prior,'2001'))
  await change('OPERATOR',1)
  await moderate('51',2,'DELETE')
  await moderate('52',2,'PRIVATE')
  env.FEED_EDITION = 'festival'
  objects.clear()
  assert(has(await state(owner),'2001'))
  await moderate('2001',2,'DELETE')
  await moderate('2002',2,'PRIVATE')
  await change('VIEWER',2)
  for (const edition of ['festival','classic','classic','festival'] as const) {
    env.FEED_EDITION = edition
    objects.clear()
    const view = await state(owner)
    for (const id of ['51','52','2001','2002']) assert(!has(view,id))
    assert.equal(has(view,'2003'),edition==='festival')
    assert(has(await state(neighbor),'51'))
    assert.equal(has(await state(neighbor),'2001'),edition==='festival')
  }
})

test('deferred photo permission starts once after a long preparation and ends with its view',async t=>{
  let now=Math.floor(Date.now()/1000)*1000
  t.mock.method(Date,'now',()=>now)
  const {login,post,objects}=platform()
  const user=await login()
  const body={epoch:1,consented:true}
  const parent=await (await post('/private/demo-view',body,user)).json()
  const bind=()=>post('/private/compare-scope',{...body,defer:true},{...user,'x-photo-view':parent.view})
  assert.equal((await post('/private/compare-scope',{...body,defer:true},user)).status,403)
  const pending=await bind()
  assert.deepEqual(await pending.json(),{deferred:true,expiresAt:parent.expiresAt})
  assert.equal((await bind()).status,403)
  const headers={origin:desk,'x-photo-renewal':pending.headers.get('x-photo-renewal')!}
  const issue=(data:object)=>post('/compare/renew',data,headers)
  assert.equal((await issue({consented:true,previousExpiry:0})).status,403)
  assert.equal((await issue({consented:true,previousExpiry:parent.expiresAt})).status,403)
  assert.equal((await issue({consented:false,start:true})).status,403)
  now+=1100000
  objects.clear()
  const start={consented:true,start:true}
  const pair=await Promise.all([issue(start),issue(start)])
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,403])
  const photo=await pair.find(r=>r.ok)!.json()
  assert.equal(photo.expiresAt,now+900000)
  assert.match(photo.scope,/^cmp_/)
  assert.equal((await issue({consented:true,previousExpiry:photo.expiresAt})).status,409)
  now=parent.expiresAt-10000
  objects.clear()
  assert.equal((await issue(start)).status,403)
  const last=await (await issue({consented:true,previousExpiry:photo.expiresAt})).json()
  assert.equal(last.expiresAt,parent.expiresAt)
  assert.equal((await issue({close:true})).status,200)
  assert.equal((await issue(start)).status,403)
})

test('photo renewal needs the paired live viewer, fresh consent and an expired original deadline', async t => {
  let now = Date.now()
  t.mock.method(Date,'now',()=>now)
  const {login, post, objects, send} = platform()
  const user = await login()
  const initial = {epoch:1, consented:true}
  const view = (await (await post('/private/demo-view',initial,user)).json()).view
  const grant = await post('/private/compare-scope',initial,{...user,'x-photo-view':view})
  const secret = grant.headers.get('x-photo-renewal')!
  assert.match(secret,/^renew_/)
  const headers = {origin:desk, 'x-photo-renewal':secret}
  const {scope, expiresAt} = await grant.json()
  const body = {consented:true,previousExpiry:expiresAt}
  const path = '/compare/renew'
  assert.equal((await send(path,{origin:desk,'access-control-request-method':'POST',
    'access-control-request-headers':'content-type, x-photo-renewal'},'OPTIONS')).status,204)
  assert.equal((await post(path,{...body,previousExpiry:expiresAt-1},headers)).status,403)
  assert.equal((await post(path,body,headers)).status,409)
  now = expiresAt
  objects.clear()
  assert.equal((await post(path,body,{...headers,...user})).status,403)
  assert.equal((await post(path,body,{...headers,origin:'https://other.invalid'})).status,403)
  assert.equal((await post(path,body,{...headers,'x-photo-renewal':view})).status,403)
  assert.equal((await post(path,body,{...headers,'x-photo-renewal':scope})).status,403)
  assert.equal((await post(path,{...body,consented:false},headers)).status,403)
  assert.equal((await post('/compare/ticket',{},headers)).status,403)
  const pair = await Promise.all([post(path,body,headers),post(path,body,headers)])
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,403])
  const renewed = await pair.find(r=>r.ok)!.json()
  assert.equal(renewed.expiresAt,now+900000)
  assert.notEqual(renewed.scope,scope)
  const ticket = () => post('/compare/ticket',{...video,purpose:'COMPARE',quality:'SMALL'},
    {origin:desk,'x-compare-scope':renewed.scope})
  assert.equal((await ticket()).status,200)
  now = renewed.expiresAt
  objects.clear()
  assert.equal((await post(path,body,headers)).status,403)
  assert.equal((await post(path,{close:true},headers)).status,200)
  assert.equal((await post(path,{...body,previousExpiry:now},headers)).status,403)
})
