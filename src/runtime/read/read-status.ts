// Status check (STATUS grant, R08 ticket 03): report_status spends statusReads only and records the grant in spent.
// Pure: no storage writes, no console output. The remote call is injected through deps.

import type { ReadDeps } from "./read-check.ts";

export type StatusInput = {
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
};

// Status-read state held by the tab. Shared by concurrent calls so the check and the spend stay in one step.
export type StatusTab = { statusReads: number; spent: string[] };

export type StatusAllowed = {
  args: Record<string, unknown>;
  calls: 1;
  remaining: number;
  statusReads: number;
  spent: string[];
};
export type StatusStopped = { state: "STOP"; calls: 0 };
export type StatusResult = StatusAllowed | StatusStopped;

export function createStatusTab(statusReads: number, spent: string[]): StatusTab {
  return { statusReads, spent: [...spent] };
}

function sameKeys(args: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(args);
  return keys.length === allowed.length && allowed.every((key) => keys.includes(key));
}

// Pre-send check for report_status. Anything not explicitly allowed here is refused (fail closed).
// remaining is deliberately not checked: status reads spend statusReads only.
export function checkStatusBeforeSend(input: StatusInput, spent: string[]): boolean {
  const grant = input.grantRecord;
  if (grant === null || !grant.active) return false;
  if (input.active !== true || input.active !== grant.active) return false;
  if (!input.discovery || !input.manifest || !input.execute || !input.bound || !input.ready) return false;
  if (input.caseId !== grant.caseId) return false;
  if (grant.account !== undefined && input.account !== grant.account) return false;
  if (grant.session !== undefined && input.session !== grant.session) return false;
  if (!grant.sites.includes(input.site)) return false;

  if (input.action !== "report_status") return false;
  if (!grant.purposes.includes("STATUS")) return false;
  if (!sameKeys(input.args, ["requestId"])) return false;

  const requestId = input.args.requestId;
  if (typeof requestId !== "string" || !Array.isArray(grant.requestIds) || !grant.requestIds.includes(requestId)) {
    return false;
  }

  if (spent.includes(grant.grant)) return false;
  return input.statusReads >= 1;
}

// Runs one status read: check, spend one statusReads and record the grant, then call the remote tool once.
// The check and the spend happen synchronously before the await, so a second call on the same tab cannot interleave.
export async function runStatusRead(
  input: StatusInput,
  deps: ReadDeps,
  tab: StatusTab = createStatusTab(input.statusReads, input.spent),
): Promise<StatusResult> {
  if (!checkStatusBeforeSend(input, tab.spent)) return { state: "STOP", calls: 0 };

  tab.statusReads -= 1;
  tab.spent.push(input.grantRecord!.grant);
  await deps.callRemote(input.action, input.args);
  return {
    args: input.args,
    calls: 1,
    remaining: input.remaining,
    statusReads: tab.statusReads,
    spent: [...tab.spent],
  };
}
