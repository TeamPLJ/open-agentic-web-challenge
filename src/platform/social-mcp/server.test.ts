import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createSite } from '../server/site.ts'
import { selectSocialTool } from '../social-agent/index.ts'
import { socialMcp } from './server.ts'

const desk = 'http://127.0.0.1:4320'
async function start() {
  for (let port = 4621; port < 4641; port++) {
    const app = createSite('SOCIAL', port, desk, socialMcp)
    try {
      app.server.listen(port, '127.0.0.1')
      await once(app.server, 'listening')
      return app
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    }
  }
  throw Error('No free test port')
}

test('P04 read-only MCP on the P01 Weave server', async t => {
  const { server, ctx, disconnect } = await start()
  t.after(() => { server.close(); disconnect() })
  const { origin, db } = ctx
  const endpoint = origin + '/mcp'
  const headers = { origin: desk, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  const send = (data: unknown) => fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(data) })
  const rpc = async (method: string, params = {}) => {
    const response = await send({ jsonrpc: '2.0', id: 1, method, params })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), desk)
    assert.equal(response.headers.get('set-cookie'), null)
    return response.json()
  }
  const call = (name: string, args: unknown) => rpc('tools/call', { name, arguments: args })
  const post = { service: 'PHOTO', postId: '17' } as const
  const get = () => call('get_post_public', post)
  const manifest = await (await fetch(origin + '/agent-manifest.json')).json()
  const { front_man, hocon } = manifest.networks[0]
  const agent = (await (await fetch(origin + '/' + hocon)).json()).tools[0]
  assert.equal(agent.name, front_man)
  assert.equal(agent.tools[0].url, endpoint)
  const init = await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' },
  })
  assert.equal(init.result.protocolVersion, '2025-11-25')
  assert.equal((await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202)
  const tools = (await rpc('tools/list')).result.tools
  const available = tools.map((tool: { name: string }) => tool.name)
  assert.deepEqual(available, ['lookup_profile', 'get_post_public', 'list_public_posts'])
  assert.deepEqual(available, agent.tools[0].tools)
  await t.test('P02 selection reaches the public catalog', async () => {
    const selection = await selectSocialTool({ site: 'SOCIAL', purpose: 'PUBLIC', ...post, remaining: 1 }, {
      agent, mcpUrl: endpoint, available, current: () => true,
      propose: async ({ target }) => ({ action: 'get_post_public', args: target }),
    })
    assert.ok('action' in selection)
    const { result } = await call(selection.action, selection.args)
    assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text))
    assert.equal(result.structuredContent.alias, 'tide')
    assert.equal(result.structuredContent.version, 2)
    assert.equal(result.isError, false)
    const list = (await call('lookup_profile', { alias: 'demo' })).result.structuredContent
    assert.equal(list.posts.length, 2)
    assert.ok(list.posts.every((p: { alias: string }) => p.alias === 'demo'))
  })
  await t.test('disallow untrusted origins, injected rows, mixed arguments and writes', async () => {
    assert.equal((await fetch(endpoint, { method: 'OPTIONS', headers })).status, 204)
    assert.equal((await fetch(endpoint, { method: 'POST', headers: { origin: 'https://other.example' } })).status, 403)
    assert.equal((await fetch(endpoint)).status, 405)
    for (const args of [{ ...post, rows: [] }, { ...post, alias: 'demo' }, { ...post, service: 'VIDEO' }])
      assert.equal((await call('get_post_public', args)).error.code, -32602)
    assert.equal((await call('report', post)).error.code, -32602)
  })
  await t.test('the same URL follows private, public and deleted states without revealing why it disappeared', async () => {
    const session = { identity: 'OPERATOR', epoch: 1 } as const
    assert.ok(db.moderate(session, { ...post, version: 2 }, 'PRIVATE'))
    assert.deepEqual((await get()).result.structuredContent, { code: 'EMPTY' })
    const account = (await call('lookup_profile', { alias: 'tide' })).result.structuredContent
    assert.equal(account.code, 'MATCH')
    assert.equal(account.site, 'SOCIAL')
    assert.deepEqual(account.posts.map(({ service, postId }: { service: string; postId: string }) =>
      [service, postId]), [['PHOTO', '19']])
    const profile = await call('get_post_public', { ...post, service: 'PROFILE' })
    assert.equal(profile.result.structuredContent.alias, 'demo')
    assert.ok(db.moderate(session, { ...post, version: 3 }, 'PUBLIC'))
    assert.equal((await get()).result.structuredContent.version, 4)
    assert.ok(db.moderate(session, { ...post, version: 4 }, 'DELETE'))
    assert.deepEqual((await get()).result.structuredContent, { code: 'EMPTY' })
  })
  await t.test('an unavailable catalog cannot produce an empty success or disclose the error', async () => {
    t.mock.method(db, 'rows', () => { throw Error('internal details') })
    const { result } = await get()
    assert.equal(result.isError, true)
    assert.deepEqual(result.structuredContent, { code: 'LOOKUP_FAILED' })
    assert.ok(!JSON.stringify(result).includes('internal details'))
  })
})
