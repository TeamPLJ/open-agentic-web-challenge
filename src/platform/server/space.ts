import { caseReports } from './case-reports.ts'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { type Site, positive, exact } from '../common.ts'
import { digest } from '../compare/manifest.ts'
import { Library, type Session, type LocalFeed } from '../fixtures/catalog.ts'
import { attachInbox } from '../inbox/http.ts'
import type { Res } from './http.ts'
import { compareEndpoint } from './compare.ts'

export const endOfDemo = '2027-01-19T01:00:00Z'
export type LocalOptions = {
  feed?: LocalFeed & { media: URL; resolve: import('../compare/assets.ts').Resolve }
  file?: string; now?: () => number; endAt?: number }
type Route = ReturnType<typeof attachInbox>
type RecordV1 = {
  version: 1; generation: number; stream: string; session: Session; login: string
  loginUntil: number; catalog: unknown; inbox: unknown; usage: unknown
}
export type Space = {
  id: string; generation: number; stream: string; session: Session; login: string; loginUntil: number
  db: Library; route?: Route; comparison: ReturnType<typeof compareEndpoint>; watchers: Set<Res>
}
const loginLifetime = 60 * 60_000
const timerMax = 2_147_483_647

// One server owns each local database. A temporary SQLite file is used unless a
// test supplies a restart path. P01 keeps its original process lifetime.
export function spaces(site: Site, desk: string, attach: typeof attachInbox | undefined,
  options?: LocalOptions, first?: Library) {
  const now = options?.now ?? (() => Date.now())
  const end = options?.endAt ?? Date.parse(process.env.DEMO_END_AT ?? endOfDemo)
  if (!positive(end)) throw Error('Invalid demo end')
  const sql = options && new DatabaseSync(options.file ?? '')
  const live = new Map<string, Space>()
  const grants = new Map<string, { space: Space; epoch: number; expires: number; purpose: 'view' | 'photo' | 'report' | 'renew';
    renewal?: { viewHash: string; photoHash: string; after: number }; reports?: ReturnType<typeof caseReports> }>()
  let timer: NodeJS.Timeout | undefined
  let stopped = false
  sql?.exec(`
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS spaces (
      site TEXT, id TEXT, closed INTEGER NOT NULL, data TEXT, PRIMARY KEY(site,id));
    CREATE TABLE IF NOT EXISTS jobs (
      site TEXT, id TEXT, kind TEXT, key TEXT, generation INTEGER, dueAt INTEGER, attempt INTEGER,
      PRIMARY KEY(site,id,kind,key));
    CREATE INDEX IF NOT EXISTS wake ON jobs(site,dueAt);`)
  function transaction(fn: () => void) {
    if (!sql) return
    sql.exec('BEGIN IMMEDIATE')
    try { fn(); sql.exec('COMMIT') }
    catch (error) { sql.exec('ROLLBACK'); throw error }
  }

  function disconnect(s: Space) {
    for (const res of s.watchers) res.end()
    s.watchers.clear()
    for (const [key, g] of grants) if (g.space === s) grants.delete(key)
    s.comparison.close()
  }
  function forget(s: Space) {
    live.delete(s.id)
    s.session.epoch++
    disconnect(s)
    s.route?.inbox.dispose()
  }
  function purge(id: string) {
    transaction(() => {
      sql!.prepare('DELETE FROM jobs WHERE site=? AND id=?').run(site, id)
      sql!.prepare('DELETE FROM spaces WHERE site=? AND id=? AND closed=1').run(site, id)
    })
  }
  function reset(s: Space) {
    // A cleanup failure must leave a closed space, never a usable old session.
    sql?.prepare('UPDATE spaces SET closed=1,data=NULL WHERE site=? AND id=?').run(site, s.id)
    forget(s)
    try { purge(s.id) } finally { arm() }
  }
  function valid(s: Space) {
    return live.get(s.id) === s && now() < end && !!s.login && now() < s.loginUntil
  }
  function save(s: Space) {
    if (live.get(s.id) !== s || now() >= end) throw Error('Space closed')
    if (sql) {
      try {
        const data: RecordV1 = { version: 1, generation: s.generation, stream: s.stream, session: s.session,
          login: s.login, loginUntil: s.loginUntil, catalog: s.db.snapshot(),
          inbox: s.route?.snapshot(s.session), usage: s.comparison.snapshot() }
        const jobs = s.route?.jobs() ?? []
        jobs.push({ kind: 'end', key: '', generation: s.generation, dueAt: end, attempt: 0 })
        if (s.login) jobs.push({ kind: 'login', key: '', generation: s.generation, dueAt: s.loginUntil, attempt: 0 })
        transaction(() => {
          const wrote = sql.prepare(`INSERT INTO spaces VALUES(?,?,0,?)
            ON CONFLICT(site,id) DO UPDATE SET data=excluded.data WHERE closed=0`).run(site, s.id, JSON.stringify(data))
          if (!wrote.changes) throw Error('Closed')
          sql.prepare('DELETE FROM jobs WHERE site=? AND id=?').run(site, s.id)
          const add = sql.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?,?)')
          for (const j of jobs) add.run(site, s.id, j.kind, j.key, j.generation, j.dueAt, j.attempt)
        })
      } catch (err) { forget(s); throw err }
    }
    arm()
  }
  function build(id: string, data?: RecordV1): Space {
    const db = first ?? new Library(site, options?.feed)
    first = undefined
    if (data) db.restore(data.catalog)
    const route = attach?.(db, sql ? { now, schedule: () => {} } : undefined)
    const session: Session = data?.session ?? { identity: 'VIEWER', epoch: 1 }
    const s: Space = {
      id, db, session, route, generation: data?.generation ?? randomInt(1, 2 ** 47),
      stream: data?.stream ?? randomUUID(), login: data?.login ?? '', loginUntil: data?.loginUntil ?? 0,
      watchers: new Set(), comparison: compareEndpoint(db, desk, () => valid(s), () => save(s), options?.feed?.resolve),
    }
    if (data) {
      if (data.version !== 1 || !positive(data.generation)) throw Error('Unknown space format')
      route?.restore(data.inbox, session)
      s.comparison.restore(data.usage)
    }
    live.set(id, s)
    return s
  }
  function load(id: string) {
    const loaded = live.get(id)
    if (loaded) return loaded
    const row = sql?.prepare('SELECT data FROM spaces WHERE site=? AND id=? AND closed=0').get(site, id)
    if (typeof row?.data === 'string') return build(id, JSON.parse(row.data))
  }
  function logout(s: Space) {
    s.session.epoch++
    s.session.identity = 'VIEWER'
    s.login = ''
    s.loginUntil = 0
    s.stream = randomUUID()
    // Keep the usage counters across logouts, never the comparison grants.
    const usage = s.comparison.snapshot()
    disconnect(s)
    s.comparison.restore(usage)
    save(s)
  }
  function signIn(s: Space) {
    if (s.login) logout(s)
    const login = randomUUID()
    s.login = digest(login)
    s.loginUntil = Math.min(end, now() + loginLifetime)
    save(s)
    return login
  }
  function create() {
    if (now() >= end || stopped) return
    const key = randomUUID()
    const space = build(digest(key))
    const login = signIn(space)
    return { key, login, space }
  }
  function find(key: string, login?: string) {
    if (stopped || now() >= end || !key) return
    const s = load(digest(key))
    if (!s) return
    if (s.login && now() >= s.loginUntil) logout(s)
    if (login === undefined || (valid(s) && s.login === digest(login))) return s
  }
  function prune() {
    for (const [k, g] of grants) if (g.expires <= now() || g.epoch !== g.space.session.epoch) grants.delete(k)
  }
  function issueView(s: Space) {
    if (!valid(s)) return
    prune()
    if ([...grants.values()].filter(g => g.space === s && g.purpose === 'view').length >= 32) return
    const view = 'view_' + randomBytes(32).toString('base64url')
    const expiresAt = Math.min(s.loginUntil, end)
    grants.set(digest(view), { space: s, epoch: s.session.epoch, expires: expiresAt, purpose: 'view' })
    return { view, expiresAt }
  }
  function issueReportLink(s: Space) {
    if (!s.route || !valid(s)) return
    prune()
    const raw = 'case_' + randomBytes(32).toString('base64url')
    const reports = caseReports(site,s,now)
    if (!reports.current()) return
    grants.set(digest(raw), {space:s, epoch:s.session.epoch, expires:Math.min(s.loginUntil,end), purpose:'report',reports})
    return raw
  }
  function reportLink(raw: string) {
    if (!/^case_[A-Za-z0-9_-]{43}$/.test(raw)) return
    const key = digest(raw)
    const grant = grants.get(key)
    if (grant?.purpose !== 'report' || !grant.reports || !grant.reports.current() ||
        grant.expires <= now() || !valid(grant.space)) return
    const {reports,space} = grant
    return (op: string,input: unknown) => {
      if (grants.get(key) !== grant || !valid(space) || grant.expires <= now()) return
      if (op === 'close') return grants.delete(key)
      const result = reports.run(op,input)
      if (op === 'send' || op === 'number') save(space)
      return result
    }
  }
  function lookup(raw: string) {
    if (!/^view_[A-Za-z0-9_-]{43}$/.test(raw)) return
    const g = grants.get(digest(raw))
    if (g?.purpose === 'view' && g.expires > now() && g.epoch === g.space.session.epoch && valid(g.space)) return g.space
  }
  function authorize(s: Space, until=Infinity) {
    if (!valid(s)) return
    prune()
    const reply = s.comparison.authorize(s.session,undefined,until)
    if (reply) grants.set(digest(reply.scope), { space: s, epoch: s.session.epoch, expires: reply.expiresAt, purpose: 'photo' })
    return reply
  }
  function pairedExpiry(s: Space, view: string) {
    const hash = digest(view)
    if (lookup(view) === s && ![...grants.values()].some(g=>g.renewal?.viewHash===hash))
      return grants.get(hash)?.expires
  }
  function pairPhoto(s: Space, view: string, photo: {scope:string; expiresAt:number}) {
    const viewHash = digest(view)
    const expires = grants.get(viewHash)?.expires
    const candidate = grants.get(digest(photo.scope))
    if (candidate?.space !== s || candidate.purpose !== 'photo' || candidate.epoch !== s.session.epoch ||
        candidate.expires !== photo.expiresAt || !expires || lookup(view) !== s || expires <= photo.expiresAt ||
        [...grants.values()].some(g => g.renewal?.viewHash === viewHash)) return
    const raw = 'renew_' + randomBytes(32).toString('base64url')
    grants.set(digest(raw), {space:s, epoch:s.session.epoch, expires, purpose:'renew',
      renewal:{viewHash, photoHash:digest(photo.scope), after:photo.expiresAt}})
    return raw
  }
  function renewPhoto(raw: string, input: unknown) {
    const key = digest(raw)
    const g = grants.get(key)
    if (g?.purpose !== 'renew' || !g.renewal || g.expires <= now() || !valid(g.space) ||
        g.space.session.epoch !== g.epoch) return
    const pair = g.renewal
    if (exact(input,['close']) && input.close === true) {
      grants.delete(pair.photoHash)
      return grants.delete(key)
    }
    if (!exact(input,['consented','previousExpiry']) || input.consented !== true || input.previousExpiry !== pair.after ||
        grants.get(pair.viewHash)?.space !== g.space) return
    // The viewer and binding are valid but the device clock may be ahead.
    if (now() < pair.after) return false
    const photo = authorize(g.space,g.expires)
    if (!photo) return
    pair.after = photo.expiresAt
    pair.photoHash = digest(photo.scope)
    return photo
  }
  function comparison(raw: string) {
    const g = grants.get(digest(raw))
    if (g?.purpose === 'photo' && g.expires > now() && g.epoch === g.space.session.epoch && valid(g.space)) return g.space.comparison
  }

  function arm(retry = false) {
    clearTimeout(timer)
    if (stopped) return
    const row = sql?.prepare('SELECT min(dueAt) AS due FROM jobs WHERE site=?').get(site)
    const due = typeof row?.due === 'number' ? row.due : Infinity
    let next = Math.min(end, due)
    if (!sql) for (const s of live.values()) if (s.login) next = Math.min(next, s.loginUntil)
    if (now() >= end && !live.size && due === Infinity && !retry) return
    timer = setTimeout(() => {
      try { runDue() } catch { arm(true) }
    }, retry ? 1000 : Math.min(timerMax, Math.max(0, next - now())))
    timer.unref()
  }
  function runDue() {
    if (stopped) return
    const time = now()
    if (time >= end) {
      sql?.prepare('UPDATE spaces SET closed=1,data=NULL WHERE site=?').run(site)
      for (const s of live.values()) forget(s)
    }
    if (sql) {
      for (const row of sql.prepare('SELECT id FROM spaces WHERE site=? AND closed=1').all(site)) purge(String(row.id))
      for (const row of sql.prepare('SELECT DISTINCT id FROM jobs WHERE site=? AND dueAt<=?').all(site, time)) {
        const s = load(String(row.id))
        if (!s || now() >= end) continue
        if (s.login && time >= s.loginUntil) logout(s)
        s.route?.runDue()
        save(s)
        for (const res of s.watchers) res.write('event: registrations-changed\ndata: {}\n\n')
      }
    } else for (const s of live.values()) if (s.login && time >= s.loginUntil) logout(s)
    arm()
  }
  function close() {
    stopped = true
    clearTimeout(timer)
    for (const s of live.values()) forget(s)
    sql?.close()
  }
  runDue()
  return { create, valid, find, reset, logout, signIn, save, issueReportLink, reportLink, issueView, lookup, comparison, authorize, pairedExpiry, pairPhoto, renewPhoto, runDue, close, end,
    ended: () => now() >= end, sockets: () => { for (const s of live.values()) disconnect(s) } }
}
