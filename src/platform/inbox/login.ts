import { createHash, createHmac, randomUUID } from 'node:crypto'
import { accounts, type Session } from '../fixtures/catalog.ts'
import type { Purpose } from '../registry/store.ts'
import type { ReportTarget } from './delivery.ts'

type Scope =
  | { kind: 'view'; revision: number }
  | { kind: 'status' }
  | { kind: 'report'; target: ReportTarget }
  | { kind: 'reference'; purpose: Purpose; edition: number }
  | { kind: 'cancel'; ref: string; generation: number; requestId?: string }

export const verifier = (value: string) => createHash('sha256').update(value).digest('hex')

// A live HTTP context supplies the same server-side session label after eviction.
// The enclosing login record preserves stream + epoch. With the saved salt
// they reproduce a tag, so treat that record as sensitive. A POST also
// requires the current login cookie and a matching issued verifier.
// A direct caller without a label may still present any live prior tag.
class Login {
  readonly identity: Session['identity']
  readonly epoch: number
  readonly salt: string
  readonly tags: Map<string, Scope>
  readonly deliveries: Map<string, string>
  readonly checked: Set<string>
  readonly #live = new Map<string, string>()
  label?: string

  constructor(session: Session, saved?: LoginSnapshot) {
    this.identity = session.identity
    this.epoch = session.epoch
    this.salt = saved?.salt ?? randomUUID()
    this.tags = new Map(saved?.tags)
    this.deliveries = new Map(saved?.deliveries)
    this.checked = new Set(saved?.checked)
  }

  get account() {
    return accounts[this.identity].account
  }

  cancel(tag: string) {
    const scope = this.get(tag)
    return scope?.kind === 'cancel' ? scope : undefined
  }

  snapshot() {
    const { identity, epoch, salt, tags, deliveries, checked } = this
    return { identity, epoch, salt, tags: [...tags], deliveries: [...deliveries], checked: [...checked] }
  }

  issue(scope: Scope) {
    const key = JSON.stringify(scope)
    let tag = this.#live.get(key)
    if (!tag) {
      const value = this.label
        ? createHmac('sha256', this.label).update(this.salt).update(key).digest('hex').slice(0, 36)
        : randomUUID()
      tag = '"' + value + '"'
      this.#live.set(key, tag)
      this.tags.set(verifier(tag), scope)
    }
    return tag
  }

  get(tag: string | undefined) {
    return tag ? this.tags.get(verifier(tag)) : undefined
  }

  forget(test: (scope: Scope) => boolean) {
    for (const [digest, scope] of this.tags) {
      if (!test(scope)) continue
      this.tags.delete(digest)
      this.#live.delete(JSON.stringify(scope))
    }
  }
}
type LoginSnapshot = ReturnType<Login['snapshot']>

export class Logins {
  #sessions = new WeakMap<Session, Login>()

  get(session: Session) {
    let login = this.#sessions.get(session)
    if (!login || login.epoch !== session.epoch || login.identity !== session.identity) {
      login = new Login(session)
      this.#sessions.set(session, login)
    }
    return login
  }

  restore(saved: LoginSnapshot, session: Session) {
    this.#sessions = new WeakMap()
    if (saved.identity === session.identity && saved.epoch === session.epoch)
      this.#sessions.set(session, new Login(session, saved))
  }
}
