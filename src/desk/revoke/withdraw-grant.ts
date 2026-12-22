import { isExactText, isRecord } from "../eligibility/check-eligibility.ts";

export type WithdrawalResult =
  | { active: false; cleared: ["answers", "approval", "ref"]; cancelSent: false }
  | { state: "UNCHANGED" };

/**
 * Judges whether a withdrawal ends the current grant. `grant` is the one being
 * withdrawn, `current` the one in force now; both are compared as given, neither
 * trimmed nor case-folded. Pure: it only judges, and the caller does the
 * discarding. A report already sent is not cancelled.
 *
 * The caller's part:
 * - Read `current` from the tab's grant state just before the call.
 * - Keep a state per grant, and apply D05's `discardGrant` only to the grant that
 *   got a discard result. This function does not call it.
 * - `discardGrant` records the withdrawn number only in that state's `revoked`.
 *   Collect these across states and pass them as `revoked` to every later
 *   `issueGrant` call, or the number can be issued again.
 * - Drop that grant's answers, D11 `previous`, the results made from them, and
 *   unused approvals.
 * - For `ref`, drop the K01/K02 in-tab reference. If a core `case_id` is held, call
 *   `face_case_destroy`, and abort a pending `face_case_create`.
 * - Keep attempted request ids and their records outside what is discarded, and use
 *   them for status lookup only, under a new `STATUS` grant.
 * - On tab close, clean up synchronously in `pagehide`: call once per grant with
 *   `withdraw: true` and `grant` equal to `current`. `pagehide` is not guaranteed
 *   to run, so hold grants, answers and approvals in tab memory only, never in
 *   browser storage.
 * - A hidden page is not a withdrawal signal. On a bfcache restore, redraw an
 *   empty screen.
 * - No further sends rests on D12 and R09 checking `active` right before they
 *   write, not on the close event.
 * - UI text never promises complete deletion. Say only that unused approvals
 *   become void and sent reports are not cancelled, and do not promise that data
 *   already sent to model providers or platforms is deleted.
 * - On `UNCHANGED`, keep the existing values, fill in no defaults, and do not show
 *   the grant as withdrawn.
 */
export function withdrawGrant(input: unknown): WithdrawalResult {
  // A getter or a proxy may throw: an input that cannot be read ends nothing.
  try {
    if (isRecord(input)) {
      const { withdraw, grant, current } = input;
      if (withdraw === true && isExactText(grant) && grant === current) {
        return { active: false, cleared: ["answers", "approval", "ref"], cancelSent: false };
      }
    }
  } catch {}
  return { state: "UNCHANGED" };
}
