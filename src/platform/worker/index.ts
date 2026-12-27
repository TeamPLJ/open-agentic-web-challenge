import { serviceAt, validId, validSite } from '../common.ts'
import { scopePattern } from '../compare/contracts.ts'
import { Library } from '../fixtures/catalog.ts'
import { mcp, publicTools } from '../server/mcp-rpc.ts'
import { socialOptions } from '../social-mcp/options.ts'
import { videoOptions } from '../video-mcp/options.ts'
import { Reply, incoming, asset, type Env } from './transport.ts'
import { address, clearCookies, createHeader, endAt } from './routing.ts'
export { PlatformSpace } from './space.ts'

// Only the immutable examples and their short-lived page cursors are anonymous.
// There is no fallback here from a personal read, even for an expired view.
const examples = { SOCIAL: new Library('SOCIAL'), VIDEO: new Library('VIDEO') }

function publicAccess(request: Request, env: Env, res: Reply, compare: boolean) {
  const h = request.headers, source = h.get('origin')
  const allow = compare ? ['Content-Type', 'X-Compare-Scope']
    : ['Content-Type', 'MCP-Protocol-Version', 'Accept', 'X-Demo-View']
  res.setHeader('Vary', 'Origin')
  if (h.has('cookie') || h.has('authorization') ||
      (compare ? h.has('x-demo-view') : h.has('x-compare-scope')) ||
      (source !== env.DESK_ORIGIN && (compare || source !== null || request.method === 'OPTIONS'))) return res.deny()
  if (source) {
    res.setHeader('Access-Control-Allow-Origin', env.DESK_ORIGIN)
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', allow.join(', '))
  }
  if (request.method === 'OPTIONS') {
    const names = (h.get('access-control-request-headers') ?? '').toLowerCase().split(',').filter(Boolean)
    if (h.get('access-control-request-method') !== 'POST' ||
        names.some(name => !allow.some(value => value.toLowerCase() === name.trim()))) return res.deny()
    return res.writeHead(204).response()
  }
  if (request.method !== 'POST') return res.deny(405)
  if (compare && !scopePattern.test(h.get('x-compare-scope') ?? '')) return res.deny()
  if (h.has('x-demo-view')) return res.deny() // B10 issues and authenticates personal views.
}

async function publicRead(request: Request, env: Env, res: Reply) {
  const options = env.SITE === 'SOCIAL' ? socialOptions : videoOptions
  const network = await asset(env, '/' + env.SITE.toLowerCase() + '.network.json')
  const definition = await network.json()
  const tools = publicTools(options, definition.tools[0].function.parameters.properties)
  await mcp(incoming(request), res, {
    site: env.SITE, db: examples[env.SITE], origin: env.SITE_ORIGIN, desk: env.DESK_ORIGIN,
  }, options, tools)
  return res.response()
}

async function route(request: Request, env: Env, res: Reply) {
  const url = new URL(request.url)
  const { pathname: path } = url
  const h = request.headers
  if (!validSite(env.SITE) || url.protocol !== 'https:' || url.origin !== env.SITE_ORIGIN ||
      !env.DESK_ORIGIN.startsWith('https://') || new URL(env.DESK_ORIGIN).origin !== env.DESK_ORIGIN ||
      env.DESK_ORIGIN === env.SITE_ORIGIN || (h.has('host') && h.get('host') !== url.host) ||
      request.url !== env.SITE_ORIGIN + path || path.includes('%') || path.includes('//')) return res.deny()

  const share = /^\/(PROFILE|PHOTO|VIDEO)\/(\d+)$/.exec(path)
  if (share && serviceAt(env.SITE, share[1]) && validId(share[2]) && ['GET', 'HEAD'].includes(request.method)) {
    const html = await asset(env, '/')
    if (!/^text\/html(?:;|$)/i.test(html.headers.get('content-type') ?? '')) return res.deny(404)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (request.method === 'HEAD') await html.body?.cancel()
    return res.response(request.method === 'HEAD' ? null : html.body)
  }

  const compare = path === '/compare/ticket' || path === '/compare/image'
  if (path === '/mcp' || compare) {
    const response = publicAccess(request, env, res, compare)
    if (response) return response
    if (!compare) return publicRead(request, env, res)
  } else {
    // No fall-through to the asset binding, including for internal files.
    if (!path.startsWith('/private/')) return res.deny(404)
    if (!['GET', 'HEAD', 'POST'].includes(request.method) ||
        (h.has('origin') || request.method === 'POST') && h.get('origin') !== env.SITE_ORIGIN ||
        (h.has('sec-fetch-site') && h.get('sec-fetch-site') !== 'same-origin') ||
        h.has('x-demo-view') || h.has('x-compare-scope')) return res.deny()
  }
  if (h.has(createHeader)) return res.deny()
  const access = address(request, env, path)
  if (typeof access === 'number') {
    if (!compare && access === 410) clearCookies(res.headers, true)
    return res.deny(access)
  }
  // Reject non-empty opening requests before allocating an object. workerd
  // may represent even an empty POST as a stream.
  if (request.method === 'POST' && (path === '/private/session' || path === '/private/continue')) {
    for await (const bytes of incoming(request)) if (bytes.byteLength) return res.deny(400)
    const headers = new Headers(h)
    headers.delete('content-length')
    if (access.create) headers.set(createHeader, access.id)
    request = new Request(request.url, { method: 'POST', headers })
  }
  const id = env.SPACES.idFromName(env.SITE_ORIGIN + '/' + access.id)
  const result = await env.SPACES.get(id).fetch(request)
  if (Date.now() >= endAt(env)) {
    if (!compare) clearCookies(res.headers, true)
    return res.deny(410)
  }
  if (!compare) return result
  const headers = new Headers(result.headers)
  res.headers.forEach((value, name) => headers.set(name, value))
  return new Response(result.body, { status: result.status, headers })
}

export default {
  async fetch(request: Request, env: Env) {
    const res = new Reply()
    try {
      const response = await route(request, env, res)
      if (request.method === 'HEAD') return new Response(null, { status: response.status, headers: response.headers })
      return response
    } catch {
      return res.deny(503)
    }
  },
}
