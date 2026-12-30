import { requestNumber } from "../../platform/draft/index.ts";
// Status check (STATUS grant, R08 ticket 03): report_status spends statusReads only and records the grant in spent.
// Pure: no storage writes, no console output. The remote call is injected through deps.

import type { ReadDeps } from "./read-check.ts";
import { isCancelContext, isCancelReply, isLookupFailure, matchesCancelRead, matchesViewer,
  type CancelRead, type CancelViewer } from "./cancel-reply.ts";

export type StatusInput = {
  // The trusted port selects cancel-context for PROTECT. Only args are sent.
  cancel?: CancelRead;
  viewer?: () => CancelViewer | undefined;
  manualRecheck?: boolean;
  restored: boolean;
  action: string;
  args: Record<string, unknown>;
  remaining: number;
  statusReads: number;
  site: string;
  caseId: string;
  account?: string;
  session?: string;
  grantRecord: {
    caseId: string;
    sites: string[];
    grant: string;
    purposes: string[];
    active: boolean;
    requestIds: string[];
    account?: string;
    session?: string;
  } | null;
  spent: string[];
  manifest: boolean;
  discovery: boolean;
  execute: boolean;
  bound: boolean;
  active: boolean;
  ready: boolean;
  // For an R11 lookup: whether it is the extra read after a temporary failure, and the count its plan returned.
  // The plan carries `retries` only, so a count without the flag is refused rather than read as no retry.
  retry?: boolean;
  retries?: number;
};

// Status-read state held by the tab. Shared by concurrent calls so the check and the spend stay in one step.
// One per tab: `retries` counts the extra reads of each request and never goes down.
export type StatusTab = {
  statusReads: number; spent: string[]; retries: Record<string, number>; rechecked?: Record<string, true>;
};

export type StatusAllowed = {
  args: Record<string, unknown>;
  // The site's answer as it arrived, for R11's settleStatusReply.
  reply: unknown;
  calls: 1;
  remaining: number;
  statusReads: number;
  spent: string[];
};
export type StatusStopped = { state: "STOP"; calls: 0 };
export type StatusResult = StatusAllowed | StatusStopped;

export function createStatusTab(statusReads: number, spent: string[]): StatusTab {
  return { statusReads, spent: [...spent], retries: {} };
}

function requestKey(site: string, requestId: unknown): string {
  return JSON.stringify([site, requestId]);
}

// The extra reads this tab already made for one request. R11's planStatusCheck takes it as `retries`.
export function statusRetries(tab: StatusTab, site: string, requestId: string): number {
  return tab.retries[requestKey(site, requestId)] ?? 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Fail-closed shape check: a missing or wrong-typed required field is refused before any spend or call.
// Returns false for any input the status path cannot judge safely, so callers answer STOP instead of throwing.
export function hasStatusShape(input: StatusInput): boolean {
  const fields = input as unknown as Record<string, unknown>;
  if (!isRecord(fields)) return false;
  if (typeof fields.restored !== "boolean") return false;
  if (typeof fields.action !== "string" || typeof fields.site !== "string" || typeof fields.caseId !== "string") {
    return false;
  }
  if (!isRecord(fields.args)) return false;
  if (typeof fields.remaining !== "number" || typeof fields.statusReads !== "number") return false;
  if (!Array.isArray(fields.spent) || !fields.spent.every((grant) => typeof grant === "string")) return false;
  if (fields.retry !== undefined && typeof fields.retry !== "boolean") return false;
  const { retries } = fields;
  if (retries !== undefined && !(Number.isInteger(retries) && (retries as number) >= 0)) return false;
  if (retries !== undefined && fields.retry === undefined) return false;
  for (const flag of ["manifest", "discovery", "execute", "bound", "active", "ready"]) {
    if (typeof fields[flag] !== "boolean") return false;
  }
  const grant = fields.grantRecord;
  if (grant === null) return true;
  if (!isRecord(grant)) return false;
  return (
    typeof grant.caseId === "string" &&
    typeof grant.grant === "string" &&
    typeof grant.active === "boolean" &&
    Array.isArray(grant.sites) &&
    Array.isArray(grant.purposes) &&
    Array.isArray(grant.requestIds)
  );
}

function sameKeys(args: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(args);
  return keys.length === allowed.length && allowed.every((key) => keys.includes(key));
}

function viewer(input: StatusInput) {
  try { return input.viewer?.(); } catch { return undefined; }
}

// Pre-send check for report_status. Anything not explicitly allowed here is refused (fail closed).
// remaining is deliberately not checked: status reads spend statusReads only.
export function checkStatusBeforeSend(input: StatusInput, tab: StatusTab): boolean {
  const grant = input.grantRecord;
  if (grant === null || !grant.active) return false;
  if (input.active !== true || input.active !== grant.active) return false;
  if (!input.discovery || !input.manifest || !input.execute || !input.bound || !input.ready) return false;
  if (input.caseId !== grant.caseId) return false;
  if (grant.account !== undefined && input.account !== grant.account) return false;
  if (grant.session !== undefined && input.session !== grant.session) return false;
  if (!grant.grant || grant.grant.trim() !== grant.grant || input.spent.includes(grant.grant)) return false;
  if (grant.sites.length !== 1 || grant.sites[0] !== input.site) return false;

  if (input.action !== "report_status") return false;
  if (grant.purposes.length !== 1 || grant.purposes[0] !== "STATUS") return false;
  if (!sameKeys(input.args, ["requestId"])) return false;

  const requestId = input.args.requestId;
  if (!requestNumber(requestId) || !Array.isArray(grant.requestIds) || grant.requestIds.length !== 1 || grant.requestIds[0] !== requestId) {
    return false;
  }

  if (input.cancel !== undefined) {
    const { cancel } = input;
    if (!matchesCancelRead(cancel, requestId) || input.restored ||
        grant.account !== input.account || grant.session !== input.session ||
        ("sessionScope" in input && input.sessionScope !== undefined) ||
        ("sessionScope" in grant && grant.sessionScope !== undefined)) return false;
    const { scope } = cancel;
    if (scope.account !== input.account || scope.session !== input.session || scope.caseId !== input.caseId ||
        scope.site !== input.site || !matchesViewer(scope, viewer(input))) return false;
    if (input.manualRecheck !== undefined && typeof input.manualRecheck !== "boolean") return false;
    if (input.manualRecheck && (cancel.readOnly || input.retry || tab.rechecked?.[requestKey(input.site, requestId)]))
      return false;
  }

  if (tab.spent.includes(grant.grant)) return false;
  // One extra read per request and tab, whatever new grant the second one carries.
  if (input.retry === true && statusRetries(tab, input.site, requestId) >= 1) return false;
  // The displayed count may already have been spent by a different grant.
  return Number.isSafeInteger(input.statusReads) && input.statusReads >= 1 &&
    Number.isSafeInteger(tab.statusReads) && tab.statusReads >= 1;
}

// Runs one status read: check, spend one statusReads and record the grant, then call the remote tool once.
// The check and the spend happen synchronously before the await, so a second call on the same tab cannot interleave.
// The tab is required: a per-call fallback would let concurrent calls each spend. Missing tab fails closed.
// A throw from the remote call keeps the spend and reaches the caller, who then settles with no reply.
export async function runStatusRead(input: StatusInput, deps: ReadDeps, tab: StatusTab): Promise<StatusResult> {
  if (!hasStatusShape(input)) return { state: "STOP", calls: 0 };
  if (tab === undefined) return { state: "STOP", calls: 0 };
  const current = tab;
  if (!checkStatusBeforeSend(input, current)) return { state: "STOP", calls: 0 };

  current.statusReads -= 1;
  current.spent.push(input.grantRecord!.grant);
  const requestId = input.args.requestId as string;
  const cancel = input.cancel && { ...input.cancel, scope: { ...input.cancel.scope } };
  if (cancel && input.manualRecheck) (current.rechecked ??= {})[requestKey(input.site, requestId)] = true;
  // The highest of what the tab has, what the plan says and this very read: the count only goes up.
  const retries = Math.max(statusRetries(current, input.site, requestId), input.retries ?? 0, input.retry ? 1 : 0);
  if (retries > 0) current.retries[requestKey(input.site, requestId)] = retries;
  const args = cancel ? { requestId } : input.args;
  let reply = await deps.callRemote(input.action, args);
  if (cancel) {
    // A discarded response costs the same as an accepted one. No retry is sent here.
    const live = viewer(input);
    if (!matchesViewer(cancel.scope, live) || (cancel.purpose === "CANCEL"
      ? !isCancelReply(reply, cancel.scope, live)
      : !isLookupFailure(reply) && !isCancelContext(reply, cancel.scope, live))) reply = undefined;
  } else if (isRecord(reply) && (reply.code === "CANCEL_NOT_PROCESSED_FINAL" ||
      ("receipt" in reply && "pending" in reply && "version" in reply))) reply = undefined;
  return {
    args,
    reply,
    calls: 1,
    remaining: input.remaining,
    statusReads: current.statusReads,
    spent: [...current.spent],
  };
}
