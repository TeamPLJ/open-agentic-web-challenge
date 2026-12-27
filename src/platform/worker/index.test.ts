import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import worker, { PlatformSpace } from './index.ts'
import type { Storage } from './storage.ts'
import type { Env } from './transport.ts'

const desk = 'https://desk.test'
const video = { service: 'VIDEO', postId: '51', version: 1 }
const play = '/private/play/VIDEO/51/1'
const frames = new Uint8Array([1, 2, 3, 4, 5, 6])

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
