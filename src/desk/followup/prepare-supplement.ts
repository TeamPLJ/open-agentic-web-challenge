import { key, type PublicPost } from "../../platform/common.ts";
import { checkDeskDraft } from "../../platform/draft/desk.ts";
import { requestNumber, type Report } from "../../platform/draft/index.ts";
import { required, services, supports } from "../../platform/forms/index.ts";
import type { Entry } from "../card/entry.ts";
import { isExactText, isPlainRecord, type Eligible } from "../eligibility/check-eligibility.ts";
import { shareAnswers, type Answer, type QuestionTarget, type SharedTarget } from "../questions/share-answers.ts";
import type { DraftTarget } from "../selection/select-draft-target.ts";
import { decideFollowup } from "./decide-followup.ts";

type Preparation = {
  eligible: Eligible; target: DraftTarget; post: PublicPost; input: QuestionTarget; peers: QuestionTarget[];
  previous: SharedTarget; body: Report; entry: Entry; answers?: Record<string, Answer>;
};

/** The book supplies the original report and live D10 group. Only D13's current
 * entry may be passed here. The result carries neither answers nor authority. */
export function prepareSupplement({
  eligible, target, post, input, peers, previous, body, entry, answers = {},
}: Preparation): { questions: string[] } | undefined {
  const position = key(post);
  const { site, facts, evidenceVersion, version } = target;
  if (!entry || !requestNumber(entry.receiptId) || !Number.isSafeInteger(entry.revision) || entry.revision < 2 || entry.revision % 2 !== 0 ||
      input.target !== position || !supports(body.formId, body.category) || body.category !== target.type ||
      body.postId !== post.postId || services[body.formId] !== post.service ||
      previous.target !== position || previous.type !== target.type || previous.missing.length ||
      previous.evidence?.[0] !== facts || previous.evidence[1] !== evidenceVersion || previous.evidence[2] !== version) return;

  const step = decideFollowup({ site, target: position, requestId: body.requestId, entry });
  if (!("next" in step) || step.next !== "PREPARE_SUPPLEMENT" || !step.missing) return;
  const requested = step.missing;
  const fields = required(body.formId, body.category);
  if (!requested.every(field => fields.includes(field))) return;

  const before = { [position]: previous };
  const shared = shareAnswers({ targets: [input, ...peers], previous: before });
  const row = "targets" in shared && shared.targets.find(item => item.target === position);
  if (!row || !isPlainRecord(answers) || row.missing.some(field => !requested.includes(field))) return;
  // A changed confirmation is not a gap. Local answers may only fill open
  // questions, and never modify the original D11 record or its answer version.
  for (const [field, value] of Object.entries(row.answers)) {
    if (previous.answers[field] !== value) return;
  }
  const local: Record<string, Answer> = {};
  for (const [field, value] of Object.entries(answers)) {
    if (!row.missing.includes(field)) return;
    if (field === "consent" ? typeof value === "boolean" : isExactText(value)) local[field] = value;
  }
  // Keep the optional answers local to this post, even for a common field.
  const filled = Object.keys(local).length ? shareAnswers({
    targets: [{ ...input, answers: { ...row.answers, ...local } }], previous: before,
  }) : shared;
  const checked = checkDeskDraft(eligible, target, filled, false, [post]);
  if ("state" in checked) {
    const errors = checked.missing;
    if (checked.target !== position || !errors?.length || !errors.every(field => row.missing.includes(field))) return;
    // P07 may report invalid values before other unanswered fields.
    const questions = requested.filter(field => errors.includes(field) ||
      (row.missing.includes(field) && !Object.hasOwn(local, field)));
    return { questions };
  }
  if (checked.formId === body.formId && checked.postId === body.postId && checked.category === body.category)
    return { questions: [] };
}
