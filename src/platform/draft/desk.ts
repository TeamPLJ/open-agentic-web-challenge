import { targetChange } from "../../change-description.ts";
import type { Eligible } from '../../desk/eligibility/check-eligibility.ts'
import type { ShareResult } from '../../desk/questions/share-answers.ts'
import type { DraftTarget } from '../../desk/selection/select-draft-target.ts'
import { key, positive, validSite, versioned, type PublicPost } from '../common.ts'
import { selectForm } from '../forms/index.ts'
import { checkDraft, currentPost, issueDraft, rejected, type Draft, type DraftCheck } from './index.ts'

/** The caller keeps the current D11 result scoped to one case, person and purpose.
 * Pass the current public posts for that site, never cached rows from an earlier lookup.
 * The caller must discard the draft on an edit, blocked target or withdrawal.
 */
export function checkDeskDraft(
  eligible: Eligible, target: DraftTarget, shared: ShareResult, directOnly: boolean,
  posts: PublicPost[],
): DraftCheck {
  if (typeof directOnly !== 'boolean' || !validSite(target.site) || !versioned(target, target.site) ||
      target.caseId !== eligible.caseId || target.qualified !== true || target.purpose !== 'REPORT' ||
      !('targets' in shared)) return rejected()

  const post = currentPost(target, posts)
  if (!post) return rejected()
  const position = key(target)
  if (shared.blocked?.includes(position)) return rejected()
  const hits = shared.targets.filter(item => item.target === position)
  if (hits.length !== 1) return rejected()
  const row = hits[0]
  const evidence = row.evidence
  if (row.type !== target.type || !positive(row.answerVersion) || !evidence ||
      evidence[0] !== target.facts || evidence[1] !== target.evidenceVersion ||
      evidence[2] !== target.version) return rejected()

  const plan = selectForm(eligible, target)
  if ('state' in plan) return { state: 'GUIDANCE', write: false }
  return checkDraft({
    service: target.service, postId: target.postId, type: target.type, verified: target.qualified,
    directOnly, formId: plan.formId, fields: [...plan.common, ...plan.local], answers: row.answers,
  }, post, targetChange(target))
}

export function draftFromDesk(
  eligible: Eligible, target: DraftTarget, shared: ShareResult, directOnly: boolean,
  posts: PublicPost[], issue: () => string,
): Draft {
  return issueDraft(checkDeskDraft(eligible, target, shared, directOnly, posts), issue)
}
