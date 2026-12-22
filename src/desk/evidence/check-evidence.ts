import { isCandidateNumber, isVersion } from "../candidates/dedup-candidate.ts";
import { isRecord, type HarmType } from "../eligibility/check-eligibility.ts";

/** `version` is the post version the reasons apply to. */
export type EvidenceResult = { candidate: string; version: number; reasons: HarmType[] } | { state: "HOLD" };

const HOLD = { state: "HOLD" } as const;

/** The evidence codes that stand for a reason. Any other code is ignored. */
const REASONS = new Map<unknown, HarmType>([
  ["NO_CONSENT", "NCII"],
  ["FALSE_BIO", "IMPERSONATION"],
  ["CHANGE_DESCRIPTION", "SYNTHETIC"],
]);

/** How the account may relate to the victim. `AUTHORIZED` and unknown values hold. */
const OPEN_RELATIONS: readonly unknown[] = [undefined, "OTHER", "COMPROMISED"];

/**
 * The rules both kinds of input share: no conflict, a known `relation`, and only
 * the reasons the victim named. Returns null when nothing may be reported.
 */
function narrowReasons(input: Record<string, unknown>, found: readonly HarmType[]): HarmType[] | null {
  const { conflict, relation, types } = input;
  if (conflict !== undefined && conflict !== false) return null;
  if (!OPEN_RELATIONS.includes(relation)) return null;
  if (types !== undefined && !Array.isArray(types)) return null;
  const reasons = [...new Set(found)].filter((reason) => {
    // The victim's own account, taken over, is not someone impersonating them.
    if (relation === "COMPROMISED" && reason === "IMPERSONATION") return false;
    return types === undefined || types.includes(reason);
  });
  return reasons.length > 0 ? reasons : null;
}

/**
 * Says which report reasons the evidence on one candidate post supports. Pure: it
 * neither calls a tool nor stores anything. Input it cannot read is HOLD.
 *
 * The reasons alone prepare no draft. An input with a `claim` is HOLD for now.
 */
export function checkEvidence(input: unknown): EvidenceResult {
  if (!isRecord(input) || input.claim !== undefined) return HOLD;
  const { candidate, basisFor, facts, version, basisVersion } = input;
  if (!isCandidateNumber(candidate) || basisFor !== candidate) return HOLD;
  if (!isVersion(version) || basisVersion !== version) return HOLD;
  if (!Array.isArray(facts)) return HOLD;
  const found = facts.flatMap((fact) => REASONS.get(fact) ?? []);
  const reasons = narrowReasons(input, found);
  return reasons ? { candidate, version, reasons } : HOLD;
}
