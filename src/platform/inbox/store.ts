import { solve as status, type Lookup } from '../status/index.ts'
import { randomUUID } from 'node:crypto'
import { exact, positive, type Site } from '../common.ts'
import { report, type Report } from '../draft/index.ts'
import { accounts, type Session, type Library } from '../fixtures/catalog.ts'
import { solve as moderate, type Status } from '../moderation/index.ts'
import { required, services } from '../forms/index.ts'
import { refused, type WriteResult, type Receipt } from '../receipts.ts'
import { Registry } from '../registry/store.ts'
import { readArgs, type Action } from '../registry/index.ts'
import { accept } from './index.ts'

type Entry = { owner: string; site: Site; body: Report; reply: Receipt; current: Status; history: Status[] }
const key = (account: string, requestId: string) => JSON.stringify([account, requestId])

// One instance per local site. Request IDs are scoped to the authenticated account.
export class Inbox {
  readonly #db: Library
  readonly #registry: Registry
  readonly #entries = new Map<string, Entry>()
  constructor(db: Library) {
    this.#db = db
    this.#registry = new Registry(db.site)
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
  submit(session: Session, body: unknown): WriteResult {
    const actor = accounts[session.identity]
    if (actor?.role !== 'VIEWER' || !report(body)) return refused()
    const { account } = actor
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
    }, () => 'R' + randomUUID())
    if (result.stored === 1) {
      const reply = { ...result.reply }
      this.#entries.set(id, { site, owner: account, body: { ...body }, reply, current: { ...reply }, history: [] })
    }
    return result
  }
}
