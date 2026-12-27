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
import { Logins } from './login.ts'
import { ReportNumbers, type Issued } from './report-numbers.ts'
import { currentAlarm, fingerprint, owns, receive, retry, type DeliveryAlarm, type DeliveryOptions } from './delivery.ts'

type Entry = { owner: string; site: Site; body: Report; reply: Receipt; current: Status; history: Status[] }
type Archived = Omit<Entry, 'body' | 'history'> & { fingerprint: string }
export type Job = { kind: string; key: string; generation: number; dueAt: number; attempt: number }
function archive({ site, owner, reply, body }: Entry, current: Status): Archived {
  return { site, owner, reply, current: { ...current }, fingerprint: fingerprint(body) }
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
  #logins = new Logins()
  get logins() { return this.#logins }
  #latest = 0
  #persistent = false
  readonly #cancelTimers = new Map<string, { timer: NodeJS.Timeout; due: number; run: () => void }>()
  #numbers: ReportNumbers
  readonly #entries = new Map<string, Entry | Archived>()
  readonly #options: InboxOptions
  readonly #now: () => number
  readonly #running = new Set<string>()
  readonly #timers = new Map<string, NodeJS.Timeout>()
  constructor(db: Library, options: InboxOptions = {}) {
    this.#options = { ...options }
    const clock = options.now ?? (() => Date.now())
    this.#now = () => {
      const now = clock()
      if (!Number.isSafeInteger(now) || now < 0) return NaN
      this.#latest = Math.max(this.#latest, now)
      return now
    }
    this.#db = db
    this.#registry = new Registry(db.site, this.#authorizationTime)
    this.#unlisten = db.onExample((target, position) => this.#registry?.published(target, position))
    this.#numbers = new ReportNumbers(db, this.logins)
  }
  // A backward step must not reopen an expired authorization. Already
  // received work still runs against its own absolute deadline.
  readonly #authorizationTime = () => {
    const now = this.#now()
    return this.#persistent && now < this.#latest ? NaN : now
  }
  // Called when the site space ends, never on logout or tab close.
  dispose() {
    this.#unlisten()
    this.#registry = null
    this.#entries.clear()
    this.#numbers.clear()
    this.#clearTimers()
  }
  #clearTimers() {
    for (const timer of this.#timers.values()) clearTimeout(timer)
    this.#timers.clear()
    for (const { timer } of this.#cancelTimers.values()) clearTimeout(timer)
    this.#cancelTimers.clear()
  }
  snapshot(session: Session) {
    if (!this.#registry) throw Error('Closed inbox')
    this.#now()
    this.#persistent = true
    const entries = [...this.#entries.values()].map(entry => {
      if (!('body' in entry)) return entry
      const { site, owner, reply, current, body } = entry
      if (current.code !== 'PENDING' && current.code !== 'NEED_INFO') return archive(entry, current)
      return { site, owner, reply, current, body }
    })
    return structuredClone({
      version: 1, site: this.#db.site, latest: this.#latest, entries,
      numbers: this.#numbers.snapshot(), registry: this.#registry.snapshot(session),
      login: this.logins.get(session).snapshot(),
    })
  }

  restore(input: unknown, session: Session) {
    if (!this.#registry || !exact(input, ['version', 'site', 'latest', 'entries', 'numbers', 'registry', 'login']) ||
        input.version !== 1 || input.site !== this.#db.site || !Number.isSafeInteger(input.latest) ||
        Number(input.latest) < 0 || !Array.isArray(input.entries) || !Array.isArray(input.numbers))
      throw Error('Invalid inbox snapshot')
    // Only the space adapter supplies this versioned, internal snapshot. Bind
    // login proofs to the session it authenticated, never to a stored cookie.
    const data = structuredClone(input) as ReturnType<Inbox['snapshot']>
    const { login } = data
    const sameLogin = login.identity === session.identity && login.epoch === session.epoch
    const logins = new Logins()
    logins.restore(login, session)
    const numbers = new ReportNumbers(this.#db, logins)
    numbers.restore(data.numbers)
    const registry = new Registry(this.#db.site, this.#authorizationTime)
    registry.restore(data.registry, sameLogin ? session : undefined)
    const entries = new Map<string, Entry | Archived>()
    for (const entry of data.entries) {
      const id = key(entry.owner, entry.reply.requestId)
      if (entry.site !== this.#db.site || entries.has(id) || entry.current.requestId !== entry.reply.requestId ||
          entry.current.receiptId !== entry.reply.receiptId ||
          ('body' in entry && (!report(entry.body) || entry.body.requestId !== entry.reply.requestId)))
        throw Error('Invalid report entry')
      entries.set(id, 'body' in entry ? { ...entry, history: [] } : entry)
    }
    for (const [requestId, { account, state }] of data.numbers) {
      if ((state.phase === 'ACCEPTED') !== entries.has(key(account, requestId)))
        throw Error('Inconsistent report receipt')
    }
    this.#clearTimers()
    this.#persistent = true
    this.#latest = Math.max(this.#latest, data.latest)
    this.#registry = registry
    this.#entries.clear()
    for (const [id, entry] of entries) this.#entries.set(id, entry)
    this.#numbers = numbers
    this.#logins = logins
    if (!this.#options.schedule) {
      for (const issued of this.#numbers.values()) this.#schedule(issued)
      for (const { owner, requestId, dueAt } of registry.reservations()) this.#scheduleCancel(owner, requestId, dueAt)
    }
  }

  jobs(): Job[] {
    const jobs = this.deliveryAlarms().map(({ requestId, generation, dueAt, attempt }) =>
      ({ kind: 'report', key: requestId, generation, dueAt, attempt }))
    for (const { owner, requestId, generation, dueAt } of this.#registry?.reservations() ?? [])
      jobs.push({ kind: 'cancel', key: key(owner, requestId), generation, dueAt, attempt: 0 })
    return jobs.sort((a, b) => a.dueAt - b.dueAt)
  }

  runDue() {
    const now = this.#now()
    for (const alarm of this.deliveryAlarms()) if (alarm.dueAt <= now) this.runDelivery(alarm)
    this.runDueCancellations()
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
      if ((this.#options.schedule || next.requestId.startsWith(REPORT_PREFIX)) &&
          next.code !== 'PENDING' && next.code !== 'NEED_INFO') {
        this.#entries.set(key(entry.owner, next.requestId), archive(entry, next))
      } else {
        if (!this.#options.schedule) entry.history.push(entry.current)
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
    const { edition, view } = context
    const tag = this.logins.get(session).issue({ kind: 'reference', purpose, edition })
    return { tag, view }
  }
  // An authenticated past edition can only replay a receipt or seal a rejection.
  referenceEdition(session: Session, purpose: Purpose, tag: string) {
    if (!this.#registry || accounts[session.identity].role !== 'VIEWER') return null
    const issued = this.logins.get(session).get(tag)
    return issued?.kind === 'reference' && issued.purpose === purpose ? issued.edition : null
  }
  replaceReference(account: string, purpose: Purpose, ref: string, version: number, reason: string, nextRef: string) {
    return this.#registry?.replace(account, purpose, ref, version, reason, nextRef) ?? false
  }
  #cancelLogin(session: Session) {
    return accounts[session.identity].role === 'VIEWER' && this.#registry ? this.logins.get(session) : null
  }
  // Only a current QP context tag for this viewer and registration can claim
  // or acknowledge an event. A reservation tag has no read authority.
  notice(session: Session, tag: string, ref: string, proof?: { id: string; token: string; ack: boolean }) {
    const login = this.#cancelLogin(session)
    const scope = login?.cancel(tag)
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
    login.forget(old => old.kind === 'cancel' && !old.requestId && old.ref === ref && old.generation !== version)
    const tag = login.issue({ kind: 'cancel', ref, generation: version })
    return { tag, ...context }
  }
  hasCancelTag(session: Session, tag: string, reserved: boolean) {
    const scope = this.#cancelLogin(session)?.cancel(tag)
    return !!scope && (scope.requestId !== undefined) === reserved
  }
  reserveCancel(session: Session, input: unknown, tag: string, changed?: (account: string) => void) {
    const pair = readCancelPair(input)
    const login = this.#cancelLogin(session)
    const scope = login?.cancel(tag)
    if (!pair || !login || !scope || scope.requestId || scope.ref !== pair.ref ||
        this.#entries.has(key(login.account, pair.requestId))) return null
    const { account } = login
    const result = this.#registry?.reserveCancel(account, pair, scope.generation)
    if (!result) return null
    const { generation, view } = result
    const { requestId, registration: ref } = view
    login.forget(old => old.kind === 'cancel' && old.ref === ref && !old.requestId)
    const reservation = login.issue({ kind: 'cancel', ref, requestId, generation })
    if (!this.#options.schedule) this.#scheduleCancel(account, requestId, view.expiresAt, changed)
    return { tag: reservation, view }
  }
  #scheduleCancel(account: string, requestId: string, due: number, changed?: (account: string) => void) {
    const id = key(account, requestId)
    const schedule = () => {
      const timer = setTimeout(run, Math.max(0, due - this.#now()))
      timer.unref?.()
      this.#cancelTimers.set(id, { timer, due, run })
    }
    const run = () => {
      if (this.#cancelTimers.get(id)?.run !== run) return
      this.#stopCancelTimer(account, requestId)
      if (this.#now() < due) return schedule()
      if (this.#registry?.expireCancel(account, requestId, this.#now())) changed?.(account)
    }
    schedule()
  }
  // Only a scheduled job can seal an unused reservation.
  runDueCancellations() {
    if (this.#options.schedule) {
      const now = this.#now()
      for (const { owner, requestId, dueAt } of this.#registry?.reservations() ?? [])
        if (now >= dueAt) this.#registry?.expireCancel(owner, requestId, now)
      return
    }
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
    const scope = login?.cancel(tag)
    if (!pair || !login || !scope || scope.ref !== pair.ref || !scope.requestId || scope.requestId !== pair.requestId ||
        !this.#registry?.releaseCancel(login.account, pair, scope.generation)) return false
    login.forget(old => old === scope)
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
      const scope = this.#cancelLogin(session)?.cancel(edition)
      if (!this.#registry || !scope || !args || action !== 'CANCEL' || args.kind !== action ||
          scope.ref !== args.ref || scope.requestId !== args.requestId) return null
      const result = this.#registry.receiveCancel(actor.account, args, scope.generation, () => {
        const fault = this.#options.beforeCancelStore?.()
        return this.#cancelLogin(session)?.cancel(edition) === scope ? fault : 'UNKNOWN'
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
    const number = this.#numbers.issue(session, tag, this.#authorizationTime())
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
    if (this.#entries.has(key(account, requestId))) {
      const reply = this.replay(account, body)
      return reply ? { reply, stored: 0 } : refused('CONFLICT')
    }
    const pending = { site: this.#db.site, requestId, code: 'RECEIVING' } as const
    if (state.phase === 'RECEIVING') return sameReport(state.body, body) ? pending : refused('CONFLICT')
    if (state.phase === 'FINAL' && state.rejection)
      return refused(state.rejection.fingerprint === fingerprint(body) ? state.rejection.code : 'CONFLICT')
    if (state.phase !== 'ISSUED' || state.expired) return null
    const now = this.#authorizationTime()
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
      const observed = this.#now()
      const next = retry(alarm, Math.max(alarm.dueAt, Number.isSafeInteger(observed) ? observed : this.#latest))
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
  replay(account: string, body: Report) {
    const entry = this.#entries.get(key(account, body.requestId))
    if (!entry || !('body' in entry ? sameReport(entry.body, body) : entry.fingerprint === fingerprint(body)))
      return null
    return { ...entry.reply }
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
    const prior = this.#entries.get(key(account, body.requestId))
    if (prior && !('body' in prior)) {
      const reply = this.replay(account, body)
      return reply ? { reply, stored: 0 } : refused('CONFLICT')
    }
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
