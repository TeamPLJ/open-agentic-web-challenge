import { isRecord } from "../eligibility/check-eligibility.ts";

export type WithdrawalResult =
  | { active: false; cleared: ["answers", "approval", "ref"]; cancelSent: false }
  | { state: "UNCHANGED" };

/** Used as given: neither trimmed nor case-folded. */
function isGrantNumber(value: unknown): boolean {
  return typeof value === "string" && value !== "" && value === value.trim();
}

/**
 * Judges whether a withdrawal ends the current grant. `grant` is the one being
 * withdrawn, `current` the one in force now. Pure: it only judges, and the caller
 * does the discarding. A report already sent is not cancelled.
 */
export function withdrawGrant(input: unknown): WithdrawalResult {
  // A getter or a proxy may throw: an input that cannot be read ends nothing.
  try {
    if (isRecord(input)) {
      const { withdraw, grant, current } = input;
      if (withdraw === true && isGrantNumber(grant) && grant === current) {
        return { active: false, cleared: ["answers", "approval", "ref"], cancelSent: false };
      }
    }
  } catch {}
  return { state: "UNCHANGED" };
}
