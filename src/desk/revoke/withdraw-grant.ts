import { isRecord } from "../eligibility/check-eligibility.ts";

export type WithdrawalResult =
  | { active: false; cleared: ["answers", "approval", "ref"]; cancelSent: false }
  | { state: "UNCHANGED" };

/**
 * Judges whether a withdrawal ends the current grant. `grant` is the one being
 * withdrawn, `current` the one in force now. Pure: it only judges, and the caller
 * does the discarding. A report already sent is not cancelled.
 *
 * The caller's part:
 * - Read `current` from the tab's grant state just before the call.
 * - Keep a state per grant, and apply D05's `discardGrant` only to the grant that
 *   got a discard result. This function does not call it.
 * - Drop that grant's answers, D11 `previous`, the results made from them, and
 *   unused approvals.
 * - For `ref`, drop the K01/K02 in-tab reference. If a core `case_id` is held, call
 *   `face_case_destroy`, and abort a pending `face_case_create`.
 * - Keep attempted request ids and their records outside what is discarded, and use
 *   them for status lookup only, under a new `STATUS` grant.
 * - On tab close, call once per grant with `grant` equal to `current`. `pagehide`
 *   is not guaranteed to run, so hold grants, answers and approvals in tab memory
 *   only, never in browser storage.
 * - On `UNCHANGED`, keep the existing values and do not show the grant as withdrawn.
 */
export function withdrawGrant(input: unknown): WithdrawalResult {
  if (!isRecord(input)) return { state: "UNCHANGED" };
  const { withdraw, grant, current } = input;
  if (withdraw !== true || grant !== current) return { state: "UNCHANGED" };
  return { active: false, cleared: ["answers", "approval", "ref"], cancelSent: false };
}
