// Restored-tab gate (R08 ticket 06). A tab opened from a saved file may only run report_status, through the status path.
// Call this only for tabs whose restored flag is true. Pure apart from the injected remote call: no storage writes, no console output.

import type { ReadDeps } from "./read-check.ts";
import { runStatusRead, type StatusInput, type StatusResult, type StatusTab } from "./read-status.ts";

// Any action other than report_status is refused before a check or spend, so a restored tab never reaches the general path.
export async function runRestoredTab(
  input: StatusInput,
  deps: ReadDeps,
  tab?: StatusTab,
): Promise<StatusResult> {
  if (input.action !== "report_status") return { state: "STOP", calls: 0 };
  return runStatusRead(input, deps, tab);
}
