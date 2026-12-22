import { randomUUID } from 'node:crypto'
import { positive, type Site } from '../common.ts'
import { report, type Report } from '../draft/index.ts'
import { accounts, type Session, type Library } from '../fixtures/catalog.ts'
import { services } from '../forms/index.ts'
import { refused, type WriteResult, type Receipt } from '../receipts.ts'
import { accept } from './index.ts'

type Update = {
  site: Site
  requestId: string
  code: 'PENDING' | 'NEED_INFO' | 'RESOLVED' | 'DECLINED' | 'NO_ACTION'
  revision: number
}
type Entry = { owner: string; site: Site; body: Report; reply: Receipt; current: Update }
const key = (account: string, requestId: string) => JSON.stringify([account, requestId])

// One instance per local site. Request IDs are scoped to the authenticated account.
export class Inbox {
  readonly #db: Library
  readonly #entries = new Map<string, Entry>()
  constructor(db: Library) {
    this.#db = db
  }
  get size() {
    return this.#entries.size
  }
  // Internal read for the site only. Never expose stored bodies or owners on the wire.
  original(owner: string, requestId: string) {
    return structuredClone(this.#entries.get(key(owner, requestId)))
  }
  // P09 supplies a verified server-side result. No client route can unlock a target.
  applyStatus(owner: string, next: Update) {
    const entry = this.#entries.get(key(owner, next.requestId))
    if (!entry || next.site !== entry.site || !positive(next.revision) ||
        next.revision !== entry.current.revision + 1) return false
    const current = entry.current.code
    if (current === 'NEED_INFO' ? next.code !== 'PENDING' :
        current !== 'PENDING' || !['NEED_INFO', 'RESOLVED', 'DECLINED', 'NO_ACTION'].includes(next.code))
      return false
    const { site, requestId, code, revision } = next
    entry.current = { site, requestId, code, revision }
    return true
  }
  submit(session: Session, body: unknown): WriteResult {
    const actor = accounts[session.identity]
    if (actor?.role !== 'VIEWER' || !report(body)) return refused()
    const { account } = actor
    const site = this.#db.site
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
      this.#entries.set(id, { site, owner: account, body: { ...body }, reply, current: { ...reply } })
    }
    return result
  }
}
