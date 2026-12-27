import { createHash, randomUUID } from 'node:crypto'
import { NoticeEvents, type Visibility } from '../notice/events.ts'
import type { Session } from '../fixtures/catalog.ts'
import { positive, type Position, type Site } from '../common.ts'
import { refused, type Refused } from '../receipts.ts'
import { solve as lookup, type Lookup } from '../status/index.ts'
import { decide, readArgs, readCancelPair, validReference, type Args, type CancelPair, type Current, type Reply } from './index.ts'

export type Purpose = 'HASH' | 'PROTECT'
const lifetime = 10 * 60_000
// The stable target is private and survives a change of alias. Never infer a reason from a ref.
const catalog = [
  { site: 'SOCIAL', owner: 'U1', ref: 'H1', kind: 'HASH', reason: 'NCII', target: 'copy-a' },
  { site: 'SOCIAL', owner: 'U1', ref: 'H2', kind: 'HASH', reason: 'SYNTHETIC', target: 'copy-b' },
  { site: 'SOCIAL', owner: 'U1', ref: 'T1', kind: 'PROTECT', reason: 'SYNTHETIC', target: 'face-a' },
  { site: 'SOCIAL', owner: 'U1', ref: 'T2', kind: 'PROTECT', reason: 'IMPERSONATION', target: 'face-b' },
  { site: 'VIDEO', owner: 'U1', ref: 'T1', kind: 'PROTECT', reason: 'SYNTHETIC', target: 'face-a' },
] as const
type Material = {
  site: Site; owner: string; kind: Purpose; ref: string; reason: string; target: string
  version: number; expiresAt: number
}
type Reservation = {
  phase: 'RESERVED'; registration: string; generation: number; expiresAt: number; previousCancel?: string
}
type Receiving = { phase: 'RECEIVING' }
type Entry = Reservation | Receiving | { phase: 'RELEASED' } |
  { phase: 'FINAL'; registration: string; generation: number } |
  ({ fingerprint: string } & ({ reply: Reply } | { code: Refused }))
type Registration = Current & {
  events?: NoticeEvents; generation: number; target?: string; reason?: string; requestId: string; receiptId: string
  pending: boolean; cancelRequestId?: string
}
export type CancelCheck = () => 'UNKNOWN' | 'REJECT' | undefined
const reservationLifetime = 120_000
const key = (account: string, id: string) => JSON.stringify([account, id])
const fingerprint = ({ kind, ref, requestId }: Args) =>
  createHash('sha256').update(JSON.stringify([kind, ref, requestId])).digest('hex')

function validTime(now: number) {
  return Number.isSafeInteger(now) && now >= 0 && now + lifetime <= 8_640_000_000_000_000
}

// Private to one site's Inbox. Material editions and request numbers have separate lifetimes.
export class Registry {
  readonly #site: Site
  readonly #now: () => number
  readonly #materials: Material[]
  readonly #used = new Set<string>()
  readonly #editions = new Map<string, number>()
  readonly #history = new Map<string, Entry>()
  readonly #states = new Map<string, Registration>()
  constructor(site: Site, now = () => Date.now()) {
    this.#site = site
    this.#now = now
    this.#materials = catalog.filter(row => row.site === site).map(row => ({ ...row, version: 0, expiresAt: 0 }))
    for (const row of this.#materials) this.#used.add(row.ref)
  }

  snapshot(session: Session) {
    // Fictional source material lives in catalog. Never persist a second copy
    // of its matching data alongside a cancelled registration.
    const materials = this.#materials.map(({ ref, version, expiresAt }) => ({ ref, version, expiresAt }))
    const states = [...this.#states.values()].map(({ events, ...state }) =>
      ({ ...state, events: events?.snapshot(session) }))
    return { materials, used: [...this.#used], editions: [...this.#editions], history: [...this.#history], states }
  }

  restore(data: ReturnType<Registry['snapshot']>, session?: Session) {
    if (data.materials.length !== this.#materials.length) throw Error('Invalid material edition')
    data.materials.forEach(({ ref, version, expiresAt }, i) => {
      const material = this.#materials[i]
      if (!validReference(material.kind, ref) || !data.used.includes(ref) || !validTime(expiresAt) ||
          (version !== 0 && !positive(version))) throw Error('Invalid material')
      Object.assign(material, { ref, version, expiresAt })
    })
    this.#used.clear()
    for (const ref of data.used) this.#used.add(ref)
    this.#editions.clear()
    for (const [id, edition] of data.editions) this.#editions.set(id, edition)
    this.#history.clear()
    for (const [id, item] of data.history) this.#history.set(id, item)
    this.#states.clear()
    for (const { events, ...state } of data.states) {
      if (state.site !== this.#site || !positive(state.generation) || state.enabled !== !!events ||
          state.enabled !== !!state.target || state.enabled !== !!state.reason || (!state.enabled && state.pending) ||
          this.#states.has(state.registration)) throw Error('Invalid registration')
      this.#states.set(state.registration, { ...state, events: events && NoticeEvents.restore(events, session) })
    }
    for (const [id, item] of this.#history) {
      if (!('phase' in item) || item.phase !== 'RESERVED') continue
      const state = this.#states.get(item.registration)
      if (!state?.pending || !state.cancelRequestId || key(state.owner, state.cancelRequestId) !== id ||
          item.generation !== state.generation || !positive(item.expiresAt) || item.expiresAt < reservationLifetime)
        throw Error('Invalid cancellation reservation')
    }
  }

  reservations() {
    const active = []
    for (const { owner, cancelRequestId, registration, pending, generation } of this.#states.values()) {
      if (!pending || !cancelRequestId) continue
      const item = this.#history.get(key(owner, cancelRequestId))
      if (item && 'phase' in item && item.phase === 'RESERVED' && item.registration === registration &&
          item.generation === generation)
        active.push({ owner, requestId: cancelRequestId, generation, dueAt: item.expiresAt })
    }
    return active
  }

  #issue(rows: Material[], now: number) {
    const { owner, kind } = rows[0]
    const id = key(owner, kind)
    const edition = (this.#editions.get(id) ?? 0) + 1
    if (!validTime(now) || !positive(edition)) return false
    for (const row of rows) {
      row.version++
      row.expiresAt = now + lifetime
    }
    this.#editions.set(id, edition)
    return true
  }

  // Only explicit preparation renews expired material. Viewing a live row never extends it.
  context(account: string, purpose: Purpose) {
    const now = this.#now()
    const rows = this.#materials.filter(row => row.owner === account && row.kind === purpose)
    if (!rows.length || !validTime(now) || rows.some(row => now < row.expiresAt - lifetime)) return null
    const due = rows.filter(row => now >= row.expiresAt)
    if (due.length && !this.#issue(due, now)) return null
    return {
      edition: this.#editions.get(key(account, purpose))!,
      view: { site: this.#site, account, purpose, rows: rows.map(({ ref, reason, version, expiresAt }) =>
        ({ ref, reason, version, expiresAt: new Date(expiresAt).toISOString() })) },
    }
  }

  // Site-internal replacement only. Neither retired aliases nor a different reason can be substituted.
  replace(account: string, purpose: Purpose, ref: string, version: number, reason: string, nextRef: string) {
    const row = this.#materials.find(r => r.owner === account && r.kind === purpose && r.ref === ref)
    if (!row || !positive(version) || row.version !== version || row.reason !== reason || this.#used.has(nextRef) ||
        typeof nextRef !== 'string' || !validReference(purpose, nextRef)) return false
    const now = this.#now()
    if (now < row.expiresAt - lifetime || !this.#issue([row], now)) return false
    this.#used.add(nextRef)
    row.ref = nextRef
    return true
  }

  has(account: string, requestId: string) {
    return this.#history.has(key(account, requestId))
  }
  // RESERVED is the only state that proves no work was received. The same ledger
  // key excludes every other write, including after a release or a final refusal.
  expireCancel(account: string, requestId: string, now = this.#now()) {
    const item = this.#history.get(key(account, requestId))
    if (!item || !('phase' in item) || item.phase !== 'RESERVED') return false
    if (!validTime(now) || now < item.expiresAt) return false
    const state = this.#states.get(item.registration)
    if (!state || state.owner !== account || !state.pending || state.cancelRequestId !== requestId ||
        state.generation !== item.generation) return false
    this.#history.set(key(account, requestId), {
      phase: 'FINAL', generation: item.generation, registration: item.registration,
    })
    state.generation++
    return true
  }

  published(target: string, position: Position) {
    for (const state of this.#states.values())
      if (state.enabled && state.target === target) state.events?.add(position)
  }

  claim(account: string, ref: string, generation: number, session: Session, visible: Visibility) {
    const state = this.#states.get(ref)
    if (!state || state.owner !== account) return null
    return state.events?.claim(state, session, generation, this.#now(), visible) ?? null
  }

  resolveNotice(account: string, ref: string, generation: number, session: Session, id: string, token: string,
      visible: Visibility, ack: boolean) {
    const state = this.#states.get(ref)
    return !!state && state.owner === account &&
      state.events?.resolve(this.#site, state, session, generation, this.#now(), id, token, visible, ack)
  }

  withdrawNotices(account: string, ref: string) {
    const state = this.#states.get(ref)
    if (!state?.enabled || state.owner !== account || !state.events) return false
    state.events.discard()
    return true
  }

  registrations(account: string) {
    const rows = []
    for (const state of this.#states.values()) {
      if (state.owner !== account) continue
      const { registration, requestId, receiptId, enabled, reason, cancelRequestId } = state
      rows.push({ registration, requestId, receiptId, enabled, pending: state.pending,
        ...(enabled && reason && { reason }), ...(cancelRequestId && { cancelRequestId }) })
    }
    return { site: this.#site, account, rows }
  }

  cancelContext(account: string, requestId: string, checked: ReadonlySet<string>) {
    const receipt = this.status(account, requestId)
    if (!('enabled' in receipt) || receipt.code !== 'RESOLVED') return null
    const state = this.#states.get(receipt.registration)
    if (!state || state.owner !== account || state.requestId !== requestId || state.receiptId !== receipt.receiptId)
      return null
    // A normal QP lookup never clears the hold. Require a QC final read in
    // this login followed by this separate, live QP check for the exact pair.
    const qc = state.cancelRequestId
    let resumed = false
    if (state.pending && qc) {
      const item = this.#history.get(key(account, qc))
      if (receipt.enabled && checked.has(qc) && item && 'phase' in item && item.phase === 'FINAL' &&
          item.registration === state.registration && item.generation + 1 === state.generation) {
        state.pending = false
        state.generation++
        resumed = true
      }
    }
    return { resumed, view: { receipt, version: state.generation, pending: state.pending } }
  }

  reserveCancel(account: string, pair: CancelPair, version: number) {
    const args = readCancelPair(pair)
    const now = this.#now()
    if (!args || !validTime(now)) return null
    const { ref, requestId } = args
    const state = this.#states.get(ref)
    if (!state || state.owner !== account || !state.enabled || state.pending || state.generation !== version ||
        requestId === ref || requestId === state.receiptId || this.has(account, requestId)) return null
    const expiresAt = now + reservationLifetime
    const previousCancel = state.cancelRequestId
    state.pending = true
    state.cancelRequestId = requestId
    state.generation++
    this.#history.set(key(account, requestId), {
      phase: 'RESERVED', registration: ref, generation: state.generation, expiresAt, previousCancel,
    })
    return { generation: state.generation, view: { requestId, registration: ref, expiresAt } }
  }

  #reservation(account: string, { ref, requestId }: CancelPair, generation: number) {
    const item = this.#history.get(key(account, requestId))
    const state = this.#states.get(ref)
    const now = this.#now()
    if (!item || !('phase' in item) || item.phase !== 'RESERVED' || item.registration !== ref ||
        item.generation !== generation || !validTime(now) || now < item.expiresAt - reservationLifetime ||
        now >= item.expiresAt || !state || state.owner !== account || state.cancelRequestId !== requestId ||
        !state.enabled || !state.pending || state.generation !== generation) return null
    return { item, state }
  }

  releaseCancel(account: string, pair: CancelPair, generation: number) {
    const args = readCancelPair(pair)
    const reserved = args && this.#reservation(account, args, generation)
    if (!reserved) return false
    const { item, state } = reserved
    this.#history.set(key(account, args.requestId), { phase: 'RELEASED' })
    state.pending = false
    // A pre-send STOP must not conceal the preceding completed attempt.
    state.cancelRequestId = item.previousCancel
    state.generation++
    return true
  }

  receiveCancel(account: string, input: Args, generation: number, beforeStore?: CancelCheck) {
    const args = readArgs(input)
    if (!args || args.kind !== 'CANCEL') return null
    const previous = this.#history.get(key(account, args.requestId))
    if (previous && 'reply' in previous && previous.fingerprint === fingerprint(args))
      return { reply: { ...previous.reply }, stored: 0 as const }
    const reserved = this.#reservation(account, args, generation)
    if (!reserved) return null
    // There is no retry job. An exception after this point keeps the hold
    // indefinitely. Neither a late timer nor a release may erase reception.
    const { state } = reserved
    const item: Receiving = { phase: 'RECEIVING' }
    this.#history.set(key(account, args.requestId), item)
    const fault = beforeStore?.()
    if (fault === 'UNKNOWN' || !state.pending || !state.enabled || state.generation !== generation ||
        state.cancelRequestId !== args.requestId || this.#history.get(key(account, args.requestId)) !== item)
      return null
    const result = fault === 'REJECT' ? refused() : this.#commit(account, args, undefined, item)
    if ('code' in result) {
      this.#history.set(key(account, args.requestId), { phase: 'FINAL', registration: args.ref, generation })
      state.generation++
    }
    return result
  }

  status(account: string, requestId: string): Lookup {
    const item = this.#history.get(key(account, requestId))
    if (item && 'phase' in item && item.phase === 'RESERVED') {
      const { registration, generation, expiresAt } = item
      const currentRegistration = this.#states.get(registration)
      const site = this.#site
      return lookup({ site, account, requestId, available: true, owner: account, kind: 'CANCEL',
        record: { site, requestId, code: 'AWAITING_CLOSE', expiresAt },
        currentRegistration, generation, registration })
    }
    if (item && 'phase' in item && item.phase === 'FINAL') {
      const { registration } = item
      const currentRegistration = this.#states.get(registration)
      if (!currentRegistration || currentRegistration.generation <= item.generation) return { code: 'LOOKUP_FAILED' }
      const site = this.#site
      return lookup({ site, account, requestId, available: true, owner: account, kind: 'CANCEL',
        record: { site, requestId, registration, code: 'CANCEL_NOT_PROCESSED_FINAL' },
        currentRegistration, generation: currentRegistration.generation })
    }
    if (!item || !('reply' in item)) return { code: 'NOT_FOUND' } as const
    const record = item.reply
    const current = 'registration' in record ? { currentRegistration: this.#states.get(record.registration) } : {}
    return lookup({
      site: this.#site, account, requestId, available: true, owner: account, record, ...current,
    })
  }

  submit(account: string, input: Args, edition?: number) {
    const args = readArgs(input)
    if (!args) return refused()
    return this.#commit(account, args, edition)
  }

  #commit(account: string, args: Args, edition?: number, received?: Receiving) {
    const site = this.#site, { kind, ref, requestId } = args
    const id = key(account, requestId)
    const digest = fingerprint(args)
    const previous = this.#history.get(id)
    // Replay is independent of material expiry, replacement and later cancellation.
    if (previous && previous !== received) {
      if ('phase' in previous) return refused('CONFLICT')
      if (previous.fingerprint !== digest) return refused('CONFLICT')
      if ('code' in previous) return refused(previous.code)
      return { reply: { ...previous.reply }, stored: 0 as const }
    }
    const reject = (code: Refused = 'INVALID') => {
      // Seal a definitive HTTP refusal in the same turn as the absence check.
      if (edition !== undefined) this.#history.set(id, { fingerprint: digest, code })
      return refused(code)
    }
    const row = this.#materials.find(r => r.owner === account && r.ref === ref && r.kind === kind)
    const target = kind === 'CANCEL' ? this.#states.get(ref) : undefined
    if (target?.owner === account && target.pending && !received) return refused('IN_PROGRESS')
    if (kind !== 'CANCEL') {
      const now = this.#now()
      if (edition !== undefined && this.#editions.get(key(account, kind)) !== edition) return reject()
      if (!row) return reject('NOT_FOUND')
      // Legacy P15 tool calls can start the first demo edition without HTTP preparation.
      if (!row.version && edition === undefined && !this.#issue([row], now)) return reject()
      if (!positive(row.version) || !validTime(now) || now < row.expiresAt - lifetime || now >= row.expiresAt)
        return reject()
    }
    const registered = kind === 'CANCEL' ? target?.enabled :
      kind === 'PROTECT' && [...this.#states.values()].some(v => v.owner === account && v.enabled && v.target === row?.target)
    const result = decide({
      site, account, args, verified: true, previous: null, registered, type: row?.reason, trackRegistration: true,
      owner: target?.owner ?? row?.owner, recordSite: target?.site ?? row?.site,
      recordRef: target?.registration ?? row?.ref, registration: target?.registration,
    }, () => 'R' + randomUUID(), () => 'Z' + randomUUID().replaceAll('-', '').toUpperCase())
    if (!('reply' in result)) return reject(result.code)
    const { stored, reply, currentRegistration } = result
    if (stored !== 1 || (kind !== 'HASH' && !currentRegistration)) return reject()
    if (currentRegistration) {
      const number = currentRegistration.registration
      if (kind === 'PROTECT' && this.#states.has(number)) return reject('CONFLICT')
      const generation = (target?.generation ?? 0) + 1
      const original = target
        ? { requestId: target.requestId, receiptId: target.receiptId, cancelRequestId: requestId }
        : { requestId, receiptId: reply.receiptId, target: row!.target, reason: row!.reason, events: new NoticeEvents() }
      this.#states.set(number, { ...currentRegistration, generation, pending: false, ...original })
    }
    this.#history.set(id, { fingerprint: digest, reply: { ...reply } })
    return { reply, stored }
  }
}
