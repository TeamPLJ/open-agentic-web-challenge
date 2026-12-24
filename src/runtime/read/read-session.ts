// Session-scope check for automatic status reads (R08 ticket 07).
// Wraps runStatusRead: the session check runs first, then the status check and spend run synchronously.
// Pure: no storage writes, no console output. The remote call is injected through deps.

import type { ReadDeps } from "./read-check.ts";
import { checkStatusBeforeSend, hasStatusShape, runStatusRead } from "./read-status.ts";
import type { StatusInput, StatusTab, StatusAllowed, StatusStopped } from "./read-status.ts";

export type SessionScope = {
  caseId: string;
  session: string;
  account: string;
  site: string;
  requestId: string;
  remaining: number;
  nextAt: number;
  expires: number;
  enabled: boolean;
  interval: number;
};

type SessionGrantRecord = NonNullable<StatusInput["grantRecord"]> & { sessionScope?: SessionScope };

export type SessionInput = Omit<StatusInput, "grantRecord"> & {
  grantRecord: SessionGrantRecord | null;
  // Input copy of the session scope. Present only when the report uses automatic session checks.
  sessionScope?: SessionScope;
  // Use the same integer time unit as the session window.
  now?: number;
};

// Tab-held session state. Advanced in place on each passed check so concurrent calls see the spend.
export type SessionTab = { sessionScope: SessionScope };

export type SessionStatusAllowed = StatusAllowed & { sessionScope?: SessionScope };
export type SessionStatusResult = SessionStatusAllowed | StatusStopped;

export function createSessionTab(scope: SessionScope): SessionTab {
  return { sessionScope: { ...scope } };
}

const SCOPE_KEYS: Array<keyof SessionScope> = [
  "caseId",
  "session",
  "account",
  "site",
  "requestId",
  "remaining",
  "nextAt",
  "expires",
  "enabled",
  "interval",
];

// Field-by-field equality of the two session copies. Missing values never match.
function sameScope(a: SessionScope, b: SessionScope): boolean {
  return SCOPE_KEYS.every((key) => a[key] === b[key]);
}

// Session rules for one call. Returns false to STOP.
function sessionAllowed(input: SessionInput, scope: SessionScope): boolean {
  if (scope.enabled !== true) return false;
  if (scope.caseId !== input.caseId || scope.site !== input.site) return false;
  // A window is consented for one request and its count is not spent on another.
  if (scope.requestId !== input.args.requestId) return false;
  if (scope.account !== input.account || scope.session !== input.session) return false;
  if (typeof input.now !== "number" ||
      ![input.now, scope.remaining, scope.interval, scope.nextAt, scope.expires, input.now + scope.interval]
        .every(Number.isSafeInteger)) return false;
  if (scope.remaining < 1) return false;
  if (!(scope.interval > 0)) return false;
  if (input.now < scope.nextAt) return false;
  // The window is closed from `expires` on, as D05 and R11 judge it.
  if (!(input.now < scope.expires)) return false;
  return true;
}

// Status read with session-scope check. Without a session scope on either side, it behaves as runStatusRead.
// Input copy and tab copy must match; if they differ, STOP (conservative).
// Both tabs are required: per-call fallbacks would let concurrent calls each spend. Missing tab fails closed.
export async function runSessionCheckedStatusRead(
  input: SessionInput,
  deps: ReadDeps,
  statusTab: StatusTab,
  sessionTab: SessionTab,
): Promise<SessionStatusResult> {
  if (!hasStatusShape(input as StatusInput)) return { state: "STOP", calls: 0 };
  if (statusTab === undefined || sessionTab === undefined) return { state: "STOP", calls: 0 };
  const grantScope = input.grantRecord?.sessionScope;
  const inputScope = input.sessionScope;

  if (inputScope === undefined && grantScope === undefined) {
    return runStatusRead(input as StatusInput, deps, statusTab);
  }
  if (inputScope === undefined || grantScope === undefined) return { state: "STOP", calls: 0 };
  if (!inputScope || !grantScope || !sessionTab.sessionScope ||
      !sameScope(inputScope, grantScope) || !sameScope(inputScope, sessionTab.sessionScope)) {
    return { state: "STOP", calls: 0 };
  }

  const session = sessionTab;
  if (!sessionAllowed(input, session.sessionScope)) return { state: "STOP", calls: 0 };

  const status = statusTab;
  if (!checkStatusBeforeSend(input as StatusInput, status)) return { state: "STOP", calls: 0 };

  // Session spend happens synchronously, before the await, with the same check that runStatusRead repeats below.
  const current = session.sessionScope;
  session.sessionScope = {
    ...current,
    remaining: current.remaining - 1,
    nextAt: input.now! + current.interval,
  };

  const result = await runStatusRead(input as StatusInput, deps, status);
  if ("state" in result) return result;
  return { ...result, sessionScope: { ...session.sessionScope } };
}
