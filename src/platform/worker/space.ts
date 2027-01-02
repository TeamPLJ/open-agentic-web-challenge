import { comparisonAction, photoConsent, photoLifetime, type ComparisonAction } from "../compare/contracts.ts";
import { randomInt } from 'node:crypto'
import { exact, positive, serviceAt, validId, type Site } from '../common.ts'
import { comparisonAuthority } from '../compare/authority.ts'
import { comparisonAssets, digest, mediaFor, type Resolve } from '../compare/manifest.ts'
import { Library, accounts, type Session } from '../fixtures/catalog.ts'
import { attachInbox } from '../inbox/http.ts'
import { body, json, type Req } from '../server/json.ts'
import { caseReports } from '../server/case-reports.ts'
import type { PageBook } from '../server/public-pages.ts'
import { change, mediaKey, contextHeaders } from '../server/private.ts'
import { byteRange } from '../server/range.ts'
import { asset, incoming, Reply, type Env } from './transport.ts'
import { address, clearCookies, createHeader, endAt, issueScope, setLogin, setSpace, type Access, type Grant } from './routing.ts'
import { closeSocket, connect, synchronize, type Socket, type Sockets } from './events.ts'
import { publicRead } from './public-read.ts'
import { Store, type Snapshot, type Storage } from './storage.ts'

function visitor(site: Site, resolve: Resolve, owner: string, saved?: Snapshot, expanded = false) {
  const db = new Library(site, expanded)
  if (saved) db.restore(saved.library)
  const session: Session = saved?.session ?? { identity: 'VIEWER', epoch: 1 }
  const inbox = attachInbox(db, { now: () => Date.now(), schedule: () => {} })
  const auth = comparisonAuthority(db, resolve)
  const generation = saved?.generation ?? randomInt(1, 2 ** 47)
  if (saved) {
    if (!positive(generation) || !positive(session.epoch) || !Object.hasOwn(accounts, session.identity))
      throw Error('Invalid session')
    inbox.restore(saved.inbox, session)
    auth.restore(saved.usage)
  }
  // Mark individual recovered entries. An earlier read may have woken this
  // object, and a fresh cursor can also be issued during that same activation.
  const restoredPages = new WeakSet(saved?.login?.pages?.map(([, page]) => page))
  return { owner, generation, db, session, login: saved?.login ?? null, inbox, auth, restoredPages }
}
type Visitor = ReturnType<typeof visitor>
type Output = Response | (() => Promise<Response>)

function logout(v: Visitor) {
  v.session.epoch++
  v.session.identity = 'VIEWER'
  v.login = null
  v.auth.restore(v.auth.snapshot())
}

// Do not hold the per-object queue open for a visitor's upload. The route
// authenticates the completed request against the then-current session.
async function buffered(request: Request): Promise<Req> {
  const req = incoming(request)
  if (req.method !== 'POST') return req
  const payload = new Uint8Array(16_384)
  let size = 0
  for await (const chunk of req) {
    if (size + chunk.byteLength > payload.length) throw Error('Request too large')
    payload.set(chunk, size)
    size += chunk.byteLength
  }
  return { ...req, async *[Symbol.asyncIterator]() { yield payload.subarray(0, size) } }
}

export class PlatformSpace {
  readonly #env: Env
  readonly #store: Store
  readonly #sockets?: Sockets
  #visitor?: Visitor
  #resolve?: Resolve
  #tail = Promise.resolve()

  constructor(state: { storage: Storage } | ({ storage: Storage } & Sockets), env: Env) {
    this.#store = new Store(state.storage)
    this.#env = env
    if ('getWebSockets' in state) {
      this.#sockets = state
      // Hibernation can end on a socket event alone, before any HTTP read.
      if (state.getWebSockets().length) void this.#serial(async () => {
        synchronize(state, this.#binding(await this.#load()))
      })
    }
  }

  // This stream is strictly one-way. No client frame invokes an action.
  webSocketMessage(socket: Socket) { closeSocket(socket) }
  webSocketClose(socket: Socket) { closeSocket(socket, 1000) }
  webSocketError(socket: Socket) { closeSocket(socket, 4002) }

  #binding(v?: Visitor) {
    if (v?.login && this.#current(v.session, v.session.epoch))
      return { generation: v.generation, login: v.login.hash, epoch: v.session.epoch, revision: v.db.revision }
  }

  #forget() {
    synchronize(this.#sockets)
    const v = this.#visitor
    this.#visitor = undefined
    if (v) {
      v.session.epoch++
      v.auth.close()
      v.inbox.inbox.dispose()
    }
  }

  #serial<T>(work: () => T | Promise<T>): Promise<T> {
    const next = this.#tail.then(work)
    // Discard uncommitted in-memory edits. The next turn reloads the
    // previous SQL transaction, never a partly applied request.
    this.#tail = next.then(() => {}, () => this.#forget())
    return next
  }

  #current(session: Session, epoch: number) {
    const v = this.#visitor
    return v?.session === session && session.epoch === epoch && !!v.login &&
      Date.now() < v.login.expires && Date.now() < endAt(this.#env)
  }

  #authorized(v: Visitor, grant: Grant) {
    const { session, login } = v
    return this.#current(session, session.epoch) && Date.now() < grant.expires &&
      accounts[session.identity].role === 'VIEWER' && login?.grants?.some(g =>
        g.generation === v.generation && g.epoch === session.epoch && g.purpose === grant.purpose &&
        g.expires === grant.expires && g.hash === grant.hash)
  }

  async #clear() {
    this.#forget()
    await this.#store.clear()
  }

  async #load(access?: Access) {
    if (!this.#visitor) {
      const saved = this.#store.read()
      if (saved === null || (saved && Date.now() >= endAt(this.#env))) {
        await this.#store.clear()
        return
      }
      if (!saved && !access?.create) return
      if (saved && access?.create) throw Error('Address already in use')
      const owner = saved?.owner ?? digest(access!.id)
      this.#visitor = visitor(this.#env.SITE, (name, quality) => this.#resolve?.(name, quality),
        owner, saved, this.#env.FEED_EDITION === 'festival')
    }
    const v = this.#visitor
    if (Date.now() >= endAt(this.#env)) {
      await this.#clear()
      return
    }
    if (access && (digest(access.id) !== v.owner || (access.create && v.login))) return
    if (v.login && Date.now() >= v.login.expires) {
      logout(v)
      synchronize(this.#sockets)
    }
    return v
  }

  async #save(v: Visitor, registrations = false) {
    const { owner, generation, db, inbox, auth, session, login } = v
    if (login?.grants) login.grants = login.grants.filter(g =>
      g.generation === generation && g.epoch === session.epoch && Date.now() < g.expires)
    const jobs = inbox.jobs()
    jobs.push({ kind: 'end', key: '', generation, dueAt: endAt(this.#env), attempt: 0 })
    if (login) jobs.push({ kind: 'login', key: '', generation, dueAt: login.expires, attempt: 0 })
    await this.#store.save({
      version: 1, owner, generation, session, login, library: db.snapshot(),
      inbox: inbox.snapshot(session), usage: auth.snapshot(),
    }, jobs, () => {
      if (this.#visitor !== v || Date.now() >= endAt(this.#env) || (login && Date.now() >= login.expires))
        throw Error('Expired during commit')
    })
    synchronize(this.#sockets, this.#binding(v), registrations)
  }

  alarm() {
    return this.#serial(async () => {
      // A fresh guard wake survives interruption. Replace it with the real
      // minimum only after a successful commit. Duplicate alarms are safe.
      const guard = Date.now() + 5000
      await this.#store.wakeBy(guard)
      const v = await this.#load()
      if (!v) return this.#store.storage.deleteAlarm()
      if (Date.now() >= endAt(this.#env)) return this.#clear()
      const account = accounts[v.session.identity].account
      const registrations = v.inbox.jobs().some(job => job.kind === 'cancel' &&
        job.dueAt <= Date.now() && JSON.parse(job.key)[0] === account)
      v.inbox.runDue()
      await this.#save(v, registrations)
      const storage = this.#store.storage
      const [row] = storage.sql.exec('SELECT MIN(dueAt) AS due FROM jobs')
      if (await storage.getAlarm() === guard && Number(row.due) > guard)
        await storage.setAlarm(Number(row.due))
    })
  }

  async fetch(request: Request) {
    const path = new URL(request.url).pathname
    const res = new Reply()
    const create = request.headers.get(createHeader)
    const access = create && path === '/private/session' && request.method === 'POST'
      ? { create: true, id: create } : address(request, this.#env, path)
    if (typeof access === 'number') return res.deny(access)
    if (access.create && (!create || !/^[\w-]{16}$/.test(create))) return res.deny()
    let req: Req
    try { req = await buffered(request) } catch { return res.deny(400) }
    try {
      const response = await this.#serial(async (): Promise<Output> => {
        const cold = !this.#visitor
        const v = await this.#load(access)
        if (!v) {
          if (!access.grant) clearCookies(res.headers, true)
          return res.deny(410)
        }
        let registrations = false
        let output: Output
        try {
          output = await this.#route(request, req, res, path, v, access, owner => {
            if (owner === accounts[v.session.identity].account) registrations = true
          })
        } catch (error) {
          if (error instanceof SyntaxError || (error instanceof Error && ['type', 'body'].includes(error.message)))
            return new Reply().deny(400)
          throw error
        }
        // Reconcile on activation. A warm read of state or a video range
        // has no side effects. Work contexts, however, can issue new tags.
        if (this.#visitor === v && (cold || (req.method === 'POST' && !access.grant) ||
            access.grant?.purpose === 'report' || access.grant?.purpose === 'renew' || path.startsWith('/private/work/')))
          await this.#save(v, registrations)
        return output
      })
      return typeof response === 'function' ? await response() : response
    } catch {
      return new Reply().deny(503)
    }
  }

  async #route(request: Request, req: Req, res: Reply, full: string, v: Visitor, access: Access,
    changed: (owner: string) => void): Promise<Output> {
    const { db, session, inbox } = v
    const { method } = request
    const { grant } = access
    if (grant) {
      if (!this.#authorized(v, grant)) return res.deny()
      if (grant.purpose === 'renew') {
        const data = await body(req)
        const grants = v.login?.grants
        const binding = grants?.find(g => g.purpose === 'renew' && g.hash === grant.hash)?.renewal
        if (!grants || !binding || !this.#authorized(v, grant)) return res.deny()
        if (exact(data, ['close']) && data.close === true) {
          v.login!.grants = grants.filter(g => g.hash !== grant.hash && g.hash !== binding.photoHash)
          json(res, 200, true)
          return res.response()
        }
        // The previous deadline is a one-use condition within this serialized space.
        // No replay can extend an active grant, even after eviction or a lost reply.
        const now = Date.now()
        const first=binding.photoHash==='' && binding.after===grant.expires
        if (!photoConsent(data,first ? 0 : binding.after) ||
            !grants.some(g => g.purpose === 'view' && g.hash === binding.viewHash && this.#authorized(v,g)))
          return res.deny()
        // This valid binding may be used again with fresh consent after expiry.
        if (!first && now < binding.after) return res.deny(409)
        if (grants.filter(g => g.purpose === 'compare' && g.expires > now).length >= 128) return res.deny(429)
        const expiresAt = Math.floor(Math.min(grant.expires, endAt(this.#env), now + photoLifetime) / 1000) * 1000
        if (expiresAt <= now) return res.deny()
        const scope = issueScope(this.#env, access.id, expiresAt, 'compare')
        const hash = digest(scope)
        if (grants.some(g => g.hash === hash)) return res.deny(429)
        grants.push({ purpose:'compare', hash, expires:expiresAt, generation:v.generation, epoch:v.session.epoch })
        binding.photoHash = hash
        binding.after = expiresAt
        json(res, 200, { scope, expiresAt })
        return res.response()
      }
      if (grant.purpose === 'report') {
        const data = await body(req)
        if (!this.#authorized(v, grant) || !v.login) return res.deny()
        const grants = v.login.grants
        const connection = grants?.find(g => g.purpose === 'report' && g.hash === grant.hash)
        if (!grants || !connection) return res.deny()
        const op = full.slice('/case-report/'.length)
        if (op === 'close') {
          if (!exact(data, [])) return res.deny(400)
          v.login.grants = grants.filter(g => g !== connection)
          json(res, 200, true)
        } else {
          // Rebuild only this live viewer's state, including after hibernation.
          // Keep number, receipt, alarm and link in the same SQL transaction.
          const reports = caseReports(db.site, { session, generation: v.generation,
            stream: v.login.stream, route: inbox }, Date.now, connection.reports)
          const result = reports.run(op, data)
          connection.reports = reports.snapshot()
          if (result === undefined) return res.deny(412)
          json(res, 200, result)
        }
        return res.response()
      }
      if (grant.purpose === 'view') return async () => {
        const read = await publicRead(this.#env)
        return this.#serial(async () => {
          if (!this.#authorized(v, grant) || !v.login) return res.deny()
          // The same login can have several independent Desk connections.
          // Store only grant-bound digests, never the caller's raw cursor.
          const pages: PageBook = {
            entries: v.login.pages, key: token => digest(grant.hash + token), restored: v.restoredPages,
          }
          const result = await read(req, res, db, pages)
          if (pages.entries !== v.login.pages) {
            v.login.pages = pages.entries
            await this.#save(v)
          }
          if (!this.#authorized(v, grant)) return res.deny()
          if (pages.outcome) result.headers.set('X-PLJ-Page', pages.outcome)
          return result
        })
      }
      const action = comparisonAction(full)
      if (!action) return res.deny()
      const data = await body(req)
      const scope = request.headers.get('x-compare-scope')!
      return () => this.#compare(scope, data, res, v, action, grant)
    }
    const path = full.slice('/private'.length)
    const valid = access.login && v.login?.hash === digest(access.login)
    if (method === 'POST' && (path === '/session' || path === '/continue')) {
      if (path === '/continue' && v.login) {
        if (access.login) return res.deny()
        // Browser restart can drop the session cookie before the server-side expiry.
        logout(v)
      }
      if (!valid) {
        if (!access.create && path !== '/continue') {
          clearCookies(res.headers, false)
          return res.deny(401)
        }
        if (access.create) setSpace(res.headers, this.#env, access.id)
        const expires = Math.min(Date.now() + 3_600_000, endAt(this.#env))
        const hash = digest(setLogin(res.headers, this.#env, access.id, expires))
        v.login = { hash, expires, stream: crypto.randomUUID() }
      }
      return res.writeHead(204, { 'X-Local-Stream': v.login!.stream, 'X-Demo-End': String(endAt(this.#env)),
        'X-Demo-Events': 'websocket' }).response()
    }
    if (!valid || !v.login) return res.deny(401)
    res.setHeader('X-Local-Space', v.generation)
    if (path === '/events') {
      if (method !== 'GET' || request.headers.get('origin') !== this.#env.SITE_ORIGIN ||
          request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return res.deny()
      const binding = this.#binding(v)
      if (!binding || !this.#sockets) return res.deny()
      return connect(this.#sockets, binding)
    }
    const actor = accounts[session.identity]
    if (contextHeaders(method, path) || path === '/demo-view' || path === '/compare-scope') {
      res.setHeader('X-Local-Session', v.login.stream + '.' + session.epoch)
      res.setHeader('X-Local-Account', actor.account)
    }
    if (path.startsWith('/work/')) {
      await inbox(req, res, path, session, changed)
      return res.response()
    }
    const link = /^\/visibility\/(PROFILE|PHOTO|VIDEO)\/(\d+)$/.exec(path)
    if (method === 'GET' && path === '/state') json(res, 200, db.state(session))
    else if (method === 'GET' && link && serviceAt(db.site, link[1]) && validId(link[2])) {
      const status = db.status({ service: link[1], postId: link[2] })
      json(res, 200, { status: status?.status ?? null })
    } else if (method === 'GET' || method === 'HEAD') {
      return () => this.#media(request, res, v, path)
    } else if (method === 'POST') {
      const data = await body(req)
      if (path === '/logout' || path === '/reset') {
        if (!exact(data, ['epoch'])) return res.deny(400)
        if (data.epoch !== session.epoch) return res.deny(409)
        if (path === '/reset') await this.#clear()
        else logout(v)
        clearCookies(res.headers, path === '/reset')
        return res.writeHead(204).response()
      }
      if (path === '/compare-scope' || path === '/demo-view') {
        const deferred = path === '/compare-scope' && exact(data, ['epoch','consented','defer']) && data.defer === true
        if (actor.role !== 'VIEWER' || (!deferred && !exact(data, ['epoch', 'consented'])) ||
            data.epoch !== session.epoch || data.consented !== true) return res.deny()
        const purpose = path === '/demo-view' ? 'view' : 'compare'
        const loginUntil = Math.min(endAt(this.#env), v.login.expires)
        const until = purpose === 'view' ? loginUntil : Math.min(loginUntil, Date.now() + photoLifetime)
        const expiresAt = Math.floor(until / 1000) * 1000
        if (expiresAt <= Date.now()) return res.deny()
        const grants = v.login.grants ??= []
        if (grants.filter(g => g.purpose === purpose && g.expires > Date.now()).length >= 128) return res.deny(429)
        const token = deferred ? undefined : issueScope(this.#env, access.id, expiresAt, purpose)
        const hash = token ? digest(token) : ''
        if (token && grants.some(g => g.hash === hash)) return res.deny(429)
        const view = request.headers.get('x-photo-view')
        // A pending pair carries no compare scope. It cannot fetch a ticket
        // and its lifetime is capped by the original view, even after eviction.
        if (deferred && !view) return res.deny()
        if (purpose === 'compare' && view !== null) {
          const viewHash = digest(view)
          const parent = grants.find(g => g.purpose === 'view' && g.hash === viewHash)
          if (!parent || !this.#authorized(v,parent) || grants.some(g => g.renewal?.viewHash === viewHash))
            return res.deny()
          if (deferred || parent.expires > expiresAt) {
            const renewal = issueScope(this.#env, access.id, parent.expires, 'renew')
            const proof = digest(renewal)
            if (hash === proof || grants.some(g => g.hash === proof)) return res.deny(429)
            // Preserve the v1 shape. No hash can equal the empty string.
            // A previous Worker cannot renew a pending pair before its
            // parent expires, when the pair itself is also invalid.
            grants.push({ purpose:'renew', hash:proof, expires:parent.expires, generation:v.generation, epoch:session.epoch,
              renewal:{viewHash,photoHash:hash,after:deferred ? parent.expires : expiresAt} })
            res.setHeader('X-Photo-Renewal', renewal)
            if (deferred) {
              json(res, 200, {deferred:true,expiresAt:parent.expires})
              return res.response()
            }
          }
        }
        if (!token) return res.deny()
        if (purpose === 'view' && request.headers.get('x-case-connect') === '1') {
          if (grants.filter(g => g.purpose === 'report' && g.expires > Date.now()).length >= 128) return res.deny(429)
          const link = issueScope(this.#env, access.id, expiresAt, 'report')
          const proof = digest(link)
          if (grants.some(g => g.hash === proof)) return res.deny(429)
          grants.push({ purpose: 'report', hash: proof, expires: expiresAt, generation: v.generation, epoch: session.epoch })
          res.setHeader('X-Case-Link', link)
        }
        grants.push({ purpose, hash, expires: expiresAt, generation: v.generation, epoch: session.epoch })
        json(res, 200, purpose === 'view' ? { view: token, expiresAt } : { scope: token, expiresAt })
      } else {
        const result = change(db, session, path, data)
        if (result.error) json(res, result.status, { error: result.error })
        else if (result.status !== 200) return res.deny(result.status)
        else json(res, 200, db.state(session))
      }
    } else return res.deny(404)
    return res.response()
  }

  async #compare(scope: string, data: unknown, res: Reply, v: Visitor, action: ComparisonAction, grant: Grant) {
    // Neither manifest lookup nor image transfer may block a reset.
    if (!this.#resolve) {
      const manifest = await asset(this.#env, '/_internal/compare/manifest.json')
      this.#resolve = comparisonAssets(await manifest.json(), async id => {
        const file = await asset(this.#env, '/_internal/compare/' + id + '.jpg')
        return new Uint8Array(await file.arrayBuffer())
      }, mediaFor(this.#env.SITE, this.#env.FEED_EDITION))
    }
    const pending = await this.#serial(async () => {
      if (!this.#authorized(v, grant)) return
      // Reattach a verified scope after eviction. Duplicate authorization
      // leaves the existing scope and its one-use tickets untouched.
      v.auth.authorize(v.session, scope, grant.expires)
      // Consumption and charging happen synchronously before the image load.
      const result = v.auth.request(action, scope, data)
      await this.#save(v)
      return { result }
    })
    if (!pending) return res.deny()
    const result = await pending.result
    if (!(await this.#serial(() => this.#authorized(v, grant)))) {
      if ('bytes' in result) result.bytes?.fill(0)
      return res.deny()
    }
    if ('value' in result && result.value) {
      json(res, 200, { ...result.value, expiresAt: Math.min(result.value.expiresAt, grant.expires) })
      return res.response()
    }
    if ("retryAfter" in result) {
      res.setHeader("Retry-After", String(result.retryAfter))
      res.setHeader("Access-Control-Expose-Headers", "Retry-After")
      return res.deny(result.status)
    }
    if (!('bytes' in result) || !result.bytes) return res.deny(result.status)
    res.setHeader('Content-Type', 'image/jpeg')
    res.setHeader('Content-Length', result.bytes.byteLength)
    const response = res.response(result.bytes.slice())
    result.bytes.fill(0)
    return response
  }

  async #media(request: Request, res: Reply, { db, session }: Visitor, path: string) {
    const epoch = session.epoch
    const key = mediaKey(db, session, path)
    if (!key) return res.deny(404)
    const file = await asset(this.#env, '/_internal/media/' + key)
    const bytes = await file.arrayBuffer()
    if (!(await this.#serial(() => this.#current(session, epoch) && key === mediaKey(db, session, path))))
      return res.deny(404)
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
