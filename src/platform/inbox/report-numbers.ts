import { randomUUID } from 'node:crypto'
import { key, type Service, type Versioned } from '../common.ts'
import type { Report } from '../draft/index.ts'
import { accounts, type Library, type Session } from '../fixtures/catalog.ts'
import { services } from '../forms/index.ts'
import type { Refused } from '../receipts.ts'
import { REPORT_PREFIX } from './index.ts'

// The demo has one static edition of the forms for each service. A tag covers
// all supported reasons for that service. No reason is sent at number issue.
const formRevision: Record<Service, number> = { VIDEO: 1, PROFILE: 1, PHOTO: 1 }
type Target = Versioned & { formRevision: number; reportTag: string }
type Login = { account: string; epoch: number; targets: Map<string, Target> }
type Issued = {
  login: Login
  target: Target
  expiresAt: number
  expired?: boolean
  rejected?: { body: Report; code: Refused }
}

// One per Inbox (local space and site). Even sessions of the same account
// with equal epoch numbers have distinct login objects.
export class ReportNumbers {
  readonly #db: Library
  readonly #views = new WeakMap<Session, Login>()
  readonly #issued = new Map<string, Issued>()

  constructor(db: Library) {
    this.#db = db
  }

  context(session: Session) {
    const actor = accounts[session.identity]
    const { site, alias, role, posts, epoch, revision } = this.#db.state(session)
    if (site !== this.#db.site || epoch !== session.epoch || alias !== actor.alias || role !== actor.role)
      return null
    if (role !== 'VIEWER') return { site, alias, role, posts, epoch, revision }
    let login = this.#login(session)
    if (!login) {
      login = { account: actor.account, epoch, targets: new Map() }
      this.#views.set(session, login)
    }
    const targets = login.targets
    const tagged = posts.map(post => {
      const { service, postId, version } = post
      const id = key(post)
      let target = targets.get(id)
      if (!target || target.version !== version || target.formRevision !== formRevision[service]) {
        target = { service, postId, version, formRevision: formRevision[service], reportTag: '"' + randomUUID() + '"' }
        targets.set(id, target)
      }
      return { ...post, reportTag: target.reportTag }
    })
    return { site, alias, role, posts: tagged, epoch, revision }
  }

  #login(session: Session) {
    const login = this.#views.get(session)
    if (login && login.epoch === session.epoch && login.account === accounts[session.identity].account)
      return login
  }

  #current(target: Target) {
    return target.formRevision === formRevision[target.service] && this.#db.find(target)?.version === target.version
  }

  issue(session: Session, tag: string) {
    const login = this.#login(session)
    if (!login || accounts[session.identity].role !== 'VIEWER') return null
    const target = [...login.targets.values()].find(t => t.reportTag === tag)
    if (!target || !this.#current(target)) return null
    const requestId = REPORT_PREFIX + randomUUID()
    if (this.#issued.has(requestId)) return null
    const expiresAt = Date.now() + 120_000
    this.#issued.set(requestId, { login, target, expiresAt })
    return { requestId, expiresAt }
  }

  // Authenticate before replay. Only a first delivery needs a live target and deadline.
  lookup(session: Session, tag: string, requestId: string) {
    const issued = this.#issued.get(requestId)
    if (issued && issued.login === this.#login(session) && issued.target.reportTag === tag &&
        accounts[session.identity].role === 'VIEWER') return issued
  }

  canReceive(issued: Issued, body: Report) {
    // Once observed, expiry cannot be undone by a backwards clock adjustment.
    if (Date.now() >= issued.expiresAt) issued.expired = true
    const { target } = issued
    return !issued.expired && services[body.formId] === target.service &&
      body.postId === target.postId && this.#current(target)
  }
}
