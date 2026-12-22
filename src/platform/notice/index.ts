import { isPlainRecord } from '../../desk/eligibility/check-eligibility.ts'
import { serviceAt, validId, validSite, type Position, type Site } from '../common.ts'

export type Candidate = Position & { state: 'CANDIDATE'; clue: 'URL'; site: Site; write: false }
export type NoticeResult = Candidate | { state: 'STOP' }

// A notice is data. Do not execute accessors or use inherited consent.
export function field(record: object, name: string): unknown {
  const property = Object.getOwnPropertyDescriptor(record, name)
  return property && Object.hasOwn(property, 'value') ? property.value : undefined
}

export function solve(input: unknown): NoticeResult {
  const stop = { state: 'STOP' } as const
  try {
    if (!isPlainRecord(input) || field(input, 'purpose') !== 'NOTICE' ||
        field(input, 'consented') !== true || field(input, 'enabled') !== true ||
        field(input, 'cancelling') !== false) return stop
    const site = field(input, 'site')
    const registration = field(input, 'registration')
    if (!validSite(site) || typeof registration !== 'string' || !/^Z[A-Z0-9]{1,32}$/.test(registration) ||
        field(input, 'noticeFor') !== registration) return stop

    const notice = field(input, 'notice')
    if (!isPlainRecord(notice) || Reflect.ownKeys(notice).length !== 3 || field(notice, 'site') !== site)
      return stop
    const service = field(notice, 'service')
    const postId = field(notice, 'postId')
    if (!serviceAt(site, service) || !validId(postId)) return stop
    return { state: 'CANDIDATE', write: false, clue: 'URL', site, service, postId }
  } catch {
    return stop
  }
}
