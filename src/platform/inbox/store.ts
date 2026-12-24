import { solve as status, type Lookup } from '../status/index.ts'
import { randomUUID } from 'node:crypto'
import { exact, positive, type Site, type Versioned } from '../common.ts'
import { report, type Report } from '../draft/index.ts'
import { accounts, type Session, type Library } from '../fixtures/catalog.ts'
import { solve as moderate, type Status } from '../moderation/index.ts'
import { required, services } from '../forms/index.ts'
import { refused, type WriteResult, type Receipt } from '../receipts.ts'
import { Registry } from '../registry/store.ts'
import { readArgs, type Action } from '../registry/index.ts'
import { accept, REPORT_PREFIX, sameReport } from './index.ts'
import { ReportNumbers } from './report-numbers.ts'

type Entry = { owner: string; site: Site; body: Report; reply: Receipt; current: Status; history: Status[] }
const key = (account: string, requestId: string) => JSON.stringify([account, requestId])

// Capture only JSON data fields before checking the reserved namespace or committing.
function readReport(input: unknown): Report | null {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Reflect.ownKeys(input).length !== 4) return null
  const { postId, formId, category, requestId } = Object.getOwnPropertyDescriptors(input)
  const body = { postId: postId?.value, formId: formId?.value, category: category?.value, requestId: requestId?.value }
  return report(body) ? body : null
}

// One instance per local site. Request IDs are scoped to the authenticated account.
export class Inbox {
  readonly #db: Library
  readonly #registry: Registry
  readonly #numbers: ReportNumbers
  readonly #entries = new Map<string, Entry>()
  constructor(db: Library) {
    this.#db = db
    this.#registry = new Registry(db.site)
    this.#numbers = new ReportNumbers(db)
  }
  get size() {
    return this.#entries.size
  }
  // Internal read for the site only. Never expose stored bodies or owners on the wire.
  original(owner: string, requestId: string) {
    return structuredClone(this.#entries.get(key(owner, requestId)))
  }
  status(session: Session, requestId: string): Lookup {
    const { role, account } = accounts[session.identity]
    if (role !== 'VIEWER') return { code: 'NOT_FOUND' }
    if (this.#registry.has(account, requestId)) return this.#registry.status(account, requestId)
    const entry = this.#entries.get(key(account, requestId))
    return status({
      site: this.#db.site, account, requestId, available: true,
      owner: entry?.owner, record: entry?.current,
    })
  }
  queue(session: Session) {
    if (accounts[session.identity]?.role !== 'OPERATOR') return null
    return Array.from(this.#entries.values(), ({ current, body }) => ({
      receiptId: current.receiptId, revision: current.revision, code: current.code,
      service: services[body.formId], postId: body.postId, formId: body.formId, category: body.category,
      fields: required(body.formId, body.category),
      missing: current.code === 'NEED_INFO' ? [...current.missing] : [],
    }))
  }
  change(session: Session, x: unknown) {
    const invalid = { code: 'INVALID' } as const
    if (accounts[session.identity]?.role !== 'OPERATOR' ||
        !exact(x, ['receiptId', 'transition', 'revision', 'missing']) || !positive(x.revision) ||
        !Array.isArray(x.missing) || (x.transition !== 'NEED_INFO' && x.missing.length)) return invalid
    // Request IDs can repeat across accounts. Resolve a unique receipt within this site.
    const matches = [...this.#entries.values()].filter(row => row.reply.receiptId === x.receiptId)
    if (matches.length !== 1 || matches[0].current.revision !== x.revision) return invalid
    const entry = matches[0]
    const next = moderate({
      authorized: true, record: entry.current, original: entry.body,
      service: services[entry.body.formId], postId: entry.body.postId,
      transition: x.transition, missing: x.missing,
    })
    if (next.code !== 'INVALID') {
      entry.history.push(entry.current)
      entry.current = structuredClone(next)
    }
    return next
  }
  // Site-internal tool dispatch only. The selected tool and login come from the server.
  submitReference(session: Session, action: Action, input: unknown) {
    const actor = accounts[session.identity]
    const args = readArgs(input)
    if (actor?.role !== 'VIEWER' || !args || args.kind !== action) return refused()
    if (this.#entries.has(key(actor.account, args.requestId))) return refused('CONFLICT')
    return this.#registry.submit(actor.account, args)
  }
  reportContext(session: Session) {
    return this.#numbers.context(session)
  }
  issueReportNumber(session: Session, tag: string) {
    return this.#numbers.issue(session, tag)
  }
  // A failed precondition is not a definite rejection. Never fall back to a
  // legacy submission, even if the site lost the issuance record on restart.
  submitIssued(session: Session, input: unknown, tag: string): WriteResult | null {
    const body = readReport(input)
    if (!body) return null
    const issued = this.#numbers.lookup(session, tag, body.requestId)
    if (!issued) return null
    const { login: { account }, target, rejected } = issued
    const previous = this.#entries.get(key(account, body.requestId))
    if (previous) return sameReport(previous.body, body)
      ? { reply: { ...previous.reply }, stored: 0 } : refused('CONFLICT')
    if (rejected) return refused(sameReport(rejected.body, body) ? rejected.code : 'CONFLICT')
    if (!this.#numbers.canReceive(issued, body)) return null

    // Synchronous P08 commit. A definite rejection must also prevent a delayed
    // duplicate from being accepted after the pending target is released.
    const result = this.#commit(account, body, target)
    if ('code' in result) issued.rejected = { body, code: result.code }
    return result
  }
  submit(session: Session, input: unknown): WriteResult {
    const body = readReport(input)
    const actor = accounts[session.identity]
    if (actor?.role !== 'VIEWER' || !body || body.requestId.startsWith(REPORT_PREFIX)) return refused()
    return this.#commit(actor.account, body)
  }
  #commit(account: string, body: Report, target?: Versioned): WriteResult {
    const site = this.#db.site
    if (this.#registry.has(account, body.requestId)) return refused('CONFLICT')
    const id = key(account, body.requestId)
    const previous = this.#entries.get(id) ?? null
    // No await or external callbacks between lookup and the single commit. The
    // initial receipt and pending state live in the same record.
    const pendingTargets = []
    if (!previous) {
      for (const row of this.#entries.values()) {
        if (row.owner === account && (row.current.code === 'PENDING' || row.current.code === 'NEED_INFO'))
          pendingTargets.push({ site, account, service: services[row.body.formId], postId: row.body.postId })
      }
    }
    const result = accept({
      verified: true, account, site, body, previous, pendingTargets, rows: previous ? [] : this.#db.rows(),
    }, () => 'R' + randomUUID(), target)
    if (result.stored === 1) {
      const reply = { ...result.reply }
      this.#entries.set(id, { site, owner: account, body: { ...body }, reply, current: { ...reply }, history: [] })
    }
    return result
  }
}
