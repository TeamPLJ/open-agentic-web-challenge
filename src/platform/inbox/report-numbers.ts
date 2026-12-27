import { randomUUID } from 'node:crypto'
import { positive, versioned, type Service } from '../common.ts'
import { report, requestNumber, type Report } from '../draft/index.ts'
import { accounts, type Library, type Session } from '../fixtures/catalog.ts'
import { services } from '../forms/index.ts'
import type { Delivery, ReportTarget } from './delivery.ts'
import { Logins, verifier } from './login.ts'
import { REPORT_PREFIX } from './index.ts'

// The demo has one static edition of the forms for each service. A tag covers
// all supported reasons for that service. No reason is sent at number issue.
const formRevision: Record<Service, number> = { VIDEO: 1, PROFILE: 1, PHOTO: 1 }
export type Issued = { account: string; state: Delivery }

// One per Inbox (local space and site). Even sessions of the same account
// with equal epoch numbers have distinct login objects.
export class ReportNumbers {
  readonly #db: Library
  readonly #logins: Logins
  readonly #issued = new Map<string, Issued>()

  constructor(db: Library, logins = new Logins()) {
    this.#logins = logins
    this.#db = db
  }

  context(session: Session) {
    const actor = accounts[session.identity]
    const { site, alias, role, posts, epoch, revision } = this.#db.state(session)
    if (site !== this.#db.site || epoch !== session.epoch || alias !== actor.alias || role !== actor.role)
      return null
    if (role !== 'VIEWER') return { site, alias, role, posts, epoch, revision }
    const login = this.#logins.get(session)
    login.forget(scope => scope.kind === 'report' && !this.#current(scope.target))
    const tagged = posts.map(post => {
      const { service, postId, version } = post
      const target = { service, postId, version, formRevision: formRevision[service] }
      return { ...post, reportTag: login.issue({ kind: 'report', target }) }
    })
    return { site, alias, role, posts: tagged, epoch, revision }
  }

  snapshot() {
    return [...this.#issued]
  }

  restore(rows: [string, Issued][]) {
    const invalid = Error('Invalid report number')
    this.clear()
    for (const [id, item] of rows) {
      const { account, state } = item
      if (!requestNumber(id) || !id.startsWith(REPORT_PREFIX) || this.#issued.has(id) ||
          !Object.values(accounts).some(a => a.account === account && a.role === 'VIEWER')) throw invalid
      if (state.phase === 'RECEIVING' || state.phase === 'ISSUED') {
        const { alarm, target } = state
        if (!versioned(target, this.#db.site) || !positive(target.formRevision)) throw invalid
        if (state.phase === 'RECEIVING' && (!report(state.body) || state.body.requestId !== id ||
            state.body.postId !== target.postId || services[state.body.formId] !== target.service)) throw invalid
        if (alarm === null) {
          if (state.phase !== 'RECEIVING') throw invalid
        } else if (alarm.requestId !== id || !Number.isSafeInteger(alarm.dueAt) || alarm.dueAt < 0 ||
            alarm.generation !== alarm.attempt || (state.phase === 'ISSUED'
              ? alarm.attempt !== 0 || alarm.dueAt < 120_000 : !positive(alarm.attempt) || alarm.attempt > 3)) throw invalid
      } else if (state.phase !== 'ACCEPTED' && state.phase !== 'FINAL') throw invalid
      this.#issued.set(id, item)
    }
  }

  #current(target: ReportTarget) {
    return target.formRevision === formRevision[target.service] && this.#db.find(target)?.version === target.version
  }

  issue(session: Session, tag: string, now = Date.now()) {
    const login = this.#logins.get(session)
    const scope = login.get(tag)
    const actor = accounts[session.identity]
    if (actor.role !== 'VIEWER' || scope?.kind !== 'report' || !this.#current(scope.target)) return null
    const { target } = scope
    const requestId = REPORT_PREFIX + randomUUID()
    if (this.#issued.has(requestId)) return null
    const expiresAt = now + 120_000
    if (!Number.isSafeInteger(expiresAt) || now < 0) return null
    const alarm = { requestId, generation: 0, attempt: 0, dueAt: expiresAt }
    this.#issued.set(requestId, {
      account: actor.account,
      state: { phase: 'ISSUED', target, alarm },
    })
    login.deliveries.set(requestId, verifier(tag))
    return { requestId, expiresAt }
  }

  // Authenticate before replay. Only a first delivery needs a live target and deadline.
  lookup(session: Session, tag: string, requestId: string) {
    const issued = this.#issued.get(requestId)
    const actor = accounts[session.identity]
    if (issued && actor.role === 'VIEWER' && issued.account === actor.account &&
        this.#logins.get(session).deliveries.get(requestId) === verifier(tag)) return issued
  }

  // Internal scheduler and owner lookup. No session is needed after receipt.
  get(requestId: string) {
    return this.#issued.get(requestId)
  }

  clear() {
    this.#issued.clear()
  }

  values() {
    return this.#issued.values()
  }

  matches(target: ReportTarget, body: Report) {
    return services[body.formId] === target.service && body.postId === target.postId && this.#current(target)
  }
}
