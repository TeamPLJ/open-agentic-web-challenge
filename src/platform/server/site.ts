import { createServer } from 'node:http'
import { createServer as httpsServer, type ServerOptions } from 'node:https'
import { sites } from '../../site-config.ts'
import { compareEndpoint } from './compare.ts'
import { randomUUID } from 'node:crypto'
import { Library, accounts, type Session, type Identity } from '../fixtures/catalog.ts'
import { exact, serviceAt, validId, versioned, same, type Site } from '../common.ts'
import { serve, body, json, fail, protect, type Req, type Res } from './http.ts'

export type Context = { site: Site; origin: string; desk: string; db: Library }
export type Extension = (req: Req, res: Res, path: string, ctx: Context) => Promise<boolean>
const asset = (file: string) => new URL('../web/' + file, import.meta.url)
const media = (name: string, video: boolean) =>
  new URL('../media/' + name + (video ? '.mp4' : '.jpg'), import.meta.url)

type PrivateRoute = (req: Req, res: Res, path: string, session: Session, changed: (account: string) => void) => Promise<void>

export function createSite(site: Site, port: number, desk = '', extend?: Extension, attach?: (db: Library) => PrivateRoute, secure?: { origin: string; tls: ServerOptions }) {
  const { origin, host } = new URL(secure?.origin ?? 'http://127.0.0.1:' + port)
  const db = new Library(site)
  const comparison = compareEndpoint(db, desk)
  const ctx = { site, origin, desk, db }
  const privateRoute = attach?.(db)
  const sessions = new Map<string, Session>()
  // Independent, non-authorizing label for invalidation channels. Never accepted as a cookie.
  const streams = new WeakMap<Session, string>()
  const cookie = 'plj_' + site + '_' + port
  const scope = secure ? '/private' : '/local/' + port
  const watchers = new Map<Res, Session>()
  const broadcast = (owner?: Session) => {
    for (const [res, session] of watchers)
      if (!owner || session === owner)
        res.write('data: ' + JSON.stringify({ epoch: session.epoch, revision: db.revision }) + '\n\n')
  }
  function changed(account: string) {
    // A cache invalidation only. No automatic status lookup, owner, reference or notification content.
    for (const [res, session] of watchers)
      if (accounts[session.identity].account === account)
        res.write('event: registrations-changed\ndata: {}\n\n')
  }
  function open(req: Req, res: Res, create = false) {
    const id = req.headers.cookie
      ?.split(/;\s*/)
      .find((v) => v.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
    if (id && sessions.has(id)) return sessions.get(id)
    if (!create) return
    const fresh = randomUUID()
    const session: Session = { identity: 'VIEWER', epoch: 1 }
    sessions.set(fresh, session)
    streams.set(session, randomUUID())
    res.setHeader('Set-Cookie', cookie + '=' + fresh + '; Path=' + scope + '/; HttpOnly; SameSite=Strict' + (secure ? '; Secure' : ''))
    return session
  }
  async function handle(req: Req, res: Res) {
    protect(res)
    if (req.headers.host !== host) return fail(res, 403)
    const route = (req.url ?? '').split('?')[0]
    const get = req.method === 'GET'
    if (secure && route !== req.url) return fail(res, 404)
    if (secure && route === '/mcp') {
      const h = req.headers
      if (h.cookie !== undefined || h.authorization !== undefined || h['x-compare-scope'] !== undefined ||
          h['x-demo-view'] !== undefined || (h.origin !== undefined && h.origin !== desk)) return fail(res, 403)
      if (req.method === 'OPTIONS' && (h.origin !== desk || h['access-control-request-method'] !== 'POST' ||
          String(h['access-control-request-headers'] ?? '').toLowerCase().split(',').some(name =>
            !['content-type', 'mcp-protocol-version', 'accept', 'x-demo-view'].includes(name.trim()))))
        return fail(res, 403)
    }
    if (route.startsWith('/compare/')) return comparison.handle(req, res)
    // Public definitions and the read-only MCP never open or forward a login.
    if (extend && (await extend(req, res, route, ctx))) return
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
    if (get && /^\/(site|draft-context|protection|reference-context|icons|social|video|session|watch|view|moderation|status)\.(mjs|css)$/.test(route))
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
    if (path === '/session' && req.method === 'POST') {
      const entry = open(req, res, true)
      const group = entry && streams.get(entry)
      if (!group) return fail(res, 403)
      res.writeHead(204, { 'X-Local-Stream': group })
      res.end()
      return
    }
    const session = open(req, res)
    if (!session) return fail(res, 403)
    if ((get && (path === '/work/context' || path === '/work/status-context' ||
        path === '/work/hash-context' || path === '/work/protect-context' || path === '/work/my-registrations')) ||
        (req.method === 'POST' && path === '/work/cancel-context')) {
      res.setHeader('X-Local-Session', streams.get(session) + '.' + session.epoch)
      res.setHeader('X-Local-Account', accounts[session.identity].account)
    }
    if (privateRoute && path.startsWith('/work/')) return privateRoute(req, res, path, session, changed)
    if (get && path === '/state') return json(res, 200, db.state(session))
    if (get && path === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
      watchers.set(res, session)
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
    const match = /^\/(preview|choice|play)\/(PROFILE|PHOTO|VIDEO)\/(\d+)\/([1-9][0-9]*)$/.exec(path)
    if (match && (get || req.method === 'HEAD')) {
      const [, type, service, postId, v] = match
      if (!serviceAt(site, service) || !validId(postId) || String(Number(v)) !== v) return fail(res, 404)
      if (type === 'choice') {
        const entry = db.options(session).find((e) => same(e, { service, postId }))
        if (!entry || session.epoch !== Number(v)) return fail(res, 404)
        return serve(res, media(entry.media, false), 'image/jpeg', req)
      }
      const row = db.preview({ service, postId, version: Number(v) }).rows[0]
      if (!row?.fixture || (type === 'play' && site !== 'VIDEO')) return fail(res, 404)
      return serve(
        res,
        media(row.fixture, type === 'play'),
        type === 'play' ? 'video/mp4' : 'image/jpeg',
        req,
      )
    }
    if (req.method !== 'POST') return fail(res, 404)
    const x = await body(req)
    if (path === '/compare-scope') {
      if (!desk || !exact(x, ['epoch', 'consented']) || x.epoch !== session.epoch || x.consented !== true)
        return fail(res, 403)
      const reply = comparison.authorize(session)
      if (!reply) return fail(res, 429)
      return json(res, 200, reply)
    }
    if (
      path === '/role' &&
      exact(x, ['identity', 'epoch']) &&
      typeof x.identity === 'string' &&
      Object.hasOwn(accounts, x.identity)
    ) {
      if (session.epoch !== x.epoch) return fail(res, 409)
      session.identity = x.identity as Identity
      session.epoch++
      broadcast(session)
    } else if (
      path === '/publish' &&
      exact(x, ['service', 'postId', 'epoch']) &&
      serviceAt(site, x.service) &&
      validId(x.postId)
    ) {
      if (session.epoch !== x.epoch) return fail(res, 409)
      if (!db.publish(session, { service: x.service, postId: x.postId })) return fail(res, 403)
      broadcast()
    } else if (
      path === '/moderate' &&
      exact(x, ['service', 'postId', 'version', 'operation', 'epoch']) &&
      versioned(x, site) &&
      'operation' in x &&
      'epoch' in x
    ) {
      if (session.epoch !== x.epoch) return fail(res, 409)
      if (!db.moderate(session, x, x.operation)) {
        if (accounts[session.identity].role === 'OPERATOR') {
          const current = db.status(x)
          if (current?.status === 'DELETED') return json(res, 409, { error: 'POST_DELETED' })
          if (current && current.version !== x.version) return json(res, 409, { error: 'POST_CHANGED' })
        }
        return fail(res, 403)
      }
      broadcast()
    } else return fail(res)
    json(res, 200, db.state(session))
  }
  const listener = (req: Req, res: Res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.destroy()
      else fail(res)
    })
  }
  const server = secure ? httpsServer(secure.tls, listener) : createServer(listener)
  server.on('close', () => sessions.clear())
  server.on('close', comparison.close)
  return {
    server,
    ctx,
    disconnect: () => {
      for (const r of watchers.keys()) r.end()
      server.closeAllConnections()
    },
  }
}
