import { createHash, randomUUID } from 'node:crypto'
import { positive, type Site } from '../common.ts'
import { refused, type Refused } from '../receipts.ts'
import { solve as lookup } from '../status/index.ts'
import { decide, readArgs, validReference, type Args, type Current, type Reply } from './index.ts'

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
type Entry = { fingerprint: string } & ({ reply: Reply } | { code: Refused })
type Registration = Current & { generation: number; target?: string }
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
  status(account: string, requestId: string) {
    const item = this.#history.get(key(account, requestId))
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
    const site = this.#site, { kind, ref, requestId } = args
    const now = this.#now()
    const id = key(account, requestId)
    const digest = fingerprint(args)
    const previous = this.#history.get(id)
    // Replay is independent of material expiry, replacement and later cancellation.
    if (previous) {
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
    if (kind !== 'CANCEL') {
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
      this.#states.set(number, { ...currentRegistration, generation, ...(row && { target: row.target }) })
    }
    this.#history.set(id, { fingerprint: digest, reply: { ...reply } })
    return { reply, stored }
  }
}
