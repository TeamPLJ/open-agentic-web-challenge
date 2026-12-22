import { isRecord } from "../eligibility/check-eligibility.ts";

export type WithdrawalResult =
  | { active: false; cleared: ["answers", "approval", "ref"]; cancelSent: false }
  | { state: "UNCHANGED" };

/**
 * Judges whether a withdrawal ends the current grant. `grant` is the one being
 * withdrawn, `current` the one in force now. Pure: it only judges, and the caller
 * does the discarding. A report already sent is not cancelled.
 */
export function withdrawGrant(input: unknown): WithdrawalResult {
  if (!isRecord(input)) return { state: "UNCHANGED" };
  const { withdraw, grant, current } = input;
  if (withdraw !== true || grant !== current) return { state: "UNCHANGED" };
  return { active: false, cleared: ["answers", "approval", "ref"], cancelSent: false };
}
