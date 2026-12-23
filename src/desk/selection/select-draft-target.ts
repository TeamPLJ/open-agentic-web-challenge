import { isCandidateNumber, isPostId, isSiteService, isVersion } from "../candidates/dedup-candidate.ts";
import { isHarmType, isRecord, isText, type HarmType } from "../eligibility/check-eligibility.ts";

/** One post and one reason to prepare a draft for. It is not consent to send one. */
export type DraftTarget = {
  caseId: string;
  site: string;
  type: HarmType;
  service: string;
  postId: string;
  version: number;
  qualified: true;
  person: string;
  facts: string;
  evidenceVersion: number;
  purpose: "REPORT";
};

export type SelectionResult = DraftTarget | { state: "HOLD" };

const HOLD = { state: "HOLD" } as const;

/**
 * Checks one candidate post against its evidence and the chosen reason. Pure: it
 * neither calls a tool nor stores or sends anything. Input it cannot read is HOLD.
 *
 * The caller's part:
 * - Check the current grant first (active, `REPORT`, this site). It is not an input.
 * - Hand over the `key`, `candidate` and `version` D08 gave and the D09 result of
 *   the same lookup in this case. `caseId` and `site` are compared with nothing.
 * - Choose `type` from `reasons`.
 * - `previewRef` is the one looked up now. It is only compared: a matching string
 *   does not prove the post can be seen now.
 * - Work out `withdrawn` from the source state.
 * - A `HOLD` carries no candidate number or cause: record it with its candidate
 *   for the report.
 * - When the evidence or the statement changes, check again from D09. Not every
 *   change moves `evidenceVersion` (the relation, the reasons the victim named),
 *   so on a `HOLD` discard any approval already given for the post.
 * - A result is derived data: discard it on withdrawal or at the end of the case.
 */
export function selectDraftTarget(input: unknown): SelectionResult {
  if (!isRecord(input)) return HOLD;
  const { key, candidate, version, previewRef, type, reasons } = input;
  const { qualified, basisVersion, basisFor, person, facts, evidenceVersion, withdrawn } = input;
  if (withdrawn !== undefined && withdrawn !== false) return HOLD;
  if (qualified !== true || !isCandidateNumber(candidate) || basisFor !== candidate) return HOLD;
  if (!isVersion(version) || basisVersion !== version || !isVersion(evidenceVersion)) return HOLD;
  // Array.from turns holes into undefined, which `every` would otherwise skip.
  if (!Array.isArray(reasons) || !Array.from(reasons).every(isHarmType)) return HOLD;
  if (!isHarmType(type) || !reasons.includes(type)) return HOLD;
  if (!isText(person) || !isText(facts) || !Array.isArray(key) || key.length !== 4) return HOLD;
  const [caseId, site, service, postId] = key;
  if (!isText(caseId) || !isSiteService(site, service) || !isPostId(postId)) return HOLD;
  if (previewRef !== `/preview/${service}/${postId}/${version}`) return HOLD;
  return {
    caseId,
    site,
    type,
    service,
    postId,
    version,
    qualified,
    person,
    facts,
    evidenceVersion,
    purpose: "REPORT",
  };
}
