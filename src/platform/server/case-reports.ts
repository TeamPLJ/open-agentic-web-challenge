import { exact, versioned, type Site, type Versioned } from '../common.ts'
import { accounts } from '../fixtures/catalog.ts'
import { report, requestNumber } from '../draft/index.ts'
import { REPORT_PREFIX } from '../inbox/index.ts'
import type { Space } from './space.ts'

// One grant per verified connection. Neither the catalog, the report tags
// nor the site's login cookies leave the site. No route is selected by a URL
// supplied by the model. All transitions below are synchronous after upload.
export function caseReports(site: Site, space: Space, now: () => number) {
  const { session, stream, generation } = space
  const { identity, epoch } = session
  const owner = accounts[identity]
  const inbox = space.route?.inbox
  const previews = new Map<string,string>()
  const pending = new Map<string,{target: Versioned; tag: string; expires: number; ready: boolean}>()
  function current() {
    return space.stream === stream && space.generation === generation && space.session === session &&
      session.identity === identity && session.epoch === epoch && owner.role === 'VIEWER'
  }
  function tag(target: Versioned) {
    if (!inbox) return
    inbox.logins.get(session).label = stream + '.' + epoch
    const context = inbox.reportContext(session)
    if (!context || context.site !== site || context.role !== 'VIEWER' || context.epoch !== epoch) return
    const item = context.posts.find(p => p.service === target.service &&
      p.postId === target.postId && p.version === target.version)
    return item && 'reportTag' in item && typeof item.reportTag === 'string' ? item.reportTag : undefined
  }
  function run(op: string, input: unknown) {
    if (!current() || !inbox) return
    for (const [key,row] of pending) if (now() >= row.expires) pending.delete(key)
    if (op === 'status' && exact(input,['requestId']) && requestNumber(input.requestId) &&
        input.requestId.startsWith(REPORT_PREFIX)) return inbox.status(session,input.requestId)
    if (op === 'preview' || op === 'number') {
      if (!exact(input,['service','postId','version']) || !versioned(input,site)) return
      const key = [input.service,input.postId,input.version].join('/')
      const proof = tag(input)
      if (!proof) return
      if (op === 'preview') {
        previews.set(key,proof)
        return { previewRef: '/preview/' + key }
      }
      if (previews.get(key) !== proof) return
      const ticket = inbox.issueReportNumber(session,proof)
      if (!ticket) return
      pending.set(ticket.requestId,{target:input,tag:proof,expires:ticket.expiresAt,ready:false})
      return ticket
    }
    if (op === 'ready' && exact(input,['requestId']) && requestNumber(input.requestId)) {
      const row = pending.get(input.requestId)
      if (!row || row.ready || tag(row.target) !== row.tag) return
      row.ready = true
      return true
    }
    if (op === 'send' && report(input)) {
      const row = pending.get(input.requestId)
      if (!row?.ready || row.target.postId !== input.postId || tag(row.target) !== row.tag) return
      pending.delete(input.requestId)
      const result = inbox.submitIssued(session,input,row.tag)
      if (result) return 'reply' in result ? result.reply : result
    }
  }
  return {current,run}
}
