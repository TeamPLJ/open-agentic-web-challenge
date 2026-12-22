import { randomUUID } from 'node:crypto'
import { accounts, type Library, type Session } from '../fixtures/catalog.ts'
import { body, fail, json, type Req, type Res } from '../server/http.ts'
import { Inbox } from './store.ts'

// The local session route runs after createSite's host, origin and cookie checks.
// A tag identifies a view of the account and catalog. It never substitutes for R09 approval.
export function attachInbox(db: Library) {
  const inbox = new Inbox(db)
  const views = new WeakMap<Session, { epoch: number; revision: number; tag: string }>()
  function tag(session: Session) {
    const last = views.get(session)
    if (last && last.epoch === session.epoch && last.revision === db.revision) return last.tag
    const value = '"' + randomUUID() + '"'
    views.set(session, { epoch: session.epoch, revision: db.revision, tag: value })
    return value
  }
  return async (req: Req, res: Res, path: string, session: Session) => {
    if (req.method === 'GET' && path === '/work/context') {
      res.setHeader('ETag', tag(session))
      const { site, alias, role, posts, epoch, revision } = db.state(session)
      return json(res, 200, { site, alias, role, posts, epoch, revision })
    }
    if (req.method !== 'POST' || path !== '/work/report') return fail(res, 404)
    if (accounts[session.identity].role !== 'VIEWER') return fail(res, 403)
    const expected = tag(session)
    if (req.headers['if-match'] !== expected) return fail(res, 412)
    const data = await body(req)
    if (tag(session) !== expected) return fail(res, 412)
    const result = inbox.submit(session, data)
    return json(res, 200, 'reply' in result ? result.reply : result)
  }
}
