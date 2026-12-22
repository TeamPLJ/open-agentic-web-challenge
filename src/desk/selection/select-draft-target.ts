import { isSiteService } from "../candidates/dedup-candidate.ts";
import { isRecord, isText, type HarmType } from "../eligibility/check-eligibility.ts";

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
 * neither calls a tool nor stores or sends anything.
 *
 * `previewRef` is only compared: it does not prove the post can be seen now.
 */
export function selectDraftTarget(input: unknown): SelectionResult {
  if (!isRecord(input)) return HOLD;
  const { key, candidate, version, previewRef, type, reasons } = input;
  const { qualified, basisVersion, basisFor, person, facts, evidenceVersion, withdrawn } = input;
  if (withdrawn !== undefined && withdrawn !== false) return HOLD;
  if (qualified !== true || basisFor !== candidate || basisVersion !== version) return HOLD;
  if (!Array.isArray(reasons) || !reasons.includes(type)) return HOLD;
  if (!isText(facts) || !Array.isArray(key)) return HOLD;
  const [caseId, site, service, postId] = key;
  if (!isSiteService(site, service)) return HOLD;
  if (previewRef !== `/preview/${service}/${postId}/${version}`) return HOLD;
  return {
    caseId,
    site,
    type: type as HarmType,
    service,
    postId,
    version: version as number,
    qualified,
    person: person as string,
    facts,
    evidenceVersion: evidenceVersion as number,
    purpose: "REPORT",
  };
}
