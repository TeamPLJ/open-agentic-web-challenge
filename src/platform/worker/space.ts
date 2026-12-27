import { randomInt } from 'node:crypto'
import { exact, positive, serviceAt, validId, type Site } from '../common.ts'
import { comparisonAuthority } from '../compare/authority.ts'
import { comparisonAssets, digest, type Resolve } from '../compare/manifest.ts'
import { Library, accounts, type Session } from '../fixtures/catalog.ts'
import { attachInbox } from '../inbox/http.ts'
import { body, json, type Req } from '../server/json.ts'
import { change, mediaKey, contextHeaders } from '../server/private.ts'
import { byteRange } from '../server/range.ts'
import { asset, incoming, Reply, type Env } from './transport.ts'
import { address, clearCookies, createHeader, endAt, issueScope, setLogin, setSpace, type Access } from './routing.ts'
import { Store, type Snapshot, type Storage } from './storage.ts'

function visitor(site: Site, resolve: Resolve, owner: string, saved?: Snapshot) {
  const db = new Library(site)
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
  return { owner, generation, db, session, login: saved?.login ?? null, inbox, auth }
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
  #visitor?: Visitor
  #resolve?: Resolve
  #tail = Promise.resolve()

  constructor(state: { storage: Storage }, env: Env) {
    this.#store = new Store(state.storage)
    this.#env = env
  }

  #forget() {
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
      this.#visitor = visitor(this.#env.SITE, (name, quality) => this.#resolve?.(name, quality), owner, saved)
    }
    const v = this.#visitor
    if (Date.now() >= endAt(this.#env)) {
      await this.#clear()
      return
    }
    if (access && (digest(access.id) !== v.owner || (access.create && v.login))) return
    if (v.login && Date.now() >= v.login.expires) logout(v)
    return v
  }

  async #save(v: Visitor) {
    const { owner, generation, db, inbox, auth, session, login } = v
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
      v.inbox.runDue()
      await this.#save(v)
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
          if (!access.compareUntil) clearCookies(res.headers, true)
          return res.deny(410)
        }
        let output: Output
        try {
          output = await this.#route(request, req, res, path, v, access)
        } catch (error) {
          if (error instanceof SyntaxError || (error instanceof Error && ['type', 'body'].includes(error.message)))
            return new Reply().deny(400)
          throw error
        }
        // Reconcile on activation. A warm read of state or a video range
        // has no side effects. Work contexts, however, can issue new tags.
        if (this.#visitor === v && (cold || req.method === 'POST' || path.startsWith('/private/work/')))
          await this.#save(v)
        return output
      })
      return typeof response === 'function' ? await response() : response
    } catch {
      return new Reply().deny(503)
    }
  }

  async #route(request: Request, req: Req, res: Reply, full: string, v: Visitor, access: Access): Promise<Output> {
    const { db, session, auth, inbox } = v
    const { method } = request
    if (access.compareUntil !== undefined) {
      if (!v.login || Date.now() >= access.compareUntil) return res.deny()
      return this.#compare(request, req, res, v, full === '/compare/ticket' ? 'ticket' : 'image', access.compareUntil)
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
        if (!access.create && path !== '/continue') return res.deny(401)
        if (access.create) setSpace(res.headers, this.#env, access.id)
        const expires = Math.min(Date.now() + 3_600_000, endAt(this.#env))
        const hash = digest(setLogin(res.headers, this.#env, access.id, expires))
        v.login = { hash, expires, stream: crypto.randomUUID() }
      }
      return res.writeHead(204, { 'X-Local-Stream': v.login!.stream, 'X-Demo-End': String(endAt(this.#env)) }).response()
    }
    if (!valid || !v.login) return res.deny(401)
    res.setHeader('X-Local-Space', v.generation)
    if (path.startsWith('/work/')) {
      if (contextHeaders(method, path)) {
        res.setHeader('X-Local-Session', v.login.stream + '.' + session.epoch)
        res.setHeader('X-Local-Account', accounts[session.identity].account)
      }
      await inbox(req, res, path, session)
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
      if (path === '/compare-scope') {
        if (!exact(data, ['epoch', 'consented']) || data.epoch !== session.epoch || data.consented !== true) return res.deny()
        const expiresAt = Math.min(v.login.expires, Date.now() + 300_000)
        const permit = auth.authorize(session, issueScope(this.#env, access.id, expiresAt))
        if (!permit) return res.deny(429)
        json(res, 200, { scope: permit.scope, expiresAt })
      } else {
        const result = change(db, session, path, data)
        if (result.error) json(res, result.status, { error: result.error })
        else if (result.status !== 200) return res.deny(result.status)
        else json(res, 200, db.state(session))
      }
    } else return res.deny(404)
    return res.response()
  }

  async #compare(request: Request, req: Req, res: Reply, v: Visitor, action: 'ticket' | 'image', until: number) {
    const scope = request.headers.get('x-compare-scope')!
    const data = await body(req)
    if (!this.#resolve) {
      const manifest = await asset(this.#env, '/_internal/compare/manifest.json')
      this.#resolve = comparisonAssets(await manifest.json(), async id => {
        const file = await asset(this.#env, '/_internal/compare/' + id + '.jpg')
        return new Uint8Array(await file.arrayBuffer())
      })
    }
    const { session, auth } = v
    const epoch = session.epoch
    if (!this.#current(session, epoch) || Date.now() >= until) return res.deny()
    // Consumption and charging are synchronous. Persist those changes before
    // sending anything, and let reset/role changes interrupt image loading.
    const pending = auth.request(action, scope, data)
    return async () => {
      const result = await pending
      if (!(await this.#serial(() => this.#current(session, epoch) && Date.now() < until))) {
        if ('bytes' in result) result.bytes?.fill(0)
        return res.deny()
      }
      if ('value' in result && result.value) json(res, 200, { ...result.value, expiresAt: Math.min(result.value.expiresAt, until) })
      else if ('bytes' in result && result.bytes) {
        res.setHeader('Content-Type', 'image/jpeg')
        res.setHeader('Content-Length', result.bytes.byteLength)
        const response = res.response(result.bytes.slice())
        result.bytes.fill(0)
        return response
      } else return res.deny(result.status)
      return res.response()
    }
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
