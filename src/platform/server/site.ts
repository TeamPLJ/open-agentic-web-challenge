import { change, contextHeaders, mediaKey } from './private.ts'
import { createServer } from 'node:http'
import { createServer as httpsServer, type ServerOptions } from 'node:https'
import { sites } from '../../site-config.ts'
import { compareEndpoint } from './compare.ts'
import { spaces, type LocalOptions } from './space.ts'
import type { attachInbox } from '../inbox/http.ts'
import type { Req as JsonReq } from './json.ts'
import { Reply } from '../worker/transport.ts'
import { Library, accounts } from '../fixtures/catalog.ts'
import { exact, serviceAt, validId, type Site } from '../common.ts'
import { serve, body, json, fail, denyGrant, protect, type Req, type Res } from './http.ts'

export type Context = { site: Site; origin: string; desk: string; db: Library; current?: () => boolean }
export type Extension = (req: Req, res: Res, path: string, ctx: Context) => Promise<boolean>
const asset = (file: string) => new URL('../web/' + file, import.meta.url)

export function createSite(site: Site, port: number, desk = '', extend?: Extension, attach?: typeof attachInbox, secure?: { origin: string; tls: ServerOptions } & LocalOptions) {
  const { origin, host } = new URL(secure?.origin ?? 'http://127.0.0.1:' + port)
  const db = new Library(site, secure?.feed)
  const ctx = { site, origin, desk, db }
  const pool = spaces(site, desk, attach, secure, secure ? undefined : db)
  const anonymous = new Library(site, secure?.feed)
  const preflight = compareEndpoint(anonymous, desk)
  let started = false
  const cookie = 'plj_' + site + '_' + port
  const scope = secure ? '/private' : '/local/' + port
  const flags = '; Path=' + scope + '/; HttpOnly; SameSite=Strict' + (secure ? '; Secure' : '')
  function read(req: Req, name: string) {
    const list = req.headers.cookie?.split(/;\s*/).filter(v => v.startsWith(name + '=')) ?? []
    if (list.length > 1) throw Error('Ambiguous cookie')
    return list[0]?.slice(name.length + 1) ?? ''
  }
  async function handle(req: Req, res: Res) {
    protect(res)
    if (req.headers.host !== host) return fail(res, 403)
    const route = (req.url ?? '').split('?')[0]
    const get = req.method === 'GET'
    if (secure && route !== req.url) return fail(res, 404)
    if (req.headers['x-compare-scope'] !== undefined && !route.startsWith('/compare/')) return fail(res, 403)
    const renewal = req.headers['x-photo-renewal']
    if (req.headers['x-photo-view'] !== undefined && (route !== scope + '/compare-scope' || req.method !== 'POST')) return fail(res,403)
    if (renewal !== undefined || route === '/compare/renew') {
      const h = req.headers
      if (!desk || h.origin !== desk || h.cookie !== undefined || h.authorization !== undefined ||
          h['x-demo-view'] !== undefined || h['x-compare-scope'] !== undefined || h['x-case-link'] !== undefined ||
          route !== '/compare/renew' || route !== req.url) return fail(res,403)
      res.setHeader('Access-Control-Allow-Origin',desk)
      res.setHeader('Vary','Origin')
      if (req.method === 'OPTIONS') {
        const fields = String(h['access-control-request-headers'] ?? '').toLowerCase().split(',').map(v=>v.trim()).sort()
        if (h['access-control-request-method'] !== 'POST' || fields.join(',') !== 'content-type,x-photo-renewal') return fail(res,403)
        res.writeHead(204,{'Access-Control-Allow-Headers':'Content-Type, X-Photo-Renewal','Access-Control-Allow-Methods':'POST'})
        return res.end()
      }
      if (req.method !== 'POST' || typeof renewal !== 'string') return fail(res,403)
      const result = pool.renewPhoto(renewal, await body(req))
      if (result === false) return fail(res,409)
      return result === undefined ? fail(res,403) : json(res,200,result)
    }
    const caseLink = req.headers['x-case-link']
    if (caseLink !== undefined || route.startsWith('/case-report/')) {
      const op = route.slice('/case-report/'.length)
      const h = req.headers
      if (!desk || h.origin !== desk || h.cookie !== undefined || h.authorization !== undefined ||
          h['x-demo-view'] !== undefined || !/^\/case-report\/(preview|number|ready|send|status|close)$/.test(route) ||
          route !== req.url) return fail(res, 403)
      res.setHeader('Access-Control-Allow-Origin',desk)
      res.setHeader('Vary','Origin')
      if (req.method === 'OPTIONS') {
        const fields = String(h['access-control-request-headers'] ?? '').toLowerCase().split(',').map(v=>v.trim()).sort()
        if (h['access-control-request-method'] !== 'POST' || fields.join(',') !== 'content-type,x-case-link') return fail(res,403)
        res.writeHead(204,{'Access-Control-Allow-Headers':'Content-Type, X-Case-Link','Access-Control-Allow-Methods':'POST'})
        return res.end()
      }
      if (req.method !== 'POST' || typeof caseLink !== 'string') return fail(res,403)
      const input = await body(req)
      const run = pool.reportLink(caseLink)
      if (!run) return fail(res,403)
      const result = run(op,input)
      return result === undefined ? fail(res,412) : json(res,200,result)
    }
    const view = req.headers['x-demo-view']
    if (view !== undefined) {
      if (route !== '/mcp' || req.method !== 'POST' || !desk || req.headers.origin !== desk ||
          typeof view !== 'string' || req.headers.cookie !== undefined || req.headers.authorization !== undefined ||
          req.headers['x-compare-scope'] !== undefined) return fail(res, 403)
      const visitor = pool.lookup(view)
      if (!visitor || !extend) return denyGrant(req, res, desk)
      const current = () => pool.lookup(view) === visitor
      if (!await extend(req, res, route, { ...ctx, db: visitor.db, current })) return fail(res, 403)
      return
    }
    if (secure && route === '/mcp') {
      const h = req.headers
      if (h.cookie !== undefined || h.authorization !== undefined || h['x-compare-scope'] !== undefined ||
          (h.origin !== undefined && h.origin !== desk)) return fail(res, 403)
      if (req.method === 'OPTIONS' && (h.origin !== desk || h['access-control-request-method'] !== 'POST' ||
          String(h['access-control-request-headers'] ?? '').toLowerCase().split(',').filter(Boolean).some(name =>
            !['content-type', 'mcp-protocol-version', 'accept', 'x-demo-view', 'cache-control'].includes(name.trim()))))
        return fail(res, 403)
    }
    if (route.startsWith('/compare/')) {
      const value = req.headers['x-compare-scope']
      const handler = req.method === 'OPTIONS' ? preflight : typeof value === 'string' && pool.comparison(value)
      if (!handler) return denyGrant(req, res, desk)
      return handler.handle(req, res)
    }
    // Public definitions and the read-only MCP never open or forward a login.
    if (extend && (await extend(req, res, route, started ? { ...ctx, db: anonymous } : ctx))) return
    if (req.headers.origin && req.headers.origin !== origin) return fail(res, 403)
    if (req.method === 'POST' && req.headers.origin !== origin) return fail(res, 403)
    const post = /^\/(PROFILE|PHOTO|VIDEO)\/(\d+)$/.exec(route)
    if (get && (route === '/' || (post && serviceAt(site, post[1]) && validId(post[2])))) {
      return serve(res, asset(site.toLowerCase() + '.html'), 'text/html; charset=utf-8')
    }
    if (get && route === '/desk-origin.mjs') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
      return res.end('export const deskOrigin = ' + JSON.stringify(desk) + '; export const shareOrigin = ' + JSON.stringify(secure ? origin : sites[site].origin))
    }
    if (get && /^\/(site|write-version|draft-context|protection|reference-context|icons|social|video|session|watch|view|moderation|status)\.(mjs|css)$/.test(route))
      return serve(res, asset(route.slice(1)), route.endsWith('.css') ? 'text/css' : 'text/javascript')
    if (route === '/favicon.ico') {
      res.writeHead(204)
      res.end()
      return
    }
    // Cookies are scoped by path, not by port. Use a distinct local route for each
    // private API and preview so unrelated local pages never receive this cookie.
    if (!route.startsWith(scope + '/')) return fail(res, 403)
    if (secure && ((req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
        req.headers['x-demo-view'] !== undefined || req.headers['x-compare-scope'] !== undefined)) return fail(res, 403)
    const path = route.slice(scope.length)
    const raw = read(req, cookie)
    const [key, login] = secure ? [read(req, cookie + '_space'), raw] : raw.split('.')
    if (pool.ended()) {
      res.setHeader('Set-Cookie', [cookie, cookie + '_space'].map(name => name + '=' + flags + '; Max-Age=0'))
      return fail(res, 410)
    }
    if ((path === '/session' || path === '/continue') && req.method === 'POST') {
      let bytes = ''
      for await (const chunk of req) {
        bytes += chunk
        if (bytes.length > 2) return fail(res)
      }
      if (bytes && bytes !== '{}') return fail(res)
      let current = key && login ? pool.find(key, login) : undefined
      if (path === '/continue') {
        if (current || !key) return fail(res, 403)
        current = pool.find(key)
        if (!current || (login && current.login)) return fail(res, 403)
        const next = pool.signIn(current)
        res.setHeader('Set-Cookie', cookie + '=' + (secure ? '' : key + '.') + next + flags)
      } else if (!current) {
        // A returning visitor explicitly selects U1. Never recreate an old space.
        if (key && pool.find(key)) {
          // Expire the stale login only. Explicit re-entry must keep the original space.
          if (login) res.setHeader('Set-Cookie', secure
            ? cookie + '=' + flags + '; Max-Age=0'
            : cookie + '=' + key + '.' + flags)
          return fail(res, 401)
        }
        if (secure && (key || raw)) {
          res.setHeader('Set-Cookie', [cookie, cookie + '_space'].map(name => name + '=' + flags + '; Max-Age=0'))
          return fail(res, 410)
        }
        const created = pool.create()
        if (!created) return fail(res, 410)
        started = true
        current = created.space
        const { key: id, login: token } = created
        res.setHeader('Set-Cookie', secure ? [
          cookie + '=' + token + flags,
          cookie + '_space=' + id + flags + '; Expires=' + new Date(pool.end).toUTCString(),
        ] : cookie + '=' + id + '.' + token + flags)
      }
      res.writeHead(204, { 'X-Local-Stream': current.stream, 'X-Demo-End': String(pool.end) })
      return res.end()
    }
    const space = key && login ? pool.find(key, login) : undefined
    if (!space) return fail(res, 403)
    const { session, db, watchers } = space
    const epoch = session.epoch
    const live = () => pool.valid(space) && session.epoch === epoch
    res.setHeader('X-Local-Space', space.generation)
    if (space.route && path.startsWith('/work/')) {
      // Hold the response until the receipt and pending jobs are committed.
      const reply = new Reply()
      if (contextHeaders(req.method, path)) {
        reply.setHeader('X-Local-Space', space.generation)
        reply.setHeader('X-Local-Session', space.stream + '.' + session.epoch)
        reply.setHeader('X-Local-Account', accounts[session.identity].account)
      }
      const input: JsonReq = { method: req.method, headers: req.headers,
        async *[Symbol.asyncIterator]() {
          for await (const chunk of req) yield chunk
          if (!live()) throw Error('Stale upload')
        } }
      let changed = false, committed = false
      const signal = () => {
        for (const r of watchers) r.write('event: registrations-changed\ndata: {}\n\n')
      }
      function registration(owner: string) {
        if (owner !== accounts[session.identity].account || !pool.valid(space!)) return
        // HTTP P01 may release an unclaimed reservation on a later timer.
        if (committed) signal()
        else changed = true
      }
      try {
        await space.route(input, reply, path, session, registration)
      } catch (err) {
        if (live()) throw err
      }
      if (!live()) return fail(res, 412)
      pool.save(space)
      committed = true
      if (changed) signal()
      reply.headers.forEach((v, k) => res.setHeader(k, v))
      res.writeHead(reply.status)
      return res.end(reply.data)
    }
    if (get && path === '/state') return json(res, 200, db.state(session))
    if (get && path === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
      watchers.add(res)
      res.write('data: ' + JSON.stringify({ epoch: session.epoch, revision: db.revision }) + '\n\n')
      res.once('close', () => watchers.delete(res))
      return
    }
    // A shared link can explain its absence without listing private or deleted posts.
    const link = /^\/visibility\/(PROFILE|PHOTO|VIDEO)\/(\d+)$/.exec(path)
    if (get && link) {
      const [, service, postId] = link
      if (!serviceAt(site, service) || !validId(postId)) return fail(res, 404)
      return json(res, 200, { status: db.status({ service, postId })?.status ?? null })
    }
    if (get || req.method === 'HEAD') {
      const key = mediaKey(db, session, path)
      if (!key) return fail(res, 404)
      const folder = secure?.feed && /^m[a-f0-9]{12}\.(jpg|mp4)$/.test(key) ?
        secure.feed.media : new URL('../media/', import.meta.url)
      return serve(res, new URL(key, folder), key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg', req)
    }
    if (req.method !== 'POST') return fail(res, 404)
    const x = await body(req)
    if (!live()) return fail(res, 412)
    if (path === '/reset' || path === '/logout') {
      if (!exact(x, ['epoch']) || x.epoch !== epoch) return fail(res, 409)
      const clear = (name: string) => name + '=' + flags + '; Max-Age=0'
      if (path === '/reset') {
        pool.reset(space)
        res.setHeader('Set-Cookie', [clear(cookie), clear(cookie + '_space')])
      } else {
        pool.logout(space)
        res.setHeader('Set-Cookie', secure ? clear(cookie) : cookie + '=' + key + '.' + flags)
      }
      res.writeHead(204)
      return res.end()
    }
    if (path === '/demo-view' || path === '/compare-scope') {
      const deferred = path === '/compare-scope' && exact(x,['epoch','consented','defer']) && x.defer === true
      if (!desk || accounts[session.identity].role !== 'VIEWER' || (!deferred && !exact(x, ['epoch', 'consented'])) ||
          x.epoch !== session.epoch || x.consented !== true)
        return fail(res, 403)
      res.setHeader('X-Local-Session', space.stream + '.' + session.epoch)
      res.setHeader('X-Local-Account', accounts[session.identity].account)
      const viewToken = req.headers['x-photo-view']
      const until = typeof viewToken === 'string' ? pool.pairedExpiry(space,viewToken) : undefined
      if (viewToken !== undefined && !until) return fail(res,403)
      if (deferred) {
        const renewal = until && typeof viewToken==='string' && pool.pairPhoto(space,viewToken)
        if (!renewal) return fail(res,403)
        res.setHeader('X-Photo-Renewal',renewal)
        return json(res,200,{deferred:true,expiresAt:until})
      }
      const reply = path === '/demo-view' ? pool.issueView(space) : pool.authorize(space,until)
      if (!reply) return fail(res, 429)
      if ('scope' in reply && typeof viewToken === 'string') {
        const renewal = pool.pairPhoto(space,viewToken,reply)
        if (renewal) res.setHeader('X-Photo-Renewal',renewal)
      }
      if (path === '/demo-view' && req.headers['x-case-connect'] === '1' && space.route) {
        const token = pool.issueReportLink(space)
        if (!token) return fail(res,403)
        res.setHeader('X-Case-Link',token)
      }
      return json(res, 200, reply)
    }
    const result = change(db, session, path, x)
    if (result.error) return json(res, result.status, { error: result.error })
    if (result.status !== 200) return fail(res, result.status)
    pool.save(space)
    for (const r of watchers) r.write('data: ' + JSON.stringify({ epoch: session.epoch, revision: db.revision }) + '\n\n')
    json(res, 200, db.state(session))
  }
  const listener = (req: Req, res: Res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.destroy()
      else fail(res)
    })
  }
  const server = secure ? httpsServer(secure.tls, listener) : createServer(listener)
  server.on('close', pool.close)
  server.on('close', preflight.close)
  return {
    server,
    ctx,
    disconnect: () => {
      pool.sockets()
      server.closeAllConnections()
    },
  }
}
