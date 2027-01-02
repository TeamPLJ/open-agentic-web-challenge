import { comparisonAction } from '../compare/contracts.ts'
import { serviceAt, validId, validSite } from '../common.ts'
import { Library } from '../fixtures/catalog.ts'
import { publicRead } from './public-read.ts'
import { Reply, incoming, asset, platformPolicy, type Env } from './transport.ts'
import { address, clearCookies, createHeader, endAt, reportPath } from './routing.ts'
export { PlatformSpace } from './space.ts'

// Only the immutable examples and their short-lived page cursors are anonymous.
// There is no fallback here from a personal read, even for an expired view.
const examples = {
  classic: { SOCIAL: new Library('SOCIAL'), VIDEO: new Library('VIDEO') },
  festival: { SOCIAL: new Library('SOCIAL', true), VIDEO: new Library('VIDEO', true) },
}

function publicAccess(request: Request, env: Env, res: Reply, compare: boolean, report: boolean) {
  const h = request.headers, source = h.get('origin')
  const renew = new URL(request.url).pathname === '/compare/renew'
  const allow = renew ? ['Content-Type', 'X-Photo-Renewal'] : report ? ['Content-Type', 'X-Case-Link'] : compare ? ['Content-Type', 'X-Compare-Scope']
    : ['Content-Type', 'MCP-Protocol-Version', 'Accept', 'X-Demo-View']
  const readPreflight = request.method === 'OPTIONS' && !renew && !report
  if (readPreflight) allow.push('Cache-Control')
  res.setHeader('Vary', 'Origin')
  if (h.has('cookie') || h.has('authorization') ||
      (source !== env.DESK_ORIGIN && (report || compare || source !== null || request.method === 'OPTIONS'))) return res.deny()
  if (source) {
    res.setHeader('Access-Control-Allow-Origin', env.DESK_ORIGIN)
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', allow.join(', '))
  }
  if (request.method === 'OPTIONS') {
    const names = (h.get('access-control-request-headers') ?? '').toLowerCase().split(',').filter(Boolean)
    if (h.get('access-control-request-method') !== 'POST' ||
        (renew && names.map(n => n.trim()).sort().join(',') !== 'content-type,x-photo-renewal') ||
        (report && names.map(n => n.trim()).sort().join(',') !== 'content-type,x-case-link') ||
        names.some(name => !allow.some(value => value.toLowerCase() === name.trim()))) return res.deny()
    // Only the Desk origin's permitted header names are reusable. Each
    // credential-free POST still checks the current grant and ticket.
    if (readPreflight) res.setHeader('Access-Control-Max-Age', '60')
    return res.writeHead(204).response()
  }
  if (request.method !== 'POST') return res.deny(405)
}

async function route(request: Request, env: Env, res: Reply) {
  const url = new URL(request.url)
  const { pathname: path } = url
  const h = request.headers
  if (!validSite(env.SITE) || url.protocol !== 'https:' || url.origin !== env.SITE_ORIGIN ||
      !env.DESK_ORIGIN.startsWith('https://') || new URL(env.DESK_ORIGIN).origin !== env.DESK_ORIGIN ||
      env.DESK_ORIGIN === env.SITE_ORIGIN || (h.has('host') && h.get('host') !== url.host) ||
      request.url !== env.SITE_ORIGIN + path || path.includes('%') || path.includes('//')) return res.deny()

  const events = path === '/private/events'
  const compare = !!comparisonAction(path)
  const renew = path === '/compare/renew'
  const report = reportPath.test(path)
  if (h.has(createHeader) || (h.has('x-demo-view') && path !== '/mcp') || (h.has('x-compare-scope') && !compare) ||
      (h.has('x-photo-renewal') && (!renew || request.method !== 'POST')) ||
      (h.has('x-photo-view') && (path !== '/private/compare-scope' || request.method !== 'POST')) ||
      (h.has('x-case-link') && (!report || request.method !== 'POST')) ||
      (h.has('x-case-connect') && (path !== '/private/demo-view' || request.method !== 'POST' || h.get('x-case-connect') !== '1')) ||
      (h.has('upgrade') && !events) || (events && (request.method !== 'GET' ||
        h.get('upgrade')?.toLowerCase() !== 'websocket' || h.get('origin') !== env.SITE_ORIGIN))) return res.deny()
  const share = /^\/(PROFILE|PHOTO|VIDEO)\/(\d+)$/.exec(path)
  if (share && serviceAt(env.SITE, share[1]) && validId(share[2]) && ['GET', 'HEAD'].includes(request.method)) {
    const html = await asset(env, '/')
    if (!/^text\/html(?:;|$)/i.test(html.headers.get('content-type') ?? '')) return res.deny(404)
    for (const [name, value] of Object.entries(platformPolicy(env.SITE_ORIGIN))) res.setHeader(name, value)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (request.method === 'HEAD') await html.body?.cancel()
    return res.response(request.method === 'HEAD' ? null : html.body)
  }

  const external = path === '/mcp' || compare || renew || report
  if (external) {
    const response = publicAccess(request, env, res, compare || renew, report)
    if (response) return response
    if (path === '/mcp' && !h.has('x-demo-view')) {
      const read = await publicRead(env)
      return read(incoming(request), res, examples[env.FEED_EDITION ?? 'classic'][env.SITE])
    }
  } else {
    // No fall-through to the asset binding, including for internal files.
    if (!path.startsWith('/private/')) return res.deny(404)
    if (!['GET', 'HEAD', 'POST'].includes(request.method) ||
        (h.has('origin') || request.method === 'POST') && h.get('origin') !== env.SITE_ORIGIN ||
        (h.has('sec-fetch-site') && h.get('sec-fetch-site') !== 'same-origin')) return res.deny()
  }
  const access = address(request, env, path)
  if (typeof access === 'number') {
    if (!external && access === 410) clearCookies(res.headers, true)
    if (access === 401 && request.method === 'POST' && path === '/private/session') clearCookies(res.headers, false)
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
    if (!external) clearCookies(res.headers, true)
    return res.deny(410)
  }
  if (!external) return result
  if (access.grant && Date.now() >= access.grant.expires) return res.deny()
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
