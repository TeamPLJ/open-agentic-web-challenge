import { solve as status, type Lookup } from '../status/index.ts'
import { randomUUID } from 'node:crypto'
import { exact, positive, type Site } from '../common.ts'
import { report, requestNumber, type Report } from '../draft/index.ts'
import { accounts, type Session, type Library } from '../fixtures/catalog.ts'
import { solve as moderate, type Status } from '../moderation/index.ts'
import { required, services } from '../forms/index.ts'
import { refused, type WriteResult, type Receipt } from '../receipts.ts'
import { Registry, type CancelCheck, type Purpose } from '../registry/store.ts'
import { readArgs, readCancelPair, type Action } from '../registry/index.ts'
import { accept, checkReport, REPORT_PREFIX, sameReport } from './index.ts'
import { ReportNumbers, type Issued } from './report-numbers.ts'
import { currentAlarm, fingerprint, owns, receive, retry, type DeliveryAlarm, type DeliveryOptions } from './delivery.ts'

type Entry = { owner: string; site: Site; body: Report; reply: Receipt; current: Status; history: Status[] }
type Archived = Omit<Entry, 'body' | 'history'> & { fingerprint: string }
type ReferenceLogin = {
  account: string; epoch: number
  tags: Map<string, { purpose: Purpose; edition: number }>
}
type CancelTag = { ref: string; generation: number; requestId?: string }
type CancelLogin = {
  account: string; epoch: number; tags: Map<string, CancelTag>; checked: Set<string>
}
// Site-internal fault injection only. Cancellation never enters report retry jobs.
export type InboxOptions = DeliveryOptions & { beforeCancelStore?: CancelCheck }
export type IssuedResult = WriteResult | { code: 'RECEIVING'; site: Site; requestId: string; stored?: never }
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
  readonly #unlisten: () => void
  readonly #db: Library
  #registry: Registry | null
  readonly #referenceLogins = new WeakMap<Session, ReferenceLogin>()
  readonly #cancelLogins = new WeakMap<Session, CancelLogin>()
  readonly #cancelTimers = new Map<string, { timer: NodeJS.Timeout; due: number; run: () => void }>()
  readonly #numbers: ReportNumbers
  readonly #entries = new Map<string, Entry | Archived>()
  readonly #options: InboxOptions
  readonly #now: () => number
  readonly #running = new Set<string>()
  readonly #timers = new Map<string, NodeJS.Timeout>()
  constructor(db: Library, options: InboxOptions = {}) {
    this.#options = { ...options }
    this.#now = options.now ?? (() => Date.now())
    this.#db = db
    this.#registry = new Registry(db.site, this.#now)
    this.#unlisten = db.onExample((target, position) => this.#registry?.published(target, position))
    this.#numbers = new ReportNumbers(db)
  }
  // Called when the site space ends, never on logout or tab close.
  dispose() {
    this.#unlisten()
    this.#registry = null
    this.#entries.clear()
    this.#numbers.clear()
    for (const timer of this.#timers.values()) clearTimeout(timer)
    this.#timers.clear()
    for (const { timer } of this.#cancelTimers.values()) clearTimeout(timer)
    this.#cancelTimers.clear()
  }
  get size() {
    return this.#entries.size
  }
  // Internal read for the site only. Never expose stored bodies or owners on the wire.
  original(owner: string, requestId: string) {
    const entry = this.#entries.get(key(owner, requestId))
    return entry && 'body' in entry ? structuredClone(entry) : undefined
  }
  status(session: Session, requestId: string): Lookup {
    const { role, account } = accounts[session.identity]
    if (role !== 'VIEWER') return { code: 'NOT_FOUND' }
    if (this.#registry?.has(account, requestId)) {
      const result = this.#registry.status(account, requestId)
      if (result.code === 'CANCEL_NOT_PROCESSED_FINAL') this.#cancelLogin(session)?.checked.add(requestId)
      return result
    }
    return this.#reportStatus(account, requestId)
  }
  restoreStatus(session: Session, requestId: string): Lookup {
    const { role, account } = accounts[session.identity]
    return role === 'VIEWER' ? this.#reportStatus(account, requestId) : { code: 'NOT_FOUND' }
  }
  #reportStatus(account: string, requestId: string): Lookup {
    const site = this.#db.site
    const base = { site, account, requestId, available: true, kind: 'REPORT' }
    const entry = this.#entries.get(key(account, requestId))
    if (entry) return status({ ...base, owner: entry.owner, record: entry.current })
    const issued = this.#numbers.get(requestId)
    if (!issued || issued.account !== account) return { code: 'NOT_FOUND' }
    const { state } = issued
    if (state.phase === 'ACCEPTED') return { code: 'LOOKUP_FAILED' }
    const record = state.phase === 'ISSUED' ? { site, requestId, code: 'AWAITING_CLOSE', expiresAt: state.alarm.dueAt } :
      { site, requestId, code: state.phase === 'FINAL' ? 'NOT_ACCEPTED_FINAL' : 'RECEIVING' }
    return status({ ...base, owner: issued.account, record })
  }
  queue(session: Session) {
    if (accounts[session.identity]?.role !== 'OPERATOR') return null
    const rows = [...this.#entries.values()].filter(row => 'body' in row)
    return rows.map(({ current, body }) => ({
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
    if (!('body' in entry)) return invalid
    const next = moderate({
      authorized: true, record: entry.current, original: entry.body,
      service: services[entry.body.formId], postId: entry.body.postId,
      transition: x.transition, missing: x.missing,
    })
    if (next.code !== 'INVALID') {
      if (next.requestId.startsWith(REPORT_PREFIX) && next.code !== 'PENDING' && next.code !== 'NEED_INFO') {
        const { site, owner, reply } = entry
        this.#entries.set(key(owner, next.requestId), {
          site, owner, reply, current: { ...next }, fingerprint: fingerprint(entry.body),
        })
      } else {
        entry.history.push(entry.current)
        entry.current = structuredClone(next)
      }
    }
    return next
  }
  referenceContext(session: Session, purpose: Purpose) {
    const { role, account } = accounts[session.identity]
    if (role !== 'VIEWER') return null
    const context = this.#registry?.context(account, purpose)
    if (!context) return null
    let login = this.#referenceLogins.get(session)
    if (!login || login.epoch !== session.epoch || login.account !== account) {
      login = { account, epoch: session.epoch, tags: new Map() }
      this.#referenceLogins.set(session, login)
    }
    const { edition, view } = context
    for (const [tag, prior] of login.tags)
      if (prior.purpose === purpose && prior.edition === edition) return { tag, view }
    const tag = '"' + randomUUID() + '"'
    login.tags.set(tag, { purpose, edition })
    return { tag, view }
  }
  // An authenticated past edition can only replay a receipt or seal a rejection.
  referenceEdition(session: Session, purpose: Purpose, tag: string) {
    const login = this.#referenceLogins.get(session)
    const actor = accounts[session.identity]
    if (!this.#registry || !login || actor.role !== 'VIEWER' || login.epoch !== session.epoch ||
        login.account !== actor.account) return null
    const issued = login.tags.get(tag)
    return issued?.purpose === purpose ? issued.edition : null
  }
  replaceReference(account: string, purpose: Purpose, ref: string, version: number, reason: string, nextRef: string) {
    return this.#registry?.replace(account, purpose, ref, version, reason, nextRef) ?? false
  }
  #cancelLogin(session: Session) {
    const { role, account } = accounts[session.identity]
    if (role !== 'VIEWER' || !this.#registry) return null
    let login = this.#cancelLogins.get(session)
    if (!login || login.epoch !== session.epoch || login.account !== account) {
      login = { epoch: session.epoch, account, tags: new Map(), checked: new Set() }
      this.#cancelLogins.set(session, login)
    }
    return login
  }
  // Only a current QP context tag for this viewer and registration can claim
  // or acknowledge an event. A reservation tag has no read authority.
  notice(session: Session, tag: string, ref: string, proof?: { id: string; token: string; ack: boolean }) {
    const login = this.#cancelLogin(session)
    const scope = login?.tags.get(tag)
    if (!login || !scope || scope.requestId || scope.ref !== ref || !this.#registry) return null
    const visible = (p: import('../common.ts').Position) => this.#db.status(p)?.status
    if (proof) return this.#registry.resolveNotice(login.account, ref, scope.generation, session,
      proof.id, proof.token, visible, proof.ack)
    return this.#registry.claim(login.account, ref, scope.generation, session, visible)
  }

  withdrawNotices(session: Session, ref: string) {
    const login = this.#cancelLogin(session)
    return !!login && this.#registry?.withdrawNotices(login.account, ref) === true
  }

  myRegistrations(session: Session) {
    const login = this.#cancelLogin(session)
    return login && this.#registry?.registrations(login.account)
  }
  cancelContext(session: Session, requestId: string) {
    const login = this.#cancelLogin(session)
    if (!login) return null
    const context = this.#registry?.cancelContext(login.account, requestId, login.checked)
    if (!context) return null
    const { receipt, version } = context.view
    const ref = receipt.registration
    for (const [tag, old] of login.tags) {
      if (old.requestId || old.ref !== ref) continue
      if (old.generation === version) return { tag, ...context }
      login.tags.delete(tag)
    }
    const tag = '"' + randomUUID() + '"'
    login.tags.set(tag, { ref, generation: version })
    return { tag, ...context }
  }
  hasCancelTag(session: Session, tag: string, reserved: boolean) {
    const scope = this.#cancelLogin(session)?.tags.get(tag)
    return !!scope && (scope.requestId !== undefined) === reserved
  }
  reserveCancel(session: Session, input: unknown, tag: string, changed?: (account: string) => void) {
    const pair = readCancelPair(input)
    const login = this.#cancelLogin(session)
    const scope = login?.tags.get(tag)
    if (!pair || !login || !scope || scope.requestId || scope.ref !== pair.ref ||
        this.#entries.has(key(login.account, pair.requestId))) return null
    const { account } = login
    const result = this.#registry?.reserveCancel(account, pair, scope.generation)
    if (!result) return null
    const { generation, view } = result
    const { requestId, registration: ref } = view
    const reservation = '"' + randomUUID() + '"'
    login.tags.delete(tag)
    login.tags.set(reservation, { ref, requestId, generation })
    // Separate from report delivery. This wake-up can only seal an unused number.
    const id = key(account, requestId)
    const due = view.expiresAt
    const schedule = () => {
      const timer = setTimeout(run, Math.max(0, due - this.#now()))
      timer.unref?.()
      this.#cancelTimers.set(id, { timer, due, run })
    }
    const run = () => {
      if (this.#cancelTimers.get(id)?.run !== run) return
      this.#stopCancelTimer(account, requestId)
      if (this.#now() < due) return schedule()
      if (this.#registry?.expireCancel(account, requestId)) changed?.(account)
    }
    schedule()
    return { tag: reservation, view }
  }
  // Only a scheduled job can seal an unused reservation.
  runDueCancellations() {
    for (const { due, run } of [...this.#cancelTimers.values()]) if (this.#now() >= due) run()
  }
  #stopCancelTimer(account: string, requestId: string) {
    const id = key(account, requestId)
    clearTimeout(this.#cancelTimers.get(id)?.timer)
    this.#cancelTimers.delete(id)
  }
  releaseCancel(session: Session, input: unknown, tag: string) {
    const pair = readCancelPair(input)
    const login = this.#cancelLogin(session)
    const scope = login?.tags.get(tag)
    if (!pair || !login || !scope || scope.ref !== pair.ref || !scope.requestId || scope.requestId !== pair.requestId ||
        !this.#registry?.releaseCancel(login.account, pair, scope.generation)) return false
    login.tags.delete(tag)
    this.#stopCancelTimer(login.account, pair.requestId)
    return true
  }
  // The selected tool, login and (for HTTP) material edition come from the server.
  submitReference(session: Session, action: 'CANCEL', input: unknown, tag: string): ReturnType<Registry['receiveCancel']>
  submitReference(session: Session, action: Action, input: unknown, edition?: number): ReturnType<Registry['submit']>
  submitReference(session: Session, action: Action, input: unknown, edition?: number | string) {
    const actor = accounts[session.identity]
    const args = readArgs(input)
    if (typeof edition === 'string') {
      const scope = this.#cancelLogin(session)?.tags.get(edition)
      if (!this.#registry || !scope || !args || action !== 'CANCEL' || args.kind !== action ||
          scope.ref !== args.ref || scope.requestId !== args.requestId) return null
      const result = this.#registry.receiveCancel(actor.account, args, scope.generation, () => {
        const fault = this.#options.beforeCancelStore?.()
        return this.#cancelLogin(session)?.tags.get(edition) === scope ? fault : 'UNKNOWN'
      })
      if (result) {
        this.#stopCancelTimer(actor.account, args.requestId)
        if ('code' in result) this.#cancelLogin(session)?.checked.add(args.requestId)
      }
      return result
    }
    if (!this.#registry || actor?.role !== 'VIEWER') return refused()
    if (!args || args.kind !== action) {
      // Even an invalid HTTP body must not contradict an earlier receipt for this number.
      if (edition !== undefined && input && typeof input === 'object') {
        const id = Object.getOwnPropertyDescriptor(input, 'requestId')?.value
        if (requestNumber(id) && (this.#entries.has(key(actor.account, id)) || this.#registry.has(actor.account, id)))
          return refused('CONFLICT')
      }
      return refused()
    }
    if (this.#entries.has(key(actor.account, args.requestId))) return refused('CONFLICT')
    return this.#registry.submit(actor.account, args, edition)
  }
  reportContext(session: Session) {
    return this.#registry && this.#numbers.context(session)
  }
  issueReportNumber(session: Session, tag: string) {
    if (!this.#registry) return null
    const number = this.#numbers.issue(session, tag, this.#now())
    if (number) this.#schedule(this.#numbers.get(number.requestId)!)
    return number
  }
  // The ledger, not a timer or a status read, owns the schedule.
  deliveryAlarms(): DeliveryAlarm[] {
    const alarms = []
    for (const { state } of this.#numbers.values()) {
      const alarm = currentAlarm(state)
      if (alarm) alarms.push({ ...alarm })
    }
    return alarms
  }
  #schedule(issued: Issued) {
    const alarm = currentAlarm(issued.state)
    if (!alarm) return
    if (this.#options.schedule) {
      try {
        this.#options.schedule({ ...alarm })
      } catch {
        // The next scheduler scan can recover this same attempt from deliveryAlarms().
      }
      return
    }
    const timer = setTimeout(() => {
      this.#timers.delete(alarm.requestId)
      if (!owns(issued.state, alarm)) return
      if (this.#now() < alarm.dueAt) this.#schedule(issued)
      else this.runDelivery(alarm)
    }, Math.max(0, alarm.dueAt - this.#now()))
    timer.unref?.()
    this.#timers.set(alarm.requestId, timer)
  }
  #cancelTimer(requestId: string) {
    clearTimeout(this.#timers.get(requestId))
    this.#timers.delete(requestId)
  }
  // A failed precondition is not a definite rejection. Never fall back to a
  // legacy submission, even if the site lost the issuance record on restart.
  submitIssued(session: Session, input: unknown, tag: string): IssuedResult | null {
    const body = readReport(input)
    if (!body) return null
    const { requestId } = body
    const issued = this.#numbers.lookup(session, tag, requestId)
    if (!issued) return null
    const { account, state } = issued
    const previous = this.#entries.get(key(account, requestId))
    if (previous) {
      const matches = 'body' in previous ? sameReport(previous.body, body) : previous.fingerprint === fingerprint(body)
      return matches ? { reply: { ...previous.reply }, stored: 0 } : refused('CONFLICT')
    }
    const pending = { site: this.#db.site, requestId, code: 'RECEIVING' } as const
    if (state.phase === 'RECEIVING') return sameReport(state.body, body) ? pending : refused('CONFLICT')
    if (state.phase === 'FINAL' && state.rejection)
      return refused(state.rejection.fingerprint === fingerprint(body) ? state.rejection.code : 'CONFLICT')
    if (state.phase !== 'ISSUED' || state.expired) return null
    const now = this.#now()
    if (!Number.isSafeInteger(now) || now < 0) return null
    if (now >= state.alarm.dueAt) {
      this.runDelivery(state.alarm)
      return null
    }
    const { target } = state
    if (!this.#numbers.matches(target, body)) return null
    const check = checkReport(this.#input(account, body), target)
    this.#cancelTimer(requestId)
    if ('reply' in check) return check
    if ('code' in check) {
      state.expired = true
      if (!this.#canClose(issued, state.alarm)) {
        if (issued.state === state) this.#schedule(issued)
        return null
      }
      issued.state = { phase: 'FINAL', rejection: { fingerprint: fingerprint(body), code: check.code } }
      return check
    }
    // Persist all four fields and occupy the target before the first attempt.
    const work = receive(body, target, now)
    issued.state = work
    if (this.#options.deferFirst) {
      this.#schedule(issued)
      return pending
    }
    const alarm = work.alarm
    const result = this.runDelivery(alarm)
    if (issued.state === work && work.alarm === alarm) this.#schedule(issued)
    return result ?? pending
  }
  // Site-internal alarm entry point. Old jobs carry no write authority.
  runDelivery(alarm: DeliveryAlarm): WriteResult | null {
    const { requestId } = alarm
    const issued = this.#numbers.get(requestId)
    const now = this.#now()
    if (!issued || !owns(issued.state, alarm) || !Number.isSafeInteger(now) || now < alarm.dueAt ||
        this.#running.has(requestId)) return null
    this.#cancelTimer(requestId)
    this.#running.add(requestId)
    try {
      return this.#run(issued, alarm)
    } catch {
      // A store exception cannot prove either absence or a transient pre-write failure.
      if (issued.state.phase === 'RECEIVING' && owns(issued.state, alarm)) issued.state.alarm = null
      return null
    } finally {
      this.#running.delete(requestId)
    }
  }
  #canClose(issued: Issued, alarm: DeliveryAlarm) {
    try {
      if (this.#options.canClose && !this.#options.canClose({ ...alarm })) return false
    } catch {
      return false
    }
    return this.#numbers.get(alarm.requestId) === issued && owns(issued.state, alarm) &&
      !this.#entries.has(key(issued.account, alarm.requestId))
  }
  #run(issued: Issued, alarm: DeliveryAlarm): WriteResult | null {
    const { state, account } = issued
    const { requestId } = alarm
    const id = key(account, requestId)
    const previous = this.#entries.get(id)
    if (previous) {
      issued.state = { phase: 'ACCEPTED' }
      return { reply: { ...previous.reply }, stored: 0 }
    }
    if (state.phase === 'ISSUED') {
      state.expired = true
      if (this.#canClose(issued, alarm)) issued.state = { phase: 'FINAL' }
      return null
    }
    if (state.phase !== 'RECEIVING') return null
    const { body } = state
    const fault = this.#options.beforeStore?.({ ...alarm })
    if (!owns(issued.state, alarm) || this.#numbers.get(requestId) !== issued) return null
    if (fault === 'UNKNOWN') {
      state.alarm = null
      return null
    }
    const current = this.#numbers.matches(state.target, body)
    if (fault === 'TRANSIENT' && current) {
      const next = retry(alarm, this.#now())
      if (next) {
        state.alarm = next
        this.#schedule(issued)
        return null
      }
    }
    // A definite failure and the last save are serialized in this same turn.
    const result = fault || !current ? refused() : this.#commit(account, body, { issued, alarm })
    if ('reply' in result) {
      issued.state = { phase: 'ACCEPTED' }
      return result
    }
    if (!this.#canClose(issued, alarm)) {
      state.alarm = null
      return null
    }
    issued.state = { phase: 'FINAL', rejection: { fingerprint: fingerprint(body), code: result.code } }
    return result
  }
  submit(session: Session, input: unknown): WriteResult {
    const body = readReport(input)
    const actor = accounts[session.identity]
    if (actor?.role !== 'VIEWER' || !body || body.requestId.startsWith(REPORT_PREFIX)) return refused()
    return this.#commit(actor.account, body)
  }
  #input(account: string, body: Report) {
    const site = this.#db.site
    const previous = this.#entries.get(key(account, body.requestId)) ?? null
    const pendingTargets = []
    if (!previous) {
      for (const row of this.#entries.values()) {
        if (row.owner === account && 'body' in row && (row.current.code === 'PENDING' || row.current.code === 'NEED_INFO'))
          pendingTargets.push({ site, account, service: services[row.body.formId], postId: row.body.postId })
      }
      for (const { state, account: owner } of this.#numbers.values()) {
        if (owner === account && state.phase === 'RECEIVING' && state.body.requestId !== body.requestId)
          pendingTargets.push({ site, account, service: state.target.service, postId: state.target.postId })
      }
    }
    return { verified: true, account, site, body, previous, pendingTargets, rows: previous ? [] : this.#db.rows() }
  }
  #commit(account: string, body: Report, work?: { issued: Issued; alarm: DeliveryAlarm }): WriteResult {
    const site = this.#db.site
    if (!this.#registry) return refused()
    if (this.#registry.has(account, body.requestId)) return refused('CONFLICT')
    const target = work?.issued.state.phase === 'RECEIVING' ? work.issued.state.target : undefined
    const result = accept(this.#input(account, body), () => 'R' + randomUUID(), target)
    if (result.stored === 1) {
      // Re-read ownership at the write boundary. Disposal invalidates even a running alarm.
      if (!this.#registry || (work && (this.#numbers.get(body.requestId) !== work.issued ||
          !owns(work.issued.state, work.alarm)))) return refused()
      const reply = { ...result.reply }
      this.#entries.set(key(account, body.requestId), {
        site, owner: account, body: { ...body }, reply, current: { ...reply }, history: [],
      })
    }
    return result
  }
}
