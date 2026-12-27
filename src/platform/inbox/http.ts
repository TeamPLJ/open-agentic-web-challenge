import { verifier } from './login.ts'
import { accounts, type Library, type Session } from '../fixtures/catalog.ts'
import { body, fail, json, type Req, type Res } from '../server/json.ts'
import { validRegistration, exact, record } from '../common.ts'
import { readArgs, readCancelPair } from '../registry/index.ts'
import { report, requestNumber } from '../draft/index.ts'
import { REPORT_PREFIX } from './index.ts'
import { Inbox, type InboxOptions } from './store.ts'

// The local session route runs after createSite's host, origin and cookie checks.
// A tag identifies a view of the account and catalog. It never substitutes for R09 approval.
export function attachInbox(db: Library, options?: InboxOptions) {
  const inbox = new Inbox(db, options)
  function tag(session: Session) {
    const login = inbox.logins.get(session)
    login.forget(scope => scope.kind === 'view' && scope.revision !== db.revision)
    return login.issue({ kind: 'view', revision: db.revision })
  }
  function current(session: Session, expected?: string) {
    const scope = inbox.logins.get(session).get(expected)
    return scope?.kind === 'view' && scope.revision === db.revision
  }
  const validStatus = (session: Session, expected?: string) => inbox.logins.get(session).get(expected)?.kind === 'status'
  const changed = (res: Res) => json(res, 412, { error: 'CHANGED' })
  async function route(req: Req, res: Res, path: string, session: Session, changedRegistration?: (owner: string) => void) {
    const label = res.getHeader('X-Local-Session')
    if (typeof label === 'string') inbox.logins.get(session).label = label
    const prepare = req.method === 'GET' && (path === '/work/hash-context' || path === '/work/protect-context')
    const submit = req.method === 'POST' && (path === '/work/hash' || path === '/work/protect')
    if (prepare || submit) {
      const purpose = path === '/work/hash-context' || path === '/work/hash' ? 'HASH' : 'PROTECT'
      const { role, account } = accounts[session.identity]
      if (role !== 'VIEWER') return fail(res, 403)
      if (prepare) {
        if (res.getHeader('X-Local-Account') !== account || !res.getHeader('X-Local-Session')) return fail(res, 403)
        const context = inbox.referenceContext(session, purpose)
        if (!context) return fail(res, 403)
        res.setHeader('ETag', context.tag)
        return json(res, 200, context.view)
      }
      const expected = req.headers['if-match']
      if (!expected) return changed(res)
      const edition = inbox.referenceEdition(session, purpose, expected)
      if (edition === null) return changed(res)
      const origin = req.headers.origin
      const data = await body(req)
      if (req.headers.origin !== origin || req.headers['if-match'] !== expected ||
          inbox.referenceEdition(session, purpose, expected) !== edition) return changed(res)
      const result = inbox.submitReference(session, purpose, data, edition)
      if (purpose === 'PROTECT' && result.stored === 1) changedRegistration?.(account)
      return json(res, 200, 'reply' in result ? result.reply : result)
    }
    if (req.method === 'GET' && path === '/work/context') {
      const view = inbox.reportContext(session)
      if (!view || res.getHeader('X-Local-Account') !== accounts[session.identity].account) return fail(res, 403)
      res.setHeader('ETag', tag(session))
      return json(res, 200, view)
    }
    if (req.method === 'GET' && path === '/work/status-context') {
      const { alias, role } = accounts[session.identity]
      if (role !== 'VIEWER') return fail(res, 403)
      res.setHeader('ETag', inbox.logins.get(session).issue({ kind: 'status' }))
      return json(res, 200, { site: db.site, alias, role, epoch: session.epoch })
    }
    if (req.method === 'POST' && ['/work/notice-claim', '/work/notice-show', '/work/notice-ack', '/work/notice-withdraw'].includes(path)) {
      const { role, account } = accounts[session.identity]
      if (role !== 'VIEWER') return fail(res, 403)
      const expected = req.headers['if-match']
      const withdraw = path === '/work/notice-withdraw'
      const claimed = path === '/work/notice-show' || path === '/work/notice-ack'
      const valid = () => accounts[session.identity].account === account && expected &&
        (withdraw ? validStatus(session, expected) : inbox.hasCancelTag(session, expected, false))
      if (!expected || !valid()) return changed(res)
      const data = await body(req)
      if (!valid()) return changed(res)
      if (!exact(data, claimed ? ['ref', 'id', 'token'] : ['ref']) || !validRegistration(data.ref)) return fail(res)
      let proof
      if (claimed) {
        if (!requestNumber(data.id) || !requestNumber(data.token)) return fail(res)
        proof = { id: data.id, token: data.token, ack: path === '/work/notice-ack' }
      }
      const result = withdraw ? inbox.withdrawNotices(session, data.ref) : inbox.notice(session, expected, data.ref, proof)
      if (!result) return changed(res)
      return json(res, 200, result)
    }
    if (req.method === 'GET' && path === '/work/my-registrations') {
      const view = inbox.myRegistrations(session)
      if (!view || res.getHeader('X-Local-Account') !== view.account || !res.getHeader('X-Local-Session'))
        return fail(res, 403)
      return json(res, 200, view)
    }
    // POST keeps the original number out of URLs. A fresh login tag is
    // required even when checking an already resolved protection.
    if (req.method === 'POST' && (path === '/work/status' || path === '/work/restore-status' ||
        path === '/work/cancel-context')) {
      const { role, account } = accounts[session.identity]
      if (role !== 'VIEWER') return fail(res, 403)
      const expected = req.headers['if-match']
      if (!validStatus(session, expected)) return changed(res)
      const data = await body(req)
      if (!validStatus(session, expected) || accounts[session.identity].account !== account) return changed(res)
      if (!exact(data, ['requestId']) || !requestNumber(data.requestId)) return fail(res)
      if (path === '/work/cancel-context') {
        const context = inbox.cancelContext(session, data.requestId)
        if (!context) return fail(res, 404)
        if (context.resumed) changedRegistration?.(account)
        res.setHeader('X-Registration-Version', context.view.version)
        res.setHeader('ETag', context.tag)
        return json(res, 200, context.view)
      }
      const result = path === '/work/restore-status'
        ? inbox.restoreStatus(session, data.requestId)
        : inbox.status(session, data.requestId)
      return json(res, 200, result)
    }
    if (req.method === 'POST' && (path === '/work/cancel-reservation' || path === '/work/cancel-release' ||
        path === '/work/cancel')) {
      const { role, account } = accounts[session.identity]
      if (role !== 'VIEWER') return fail(res, 403)
      const expected = req.headers['if-match']
      const reserve = path === '/work/cancel-reservation'
      if (!expected || !inbox.hasCancelTag(session, expected, !reserve)) return changed(res)
      const origin = req.headers.origin
      const data = await body(req)
      if (req.headers.origin !== origin || req.headers['if-match'] !== expected ||
          !inbox.hasCancelTag(session, expected, !reserve)) return changed(res)
      if (path === '/work/cancel') {
        const args = readArgs(data)
        if (args?.kind !== 'CANCEL') return fail(res)
        const result = inbox.submitReference(session, 'CANCEL', args, expected)
        if (!result) return changed(res)
        if (result.stored === 1 || 'code' in result) changedRegistration?.(account)
        return json(res, 200, 'reply' in result ? result.reply : result)
      }
      const pair = readCancelPair(data)
      if (!pair) return fail(res)
      if (reserve) {
        const reserved = inbox.reserveCancel(session, pair, expected, changedRegistration)
        if (!reserved) return changed(res)
        changedRegistration?.(account)
        res.setHeader('ETag', reserved.tag)
        return json(res, 200, reserved.view)
      }
      if (!inbox.releaseCancel(session, pair, expected)) return changed(res)
      changedRegistration?.(account)
      res.writeHead(204)
      res.end()
      return
    }
    if (req.method === 'GET' && path === '/work/queue') {
      const queue = inbox.queue(session)
      if (!queue) return fail(res, 403)
      res.setHeader('ETag', tag(session))
      return json(res, 200, { queue })
    }
    if (req.method === 'POST' && path === '/work/transition') {
      if (accounts[session.identity].role !== 'OPERATOR') return fail(res, 403)
      const expected = req.headers['if-match']
      if (!current(session, expected)) return changed(res)
      const data = await body(req)
      if (!current(session, expected)) return changed(res)
      return json(res, 200, inbox.change(session, data))
    }
    if (req.method !== 'POST' || (path !== '/work/report' && path !== '/work/report-number')) return fail(res, 404)
    if (accounts[session.identity].role !== 'VIEWER') return fail(res, 403)
    const expected = req.headers['if-match']
    const epoch = session.epoch
    if (!expected) return changed(res)
    const data = await body(req)
    if (session.epoch !== epoch) return changed(res)
    if (path === '/work/report-number') {
      if (!exact(data, [])) return fail(res)
      const issued = inbox.issueReportNumber(session, expected)
      return issued ? json(res, 200, issued) : changed(res)
    }
    if (record(data) && typeof data.requestId === 'string' && data.requestId.startsWith(REPORT_PREFIX)) {
      const result = inbox.submitIssued(session, data, expected)
      if (!result) return changed(res)
      if ('code' in result && result.code === 'RECEIVING') return json(res, 202, result)
      return json(res, 200, 'reply' in result ? result.reply : result)
    }
    const { deliveries, account } = inbox.logins.get(session)
    if (!current(session, expected)) {
      if (!report(data) || deliveries.get(data.requestId) !== verifier(expected)) return changed(res)
      const reply = inbox.replay(account, data)
      return reply ? json(res, 200, reply) : changed(res)
    }
    const result = inbox.submit(session, data)
    if (result.stored === 1) deliveries.set(result.reply.requestId, verifier(expected))
    return json(res, 200, 'reply' in result ? result.reply : result)
  }
  return Object.assign(route, {
    inbox,
    snapshot: (session: Session): unknown => inbox.snapshot(session),
    restore: (data: unknown, session: Session): void => inbox.restore(data, session),
    jobs: () => inbox.jobs(),
    runDue: (): void => inbox.runDue(),
  })
}
