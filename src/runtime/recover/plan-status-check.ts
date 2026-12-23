// Pre-lookup judgment: may the status of this original request be checked once, right now?
// Pure: it sends nothing, stores nothing and spends nothing. R08 spends the grant and statusReads just before sending.

import type { PlanInput, PlanResult } from "./types.ts";

function stop(): PlanResult {
  return { state: "STOP", calls: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => isText(item));
}

// The input crosses a module boundary at run time, so its types are not taken on trust.
function isWellFormed(input: PlanInput): boolean {
  if (!isRecord(input)) return false;
  const { newGrant, requests } = input;
  if (![input.caseId, input.site, input.requestId].every(isText)) return false;
  if (!Array.isArray(requests) || !requests.every((item) => isRecord(item))) return false;
  if (!isRecord(newGrant) || !isText(newGrant.grant)) return false;
  if (!isTextList(newGrant.sites) || !isTextList(newGrant.purposes) || !isTextList(newGrant.requestIds)) return false;
  if (!isTextList(input.spent)) return false;
  if (typeof input.retry !== "boolean") return false;
  if (input.sameTab !== undefined && typeof input.sameTab !== "boolean") return false;
  return Number.isInteger(input.retries) && input.retries >= 0;
}

// Conditions every lookup must meet, whatever its history.
function meetsCommonConditions(input: PlanInput): boolean {
  const { newGrant, site, requestId } = input;
  if (input.login !== true || input.fresh !== true) return false;
  if (!input.requests.some((item) => item.site === site && item.requestId === requestId)) return false;
  if (newGrant.active !== true || newGrant.caseId !== input.caseId) return false;
  if (!newGrant.purposes.includes("STATUS")) return false;
  if (newGrant.sites.length !== 1 || newGrant.sites[0] !== site) return false;
  if (newGrant.requestIds.length !== 1 || newGrant.requestIds[0] !== requestId) return false;
  return !input.spent.includes(newGrant.grant);
}

// The extra-read count after this lookup, or nothing when the history does not allow one.
// Only a temporary failure is retried, once per request and tab: a new grant does not reset the count.
function retriesAfter(input: PlanInput): number | undefined {
  switch (input.history) {
    case "UNKNOWN":
    case "PENDING":
      return input.retry ? undefined : input.retries;
    case "LOOKUP_FAILED":
      return input.retry && input.sameTab === true && input.retries === 0 ? 1 : undefined;
    default:
      return undefined;
  }
}

export function planStatusCheck(input: PlanInput): PlanResult {
  if (!isWellFormed(input) || !meetsCommonConditions(input)) return stop();
  // Auto-check is not open yet: a window on either side refuses the lookup.
  if (input.sessionScope !== undefined || input.newGrant.sessionScope !== undefined) return stop();
  const retries = retriesAfter(input);
  if (retries === undefined) return stop();
  return {
    site: input.site,
    action: "report_status",
    args: { requestId: input.requestId },
    statusReads: 1,
    retries,
  };
}
