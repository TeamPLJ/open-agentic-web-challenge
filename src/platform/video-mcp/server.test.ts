import assert from 'node:assert/strict'
import { test } from 'node:test'
import { launch } from '../../../scripts/p01.ts'
import { planNextAction } from '../../desk/planner/plan-next-action.ts'
import { selectVideoTool } from '../video-agent/index.ts'

async function start() {
  for (let port = 4641; port < 4661; port += 2) {
    try {
      return await launch(port)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    }
  }
  throw Error('No free test ports')
}

test('P05 on the same Frame server as P01', async t => {
  const { apps, stop } = await start()
  t.after(stop)
  const [{ ctx: weave }, { ctx: frame }] = apps
  const { db, origin } = frame
  const endpoint = origin + '/mcp'
  const headers = {
    origin: frame.desk, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2025-11-25',
  }
  const rpc = async (method: string, params = {}, url = endpoint) => {
    const response = await fetch(url, {
      method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), frame.desk)
    assert.equal(response.headers.get('set-cookie'), null)
    return response.json()
  }
  const call = (name: string, args: unknown) => rpc('tools/call', { name, arguments: args })
  const manifest = await (await fetch(origin + '/agent-manifest.json')).json()
  const { front_man, hocon } = manifest.networks[0]
  const agent = (await (await fetch(origin + '/' + hocon)).json()).tools[0]
  assert.equal(front_man, 'VideoAgent')
  assert.equal(agent.name, front_man)
  assert.equal(agent.tools[0].url, endpoint)
  const init = await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' },
  })
  assert.equal(init.result.serverInfo.name, 'Frame-public')
  const { tools } = (await rpc('tools/list')).result
  const available = tools.map((tool: { name: string }) => tool.name)
  assert.deepEqual(available, agent.tools[0].tools)
  assert.deepEqual(tools[1].inputSchema.properties.service.enum, ['VIDEO'])
  const position = { service: 'VIDEO', postId: '53' } as const
  const list = async () => (await call('lookup_profile', { alias: 'demo' })).result.structuredContent.posts
  const one = async () => (await call('get_post_public', position)).result.structuredContent
  await t.test('both sites negotiate only versions supported by the single-message server', async () => {
    for (const site of [weave, frame]) {
      const url = site.origin + '/mcp'
      const send = (message: unknown, version?: string) => fetch(url, {
        method: 'POST', body: JSON.stringify(message),
        headers: { origin: frame.desk, 'content-type': 'application/json', accept: headers.accept,
          ...(version && { 'mcp-protocol-version': version }) },
      })
      for (const protocolVersion of ['2025-03-26', '2025-06-18', '2025-11-25']) {
        const params = { protocolVersion, capabilities: {}, clientInfo: { name: 'test', version: '1' } }
        const init = await send({ jsonrpc: '2.0', id: 1, method: 'initialize', params })
        const negotiated = (await init.json()).result.protocolVersion
        assert.equal(negotiated, protocolVersion === '2025-03-26' ? '2025-11-25' : protocolVersion)
        const ping = { jsonrpc: '2.0', id: 2, method: 'ping' }
        const reply = await send(ping, protocolVersion)
        assert.equal(reply.status, protocolVersion === '2025-03-26' ? 400 : 200)
        if (reply.ok) assert.deepEqual((await reply.json()).result, {})
      }
    }
  })
  await t.test('P03 selects just the newly published video from a three-video channel', async () => {
    assert.deepEqual(await one(), { code: 'EMPTY' })
    assert.equal((await list()).length, 2)
    assert.ok(db.publish({ identity: 'AUTHOR', epoch: 1 }, position))
    const posts = await list()
    assert.deepEqual(posts.map((p: { postId: string; duration: number }) => [p.postId, p.duration]),
      [['51', 60], ['52', 48], ['53', 36]])
    const plan = planNextAction({
      site: 'VIDEO', active: true, available: ['VIDEO'], sites: ['VIDEO'], purposes: ['PUBLIC'],
      clue: 'URL', remaining: 1, ...position,
    })
    const selected = await selectVideoTool(plan, {
      agent, available, mcpUrl: endpoint, current: () => true,
      propose: async ({ target }) => ({ action: 'get_post_public', args: target }),
    })
    assert.ok('action' in selected)
    const { result } = await call(selected.action, selected.args)
    assert.deepEqual(result.structuredContent, { site: 'VIDEO', code: 'MATCH', posts: [posts[2]] })
    const detailed = await rpc('tools/call', { name: selected.action, arguments: selected.args,
      _meta: { 'teamplj/publicContext': true } })
    const [{caption, tag, ...base}] = detailed.result.structuredContent.posts
    assert.ok(caption && tag)
    assert.deepEqual(base, posts[2])
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
    assert.doesNotMatch(result.content[0].text, /fixture|author|internalTest|timeRange|WRITER/)
  })
  await t.test('each site rejects the other service and Frame rejects injected data', async () => {
    const wrong = await rpc('tools/call', { name: 'get_post_public', arguments: position }, weave.origin + '/mcp')
    assert.equal(wrong.error.code, -32602)
    for (const args of [{ ...position, service: 'PHOTO' }, { ...position, rows: [] },
      { ...position, alias: 'demo' }, { ...position, timestamp: 12 }])
      assert.equal((await call('get_post_public', args)).error.code, -32602)
    assert.equal((await call('submit_hash', position)).error.code, -32602)
  })
  await t.test('private and deleted disappear from both reads, republication carries the new version', async () => {
    const session = { identity: 'OPERATOR', epoch: 1 } as const
    assert.ok(db.moderate(session, { ...position, version: 1 }, 'PRIVATE'))
    assert.deepEqual(await one(), { code: 'EMPTY' })
    assert.equal((await list()).length, 2)
    assert.ok(db.moderate(session, { ...position, version: 2 }, 'PUBLIC'))
    const restored = (await one()).posts[0]
    assert.equal(restored.version, 3)
    assert.equal(restored.duration, 36)
    assert.ok(db.moderate(session, { ...position, version: 3 }, 'DELETE'))
    assert.deepEqual(await one(), { code: 'EMPTY' })
    assert.equal((await list()).length, 2)
  })
  await t.test('catalog failure is not an empty channel', async () => {
    t.mock.method(db, 'rows', () => { throw Error('internal') })
    const { result } = await call('lookup_profile', { alias: 'demo' })
    assert.equal(result.isError, true)
    assert.deepEqual(result.structuredContent, { code: 'LOOKUP_FAILED' })
  })
})
