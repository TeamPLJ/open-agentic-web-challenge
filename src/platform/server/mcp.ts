import { readFileSync } from 'node:fs'
import { pageTool, pageSchema, pageRejected } from '../public-page.ts'
import { publicPage } from './public-pages.ts'
import { exact, record, type Row, type Site } from '../common.ts'
import { body, fail, json, type Req, type Res } from './http.ts'
import type { Context, Extension } from './site.ts'

// This endpoint processes one message per request. 2025-03-26 requires batch support.
const versions = ['2025-11-25', '2025-06-18']
type Outcome = { code: string }
type Options = {
  site: Site
  serverName: string
  definitionUrl: URL
  listDescription: string
  singleDescription: string
  prepare: (name: unknown, args: unknown) => ((rows: Row[]) => Outcome) | undefined
}

async function mcp(req: Req, res: Res, { origin, desk, db }: Context, options: Options, tools: unknown[]) {
  const source = req.headers.origin
  if (source !== undefined && source !== origin && (!desk || source !== desk)) return fail(res, 403)
  res.setHeader('Vary', 'Origin')
  if (source) {
    res.setHeader('Access-Control-Allow-Origin', source)
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, MCP-Protocol-Version, Accept' + (origin.startsWith('https:') ? ', X-Demo-View' : ''))
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end()
    return
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS')
    return fail(res, 405)
  }
  const version = req.headers['mcp-protocol-version']
  if (version !== undefined && (typeof version !== 'string' || !versions.includes(version))) return fail(res)
  const error = (id: unknown, code: number, message: string, status = 200) =>
    json(res, status, { jsonrpc: '2.0', id, error: { code, message } })
  let request: unknown
  try {
    request = await body(req)
  } catch {
    return error(null, -32700, 'Parse error', 400)
  }
  if (!record(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string')
    return error(null, -32600, 'Invalid request', 400)
  const { id, method, params } = request
  if (id === undefined && method.startsWith('notifications/')) {
    res.writeHead(202).end()
    return
  }
  if (typeof id !== 'string' && !Number.isSafeInteger(id))
    return error(null, -32600, 'Invalid request', 400)
  const answer = (result: unknown) => json(res, 200, { jsonrpc: '2.0', id, result })
  if (method === 'initialize') {
    if (!record(params) || typeof params.protocolVersion !== 'string' ||
        !record(params.capabilities) || !record(params.clientInfo))
      return error(id, -32602, 'Invalid initialization')
    return answer({
      protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: options.serverName, version: '1.0.0' },
    })
  }
  if (method === 'ping') return answer({})
  if (method === 'tools/list') return answer({ tools })
  if (method !== 'tools/call') return error(id, -32601, 'Method not found')
  if (!(exact(params, ['name', 'arguments']) ||
        (exact(params, ['name', 'arguments', '_meta']) && record(params._meta))))
    return error(id, -32602, 'Invalid tool request')
  const list = params.name === pageTool
  const tool = list ? undefined : options.prepare(params.name, params.arguments)
  if (!tool && !list) return error(id, -32602, 'Unsupported tool or invalid arguments')
  let value: Outcome
  try {
    if (tool) value = tool(db.rows())
    else {
      const page = publicPage(db, source ?? '', params.arguments)
      if (!page) return error(id, pageRejected.code, pageRejected.message)
      value = page
    }
  } catch {
    value = { code: 'LOOKUP_FAILED' }
  }
  return answer({
    content: [{ type: 'text', text: JSON.stringify(value) }],
    structuredContent: value,
    isError: value.code === 'LOOKUP_FAILED',
  })
}

export function publicMcp(options: Options): Extension {
  const network = options.site.toLowerCase() + '.network.json'
  const definition = JSON.parse(readFileSync(options.definitionUrl, 'utf8'))
  const properties = definition.tools[0].function.parameters.properties
  const tools = [
    {
      name: 'lookup_profile',
      description: options.listDescription,
      inputSchema: { type: 'object', properties: { alias: properties.alias }, required: ['alias'], additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'get_post_public',
      description: options.singleDescription,
      inputSchema: {
        type: 'object', properties: { service: properties.service, postId: properties.postId },
        required: ['service', 'postId'], additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: pageTool,
      description: 'Read a page of public locations. Only the authorized desk supplies page arguments.',
      inputSchema: pageSchema,
      annotations: { readOnlyHint: true },
    },
  ]

  // Public definitions and stateless read requests never open a private P01 session.
  return async (req, res, path, ctx) => {
    if (ctx.site !== options.site) return false
    if (path === '/mcp') {
      await mcp(req, res, ctx, options, tools)
      return true
    }
    if (path !== '/agent-manifest.json' && path !== '/' + network) return false
    if (req.method !== 'GET') {
      fail(res, 405)
      return true
    }
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (path === '/agent-manifest.json') {
      json(res, 200, { networks: [{ name: options.site, front_man: definition.tools[0].name, hocon: network }] })
    } else {
      const data = structuredClone(definition)
      data.tools[0].tools[0].url = ctx.origin + '/mcp'
      json(res, 200, data)
    }
    return true
  }
}
