import type { Grant } from './routing.ts'
import type { Session } from '../fixtures/catalog.ts'
import type { CaseState } from '../server/case-reports.ts'
import type { PageBook } from '../server/public-pages.ts'

// Subset of DurableObjectStorage shared with the node:sqlite test adapter.
export type Storage = {
  sql: { exec(query: string, ...values: (string | number)[]): Iterable<Record<string, unknown>> }
  transactionSync<T>(callback: () => T): T
  getAlarm(): Promise<number | null>
  setAlarm(at: number): Promise<void>
  deleteAlarm(): Promise<void>
  deleteAll(): Promise<void>
}
export type Job = { kind: string; key: string; generation: number; dueAt: number; attempt: number }
export type Snapshot = {
  version: 1
  owner: string
  generation: number
  session: Session
  login: { hash: string; stream: string; expires: number; pages?: PageBook['entries']; grants?: (Grant & {
    generation: number; epoch: number; reports?: CaseState
    renewal?: { viewHash: string; photoHash: string; after: number }
  })[] } | null
  library: unknown
  inbox: unknown
  usage: unknown
}

export class Store {
  readonly storage: Storage
  constructor(storage: Storage) {
    this.storage = storage
  }

  read() {
    const sql = this.storage.sql
    if (![...sql.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='space'")].length) return
    const [row] = sql.exec('SELECT data FROM space WHERE id=1')
    if (row?.data === null) return null // Cleanup was interrupted after revocation.
    if (typeof row?.data !== 'string') throw Error('Missing space')
    const data: Snapshot = JSON.parse(row.data)
    if (data.version !== 1) throw Error('Incompatible space')
    return data
  }

  async wakeBy(at: number) {
    const pending = await this.storage.getAlarm()
    if (pending === null || pending > at) await this.storage.setAlarm(at)
  }

  // Callers serialize the alarm read, reservation and SQL transaction together.
  // An earlier wake left by a failed write is harmless. Never do the reverse.
  async save(snapshot: Snapshot, jobs: Job[], check: () => void) {
    const earliest = jobs.reduce((next, job) => Math.min(next, job.dueAt), Infinity)
    if (!Number.isSafeInteger(earliest)) throw Error('Missing wakeup')
    await this.wakeBy(earliest)
    const data = JSON.stringify(snapshot)
    const { sql } = this.storage
    this.storage.transactionSync(() => {
      check()
      sql.exec('CREATE TABLE IF NOT EXISTS space(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT)')
      sql.exec('CREATE TABLE IF NOT EXISTS jobs(kind TEXT, key TEXT, generation INTEGER, dueAt INTEGER, attempt INTEGER, PRIMARY KEY(kind,key))')
      sql.exec('INSERT OR REPLACE INTO space VALUES (1,?)', data)
      sql.exec('DELETE FROM jobs')
      for (const { kind, key, generation, dueAt, attempt } of jobs)
        sql.exec('INSERT INTO jobs VALUES (?,?,?,?,?)', kind, key, generation, dueAt, attempt)
    })
  }

  async clear() {
    const { sql } = this.storage
    // Persist revocation separately. A retry can only finish deletion, even
    // after a restart or a subsequent extension of the demo deadline.
    this.storage.transactionSync(() => {
      sql.exec('UPDATE space SET data=NULL')
      sql.exec('DELETE FROM jobs')
    })
    await this.wakeBy(Date.now() + 5000)
    await this.storage.deleteAll()
    await this.storage.deleteAlarm()
  }
}
