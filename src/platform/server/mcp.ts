import { readFileSync } from 'node:fs'
import { fail, json } from './http.ts'
import { mcp, publicTools, type McpOptions } from './mcp-rpc.ts'
import type { Extension } from './site.ts'

export function publicMcp(options: McpOptions & { definitionUrl: URL }): Extension {
  const network = options.site.toLowerCase() + '.network.json'
  const definition = JSON.parse(readFileSync(options.definitionUrl, 'utf8'))
  const properties = definition.tools[0].function.parameters.properties
  const tools = publicTools(options, properties)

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
      json(res, 200, {
        networks: [{ name: options.site, front_man: definition.tools[0].name, hocon: network }],
        ...(ctx.origin.startsWith('https://') && { allowed_peers: [ctx.origin] }),
      })
    } else {
      const data = structuredClone(definition)
      data.tools[0].tools[0].url = ctx.origin + '/mcp'
      json(res, 200, data)
    }
    return true
  }
}
