import { exact, serviceAt, validId, type Site } from '../common.ts'
import { comparisonAuthority } from '../compare/authority.ts'
import { comparisonAssets, digest, type Resolve } from '../compare/manifest.ts'
import { Library, accounts, type Session } from '../fixtures/catalog.ts'
import { attachInbox } from '../inbox/http.ts'
import { body, json } from '../server/json.ts'
import { change, mediaKey, contextHeaders } from '../server/private.ts'
import { byteRange } from '../server/range.ts'
import { asset, incoming, Reply, type Env } from './transport.ts'

function visitor(site: Site, resolve: Resolve) {
  const db = new Library(site)
  const session: Session = { identity: 'VIEWER', epoch: 1 }
  return { db, session, stream: crypto.randomUUID(), inbox: attachInbox(db), auth: comparisonAuthority(db, resolve) }
}
type Visitor = ReturnType<typeof visitor>
type State = { storage: { sql: { exec(query: string): unknown } } }
const cookie = '__Secure-plj='

// B09 only exercises the SQLite binding and HTTP contract. Eviction loses all
// temporary sessions and authorizations. B10 must persist visitor state,
// schedule alarms and add hibernating change notifications before deployment.
export class PlatformSpace {
  #env: Env
  #visitors = new Map<string, Visitor>()
  #scopes = new Map<string, { visitor: Visitor; epoch: number; expiresAt: number }>()
  #resolve?: Resolve

  constructor(state: State, env: Env) {
    state.storage.sql.exec('SELECT 1')
    this.#env = env
  }

  async fetch(request: Request) {
    const res = new Reply()
    try {
      const path = new URL(request.url).pathname
      if (path === '/compare/ticket' || path === '/compare/image')
        return await this.#compare(request, res, path === '/compare/ticket' ? 'ticket' : 'image')
      if (!path.startsWith('/private/')) return res.deny(404)
      return await this.#private(request, res, path.slice('/private'.length))
    } catch {
      return res.deny(400)
    }
  }

  async #compare(request: Request, res: Reply, action: 'ticket' | 'image') {
    const scope = request.headers.get('x-compare-scope') ?? ''
    const grant = this.#scopes.get(digest(scope))
    if (!grant || grant.expiresAt <= Date.now() || grant.epoch !== grant.visitor.session.epoch) return res.deny()
    const data = await body(incoming(request))
    if (!this.#resolve) {
      const manifest = await asset(this.#env, '/_internal/compare/manifest.json')
      this.#resolve = comparisonAssets(await manifest.json(), async id => {
        const file = await asset(this.#env, '/_internal/compare/' + id + '.jpg')
        return new Uint8Array(await file.arrayBuffer())
      })
    }
    const result = await grant.visitor.auth.request(action, scope, data)
    if ('value' in result) json(res, 200, result.value)
    else if ('bytes' in result) {
      res.setHeader('Content-Type', 'image/jpeg')
      res.setHeader('Content-Length', result.bytes.byteLength)
      const response = res.response(result.bytes.slice())
      result.bytes.fill(0)
      return response
    } else return res.deny(result.status)
    return res.response()
  }

  async #private(request: Request, res: Reply, path: string) {
    const { method, headers } = request
    const keys = headers.get('cookie')?.split(/;\s*/).filter(v => v.startsWith(cookie)) ?? []
    if (keys.length > 1) return res.deny()
    let current = keys.length ? this.#visitors.get(digest(keys[0])) : undefined
    if (method === 'POST' && path === '/session') {
      // workerd can forward a zero-byte POST as a non-null stream.
      if (request.body) {
        const reader = request.body.getReader()
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (value.byteLength) return res.deny(400)
          }
        } finally { reader.releaseLock() }
      }
      if (!current) {
        if (this.#visitors.size >= 128) return res.deny(429)
        const key = cookie + crypto.randomUUID()
        current = visitor(this.#env.SITE, (name, quality) => this.#resolve?.(name, quality))
        this.#visitors.set(digest(key), current)
        res.setHeader('Set-Cookie', key + '; Path=/private/; HttpOnly; Secure; SameSite=Strict')
      }
      return res.writeHead(204, { 'X-Local-Stream': current.stream }).response()
    }
    if (!current) return res.deny()
    const { session, db, stream, auth, inbox } = current
    if (path.startsWith('/work/')) {
      if (contextHeaders(method, path)) {
        res.setHeader('X-Local-Session', stream + '.' + session.epoch)
        res.setHeader('X-Local-Account', accounts[session.identity].account)
      }
      await inbox(incoming(request), res, path, session)
      return res.response()
    }
    const link = /^\/visibility\/(PROFILE|PHOTO|VIDEO)\/(\d+)$/.exec(path)
    if (method === 'GET' && path === '/state') json(res, 200, db.state(session))
    else if (method === 'GET' && link && serviceAt(db.site, link[1]) && validId(link[2])) {
      const status = db.status({ service: link[1], postId: link[2] })
      json(res, 200, { status: status?.status ?? null })
    } else if (method === 'GET' || method === 'HEAD') {
      return this.#media(request, res, current, path)
    } else if (method === 'POST') {
      const data = await body(incoming(request))
      if (path === '/compare-scope') {
        if (!exact(data, ['epoch', 'consented']) || data.epoch !== session.epoch || data.consented !== true) return res.deny()
        const permit = auth.authorize(session)
        if (!permit) return res.deny(429)
        for (const [id, scope] of this.#scopes)
          if (scope.expiresAt <= Date.now() || scope.epoch !== scope.visitor.session.epoch) this.#scopes.delete(id)
        this.#scopes.set(digest(permit.scope), { visitor: current, epoch: session.epoch, expiresAt: permit.expiresAt })
        json(res, 200, permit)
      } else {
        const result = change(db, session, path, data)
        if (result.error) json(res, result.status, { error: result.error })
        else if (result.status !== 200) return res.deny(result.status)
        else json(res, 200, db.state(session))
      }
    } else return res.deny(404)
    return res.response()
  }

  async #media(request: Request, res: Reply, { db, session }: Visitor, path: string) {
    const epoch = session.epoch
    const key = mediaKey(db, session, path)
    if (!key) return res.deny(404)
    const file = await asset(this.#env, '/_internal/media/' + key)
    const bytes = await file.arrayBuffer()
    if (epoch !== session.epoch || key !== mediaKey(db, session, path)) return res.deny(404)
    const size = bytes.byteLength
    const range = request.headers.get('range')
    const interval = range === null ? { start: 0, end: size - 1 } : byteRange(range, size)
    res.setHeader('Accept-Ranges', 'bytes')
    if (!interval) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).response()
    const { start, end } = interval
    if (range) res.writeHead(206, { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size })
    res.setHeader('Content-Type', key.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg')
    res.setHeader('Content-Length', end - start + 1)
    return res.response(request.method === 'HEAD' ? null : range ? bytes.slice(start, end + 1) : bytes)
  }
}
