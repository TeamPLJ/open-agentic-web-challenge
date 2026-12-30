import { requestNumber } from "../../platform/draft/index.ts";
// Pre-lookup judgment: may the status of this original request be checked once, right now?
// Pure: it sends nothing, stores nothing and spends nothing. R08 spends the grant and statusReads just before sending.

import { isRecord, isText } from "./guards.ts";
import { matchesCancelRead } from "../read/cancel-reply.ts";
import type { PlanInput, PlanResult, SessionScope } from "./types.ts";

function stop(): PlanResult {
  return { state: "STOP", calls: 0 };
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
  if (!isRecord(newGrant) || !isText(newGrant.grant) || newGrant.grant.trim() !== newGrant.grant ||
      !requestNumber(input.requestId)) return false;
  if (!isTextList(newGrant.sites) || !isTextList(newGrant.purposes) || !isTextList(newGrant.requestIds)) return false;
  if (!isTextList(input.spent)) return false;
  if (typeof input.retry !== "boolean") return false;
  if (input.sameTab !== undefined && typeof input.sameTab !== "boolean") return false;
  if (input.manualRecheck !== undefined && typeof input.manualRecheck !== "boolean") return false;
  if (input.rechecked !== undefined && typeof input.rechecked !== "boolean") return false;
  return Number.isInteger(input.retries) && input.retries >= 0;
}

// Conditions every lookup must meet, whatever its history.
function meetsCommonConditions(input: PlanInput): boolean {
  const { newGrant, site, requestId } = input;
  if (input.login !== true || input.fresh !== true) return false;
  const sent = input.requests.some((item) => item.site === site && item.requestId === requestId);
  if (input.cancel !== undefined) {
    const { cancel, attempt } = input;
    if (!matchesCancelRead(cancel, requestId) || hasWindow(input) || input.report || input.manualFollowup ||
        newGrant.purposes.length !== 1 || newGrant.session !== input.session || newGrant.account !== input.account)
      return false;
    const { scope } = cancel;
    if (scope.caseId !== input.caseId || scope.site !== site || scope.account !== input.account ||
        scope.session !== input.session) return false;
    if (cancel.readOnly) {
      if (sent || attempt !== undefined || !Array.isArray(input.readOnlyRequests) ||
          !input.readOnlyRequests.some(item => isRecord(item) && item.site === site && item.requestId === requestId))
        return false;
    } else if (!sent || !isRecord(attempt) || attempt.site !== site || attempt.requestId !== requestId ||
        attempt.caseId !== scope.caseId || attempt.account !== scope.account || attempt.purpose !== cancel.purpose ||
        (cancel.purpose === "CANCEL" && attempt.target !== scope.registration)) return false;
    if (input.manualRecheck && input.history !== "NOT_FOUND") return false;
  } else if (!sent || input.attempt?.purpose === "CANCEL") return false;
  if (newGrant.active !== true || newGrant.caseId !== input.caseId) return false;
  if (newGrant.purposes.length !== 1 || newGrant.purposes[0] !== "STATUS") return false;
  if (newGrant.sites.length !== 1 || newGrant.sites[0] !== site) return false;
  if (newGrant.requestIds.length !== 1 || newGrant.requestIds[0] !== requestId) return false;
  return !input.spent.includes(newGrant.grant);
}

// Every field of a window: the tab's copy and the grant's copy must agree on each.
// The record type refuses a list with a field of SessionScope missing or added.
const SCOPE_FIELDS = Object.keys({
  caseId: true,
  session: true,
  account: true,
  site: true,
  requestId: true,
  remaining: true,
  nextAt: true,
  expires: true,
  enabled: true,
  interval: true,
} satisfies Record<keyof SessionScope, true>) as Array<keyof SessionScope>;

function isWellFormedScope(scope: unknown): scope is SessionScope {
  if (!isRecord(scope)) return false;
  if (![scope.caseId, scope.session, scope.account, scope.site, scope.requestId].every(isText)) return false;
  if (![scope.remaining, scope.nextAt, scope.expires, scope.interval].every(Number.isInteger)) return false;
  return typeof scope.enabled === "boolean";
}

// A window on either side makes the lookup an auto-check one.
function hasWindow(input: PlanInput): boolean {
  return input.sessionScope !== undefined || input.newGrant.sessionScope !== undefined;
}

// Conditions a lookup under auto-check must also meet. It applies as soon as either side carries a window.
// `remaining` is only checked: R08 spends it, together with the grant, just before sending.
function meetsAutoCheckConditions(input: PlanInput): boolean {
  const scope = input.sessionScope;
  const granted = input.newGrant.sessionScope;
  if (!isWellFormedScope(scope) || !isWellFormedScope(granted)) return false;
  if (SCOPE_FIELDS.some((field) => scope[field] !== granted[field])) return false;
  if (scope.caseId !== input.caseId || scope.site !== input.site || scope.requestId !== input.requestId) return false;
  if (scope.session !== input.session || scope.account !== input.account) return false;
  if (input.sameTab !== true || !scope.enabled || scope.remaining < 1 || scope.interval <= 0) return false;
  const { now } = input;
  return typeof now === "number" && Number.isInteger(now) && scope.nextAt <= now && now < scope.expires;
}

// One more look at a request that was not found, only when the visitor chose Check again and consented anew.
// The attempt on record must be the one being looked up, and no auto-check window may carry over.
function meetsManualRecheckConditions(input: PlanInput): boolean {
  const { attempt, account } = input;
  if (input.manualRecheck !== true || input.retry || input.rechecked || input.cancel?.readOnly) return false;
  if (hasWindow(input)) return false;
  if (!isRecord(attempt) || !isText(account)) return false;
  if (attempt.caseId !== input.caseId || attempt.account !== account) return false;
  return attempt.site === input.site && attempt.requestId === input.requestId;
}

// The extra-read count after this lookup, or nothing when the history does not allow one.
// Only a temporary failure is retried, once per request and tab: a new grant does not reset the count.
function retriesAfter(input: PlanInput): number | undefined {
  switch (input.history) {
    case "RESOLVED":
      return input.cancel?.purpose === "PROTECT" && !input.retry ? input.retries : undefined;
    case "RECEIVING":
      return input.report === true && !input.retry ? input.retries : undefined;
    case "AWAITING_CLOSE":
      if (input.cancel?.purpose === "CANCEL") return input.retry ? undefined : input.retries;
      // REPORT follows the same one-shot conditions as NEED_INFO.
    case "NEED_INFO":
      return input.report === true && input.manualFollowup === true &&
        meetsManualRecheckConditions({ ...input, manualRecheck: true }) ? input.retries : undefined;
    case "UNKNOWN":
    case "PENDING":
      return input.retry ? undefined : input.retries;
    case "LOOKUP_FAILED":
      return input.retry && input.sameTab === true && input.retries === 0 ? 1 : undefined;
    case "NOT_FOUND":
      return meetsManualRecheckConditions(input) ? input.retries : undefined;
    default:
      return undefined;
  }
}

export function planStatusCheck(input: PlanInput): PlanResult {
  if (!isWellFormed(input) || !meetsCommonConditions(input)) return stop();
  if (hasWindow(input) && !meetsAutoCheckConditions(input)) return stop();
  const retries = retriesAfter(input);
  if (retries === undefined) return stop();
  return {
    site: input.site,
    ...(input.cancel && { cancel: { ...input.cancel, scope: { ...input.cancel.scope } },
      manualRecheck: input.manualRecheck === true }),
    action: "report_status",
    args: { requestId: input.requestId },
    statusReads: 1,
    retries,
  };
}
