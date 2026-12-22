import { randomUUID } from 'node:crypto'
import type { Site } from '../common.ts'
import { refused } from '../receipts.ts'
import { solve as lookup } from '../status/index.ts'
import { decide, type Args, type Current, type Reply } from './index.ts'

// Demo references are owned by @visitor. Never infer a harm type from a client's alias.
const catalog = [
  { site: 'SOCIAL', owner: 'U1', ref: 'H1', kind: 'HASH', type: 'NCII' },
  { site: 'SOCIAL', owner: 'U1', ref: 'H2', kind: 'HASH', type: 'SYNTHETIC' },
  { site: 'SOCIAL', owner: 'U1', ref: 'T1', kind: 'PROTECT', type: 'SYNTHETIC' },
  { site: 'SOCIAL', owner: 'U1', ref: 'T2', kind: 'PROTECT', type: 'IMPERSONATION' },
  { site: 'VIDEO', owner: 'U1', ref: 'T1', kind: 'PROTECT', type: 'SYNTHETIC' },
]
type Entry = { site: Site; owner: string; args: Args; reply: Reply }
type Registration = Current & { source: string; type: string }
const key = (account: string, id: string) => JSON.stringify([account, id])

// Private to one site's Inbox. The server supplies the account and snapshots the three fields.
export class Registry {
  readonly #site: Site
  readonly #history = new Map<string, Entry>()
  readonly #states = new Map<string, Registration>()
  constructor(site: Site) {
    this.#site = site
  }
  has(account: string, requestId: string) {
    return this.#history.has(key(account, requestId))
  }
  status(account: string, requestId: string) {
    const item = this.#history.get(key(account, requestId))
    const record = item?.reply
    const current = record && 'registration' in record
      ? { currentRegistration: this.#states.get(record.registration) } : {}
    return lookup({
      site: this.#site, account, requestId, available: true, owner: item?.owner, record, ...current,
    })
  }
  submit(account: string, args: Args) {
    const site = this.#site, { kind, ref, requestId } = args
    const id = key(account, requestId)
    const previous = this.#history.get(id) ?? null
    const known = catalog.find(row => row.site === site && row.ref === ref && row.kind === kind)
    const target = kind === 'CANCEL' ? this.#states.get(ref) : undefined
    const type = target?.type ?? known?.type
    const registered = kind === 'CANCEL' ? target?.enabled :
      kind === 'PROTECT' && [...this.#states.values()].some(v => v.owner === account && v.source === ref && v.enabled)
    const result = decide({
      site, account, args, verified: true, previous, registered, type, trackRegistration: true,
      owner: target?.owner ?? known?.owner, recordSite: target?.site ?? known?.site,
      recordRef: target?.registration ?? known?.ref, registration: target?.registration,
    }, () => 'R' + randomUUID(), () => 'Z' + randomUUID().replaceAll('-', '').toUpperCase())
    if (!('reply' in result)) return result
    const { stored, reply, currentRegistration } = result
    if (stored === 1) {
      if (!type || (kind !== 'HASH' && !currentRegistration)) return refused()
      // No awaits or external callbacks between validation and committing both records.
      if (currentRegistration) {
        const number = currentRegistration.registration
        if (kind === 'PROTECT' && this.#states.has(number)) return refused('CONFLICT')
        this.#states.set(number, { ...currentRegistration, type, source: target?.source ?? ref })
      }
      this.#history.set(id, { site, owner: account, args: { ...args }, reply: { ...reply } })
    }
    return { reply, stored }
  }
}
