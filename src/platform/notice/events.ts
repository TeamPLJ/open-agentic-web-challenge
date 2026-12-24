import { randomUUID } from 'node:crypto'
import { key, type Position, type Site } from '../common.ts'
import type { Session } from '../fixtures/catalog.ts'

type Claim = { session: Session; epoch: number; generation: number; token: string; until: number }
type Event = { id: string; position?: Position; claim?: Claim }
export type Access = { registration: string; generation: number; pending: boolean; enabled: boolean }
export type Visibility = (position: Position) => 'PUBLIC' | 'PRIVATE' | 'DELETED' | undefined

// A per-registration event journal lives with its site registry. The same
// synthetic position cannot be republished during the life of this space.
export class NoticeEvents {
  readonly #entries = new Map<string, Event>()
  add({ service, postId }: Position) {
    const position = { service, postId }
    const location = key(position)
    if (!this.#entries.has(location)) this.#entries.set(location, { id: randomUUID(), position })
  }

  discard() {
    for (const item of this.#entries.values()) this.#forget(item)
  }
  #forget(item: Event) {
    delete item.position
    delete item.claim
  }

  claim(state: Access, session: Session, generation: number, now: number, visible: Visibility) {
    if (!state.enabled || state.pending || generation !== state.generation || !Number.isSafeInteger(now) ||
        now < 0 || !Number.isSafeInteger(now + 30000)) return null
    const events = []
    for (const item of this.#entries.values()) {
      const { position, claim } = item
      if (!position || (claim && now < claim.until)) continue
      const status = visible(position)
      if (status === 'DELETED') this.#forget(item)
      if (status !== 'PUBLIC') continue
      const token = randomUUID()
      item.claim = { token, session, epoch: session.epoch, generation, until: now + 30000 }
      events.push({ id: item.id, token, expiresAt: item.claim.until })
    }
    return { registration: state.registration, version: generation, events }
  }

  // A tab may disappear or spend a long time presenting an earlier item.
  // Check each position again before disclosing it, and before its ACK.
  resolve(site: Site, state: Access, session: Session, generation: number, now: number, id: string, token: string,
      visible: Visibility, ack: boolean) {
    if (!state.enabled || state.pending || generation !== state.generation || !Number.isSafeInteger(now)) return false
    for (const item of this.#entries.values()) {
      const { claim } = item
      if (item.id !== id || !claim || claim.generation !== generation || claim.token !== token ||
          session !== claim.session || session.epoch !== claim.epoch || now >= claim.until || now < claim.until - 30000) continue
      if (!item.position || visible(item.position) !== 'PUBLIC') return false
      if (!ack) return { noticeFor: state.registration, notice: { site, ...item.position } }
      this.#forget(item)
      return true
    }
    return false
  }
}
