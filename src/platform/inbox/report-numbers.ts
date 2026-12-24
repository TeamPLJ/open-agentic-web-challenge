import { randomUUID } from 'node:crypto'
import { key, type Service, type Versioned } from '../common.ts'
import type { Report } from '../draft/index.ts'
import { accounts, type Library, type Session } from '../fixtures/catalog.ts'
import { services } from '../forms/index.ts'
import type { Delivery } from './delivery.ts'
import { REPORT_PREFIX } from './index.ts'

// The demo has one static edition of the forms for each service. A tag covers
// all supported reasons for that service. No reason is sent at number issue.
const formRevision: Record<Service, number> = { VIDEO: 1, PROFILE: 1, PHOTO: 1 }
type Target = Versioned & { formRevision: number; reportTag: string }
type Login = { id: string; account: string; epoch: number; targets: Map<string, Target> }
export type Issued = {
  account: string
  loginId: string
  epoch: number
  target: Target
  expiresAt: number
  state: Delivery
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
      login = { id: randomUUID(), account: actor.account, epoch, targets: new Map() }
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

  current(target: Target) {
    return target.formRevision === formRevision[target.service] && this.#db.find(target)?.version === target.version
  }

  issue(session: Session, tag: string, now = Date.now()) {
    const login = this.#login(session)
    if (!login || accounts[session.identity].role !== 'VIEWER') return null
    const target = [...login.targets.values()].find(t => t.reportTag === tag)
    if (!target || !this.current(target)) return null
    const requestId = REPORT_PREFIX + randomUUID()
    if (this.#issued.has(requestId)) return null
    const expiresAt = now + 120_000
    if (!Number.isSafeInteger(expiresAt) || now < 0) return null
    const alarm = { requestId, generation: 0, attempt: 0, dueAt: expiresAt }
    this.#issued.set(requestId, {
      account: login.account, loginId: login.id, epoch: login.epoch, target, expiresAt,
      state: { phase: 'ISSUED', alarm },
    })
    return { requestId, expiresAt }
  }

  // Authenticate before replay. Only a first delivery needs a live target and deadline.
  lookup(session: Session, tag: string, requestId: string) {
    const issued = this.#issued.get(requestId)
    const login = this.#login(session)
    if (issued && login && login.id === issued.loginId && login.epoch === issued.epoch &&
        login.account === issued.account && issued.target.reportTag === tag &&
        accounts[session.identity].role === 'VIEWER') return issued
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

  matches(issued: Issued, body: Report) {
    const { target } = issued
    return services[body.formId] === target.service && body.postId === target.postId && this.current(target)
  }
}
